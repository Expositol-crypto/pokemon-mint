// Menú de pausa y pantallas al estilo de los Pokémon clásicos (y del Añil, hecho con Essentials):
// ventana blanca a la derecha con Pokédex, Pokémon, Mochila, Pokévial, Mapa, Caja, Opciones y Guardar;
// equipo en paneles azules (dos columnas de tres); Mochila, Tienda, Caja, Pokédex... en ventanas blancas.
// Cada pantalla es una "Screen" apilada.
import Phaser from 'phaser';
import {
  ENCOUNTERS, ITEMS, MAPS, MEDALS, REGION, SHOPS, STARTERS, abilityName, areaOf, canTradeFor, holdable, itemName, levelCap, moveName, natureName, questStart,
  sellPrice, shopStock, speciesName, typeName, whereFound, type ItemDef, type MapEvent,
} from '../../shared/content';
import { nuzlockeLevel, type PokemonView, type ServerMsg } from '../../shared/protocol';
import { loadBattleSprite, showBattleSprite, spriteKey } from '../battleSprites';
import { TYPE_COLORS, dex, dexOrder, loadDex } from '../dex';
import { BATTLE_SPEED_NAMES, ZOOM_NAMES, options, saveOptions } from '../options';
import { mePlayer, session } from '../session';
import { Controls } from '../ui/controls';
import { catIcon, catName, frame, moveCard, moveInfo, typePill } from '../ui/classic';
import { drawRegionArt } from '../regionArt';
import { askText } from '../ui/askText';
import { C, Dialog, H, ListMenu, W, autoFit, bar, bluePanel, fitText, label, monIcon, monName, screenBg, uiCamera, windowBox, type ListItem } from '../ui/kit';

interface Screen { root: Phaser.GameObjects.Container; update(time: number): void; refresh?(): void; destroy?(): void }

const POCKETS: { id: ItemDef['pocket']; name: string }[] = [
  { id: 'items', name: 'Objetos' }, { id: 'medicine', name: 'Medicinas' }, { id: 'balls', name: 'Poké Balls' },
  { id: 'berries', name: 'Bayas' }, { id: 'held', name: 'Equipables' }, { id: 'battle', name: 'De combate' },
  { id: 'tms', name: 'MT y MO' }, { id: 'key', name: 'Objetos clave' },
];
const STATUS_ES: Record<string, string> = { psn: 'ENV', tox: 'ENV', par: 'PAR', slp: 'DOR', brn: 'QUE', frz: 'CON' };
const STAT_ES: [keyof PokemonView['stats'], string][] = [['hp', 'PS'], ['atk', 'Ataque'], ['def', 'Defensa'], ['spa', 'At. Esp.'], ['spd', 'Def. Esp.'], ['spe', 'Velocidad']];
const GENDER = { M: '♂', F: '♀', N: '' };
const GENDER_COLOR = { M: '#80c8ff', F: '#ff9090', N: C.light };
const money = (n: number) => `${n.toLocaleString('es-ES')} ₽`;

export function describeItem(id: string): string {
  const d = ITEMS[id];
  if (!d) return '';
  if (d.desc && d.kind !== 'tm' && d.kind !== 'expshare') return d.desc;
  switch (d.kind) {
    case 'ball': return d.mult === 1 ? 'Sirve para atrapar Pokémon salvajes.' : `Poké Ball con más índice de éxito (×${d.mult}).`;
    case 'heal': return d.hp ? `Restaura ${d.hp} PS a un Pokémon.` : 'Restaura todos los PS y cura los problemas de estado.';
    case 'status': return 'Cura problemas de estado.';
    case 'revive': return d.fraction === 1 ? 'Reanima a un Pokémon debilitado con todos sus PS.' : 'Reanima a un Pokémon debilitado con la mitad de sus PS.';
    case 'pp': return d.all ? `Restaura ${d.pp} PP de todos los movimientos.` : `Restaura ${d.pp} PP de un movimiento.`;
    case 'level': return 'Sube un nivel a un Pokémon (respeta el tope de nivel).';
    case 'evolution': return id === 'linkingcord' ? 'Hace evolucionar a los Pokémon que evolucionan por intercambio u otros métodos especiales.' : 'Hace evolucionar a ciertos Pokémon.';
    case 'nature': return `Cambia la naturaleza a ${natureName(d.nature!)}.`;
    case 'iv': return d.all ? 'Lleva al máximo todas las características ocultas (IV).' : 'Lleva al máximo una característica oculta (IV).';
    case 'sacredash': return 'Nuzlocke: devuelve a la vida a un Pokémon caído.';
    case 'expshare': return `Reparte experiencia entre todo el equipo, aunque no luche. Ahora está ${session.me.expShare ? 'ACTIVADO' : 'DESACTIVADO'}.`;
    case 'tm': {
      const mv = dex()?.moves[d.move!];
      const info = mv ? ` ${typeName(mv.type)} · ${mv.cat === 'Status' ? 'Estado' : `Potencia ${mv.power || '—'}`}.` : '';
      return `Enseña ${moveName(d.move!)} a un Pokémon.${info} No se gasta.`;
    }
    case 'held': return 'Un objeto para que lo lleve un Pokémon.';
    case 'battle': return 'Se usa en combate.';
    case 'valuable': return 'No sirve para nada, pero en las tiendas lo compran bien.';
    default: return '';
  }
}

export class MenuScene extends Phaser.Scene {
  private controls!: Controls;
  private stack: Screen[] = [];
  private dialog!: Dialog;
  private off?: () => void;

  constructor() { super('menu'); }

  create(data: { screen?: 'shop' | 'pc' | 'trade' | 'starter' | 'nick'; at?: { x: number; y: number }; uid?: string; shop?: string }) {
    uiCamera(this);
    this.stack = [];
    this.closeOnPop = false;
    this.controls = new Controls(this);
    this.dialog = new Dialog(this, 300000);
    void loadDex();
    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => { this.off?.(); this.dialog.close(); });
    if (data?.screen === 'shop') this.push(this.shopMenuScreen(data.shop ?? 'centro'), true);
    else if (data?.screen === 'pc') this.push(this.boxScreen(), true);
    else if (data?.screen === 'trade' && data.at) this.startTrade(data.at);
    else if (data?.screen === 'starter' && data.at) this.startStarter(data.at);
    else if (data?.screen === 'nick' && data.uid) this.startNick(data.uid);
    else this.push(this.rootScreen());
  }

  private onMsg(m: ServerMsg) {
    if (m.t === 'me' || m.t === 'world') this.top()?.refresh?.();
    if (m.t === 'dialog') this.dialog.show(m.lines);
    if (m.t === 'saved') this.dialog.show([m.reason === 'manual' ? `${mePlayer()?.name ?? ''} ha guardado la partida.` : 'Autoguardado.']);
    if (m.t === 'battleStart') this.scene.stop(); // el mundo abre el combate
  }

  private top() { return this.stack[this.stack.length - 1]; }
  private closeOnPop = false;

  private push(s: Screen, closeWhenEmpty = false) {
    if (closeWhenEmpty) this.closeOnPop = true;
    this.top()?.root.setVisible(false);
    this.stack.push(s);
  }
  private pop() {
    const s = this.stack.pop();
    s?.destroy?.();
    s?.root.destroy();
    if (!this.stack.length) return this.close();
    this.top()!.root.setVisible(true);
    this.top()!.refresh?.();
  }
  private close() {
    this.scene.stop();
    this.scene.resume('world');
  }

  update(time: number) {
    this.controls.poll();
    if (this.dialog.open) { this.dialog.update(this.controls); return; }
    this.top()?.update(time);
  }

  private say(lines: string[]) { this.dialog.show(lines); }

  /** Pantalla completa con fondo y título (Mochila, Pokédex, Opciones...). */
  private page(title: string) {
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    const t = label(this, 20, 10, title, 24, C.light);
    root.add(t);
    return root;
  }

  // ------------------------------------------------------------------ menú principal
  private rootScreen(): Screen {
    const root = this.add.container(0, 0);
    const nuz = session.world.settings.nuzlocke;
    const entries: { label: string; go: () => void }[] = [
      { label: 'Pokédex', go: () => this.push(this.pokedexScreen()) },
      { label: 'Pokémon', go: () => this.push(this.partyScreen()) },
      { label: 'Mochila', go: () => this.push(this.bagScreen()) },
      { label: 'Pokévial', go: () => this.vial() },
      { label: 'Mapa', go: () => this.push(this.mapScreen()) },
      { label: 'Medallas', go: () => this.push(this.medalsScreen()) },
      { label: 'Misiones', go: () => this.push(this.questsScreen()) },
      { label: 'Caja', go: () => this.push(this.boxScreen()) },
      { label: 'Opciones', go: () => this.push(this.optionsScreen()) },
      { label: 'Guardar', go: () => session.net.send({ t: 'save' }) },
      { label: 'Salir', go: () => this.close() },
    ];
    const rowH = 31;
    const bh = entries.length * rowH + 28;
    root.add(windowBox(this, W - 184, 4, 180, bh));
    const list = new ListMenu(this, { x: W - 170, y: 18, w: 156, rows: entries.length, rowH, size: 24 }, entries.map((e) => ({ label: e.label })), {
      pick: (i) => entries[i].go(), back: () => this.close(),
    });
    root.add(list.container);
    // Ficha del entrenador arriba a la izquierda.
    const info = this.add.container(0, 0);
    root.add(info);
    const drawInfo = () => {
      info.removeAll(true);
      const me = session.me, w = session.world;
      const tags = [w.settings.nuzlocke ? `Nuzlocke ${nuzlockeLevel(w.settings).name}` : '', w.settings.soulLink ? 'Soul Link' : '',
        w.settings.difficulty !== 'normal' ? `Rivales: ${w.settings.difficulty === 'dificil' ? 'Difícil' : 'Experta'}` : ''].filter(Boolean).join(' · ');
      const tagText = label(this, 20, 146, tags, 16, C.accent, { wordWrap: { width: 204 }, lineSpacing: 2 });
      info.add(windowBox(this, 4, 4, 236, tags ? 156 + tagText.height : 150));
      info.add(label(this, 20, 16, mePlayer()?.name ?? '', 24));
      info.add(label(this, 20, 46, 'Dinero', 20, C.text));
      info.add(label(this, 224, 46, money(me.money), 20, C.text).setOrigin(1, 0));
      info.add(label(this, 20, 70, 'Medallas', 20));
      info.add(label(this, 224, 70, `${w.medals}`, 20).setOrigin(1, 0));
      info.add(label(this, 20, 94, 'Pokédex', 20));
      info.add(label(this, 224, 94, `${me.caught.length}`, 20).setOrigin(1, 0));
      info.add(label(this, 20, 118, 'Pokévial', 20));
      info.add(label(this, 224, 118, `${me.vial.uses}/${me.vial.max}`, 20).setOrigin(1, 0));
      if (tags) info.add(tagText); else tagText.destroy();
    };
    drawInfo();
    return { root, update: (t) => list.update(this.controls, t), refresh: drawInfo };
  }

  private vial() {
    const v = session.me.vial;
    if (v.uses <= 0) return this.say(['El Pokévial está vacío. Se rellena en cualquier Centro Pokémon.']);
    this.push(this.confirmScreen(`¿Usar el Pokévial? Cura por completo a tu equipo. Quedan ${v.uses} de ${v.max} usos.`, () => session.net.send({ t: 'vial' })));
  }

  /** Pregunta en la caja de texto de abajo con Sí / No a la derecha (como en los juegos). */
  private confirmScreen(question: string, yes: () => void): Screen {
    const root = this.add.container(0, 0);
    root.add(windowBox(this, 4, H - 100, W - 8, 96));
    root.add(fitText(label(this, 24, H - 88, question, 22, C.text, { wordWrap: { width: W - 64 }, lineSpacing: 3 }), 82, 22));
    root.add(windowBox(this, W - 120, H - 196, 116, 92));
    const list = new ListMenu(this, { x: W - 106, y: H - 182, w: 92, rows: 2, rowH: 32, size: 24 }, [{ label: 'Sí' }, { label: 'No' }], {
      pick: (i) => { this.pop(); if (i === 0) yes(); }, back: () => this.pop(),
    });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  /**
   * Lista de opciones en una ventana abajo a la derecha, con la pregunta en la caja de texto. Si las opciones
   * traen explicación, sale a la izquierda la de la opción en la que está el cursor (para compararlas).
   */
  private choiceScreen(title: string, choices: [string, () => void, string?][]): Screen {
    const root = this.add.container(0, 0);
    root.add(windowBox(this, 4, H - 100, W - 8, 96));
    root.add(fitText(label(this, 24, H - 88, title, 22, C.text, { wordWrap: { width: W - 64 }, lineSpacing: 3 }), 82, 22));
    const rows = choices.length + 1;
    const bw = 240, bh = rows * 30 + 26;
    root.add(windowBox(this, W - bw - 4, H - 104 - bh, bw, bh));
    const hints = choices.some((c) => c[2]);
    const hy = H - 104 - Math.max(bh, 150), hw = W - bw - 12, hh = Math.max(bh, 150);
    const hintHead = label(this, 18, hy + 12, '', 18, C.accent);
    const hint = label(this, 18, hy + 36, '', 18, C.text, { wordWrap: { width: hw - 28 }, lineSpacing: 2 });
    const showHint = (i: number) => {
      hintHead.setText(choices[i]?.[2] ? choices[i][0] : '');
      hint.setText(choices[i]?.[2] ?? 'Vuelve sin elegir nada.');
      fitText(hint, hh - 44, 18);
    };
    if (hints) { root.add([windowBox(this, 4, hy, hw, hh), hintHead, hint]); showHint(0); }
    const list = new ListMenu(this, { x: W - bw + 10, y: H - 104 - bh + 13, w: bw - 28, rows, rowH: 30, size: 22 },
      [...choices.map(([l]) => ({ label: l })), { label: 'Cancelar' }], {
        pick: (i) => { this.pop(); choices[i]?.[1](); }, back: () => this.pop(), move: hints ? showHint : undefined,
      });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Pokémon (dos columnas de paneles azules)
  private partyScreen(pickFor?: { title: string; onPick: (m: PokemonView) => void; graveyard?: boolean; tm?: string }): Screen {
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    const source = () => (pickFor?.graveyard ? session.me.graveyard : session.me.team);
    const panels = this.add.container(0, 0);
    root.add(panels);
    const msg = autoFit(label(this, 24, H - 62, '', 22, C.text, { wordWrap: { width: 340 } }), 56, 22);
    root.add(windowBox(this, 4, H - 72, 376, 68));
    root.add(msg);
    const cancel = this.add.container(0, 0);
    root.add(cancel);
    let index = 0;
    let swapFrom = -1;
    const slotPos = (i: number) => ({ x: i % 2 ? 258 : 4, y: (i % 2 ? 20 : 4) + Math.floor(i / 2) * 96 });
    const count = () => source().length;
    const setMsg = () => msg.setText(swapFrom >= 0 ? '¿Con quién cambiarlo?' : pickFor?.title ?? 'Elige un Pokémon.');

    const draw = () => {
      panels.removeAll(true);
      cancel.removeAll(true);
      const mons = source();
      for (let i = 0; i < 6; i++) {
        const { x, y } = slotPos(i);
        const m = mons[i];
        const sel = i === index;
        if (!m) { panels.add(bluePanel(this, x, y, 250, 88, { empty: true })); continue; }
        const faint = m.hp <= 0 || !!m.dead;
        panels.add(bluePanel(this, x, y, 250, 88, { sel, faint, swap: swapFrom === i }));
        // Icono saltando un poco cuando está seleccionado.
        const icon = monIcon(this, x + 38, y + 40, m.num, panels, 2);
        if (sel && !faint) this.tweens.add({ targets: icon, y: y + 34, yoyo: true, repeat: -1, duration: 180 });
        panels.add(label(this, x + 74, y + 8, monName(m), 22, C.light));
        panels.add(label(this, x + 236, y + 8, GENDER[m.gender], 22, GENDER_COLOR[m.gender]).setOrigin(1, 0));
        panels.add(label(this, x + 20, y + 60, `Nv.${m.level}`, 20, m.capped ? '#ffd860' : C.light));
        if (m.item) {
          // Lleva un objeto: un cuadradito dorado junto al icono, como en los juegos.
          const g = this.add.graphics();
          g.fillStyle(0xffd860, 1).fillRect(x + 56, y + 52, 10, 10).lineStyle(2, 0x584010, 1).strokeRect(x + 56, y + 52, 10, 10);
          panels.add(g);
        }
        if (pickFor?.tm) {
          const ok = m.tmOk?.includes(pickFor.tm), known = m.moves.some((mv) => mv.id === ITEMS[pickFor.tm!]?.move);
          panels.add(label(this, x + 236, y + 52, known ? 'YA LA SABE' : ok ? 'APTO' : 'NO APTO', 22, ok ? C.light : '#ffb0b0').setOrigin(1, 0));
          continue;
        }
        panels.add(label(this, x + 86, y + 38, 'PS', 16, '#ffd860'));
        panels.add(bar(this, x + 112, y + 42, 124, m.hp / m.maxhp));
        panels.add(label(this, x + 236, y + 56, `${Math.max(0, m.hp)}/ ${m.maxhp}`, 20, C.light).setOrigin(1, 0));
        const tag = m.dead ? 'CAÍDO' : m.hp <= 0 ? 'DEB' : STATUS_ES[m.status];
        if (tag) panels.add(label(this, x + 112, y + 58, tag, 16, '#ffb0b0'));
      }
      const selCancel = index === 6;
      cancel.add(bluePanel(this, 388, H - 70, 120, 64, { sel: selCancel, cut: 10 }));
      cancel.add(label(this, 448, H - 50, 'SALIR', 22, C.light).setOrigin(0.5, 0));
      setMsg();
    };

    const back = () => { if (swapFrom >= 0) { swapFrom = -1; draw(); } else this.pop(); };
    const pick = () => {
      if (index === 6) return back();
      const m = source()[index];
      if (!m) return;
      if (pickFor) { this.pop(); pickFor.onPick(m); return; }
      if (swapFrom >= 0) {
        if (swapFrom !== index) session.net.send({ t: 'order', from: swapFrom, to: index });
        swapFrom = -1;
        draw();
        return;
      }
      this.push(this.choiceScreen(`¿Qué hacer con ${monName(m)}?`, [
        ['Datos', () => this.push(this.summaryScreen(index))],
        ['Recordar mov.', () => this.push(this.relearnScreen(m.uid))],
        ['Objeto', () => this.heldMenu(m)],
        ['Mote', () => void this.askNickname(m)],
        ['Mover', () => { swapFrom = index; draw(); }],
        ['A la Caja', () => session.net.send({ t: 'box', uid: m.uid })],
      ]));
    };
    // Ratón: clic en un panel.
    const hit = this.add.zone(0, 0, W, H).setOrigin(0).setInteractive();
    hit.on('pointerdown', (p: Phaser.Input.Pointer) => {
      for (let i = 0; i < 6; i++) {
        const { x, y } = slotPos(i);
        if (p.x >= x && p.x < x + 250 && p.y >= y && p.y < y + 88 && i < count()) { index = i; draw(); pick(); return; }
      }
      if (p.x >= 388 && p.y >= H - 70) { index = 6; back(); }
    });
    root.add(hit);
    draw();
    return {
      root, refresh: () => { index = Math.min(index, Math.max(0, count() - 1)); draw(); },
      update: (t) => {
        const c = this.controls, n = count();
        let ni = index;
        if (c.repeat('right', t)) ni = index === 6 ? 6 : index % 2 === 0 && index + 1 < n ? index + 1 : index;
        else if (c.repeat('left', t)) ni = index === 6 ? Math.max(0, n - 1) : index % 2 === 1 ? index - 1 : index;
        else if (c.repeat('down', t)) ni = index === 6 ? 0 : index + 2 < n ? index + 2 : 6;
        else if (c.repeat('up', t)) ni = index === 6 ? Math.max(0, n - 1) : index - 2 >= 0 ? index - 2 : 6;
        else if (c.pressed('ok')) return pick();
        else if (c.pressed('back')) return back();
        if (ni !== index) { index = ni; draw(); }
      },
    };
  }

  /** Datos de un Pokémon: página 1 información y características, página 2 movimientos. */
  private summaryScreen(start: number): Screen {
    const root = this.add.container(0, 0);
    let i = start, pageNo = 0, moveSel = -1;
    const body = this.add.container(0, 0);
    root.add(screenBg(this));
    root.add(body);
    const draw = () => {
      body.removeAll(true);
      const m = session.me.team[i];
      if (!m) return;
      const d = dex()?.species[m.species];
      // Izquierda: sprite y nombre.
      body.add(windowBox(this, 4, 4, 196, 300));
      const sprite = this.add.sprite(102, 190, '__DEFAULT').setOrigin(0.5, 1).setVisible(false).setScale(1.5);
      body.add(sprite);
      const key = spriteKey(m.num, false, m.shiny);
      void loadBattleSprite(this, key, m.num, false, m.shiny).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
      body.add(label(this, 20, 16, `${monName(m)}`, 24));
      body.add(label(this, 184, 16, GENDER[m.gender], 24, m.gender === 'F' ? C.bad : C.accent).setOrigin(1, 0));
      body.add(label(this, 20, 44, `Nv. ${m.level}${m.shiny ? '  ★' : ''}`, 20, m.capped ? C.warn : C.text));
      let tx = 20;
      for (const t of d?.types ?? []) {
        body.add(this.add.rectangle(tx, 206, 76, 24, TYPE_COLORS[t] ?? 0x888888).setOrigin(0).setStrokeStyle(2, 0x404040));
        body.add(label(this, tx + 38, 208, typeName(t), 18, C.light).setOrigin(0.5, 0));
        tx += 82;
      }
      body.add(label(this, 20, 238, 'PS', 18));
      body.add(bar(this, 52, 244, 132, m.hp / m.maxhp));
      body.add(label(this, 184, 254, `${Math.max(0, m.hp)}/${m.maxhp}`, 18).setOrigin(1, 0));
      body.add(label(this, 20, 276, m.dead ? 'Caído (Nuzlocke)' : m.hp <= 0 ? 'Debilitado' : m.status ? `Estado: ${STATUS_ES[m.status]}` : 'Estado: normal', 16, m.hp <= 0 ? C.bad : C.dim));
      // Derecha: página.
      body.add(windowBox(this, 204, 4, W - 208, 300));
      const x = 222;
      if (pageNo === 0) {
        body.add(label(this, x, 16, 'INFORMACIÓN', 20, C.accent));
        const where = m.zone ? MAPS[m.zone]?.name ?? m.zone : 'Pueblo Barajas (inicial)';
        const rows: [string, string][] = [
          ['Naturaleza', natureName(m.nature)], ['Habilidad', abilityName(m.ability)], ['Objeto', m.item ? itemName(m.item) : 'Ninguno'], ['Capturado en', where],
          ['Exp. siguiente', m.capped ? 'en pausa (tope)' : m.expNext ? String(m.expNext - m.exp) : '—'],
        ];
        rows.forEach(([k, v], j) => {
          body.add(label(this, x, 40 + j * 21, k, 18, C.dim));
          const t = label(this, W - 20, 40 + j * 21, v, 18).setOrigin(1, 0);
          for (let size = 18; t.width > W - 20 - x - 104 && size > 12; size--) t.setFontSize(size);
          body.add(t);
        });
        body.add(bar(this, x, 150, W - 20 - x, m.expNext ? (m.exp - m.expLevel) / (m.expNext - m.expLevel) : 1, 'exp'));
        body.add(label(this, x, 166, 'CARACTERÍSTICAS', 20, C.accent));
        body.add(label(this, W - 96, 168, 'IV', 16, C.dim).setOrigin(1, 0));
        body.add(label(this, W - 24, 168, 'EV', 16, C.dim).setOrigin(1, 0));
        STAT_ES.forEach(([k, n], j) => {
          const y = 190 + j * 18;
          body.add(label(this, x, y, n, 16));
          body.add(label(this, W - 140, y, String(m.stats[k]), 16).setOrigin(1, 0));
          body.add(label(this, W - 96, y, String(m.ivs[k]), 16, m.ivs[k] === 31 ? C.good : C.dim).setOrigin(1, 0));
          body.add(label(this, W - 24, y, String(m.evs[k]), 16, C.dim).setOrigin(1, 0));
        });
      } else {
        // Movimientos como en los juegos de DS: tarjetas con nombre, tipo y PP.
        body.add(label(this, x, 14, 'MOVIMIENTOS', 20, C.accent));
        for (let j = 0; j < 4; j++) body.add(moveCard(this, x - 4, 40 + j * 65, W - 18 - x + 4, 60, m.moves[j] ?? null, { sel: moveSel === j }));
      }
      if (pageNo === 1 && moveSel >= 0) {
        // Datos del movimiento elegido abajo.
        const mv = m.moves[moveSel];
        const info = moveInfo(mv?.id);
        body.add(windowBox(this, 4, 308, W - 8, 72));
        body.add(catIcon(this, 18, 318, info.d?.cat));
        body.add(label(this, 70, 318, `${catName(info.d?.cat)} · Potencia ${info.power} · Precisión ${info.acc}`, 16, C.text));
        body.add(label(this, 18, 342, info.desc, 15, C.dim, { wordWrap: { width: W - 40 } }));
        return;
      }
      // Abajo: descripción.
      body.add(windowBox(this, 4, 308, W - 8, 72));
      const flavor = m.linked ? 'Soul Link activo: unido al Pokémon de tu compañero de esta zona.' : d?.flavor ?? '';
      body.add(label(this, 20, 318, flavor, 16, C.text, { wordWrap: { width: W - 40 } }));
      body.add(label(this, W - 16, 360, pageNo === 1 ? '◀ ▶ página 2/2 · ▲ ▼ Pokémon · Aceptar: ver movimientos' : `◀ ▶ página ${pageNo + 1}/2 · ▲ ▼ Pokémon`, 14, C.dim).setOrigin(1, 0));
    };
    draw();
    void loadDex().then(() => { if (root.active) draw(); });
    return {
      root, refresh: draw,
      update: (t) => {
        const n = session.me.team.length;
        if (moveSel >= 0) {
          const k = session.me.team[i]?.moves.length ?? 0;
          if (this.controls.repeat('down', t)) { moveSel = (moveSel + 1) % k; draw(); }
          else if (this.controls.repeat('up', t)) { moveSel = (moveSel - 1 + k) % k; draw(); }
          else if (this.controls.pressed('back') || this.controls.pressed('ok')) { moveSel = -1; draw(); }
          return;
        }
        if (pageNo === 1 && this.controls.pressed('ok')) { moveSel = 0; draw(); return; }
        if (this.controls.repeat('right', t) || this.controls.repeat('left', t)) { pageNo = 1 - pageNo; draw(); }
        else if (this.controls.repeat('down', t)) { i = (i + 1) % n; draw(); }
        else if (this.controls.repeat('up', t)) { i = (i - 1 + n) % n; draw(); }
        else if (this.controls.pressed('back') || this.controls.pressed('ok')) this.pop();
      },
    };
  }

  /**
   * Recordador de movimientos (gratis, como en el Añil), con la pantalla de "¿Qué movimiento quieres
   * que aprenda?": a la izquierda los movimientos con su tipo y PP; a la derecha categoría, potencia,
   * precisión y descripción. Después se elige qué movimiento olvidar.
   */
  private relearnScreen(uid: string): Screen {
    const mon = () => [...session.me.team, ...session.me.box].find((m) => m.uid === uid);
    const root = this.add.container(0, 0);
    const body = this.add.container(0, 0);
    let sel = 0, top = 0;
    const ROWS = 7, rowH = 38;
    const bg = this.add.graphics();
    bg.fillGradientStyle(0xf0a8a8, 0xf0a8a8, 0xd87878, 0xd87878, 1); bg.fillRect(0, 0, W, H);
    bg.fillStyle(0xffffff, 0.12);
    for (let y = 0; y < H; y += 8) bg.fillRect(0, y, W, 3);
    root.add([bg, body]);
    const draw = () => {
      body.removeAll(true);
      const m = mon();
      const list = m?.learnable ?? [];
      sel = Math.max(0, Math.min(sel, list.length - 1));
      if (sel < top) top = sel;
      if (sel >= top + ROWS) top = sel - ROWS + 1;
      // Izquierda: la lista.
      body.add(frame(this, 4, 4, 262, 292, 0xf8e0e0, 0x903838, 10));
      if (!list.length) body.add(label(this, 20, 24, 'No hay movimientos\nque recordar ahora.', 18, C.text, { lineSpacing: 6 }));
      for (let r = 0; r < ROWS && top + r < list.length; r++) {
        const id = list[top + r];
        const d = dex()?.moves[id];
        const y = 14 + r * rowH;
        const isSel = top + r === sel;
        body.add(frame(this, 10, y, 250, rowH - 4, isSel ? 0xf8d850 : 0xfff4f0, isSel ? 0x987018 : 0xd0a0a0, 6, 2));
        if (d) body.add(typePill(this, 16, y + 7, d.type, 62, 20));
        body.add(label(this, 84, y + 6, moveName(id), 19, C.text));
        body.add(label(this, 252, y + 9, d ? `PP ${d.pp}` : '', 15, C.dim).setOrigin(1, 0));
        const hit = this.add.rectangle(10, y, 250, rowH - 4, 0, 0.001).setOrigin(0).setInteractive();
        hit.on('pointerdown', () => { if (sel === top + r) pick(); else { sel = top + r; draw(); } });
        body.add(hit);
      }
      if (top > 0) body.add(label(this, 135, -2, '▲', 14, '#903838').setOrigin(0.5, 0));
      if (top + ROWS < list.length) body.add(label(this, 135, 282, '▼', 14, '#903838').setOrigin(0.5, 0));
      // Derecha: datos del Pokémon y del movimiento.
      body.add(frame(this, 270, 4, 238, 292, 0xe8e0f8, 0x504088, 10));
      if (m) {
        monIcon(this, 300, 34, m.num, body, 1.1);
        body.add(label(this, 330, 14, monName(m), 18, C.text));
        (dex()?.species[m.species]?.types ?? []).forEach((t, j) => body.add(typePill(this, 330 + j * 62, 38, t, 58, 18)));
      }
      const id = list[sel];
      const info = moveInfo(id);
      const rowY = (k: number) => 72 + k * 32;
      [['CATEGORÍA', ''], ['POTENCIA', info.power], ['PRECISIÓN', info.acc]].forEach(([k, v], j) => {
        body.add(frame(this, 280, rowY(j), 100, 26, 0x7060a8, 0x403070, 5, 2));
        body.add(label(this, 330, rowY(j) + 4, k, 14, C.light).setOrigin(0.5, 0));
        if (j === 0) body.add(catIcon(this, 400, rowY(j) + 3, info.d?.cat));
        else body.add(label(this, 470, rowY(j) + 2, id ? v : '', 19, C.text).setOrigin(1, 0));
      });
      body.add(label(this, 282, 172, id ? info.desc : '', 16, C.text, { wordWrap: { width: 214 }, lineSpacing: 2 }));
      // Abajo: la pregunta.
      body.add(frame(this, 4, 302, W - 8, 78, 0x283040, 0x8898b8, 8, 3));
      body.add(label(this, 20, 314, m ? `¿Qué movimiento quieres que recuerde ${monName(m)}?` : '', 19, C.light, { stroke: '#101010', strokeThickness: 3, wordWrap: { width: W - 40 } }));
      body.add(label(this, W - 16, 356, 'Aceptar: aprender · Atrás: salir', 14, '#a8b8d8').setOrigin(1, 0));
    };
    const pick = () => {
      const m = mon();
      const id = m?.learnable[sel];
      if (!m || !id) return;
      if (m.moves.length < 4) { session.net.send({ t: 'learn', uid, move: id, replace: -1 }); return; }
      this.push(this.forgetScreen(uid, id, (j) => session.net.send({ t: 'learn', uid, move: id, replace: j })));
    };
    draw();
    void loadDex().then(() => { if (root.active) draw(); });
    return {
      root, refresh: draw,
      update: (t) => {
        const n = mon()?.learnable.length ?? 0;
        if (this.controls.repeat('down', t) && n) { sel = (sel + 1) % n; draw(); }
        else if (this.controls.repeat('up', t) && n) { sel = (sel - 1 + n) % n; draw(); }
        else if (this.controls.pressed('ok')) pick();
        else if (this.controls.pressed('back')) this.pop();
      },
    };
  }

  /**
   * "¿Qué movimiento debería olvidar?": el Pokémon a la izquierda, sus cuatro movimientos y el nuevo
   * en tarjetas a la derecha, y abajo los datos del que está señalado (Recordador y MT).
   */
  private forgetScreen(uid: string, newMove: string, onForget: (j: number) => void): Screen {
    const mon = () => [...session.me.team, ...session.me.box].find((m) => m.uid === uid);
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    const body = this.add.container(0, 0);
    root.add(body);
    let sel = 0;
    const m0 = mon();
    const sprite = this.add.sprite(108, 250, '__DEFAULT').setOrigin(0.5, 1).setScale(1.4).setVisible(false);
    if (m0) {
      const key = spriteKey(m0.num, false, m0.shiny);
      void loadBattleSprite(this, key, m0.num, false, m0.shiny).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
    }
    const draw = () => {
      body.removeAll(true);
      const m = mon();
      if (!m) return;
      body.add(frame(this, 4, 4, 204, 268, 0xf8f0d8, 0x484848, 10));
      body.add(label(this, 16, 12, monName(m), 22, C.text));
      body.add(label(this, 196, 12, GENDER[m.gender], 22, GENDER_COLOR[m.gender]).setOrigin(1, 0));
      body.add(label(this, 16, 40, `Nv. ${m.level}`, 19, C.dim));
      const moves = [...m.moves.map((mv) => ({ ...mv })), { id: newMove, pp: dex()?.moves[newMove]?.pp ?? 0, maxpp: dex()?.moves[newMove]?.pp ?? 0 }];
      const last = moves.length - 1;
      moves.forEach((mv, j) => body.add(moveCard(this, 214, 4 + j * 54 + (j === last ? 8 : 0), W - 218, 50, mv, { sel: sel === j, tag: j === last ? 'NUEVO' : undefined })));
      const info = moveInfo(moves[sel]?.id);
      body.add(frame(this, 4, 284, W - 8, 96, 0xf8f8f8, 0x5a6b8c, 8, 3));
      body.add(catIcon(this, 16, 294, info.d?.cat));
      body.add(label(this, 68, 294, `${catName(info.d?.cat)} · Potencia ${info.power} · Precisión ${info.acc}`, 16, C.text));
      body.add(label(this, 16, 318, info.desc, 15, C.dim, { wordWrap: { width: W - 40 } }));
      body.add(label(this, W - 16, 360, sel === last ? `Aceptar: no aprender ${moveName(newMove)}` : `Aceptar: olvidar ${moveName(moves[sel].id)}`, 14, C.accent).setOrigin(1, 0));
      body.add(label(this, 16, 66, '¿Qué movimiento\ndebería olvidar?', 16, C.accent, { lineSpacing: 2 }));
    };
    draw();
    root.add(sprite);
    void loadDex().then(() => { if (root.active) draw(); });
    return {
      root, refresh: draw,
      update: (t) => {
        const n = (mon()?.moves.length ?? 0) + 1;
        if (this.controls.repeat('down', t)) { sel = (sel + 1) % n; draw(); }
        else if (this.controls.repeat('up', t)) { sel = (sel - 1 + n) % n; draw(); }
        else if (this.controls.pressed('back')) this.pop();
        else if (this.controls.pressed('ok')) {
          if (sel === (mon()?.moves.length ?? 0)) { this.pop(); return; }
          this.pop();
          onForget(sel);
        }
      },
    };
  }

  // ------------------------------------------------------------------ Mochila
  private bagScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    // Se abre en el primer bolsillo que tenga algo.
    let pocket = Math.max(0, POCKETS.findIndex((pk) => Object.keys(session.me.bag).some((id) => ITEMS[id]?.pocket === pk.id && session.me.bag[id] > 0)));
    const left = this.add.container(0, 0);
    root.add(left);
    root.add(windowBox(this, 196, 4, W - 200, 276));
    root.add(windowBox(this, 4, 284, W - 8, 96));
    const desc = label(this, 22, 298, '', 20, C.text, { wordWrap: { width: W - 48 }, lineSpacing: 2 });
    root.add(desc);
    const ids = () => Object.keys(session.me.bag).filter((id) => ITEMS[id]?.pocket === POCKETS[pocket].id && session.me.bag[id] > 0)
      .sort((a, b) => (ITEMS[a].num ?? 0) - (ITEMS[b].num ?? 0));
    const items = (): ListItem[] => [...ids().map((id) => ({ label: itemName(id), right: ITEMS[id].kind === 'tm' ? '' : ITEMS[id].infinite ? '∞' : `×${session.me.bag[id]}` })), { label: 'Cerrar mochila' }];
    const drawLeft = () => {
      left.removeAll(true);
      left.add(bluePanel(this, 4, 4, 188, 64, { cut: 10 }));
      left.add(label(this, 98, 24, POCKETS[pocket].name, 22, C.light).setOrigin(0.5, 0));
      left.add(label(this, 14, 24, '◀', 18, C.light));
      left.add(label(this, 182, 24, '▶', 18, C.light).setOrigin(1, 0));
      // Puntos de bolsillo.
      POCKETS.forEach((_, i) => {
        const g = this.add.graphics();
        g.fillStyle(i === pocket ? 0xffffff : 0x5a7ca8, 1); g.fillCircle(24 + i * 21, 88, 7);
        left.add(g);
      });
      left.add(windowBox(this, 4, 108, 188, 172));
      left.add(label(this, 98, 128, `${ids().length} ${ids().length === 1 ? 'objeto' : 'objetos'}`, 18, C.dim).setOrigin(0.5, 0));
      left.add(label(this, 98, 170, money(session.me.money), 20).setOrigin(0.5, 0));
    };
    const describe = (i: number) => {
      const id = ids()[i];
      desc.setText(id ? describeItem(id) : i === ids().length ? 'Volver al menú.' : 'Este bolsillo está vacío.');
    };
    const list = new ListMenu(this, { x: 210, y: 18, w: W - 230, rows: 8, rowH: 31, size: 22 }, items(), {
      move: describe, back: () => this.pop(),
      pick: (i) => { const id = ids()[i]; if (id) this.useFromBag(id); else this.pop(); },
    });
    root.add(list.container);
    drawLeft(); describe(0);
    const change = (d: number) => { pocket = (pocket + d + POCKETS.length) % POCKETS.length; drawLeft(); list.setItems(items(), false); describe(0); };
    return {
      root,
      refresh: () => { list.setItems(items()); describe(list.index); drawLeft(); },
      update: (t) => {
        if (this.controls.repeat('right', t)) return change(1);
        if (this.controls.repeat('left', t)) return change(-1);
        list.update(this.controls, t);
      },
    };
  }

  private useFromBag(id: string) {
    const def = ITEMS[id];
    if (def.kind === 'ball') return this.say(['Las Poké Balls se usan en combate contra Pokémon salvajes.']);
    if (def.kind === 'battle') return this.say(['Este objeto solo se puede usar en combate.']);
    if (def.kind === 'valuable') return this.say([`${itemName(id)} no sirve para nada... pero en las tiendas te lo compran bien.`]);
    if (def.kind === 'repel' || def.kind === 'escape') return session.net.send({ t: 'useItem', item: id, uid: '' });
    const give = () => this.push(this.partyScreen({ title: `¿A quién le das ${itemName(id)}?`, onPick: (m) => session.net.send({ t: 'hold', uid: m.uid, item: id }) }));
    if (def.kind === 'held') return give();
    if (def.hold) {
      return this.push(this.choiceScreen(`¿Qué quieres hacer con ${itemName(id)}?`, [
        ['Usar', () => this.useOn(id)], ['Equipar', give],
      ]));
    }
    if (def.kind === 'expshare') {
      const on = !session.me.expShare;
      session.net.send({ t: 'setting', expShare: on });
      return this.say([on ? 'Has activado el Repartir Experiencia. Todo el equipo ganará experiencia.' : 'Has desactivado el Repartir Experiencia.']);
    }
    if (def.kind === 'sacredash') {
      if (!session.me.graveyard.length) return this.say(['No hay ningún Pokémon caído.']);
      return this.push(this.partyScreen({ title: '¿A quién devolver la vida?', graveyard: true, onPick: (m) => session.net.send({ t: 'useItem', item: id, uid: m.uid }) }));
    }
    if (def.kind === 'tm') {
      const move = def.move!;
      return this.push(this.partyScreen({
        title: `¿Enseñar ${moveName(move)} a qué Pokémon?`, tm: id,
        onPick: (m) => {
          if (!m.tmOk?.includes(id)) {
            const known = m.moves.some((mv) => mv.id === move);
            return this.say([known ? `${monName(m)} ya conoce ${moveName(move)}.` : `${monName(m)} no puede aprender ${moveName(move)}.`]);
          }
          if (m.moves.length < 4) return session.net.send({ t: 'useItem', item: id, uid: m.uid });
          this.push(this.forgetScreen(m.uid, move, (j) => session.net.send({ t: 'useItem', item: id, uid: m.uid, move: j })));
          this.say([`${monName(m)} quiere aprender ${moveName(move)}, pero ya conoce cuatro movimientos.`]);
        },
      }));
    }
    this.useOn(id);
  }

  /** Elegir en qué Pokémon usar un objeto (y, si hace falta, qué movimiento, característica o cuántos). */
  private useOn(id: string) {
    const def = ITEMS[id];
    this.push(this.partyScreen({
      title: `¿Usar ${itemName(id)} en qué Pokémon?`,
      onPick: (m) => {
        if (def.kind === 'pp' && !def.all) {
          this.push(this.choiceScreen('¿Qué movimiento?', m.moves.map((mv, j) => [`${moveName(mv.id)} ${mv.pp}/${mv.maxpp}`, () => session.net.send({ t: 'useItem', item: id, uid: m.uid, move: j })] as [string, () => void])));
        } else if (def.kind === 'iv' && !def.all) {
          this.push(this.choiceScreen('¿Qué característica?', STAT_ES.map(([, n], j) => [n, () => session.net.send({ t: 'useItem', item: id, uid: m.uid, move: j })] as [string, () => void])));
        } else if (def.kind === 'level') {
          // Caramelos Raros: elegir cuántos dar de golpe (hasta el tope de nivel).
          const room = levelCap(session.world.medals) - m.level;
          const have = def.infinite ? room : Math.min(room, session.me.bag[id] ?? 0);
          if (have <= 1) return session.net.send({ t: 'useItem', item: id, uid: m.uid });
          this.push(this.countScreen(`${itemName(id)}: ¿cuántos le das a ${monName(m)}? (Nv. ${m.level})`, have,
            (n) => `Nv. ${m.level} → ${m.level + n}`, (n) => session.net.send({ t: 'useItem', item: id, uid: m.uid, count: n })));
        } else session.net.send({ t: 'useItem', item: id, uid: m.uid });
      },
    }));
  }

  /** Elegir una cantidad (▲▼ de uno en uno, ◀▶ de diez en diez), como al comprar. */
  private countScreen(title: string, max: number, info: (n: number) => string, ok: (n: number) => void): Screen {
    const root = this.add.container(0, 0);
    let n = 1;
    root.add(windowBox(this, 4, H - 100, W - 8, 96));
    root.add(fitText(label(this, 24, H - 86, title, 22, C.text, { wordWrap: { width: W - 64 } }), 52, 22));
    root.add(label(this, 24, H - 30, '▲ ▼ cantidad · ◀ ▶ de 10 en 10', 16, C.dim));
    root.add(windowBox(this, W - 268, H - 184, 264, 80));
    const t = label(this, W - 250, H - 168, '', 24, C.text);
    const extra = label(this, W - 22, H - 168, '', 22, C.text).setOrigin(1, 0);
    root.add([t, extra]);
    const draw = () => { t.setText(`×${String(n).padStart(2, '0')}`); extra.setText(info(n)); };
    draw();
    return {
      root,
      update: (time) => {
        if (this.controls.repeat('up', time)) n = n >= max ? 1 : n + 1;
        else if (this.controls.repeat('down', time)) n = n <= 1 ? max : n - 1;
        else if (this.controls.repeat('right', time)) n = Math.min(max, n + 10);
        else if (this.controls.repeat('left', time)) n = Math.max(1, n - 10);
        else if (this.controls.pressed('ok')) { this.pop(); ok(n); return; }
        else if (this.controls.pressed('back')) { this.pop(); return; }
        draw();
      },
    };
  }

  /** "Objeto" en el menú de un Pokémon: equipar, cambiar o guardar lo que lleva. */
  private heldMenu(m: PokemonView) {
    const pick = () => this.push(this.holdPickScreen(m));
    if (!m.item) return pick();
    this.push(this.choiceScreen(`${monName(m)} lleva ${itemName(m.item)}.`, [
      ['Cambiar', pick], ['Guardar', () => session.net.send({ t: 'hold', uid: m.uid, item: null })],
    ]));
  }

  /** Objetos de la Mochila que se pueden equipar. */
  private holdPickScreen(m: PokemonView): Screen {
    const root = this.page(`¿Qué le das a ${monName(m)}?`);
    root.add(windowBox(this, 4, 44, W - 8, 236));
    root.add(windowBox(this, 4, 284, W - 8, 96));
    const desc = label(this, 22, 298, '', 20, C.text, { wordWrap: { width: W - 48 }, lineSpacing: 2 });
    root.add(desc);
    const ids = () => Object.keys(session.me.bag).filter((id) => holdable(id) && session.me.bag[id] > 0).sort((a, b) => itemName(a).localeCompare(itemName(b), 'es'));
    const items = (): ListItem[] => [...ids().map((id) => ({ label: itemName(id), right: `×${session.me.bag[id]}` })), { label: 'Volver' }];
    const describe = (i: number) => desc.setText(ids()[i] ? describeItem(ids()[i]) : ids().length ? 'Volver sin equipar nada.' : 'No tienes objetos para equipar. Los venden en algunas tiendas y se encuentran por las rutas.');
    const list = new ListMenu(this, { x: 22, y: 58, w: W - 48, rows: 7, rowH: 31, size: 22 }, items(), {
      move: describe, back: () => this.pop(),
      pick: (i) => { const id = ids()[i]; this.pop(); if (id) session.net.send({ t: 'hold', uid: m.uid, item: id }); },
    });
    root.add(list.container);
    describe(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); describe(list.index); } };
  }

  // ------------------------------------------------------------------ Tiendas
  /** Mostrador: Comprar, Vender o Salir (como en los juegos). */
  private shopMenuScreen(shop: string): Screen {
    const root = this.add.container(0, 0);
    const name = SHOPS[shop]?.name ?? 'Tienda';
    root.add(windowBox(this, 4, H - 100, W - 8, 96));
    root.add(fitText(label(this, 24, H - 88, `${name}. ¿Qué deseas?`, 22, C.text, { wordWrap: { width: W - 64 }, lineSpacing: 3 }), 82, 22));
    root.add(windowBox(this, W - 200, H - 222, 196, 118));
    const list = new ListMenu(this, { x: W - 186, y: H - 208, w: 168, rows: 3, rowH: 30, size: 22 }, [{ label: 'Comprar' }, { label: 'Vender' }, { label: 'Salir' }], {
      pick: (i) => (i === 0 ? this.push(this.shopScreen(shop)) : i === 1 ? this.push(this.sellScreen()) : this.pop()),
      back: () => this.pop(),
    });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  private shopScreen(shop = 'centro'): Screen {
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    root.add(windowBox(this, 4, 4, 188, 76));
    const cash = label(this, 98, 40, '', 22).setOrigin(0.5, 0);
    root.add(label(this, 98, 16, 'Dinero', 18, C.dim).setOrigin(0.5, 0));
    root.add(cash);
    root.add(windowBox(this, 196, 4, W - 200, 276));
    root.add(windowBox(this, 4, 284, W - 8, 96));
    const own = label(this, 98, 120, '', 18, C.text, { align: 'center' }).setOrigin(0.5, 0);
    root.add(windowBox(this, 4, 84, 188, 196));
    root.add(own);
    const desc = label(this, 22, 298, '', 20, C.text, { wordWrap: { width: W - 48 }, lineSpacing: 2 });
    root.add(desc);
    // Lo que se vende depende de las medallas: al conseguir más, la tienda trae género nuevo.
    const { items: stock, next } = shopStock(shop, session.world.medals);
    const describe = (i: number) => {
      const id = stock[i];
      cash.setText(money(session.me.money));
      desc.setText(id ? describeItem(id) : next !== null && i === stock.length ? `Con ${next} ${next === 1 ? 'medalla' : 'medallas'} traeremos género nuevo.` : 'Gracias, ¡vuelve pronto!');
      own.setText(id ? `En la Mochila:\n\n${session.me.bag[id] ?? 0}` : '');
    };
    const rows: ListItem[] = stock.map((id) => ({ label: itemName(id), right: money(ITEMS[id].price), disabled: ITEMS[id].price > session.me.money }));
    if (next !== null) rows.push({ label: `Más con ${next} medallas`, color: C.dim, disabled: true });
    const list = new ListMenu(this, { x: 210, y: 18, w: W - 230, rows: 8, rowH: 31, size: 20 }, [...rows, { label: 'Salir' }], {
      move: describe, back: () => this.pop(),
      pick: (i) => (stock[i] ? this.push(this.quantityScreen(stock[i], shop)) : i === rows.length ? this.pop() : undefined),
    });
    root.add(list.container);
    describe(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => describe(list.index) };
  }

  /** Vender: los objetos de la Mochila que compran (la mitad de lo que cuestan, o su valor si es un objeto valioso). */
  private sellScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(screenBg(this));
    root.add(windowBox(this, 4, 4, 188, 76));
    const cash = label(this, 98, 40, '', 22).setOrigin(0.5, 0);
    root.add(label(this, 98, 16, 'Dinero', 18, C.dim).setOrigin(0.5, 0));
    root.add(cash);
    root.add(windowBox(this, 4, 84, 188, 196));
    const own = label(this, 98, 120, '', 18, C.text, { align: 'center' }).setOrigin(0.5, 0);
    root.add(own);
    root.add(windowBox(this, 196, 4, W - 200, 276));
    root.add(windowBox(this, 4, 284, W - 8, 96));
    const desc = label(this, 22, 298, '', 20, C.text, { wordWrap: { width: W - 48 }, lineSpacing: 2 });
    root.add(desc);
    const ids = () => Object.keys(session.me.bag).filter((id) => sellPrice(id) > 0 && session.me.bag[id] > 0).sort((a, b) => itemName(a).localeCompare(itemName(b), 'es'));
    const items = (): ListItem[] => [...ids().map((id) => ({ label: itemName(id), right: money(sellPrice(id)) })), { label: 'Salir' }];
    const describe = (i: number) => {
      const id = ids()[i];
      cash.setText(money(session.me.money));
      desc.setText(id ? `Te pagan ${money(sellPrice(id))} por cada uno. ${describeItem(id)}` : ids().length ? 'Gracias, ¡vuelve pronto!' : 'No tienes nada que nos interese.');
      own.setText(id ? `En la Mochila:\n\n${session.me.bag[id] ?? 0}` : '');
    };
    const list = new ListMenu(this, { x: 210, y: 18, w: W - 230, rows: 8, rowH: 31, size: 20 }, items(), {
      move: describe, back: () => this.pop(),
      pick: (i) => {
        const id = ids()[i];
        if (!id) return this.pop();
        const have = session.me.bag[id] ?? 0;
        const go = (n: number) => this.push(this.confirmScreen(`¿Vender ${n} × ${itemName(id)} por ${money(n * sellPrice(id))}?`, () => session.net.send({ t: 'sell', item: id, qty: n })));
        if (have <= 1) return go(1);
        this.push(this.countScreen(`${itemName(id)}. ¿Cuántos quieres vender?`, have, (n) => money(n * sellPrice(id)), go));
      },
    });
    root.add(list.container);
    describe(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); describe(list.index); } };
  }

  private quantityScreen(id: string, shop = 'centro'): Screen {
    const root = this.add.container(0, 0);
    let n = 1;
    const price = ITEMS[id].price;
    root.add(windowBox(this, 4, H - 100, W - 8, 96));
    root.add(label(this, 24, H - 86, `${itemName(id)}. ¿Cuántos quieres?`, 22, C.text));
    root.add(label(this, 24, H - 50, '▲ ▼ cantidad · ◀ ▶ de 10 en 10', 16, C.dim));
    root.add(windowBox(this, W - 228, H - 184, 224, 80));
    const t = label(this, W - 210, H - 168, '', 24, C.text);
    const total = label(this, W - 22, H - 168, '', 24, C.text).setOrigin(1, 0);
    root.add([t, total]);
    const max = Math.max(1, Math.min(99, Math.floor(session.me.money / price)));
    const draw = () => { t.setText(`×${String(n).padStart(2, '0')}`); total.setText(money(n * price)); };
    draw();
    return {
      root,
      update: (time) => {
        if (this.controls.repeat('up', time)) n = n >= max ? 1 : n + 1;
        else if (this.controls.repeat('down', time)) n = n <= 1 ? max : n - 1;
        else if (this.controls.repeat('right', time)) n = Math.min(max, n + 10);
        else if (this.controls.repeat('left', time)) n = Math.max(1, n - 10);
        else if (this.controls.pressed('ok')) { session.net.send({ t: 'buy', item: id, qty: n, shop }); this.pop(); return; }
        else if (this.controls.pressed('back')) { this.pop(); return; }
        draw();
      },
    };
  }

  // ------------------------------------------------------------------ Caja
  /**
   * Caja como en los juegos de GBA: a la izquierda el Pokémon señalado (nombre, imagen, nivel,
   * tipos y habilidad); a la derecha la caja con su fondo y 30 huecos, y abajo EQUIPO PKMN y SALIR.
   */
  private boxScreen(): Screen {
    const root = this.add.container(0, 0);
    const PER = 30, COLS = 6, BOXES = 8;
    const gx = 166, gy = 56, cw = 56, ch = 46;
    let boxNo = 0, cur = 0; // cur: 0-29 huecos, -1 cabecera, 30 EQUIPO, 31 SALIR
    let teamMode = false, teamCur = 0;
    const bg = this.add.graphics();
    bg.fillStyle(0x3068c0, 1); bg.fillRect(0, 0, W, H);
    bg.lineStyle(10, 0x3874d0, 1);
    for (let k = -H; k < W; k += 28) bg.lineBetween(k, H, k + H, 0);
    root.add(bg);
    const body = this.add.container(0, 0);
    root.add(body);
    const sprite = this.add.sprite(80, 206, '__DEFAULT').setOrigin(0.5, 1).setScale(1.2).setVisible(false);
    let spriteFor = '';
    const showMon = (m: PokemonView | undefined) => {
      body.add(frame(this, 4, 4, 152, 36, 0xf8f0d8, 0x484848, 8));
      body.add(frame(this, 4, 44, 152, 178, 0xf8f0d8, 0x484848, 8));
      body.add(frame(this, 4, 226, 152, 154, 0xf8f0d8, 0x484848, 8));
      if (!m) { sprite.setVisible(false); spriteFor = ''; return; }
      body.add(label(this, 14, 10, `${monName(m)}${m.shiny ? '★' : ''}`, 21, C.text));
      body.add(label(this, 146, 10, GENDER[m.gender], 21, GENDER_COLOR[m.gender]).setOrigin(1, 0));
      if (spriteFor !== m.uid) {
        spriteFor = m.uid;
        sprite.setVisible(false);
        const key = spriteKey(m.num, false, m.shiny);
        void loadBattleSprite(this, key, m.num, false, m.shiny).then((ok) => { if (ok && sprite.active && spriteFor === m.uid) showBattleSprite(sprite, key, options.animatedSprites); });
      }
      body.add(label(this, 14, 234, `Nv.${m.level}`, 22, C.text));
      const types = dex()?.species[m.species]?.types ?? [];
      types.forEach((t, j) => body.add(typePill(this, 14 + j * 70, 266, t, 66, 22)));
      body.add(frame(this, 10, 296, 140, 30, 0xfffcf0, 0xb8b0a0, 6, 2));
      body.add(label(this, 80, 301, abilityName(m.ability), 17, C.text).setOrigin(0.5, 0));
      body.add(frame(this, 10, 330, 140, 30, 0xfffcf0, 0xb8b0a0, 6, 2));
      body.add(label(this, 80, 335, m.hp <= 0 ? 'Debilitado' : natureName(m.nature), 17, m.hp <= 0 ? C.bad : C.dim).setOrigin(0.5, 0));
    };
    const draw = () => {
      body.removeAll(true);
      const box = session.me.box, team = session.me.team;
      const inBox = (i: number) => box[boxNo * PER + i];
      const pointed = teamMode ? team[teamCur] : cur >= 0 && cur < PER ? inBox(cur) : undefined;
      showMon(pointed);
      // Cabecera: ◀ Caja N ▶
      body.add(frame(this, 164, 4, 34, 40, 0xf8f8f8, 0x404040, 6));
      body.add(label(this, 181, 12, '◀', 20, C.text).setOrigin(0.5, 0));
      body.add(frame(this, 474, 4, 34, 40, 0xf8f8f8, 0x404040, 6));
      body.add(label(this, 491, 12, '▶', 20, C.text).setOrigin(0.5, 0));
      body.add(frame(this, 204, 4, 264, 40, cur === -1 && !teamMode ? 0xe8f8c8 : 0xc8e8a0, cur === -1 && !teamMode ? 0xf8c030 : 0x404040, 8, cur === -1 && !teamMode ? 4 : 3));
      body.add(label(this, 336, 11, `Caja ${boxNo + 1}`, 22, C.text).setOrigin(0.5, 0));
      // Fondo de la caja y los huecos.
      body.add(frame(this, 162, 50, 346, 240, 0xe0d098, 0x585038, 10));
      const deco = this.add.graphics();
      deco.fillStyle(0xd0c088, 1);
      for (let k = 0; k < 5; k++) deco.fillCircle(214 + k * 62, 170 + (k % 2 ? 40 : -40), 22);
      body.add(deco);
      for (let i = 0; i < PER; i++) {
        const x = gx + (i % COLS) * cw, y = gy + Math.floor(i / COLS) * ch;
        const m = inBox(i);
        if (m) monIcon(this, x + cw / 2, y + ch / 2, m.num, body, 1.1);
        if (!teamMode && i === cur) {
          const g = this.add.graphics();
          g.lineStyle(3, 0xf85838, 1); g.strokeRoundedRect(x + 3, y + 2, cw - 6, ch - 4, 6);
          g.fillStyle(0xf85838, 1); g.fillTriangle(x + cw / 2 - 7, y - 6, x + cw / 2 + 7, y - 6, x + cw / 2, y + 2);
          body.add(g);
        }
        const hit = this.add.rectangle(x, y, cw, ch, 0, 0.001).setOrigin(0).setInteractive();
        hit.on('pointerdown', () => { teamMode = false; cur = i; pick(); });
        body.add(hit);
      }
      // Botones de abajo.
      const btn = (x: number, w: number, text: string, sel: boolean, go: () => void) => {
        body.add(frame(this, x, 300, w, 44, sel ? 0xfff4c8 : 0xf0f0e8, sel ? 0xf8c030 : 0x404040, 10, sel ? 4 : 3));
        body.add(label(this, x + w / 2, 311, text, 21, C.text).setOrigin(0.5, 0));
        const hit = this.add.rectangle(x, 300, w, 44, 0, 0.001).setOrigin(0).setInteractive();
        hit.on('pointerdown', go);
        body.add(hit);
      };
      btn(164, 196, 'EQUIPO PKMN', !teamMode && cur === PER, () => { cur = PER; pick(); });
      btn(366, 142, 'SALIR', !teamMode && cur === PER + 1, () => this.pop());
      body.add(label(this, 336, 352, `${box.length} en la Caja · Aceptar: mover${session.world.settings.nuzlocke ? ' · C: cementerio' : ''}`, 14, C.light).setOrigin(0.5, 0));
      // El equipo, encima de la caja (como en los juegos).
      if (teamMode) {
        body.add(frame(this, 186, 54, 300, 236, 0xa8d0f8, 0x285890, 12));
        body.add(label(this, 336, 60, 'EQUIPO', 18, '#ffffff', { stroke: '#285890', strokeThickness: 4 }).setOrigin(0.5, 0));
        for (let j = 0; j < 6; j++) {
          const x = 198 + (j % 2) * 142, y = 86 + Math.floor(j / 2) * 64;
          const m = team[j];
          body.add(frame(this, x, y, 134, 58, j === teamCur ? 0xfff4c8 : 0xf0f8ff, j === teamCur ? 0xf85838 : 0x5080b0, 8, j === teamCur ? 4 : 3));
          if (m) {
            monIcon(this, x + 26, y + 29, m.num, body, 1);
            body.add(label(this, x + 52, y + 6, monName(m), 16, C.text));
            body.add(label(this, x + 52, y + 30, `Nv.${m.level}`, 16, C.dim));
          }
        }
      }
    };
    const pick = () => {
      const box = session.me.box, team = session.me.team;
      if (teamMode) {
        const m = team[teamCur];
        if (!m) return;
        if (team.length <= 1) return this.say(['¡Es tu último Pokémon en el equipo!']);
        this.push(this.choiceScreen(`${monName(m)}`, [
          ['Dejar en la Caja', () => { session.net.send({ t: 'box', uid: m.uid }); this.pop(); }],
          ['Datos', () => { this.pop(); this.push(this.summaryScreen(teamCur)); }],
          ['Cancelar', () => this.pop()],
        ]));
        return;
      }
      if (cur === PER) { teamMode = true; teamCur = 0; draw(); return; }
      if (cur === PER + 1) return this.pop();
      const m = box[boxNo * PER + cur];
      if (!m) return;
      if (team.length >= 6) return this.say(['Tu equipo está completo. Deja antes un Pokémon en la Caja.']);
      this.push(this.choiceScreen(`${monName(m)} Nv.${m.level}`, [
        ['Sacar al equipo', () => { session.net.send({ t: 'box', uid: m.uid }); this.pop(); }],
        ['Cancelar', () => this.pop()],
      ]));
    };
    draw();
    root.add(sprite);
    void loadDex().then(() => { if (root.active) draw(); });
    const cKey = this.input.keyboard!.addKey('C');
    return {
      root, refresh: draw,
      update: (t) => {
        const c = this.controls;
        if (session.world.settings.nuzlocke && Phaser.Input.Keyboard.JustDown(cKey)) { this.push(this.graveyardScreen()); return; }
        if (teamMode) {
          let n = teamCur;
          if (c.repeat('right', t) && n % 2 === 0) n++;
          else if (c.repeat('left', t) && n % 2 === 1) n--;
          else if (c.repeat('down', t) && n + 2 < 6) n += 2;
          else if (c.repeat('up', t) && n - 2 >= 0) n -= 2;
          else if (c.pressed('ok')) return pick();
          else if (c.pressed('back')) { teamMode = false; cur = PER; draw(); return; }
          if (n !== teamCur) { teamCur = n; draw(); }
          return;
        }
        let n = cur;
        if (c.pressed('back')) return this.pop();
        if (c.pressed('ok')) return pick();
        if (cur === -1) {
          if (c.repeat('left', t)) { boxNo = (boxNo + BOXES - 1) % BOXES; draw(); return; }
          if (c.repeat('right', t)) { boxNo = (boxNo + 1) % BOXES; draw(); return; }
          if (c.repeat('down', t)) n = 2;
        } else if (cur >= PER) {
          if (c.repeat('left', t) || c.repeat('right', t)) n = cur === PER ? PER + 1 : PER;
          else if (c.repeat('up', t)) n = cur === PER ? 25 : 28;
          else if (c.repeat('down', t)) n = -1;
        } else {
          if (c.repeat('right', t)) n = cur % COLS === COLS - 1 ? cur - COLS + 1 : cur + 1;
          else if (c.repeat('left', t)) n = cur % COLS === 0 ? cur + COLS - 1 : cur - 1;
          else if (c.repeat('down', t)) n = cur + COLS >= PER ? (cur % COLS < 3 ? PER : PER + 1) : cur + COLS;
          else if (c.repeat('up', t)) n = cur - COLS < 0 ? -1 : cur - COLS;
        }
        if (n !== cur) { cur = n; draw(); }
      },
    };
  }

  private graveyardScreen(): Screen {
    return this.partyScreen({
      title: 'Cementerio. Aquí descansan los Pokémon caídos en el Nuzlocke.', graveyard: true,
      onPick: (m) => {
        // (Partidas antiguas: la Ceniza Sagrada que ya tuvieras aún funciona; ya no se reparte.)
        if ((session.me.bag.sacredash ?? 0) > 0) session.net.send({ t: 'useItem', item: 'sacredash', uid: m.uid });
        else this.say([`${monName(m)} (${speciesName(m.species)}, Nv. ${m.level}) descansa en paz.`]);
      },
    });
  }

  // ------------------------------------------------------------------ Mapa y viaje rápido
  /**
   * Mapa de la región como en los juegos: la isla sobre el mar, las rutas en naranja y las
   * ciudades en círculos. Los sitios que aún no existen o no has visitado salen como "???".
   * Aceptar sobre un sitio visitado: viaje rápido.
   */
  private mapScreen(): Screen {
    const root = this.add.container(0, 0);
    type Node = { x: number; y: number; name: string; map?: string; town: boolean; fly?: boolean };
    const nodes: Node[] = REGION.nodes;
    const roads = REGION.roads;
    // Terreno en pixel art (se dibuja una vez y se guarda como textura).
    const lines: [number, number][][] = REGION.lines ?? roads.map(([a, b]) => [[nodes[a].x, nodes[a].y], [nodes[b].x, nodes[b].y]]);
    if (!this.textures.exists('region-art')) {
      const mountainMaps = ['map.altos-de-sello', 'map.cueva-relieve', 'map.cantera-relieve', 'map.calle-victoria', 'map.meseta-baraja', 'map.ruta-11'];
      const art = drawRegionArt({
        width: W, height: 330, lines,
        towns: nodes.filter((n) => n.town).map((n) => [n.x, n.y]),
        mountains: nodes.filter((n) => mountainMaps.includes(n.map ?? '')).map((n) => [n.x, n.y]),
        seaLines: REGION.seaLines,
        isles: (REGION.seaLines ?? []).flatMap((l) => l).filter(([x, y]) => nodes.some((n) => n.town && n.x === x && n.y === y)),
      });
      this.textures.addCanvas('region-art', art);
    }
    const bgFill = this.add.graphics();
    bgFill.fillStyle(0x1f4a98, 1); bgFill.fillRect(0, 0, W, H);
    root.add([bgFill, this.add.image(0, 0, 'region-art').setOrigin(0)]);
    const visited = (n: Node) => !!n.map && session.me.visited.includes(n.map);
    const here = areaOf(mePlayer()?.map ?? '');
    // Rutas y ciudades.
    const roadsG = this.add.graphics();
    // Caminos en ángulo recto; en naranja los tramos entre sitios ya visitados.
    lines.forEach((pl, li) => {
      const a = nodes.findIndex((n) => n.town && n.x === pl[0][0] && n.y === pl[0][1]);
      const b = nodes.findIndex((n) => n.town && n.x === pl[pl.length - 1][0] && n.y === pl[pl.length - 1][1]);
      const on = a >= 0 && b >= 0 && visited(nodes[a]) && visited(nodes[b]);
      void li;
      for (const [w, col] of [[8, 0x6a4010], [4, on ? 0xf8b030 : 0xc0a070]] as [number, number][]) {
        roadsG.lineStyle(w, col, 1);
        for (let i = 1; i < pl.length; i++) roadsG.lineBetween(pl[i - 1][0], pl[i - 1][1], pl[i][0], pl[i][1]);
        for (const [x, y] of pl) { roadsG.fillStyle(col, 1); roadsG.fillRect(x - w / 2, y - w / 2, w, w); }
      }
    });
    // Rutas por el mar: una línea de puntos blancos sobre el agua.
    for (const pl of REGION.seaLines ?? []) {
      for (let i = 1; i < pl.length; i++) {
        const [ax, ay] = pl[i - 1], [bx, by] = pl[i];
        const len = Math.hypot(bx - ax, by - ay);
        for (let d = 0; d <= len; d += 7) {
          const x = ax + ((bx - ax) * d) / len, y = ay + ((by - ay) * d) / len;
          roadsG.fillStyle(0x184878, 1); roadsG.fillRect(x - 3, y - 3, 6, 6);
          roadsG.fillStyle(0xf0f8ff, 1); roadsG.fillRect(x - 2, y - 2, 4, 4);
        }
      }
    }
    for (const n of nodes) {
      if (n.town) {
        roadsG.fillStyle(0x6a4010, 1); roadsG.fillCircle(n.x, n.y, 12);
        roadsG.fillStyle(visited(n) ? 0xf8b030 : 0xc0a070, 1); roadsG.fillCircle(n.x, n.y, 10);
        roadsG.fillStyle(visited(n) ? 0x2898c8 : 0x506070, 1); roadsG.fillCircle(n.x, n.y, 6);
      } else {
        roadsG.fillStyle(0x184818, 1); roadsG.fillRect(n.x - 6, n.y - 6, 12, 12);
        roadsG.fillStyle(visited(n) ? 0x40d040 : 0x709070, 1); roadsG.fillRect(n.x - 4, n.y - 4, 8, 8);
      }
    }
    root.add(roadsG);
    // Dónde estás (parpadea).
    const at = nodes.find((n) => n.map === here);
    if (at) {
      const me = this.add.graphics();
      me.fillStyle(0xf83838, 1); me.fillCircle(at.x, at.y - 18, 6); me.fillTriangle(at.x - 5, at.y - 15, at.x + 5, at.y - 15, at.x, at.y - 8);
      root.add(me);
      this.tweens.add({ targets: me, alpha: 0.2, yoyo: true, repeat: -1, duration: 400 });
    }
    // Cursor y barra de abajo.
    let cur = Math.max(0, nodes.indexOf(at ?? nodes[0]));
    const cursor = this.add.graphics();
    const bottom = this.add.container(0, 0);
    root.add([cursor, bottom]);
    const draw = () => {
      const n = nodes[cur];
      cursor.clear();
      cursor.lineStyle(3, 0xffffff, 1); cursor.strokeRect(n.x - 18, n.y - 18, 36, 36);
      cursor.lineStyle(1, 0x000000, 1); cursor.strokeRect(n.x - 20, n.y - 20, 40, 40);
      bottom.removeAll(true);
      bottom.add(frame(this, 4, 330, W - 8, 50, 0xf8f8f8, 0x5a6b8c, 8, 3));
      const name = n.map && !visited(n) ? '???' : n.name;
      bottom.add(label(this, 18, 336, name, 22, C.text));
      const canFly = n.fly && visited(n) && n.map !== here;
      bottom.add(label(this, W - 16, 344, canFly ? 'Aceptar: viajar aquí' : n.map === here ? 'Estás aquí' : '', 16, C.accent).setOrigin(1, 0));
      bottom.add(label(this, W - 16, 8, REGION.name, 18, C.light, { stroke: '#183c78', strokeThickness: 4 }).setOrigin(1, 0));
    };
    draw();
    const move = (dx: number, dy: number) => {
      const c = nodes[cur];
      let best = -1, bestD = Infinity;
      nodes.forEach((n, j) => {
        const vx = n.x - c.x, vy = n.y - c.y;
        const along = vx * dx + vy * dy;
        if (j === cur || along <= 0) return;
        const d = along + Math.abs(vx * dy - vy * dx) * 2;
        if (d < bestD) { bestD = d; best = j; }
      });
      if (best >= 0) { cur = best; draw(); }
    };
    return {
      root,
      update: (t) => {
        const c = this.controls;
        if (c.repeat('up', t)) move(0, -1);
        else if (c.repeat('down', t)) move(0, 1);
        else if (c.repeat('left', t)) move(-1, 0);
        else if (c.repeat('right', t)) move(1, 0);
        else if (c.pressed('back')) this.pop();
        else if (c.pressed('ok')) {
          const n = nodes[cur];
          if (!n.map) return this.say(['Aún no se puede llegar hasta allí.']);
          if (!visited(n)) return this.say(['Aún no has estado allí.']);
          if (n.map === here || !n.fly || !MAPS[n.map]?.flyPoint) return;
          const m = MAPS[n.map];
          this.push(this.confirmScreen(`¿Viajar a ${n.name}?${session.mode === 'coop' ? ' Tu compañero viajará contigo.' : ''}`, () => { session.net.send({ t: 'travel', map: m.id }); this.close(); }));
        }
      },
    };
  }

  // ------------------------------------------------------------------ medallas y Cartas Origen
  private medalsScreen(): Screen {
    const root = this.page('Medallas y Cartas Origen');
    const types = ['Normal', 'Bug', 'Grass', 'Water', 'Fire', 'Flying', 'Electric', 'Rock', 'Fighting', 'Ground', 'Poison', 'Ice', 'Psychic', 'Fairy'];
    const elite = [['Steel', 'trainer.liga.ferrea'], ['Ghost', 'trainer.liga.velo'], ['Dark', 'trainer.liga.umbria'], ['Dragon', 'trainer.liga.draco']] as const;
    root.add(windowBox(this, 4, 44, W - 8, 336));
    const n = session.world.medals;
    const g = this.add.graphics();
    root.add(g);
    types.forEach((t, i) => {
      const x = 46 + (i % 7) * 70, y = 86 + Math.floor(i / 7) * 92;
      const got = i < n;
      g.fillStyle(0x303848, 1); g.fillCircle(x, y, 24);
      g.fillStyle(got ? TYPE_COLORS[t] : 0x8890a0, 1); g.fillCircle(x, y, 20);
      if (got) { g.fillStyle(0xffffff, 0.6); g.fillCircle(x - 7, y - 7, 5); }
      root.add(label(this, x, y + 28, got ? MEDALS[i].replace('Medalla ', '') : '???', 13, got ? C.text : C.dim).setOrigin(0.5, 0));
    });
    root.add(label(this, 24, 264, 'Cartas Origen del Alto Mando', 18, C.text));
    elite.forEach(([t, flag], i) => {
      const x = 46 + i * 70, y = 316;
      const got = !!session.world.flags[flag];
      g.fillStyle(0x303848, 1); g.fillRect(x - 18, y - 24, 36, 48);
      g.fillStyle(got ? TYPE_COLORS[t] : 0x8890a0, 1); g.fillRect(x - 15, y - 21, 30, 42);
      root.add(label(this, x, y + 26, got ? typeName(t) : '???', 13, got ? C.text : C.dim).setOrigin(0.5, 0));
    });
    const cartas = n + elite.filter(([, f]) => session.world.flags[f]).length;
    root.add(label(this, W - 24, 264, `Cartas Origen: ${cartas}/18`, 18, C.accent).setOrigin(1, 0));
    root.add(label(this, W - 24, 290, `Tope de nivel: ${levelCap(n)}`, 18, C.text).setOrigin(1, 0));
    return { root, update: () => { if (this.controls.pressed('back') || this.controls.pressed('ok')) this.pop(); } };
  }

  /**
   * Diario de misiones: las que te han encargado (en curso primero), quién y dónde, y la pista o cómo acabó.
   * Las misiones salen de los mapas (eventos «quest»); las marcas dicen si están empezadas o cumplidas.
   */
  private questsScreen(): Screen {
    type Quest = Extract<MapEvent, { type: 'quest' }>;
    const all: { q: Quest; place: string }[] = [];
    const placeOf = (mapId: string) => REGION.nodes.find((n) => n.map === areaOf(mapId))?.name ?? MAPS[mapId]?.name ?? '';
    for (const m of Object.values(MAPS)) for (const e of m.events ?? []) if (e.type === 'quest') all.push({ q: e, place: placeOf(m.id) });
    const root = this.page('Misiones');
    const flags = () => session.world.flags;
    const mine = () => all.filter(({ q }) => flags()[questStart(q.id)])
      .sort((a, b) => Number(!!flags()[a.q.id]) - Number(!!flags()[b.q.id]));
    const done = () => all.filter(({ q }) => flags()[q.id]).length;
    root.add(label(this, W - 20, 14, `Cumplidas ${done()} de ${all.length}`, 18, C.light).setOrigin(1, 0));
    root.add(windowBox(this, 4, 44, 268, 336));
    root.add(windowBox(this, 276, 44, W - 280, 336));
    const info = this.add.container(0, 0);
    root.add(info);
    const show = (i: number) => {
      info.removeAll(true);
      const it = mine()[i];
      if (!it) {
        info.add(label(this, 292, 60, 'Aún no tienes misiones.\n\nBusca a la gente con un bocadillo «!» encima: en las ciudades, en las casas y en las rutas. Te pedirán ayuda.', 18, C.dim, { wordWrap: { width: W - 312 }, lineSpacing: 3 }));
        return;
      }
      const { q, place } = it;
      const ok = !!flags()[q.id];
      info.add(label(this, 292, 58, q.title, 22, C.text, { wordWrap: { width: W - 312 } }));
      info.add(label(this, 292, 90, `${q.name} · ${place}`, 16, C.dim));
      info.add(label(this, 292, 114, ok ? 'CUMPLIDA' : 'EN CURSO', 16, ok ? C.good : C.accent));
      const r = q.reward;
      const prize = [r.item ? `${(r.qty ?? 1) > 1 ? `${r.qty} × ` : ''}${itemName(r.item)}` : '', r.money ? money(r.money) : '', r.species ? speciesName(r.species) : ''].filter(Boolean).join(', ');
      info.add(label(this, 292, 146, ok ? q.after : q.hint, 17, C.text, { wordWrap: { width: W - 312 }, lineSpacing: 3 }));
      if (prize) info.add(label(this, 292, 340, `Recompensa: ${ok ? prize : '???'}`, 16, C.dim, { wordWrap: { width: W - 312 } }));
    };
    const items = (): ListItem[] => mine().map(({ q }) => ({ label: q.title, right: flags()[q.id] ? '✓' : '', color: flags()[q.id] ? C.dim : undefined }));
    const list = new ListMenu(this, { x: 16, y: 58, w: 244, rows: 10, rowH: 31, size: 18 }, items(), { move: show, back: () => this.pop(), pick: () => {} });
    root.add(list.container);
    show(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); show(list.index); } };
  }

  // ------------------------------------------------------------------ Primer Pokémon (Profesora Valeria)
  /** Mote: se escribe en un campo encima del juego. */
  private async askNickname(m: PokemonView) {
    const v = await askText(this, `Mote para ${speciesName(m.species)} (vacío: sin mote)`, m.nickname ?? '', 12, speciesName(m.species));
    if (v !== null) session.net.send({ t: 'nickname', uid: m.uid, name: v });
  }

  /** Al recibir un Pokémon nuevo (capturado, regalado o el inicial), como en los juegos: ¿ponerle mote? */
  private startNick(uid: string) {
    let busy = false;
    this.push({ root: this.add.container(0, 0), update: () => { if (!busy) this.close(); } }, true);
    const m = [...session.me.team, ...session.me.box].find((x) => x.uid === uid);
    if (!m) return;
    const nuz = session.world.settings.nuzlocke;
    this.push(this.choiceScreen(`¿Quieres ponerle un mote a ${speciesName(m.species)}?${nuz ? ' (En el Nuzlocke, ¡mejor con mote!)' : ''}`, [
      ['Sí', () => { busy = true; void this.askNickname(m).finally(() => { busy = false; }); }],
      ['No', () => undefined],
    ]));
  }

  /**
   * El primer Pokémon. El modo se eligió en la pantalla de inicio: en Nuzlocke el inicial es al azar entre los de
   * todas las generaciones; si no, se elige entre los tres de la mesa.
   */
  private startStarter(at: { x: number; y: number }) {
    this.push({ root: this.add.container(0, 0), update: () => this.close() }, true);
    const send = (choice: string) => { session.net.send({ t: 'starter', x: at.x, y: at.y, choice }); this.close(); };
    // Las reglas ya se eligieron en la pantalla de inicio: en Nuzlocke el inicial es una sorpresa.
    if (session.world.settings.nuzlocke) return send('');
    this.push(this.starterPickScreen((id) => send(id)));
  }

  /** Los tres iniciales sobre la mesa de la Profesora, con su imagen. */
  private starterPickScreen(onPick: (id: string) => void): Screen {
    const root = this.page('¿Qué Pokémon eliges?');
    const list = STARTERS.starters;
    const cards = list.map((s, i) => {
      const x = 24 + i * 162;
      const box = windowBox(this, x, 70, 150, 220);
      root.add(box);
      const sprite = this.add.sprite(x + 75, 220, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
      root.add(sprite);
      void loadDex().then((d) => {
        const num = d?.species[s.species]?.num ?? 0;
        const key = spriteKey(num, false);
        void loadBattleSprite(this, key, num, false).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
      });
      root.add(label(this, x + 75, 236, speciesName(s.species), 22, C.text).setOrigin(0.5, 0));
      root.add(label(this, x + 75, 262, ['Planta', 'Fuego', 'Agua'][i] ?? '', 16, C.dim).setOrigin(0.5, 0));
      return box;
    });
    const cursor = this.add.graphics();
    root.add(cursor);
    root.add(label(this, 24, 310, '←→: elegir · Aceptar: confirmar', 16, C.dim));
    let i = 0;
    const draw = () => { cursor.clear(); cursor.lineStyle(4, 0xf83838, 1); cursor.strokeRect(24 + i * 162 - 2, 68, 154, 224); };
    draw();
    void cards;
    return {
      root,
      update: (t) => {
        const c = this.controls;
        if (c.repeat('left', t)) { i = (i + list.length - 1) % list.length; draw(); }
        else if (c.repeat('right', t)) { i = (i + 1) % list.length; draw(); }
        else if (c.pressed('back')) this.pop();
        else if (c.pressed('ok')) { const s = list[i]; this.push(this.confirmScreen(`¿Te quedas con ${speciesName(s.species)}?`, () => onPick(s.id))); }
      },
    };
  }

  // ------------------------------------------------------------------ Don Prodigio
  private startTrade(at: { x: number; y: number }) {
    // Pantalla vacía de fondo: cuando se vuelve a ella (cambio hecho o cancelado), se cierra el menú.
    this.push({ root: this.add.container(0, 0), update: () => this.close() }, true);
    this.push(this.partyScreen({
      title: '¿Qué Pokémon le das a Don Prodigio?',
      onPick: (m) => this.push(this.tradeSpeciesScreen(at, m)),
    }));
  }

  /** Lista de todas las especies (menos legendarios y singulares). Una letra salta a los que empiezan por ella. */
  private tradeSpeciesScreen(at: { x: number; y: number }, give: PokemonView): Screen {
    const root = this.page(`Cambiar a ${monName(give)} (Nv. ${give.level}) por...`);
    root.add(windowBox(this, 4, 44, 236, 336));
    root.add(windowBox(this, 244, 44, W - 248, 336));
    const info = this.add.container(0, 0);
    root.add(info);
    root.add(label(this, 260, 340, 'Una letra: saltar a esa inicial · ←→: de 10 en 10', 14, C.dim));
    let order: string[] = [];
    const show = (i: number) => {
      info.removeAll(true);
      const id = order[i];
      const d = id ? dex()?.species[id] : undefined;
      if (!d) return;
      const sprite = this.add.sprite(330, 190, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
      info.add(sprite);
      const key = spriteKey(d.num, false);
      void loadBattleSprite(this, key, d.num, false).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
      info.add(label(this, 260, 210, `${speciesName(id)}  ·  Nv. ${give.level}`, 22));
      info.add(label(this, 260, 240, d.types.map(typeName).join(' / '), 18, C.dim));
      const st = d.stats;
      info.add(label(this, 260, 268, `PS ${st.hp} · Atq ${st.atk} · Def ${st.def}\nAtE ${st.spa} · DfE ${st.spd} · Vel ${st.spe}`, 16, C.text));
    };
    const list = new ListMenu(this, { x: 16, y: 58, w: 212, rows: 10, rowH: 31, size: 20 }, [], {
      move: show, back: () => this.pop(),
      pick: (i) => {
        const id = order[i];
        if (!id) return;
        this.push(this.confirmScreen(`¿Dar a ${monName(give)} y recibir a ${speciesName(id)} al nivel ${give.level}? Solo puedes hacer un cambio con este Don Prodigio.`, () => {
          session.net.send({ t: 'trade', x: at.x, y: at.y, uid: give.uid, species: id });
          this.close();
        }));
      },
    });
    root.add(list.container);
    const onKey = (ev: KeyboardEvent) => {
      if (this.top()?.root !== root || !/^[a-zñ]$/i.test(ev.key)) return;
      // Las teclas de aceptar, cancelar y avance rápido no saltan (Z, X y Q por defecto).
      if (Object.values(options.keys).includes(ev.key.toUpperCase())) return;
      const k = ev.key.toLowerCase();
      const j = order.findIndex((id) => speciesName(id).toLowerCase().startsWith(k));
      if (j >= 0) { list.index = j; list.render(); show(j); }
    };
    this.input.keyboard?.on('keydown', onKey);
    void loadDex().then((d) => {
      order = dexOrder(d).filter((id) => canTradeFor(id));
      list.setItems(order.map((id) => ({ label: `${String(d.species[id].num).padStart(4, '0')} ${speciesName(id)}` })), false);
      show(0);
    });
    return {
      root,
      update: (t) => {
        const c = this.controls;
        if (c.repeat('right', t) && order.length) { list.index = Math.min(order.length - 1, list.index + 10); list.render(); show(list.index); return; }
        if (c.repeat('left', t) && order.length) { list.index = Math.max(0, list.index - 10); list.render(); show(list.index); return; }
        list.update(c, t);
      },
      destroy: () => { this.input.keyboard?.off('keydown', onKey); },
    };
  }

  // ------------------------------------------------------------------ Pokédex
  private pokedexScreen(): Screen {
    const root = this.page('Pokédex');
    root.add(label(this, W - 20, 14, `Vistos ${session.me.seen.length} · Capturados ${session.me.caught.length}`, 18, C.light).setOrigin(1, 0));
    root.add(windowBox(this, 4, 44, 236, 336));
    root.add(windowBox(this, 244, 44, W - 248, 336));
    const info = this.add.container(0, 0);
    root.add(info);
    let order: string[] = [];
    const items = (): ListItem[] => order.map((id) => {
      const seen = session.me.seen.includes(id), caught = session.me.caught.includes(id);
      const num = dex()!.species[id].num;
      return { label: `${String(num).padStart(3, '0')} ${seen ? speciesName(id) : '-----'}`, right: caught ? '●' : seen ? '○' : '', color: seen ? undefined : C.dim };
    });
    const show = (i: number) => {
      info.removeAll(true);
      const id = order[i];
      const d = id ? dex()?.species[id] : undefined;
      if (!d) return;
      if (!session.me.seen.includes(id)) { info.add(label(this, 260, 60, 'Aún no has visto\neste Pokémon.', 20, C.dim)); return; }
      const sprite = this.add.sprite(320, 170, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
      info.add(sprite);
      const key = spriteKey(d.num, false);
      void loadBattleSprite(this, key, d.num, false).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
      info.add(label(this, 392, 60, speciesName(id), 22));
      info.add(label(this, 392, 88, d.types.map(typeName).join(' / '), 16, C.dim));
      info.add(label(this, 392, 110, `${d.height} m\n${d.weight} kg`, 16, C.dim));
      const where = whereFound(id);
      const evo = d.evos.map((e) => `→ ${speciesName(e.id)} (${e.level ? `Nv. ${e.level}` : e.item ? itemName(e.item) : e.type === 'levelFriendship' ? 'amistad' : 'Cordón Unión'})`).join('\n');
      info.add(label(this, 260, 180, [
        d.flavor,
        evo ? `${d.prevo ? `← ${speciesName(d.prevo)}\n` : ''}${evo}` : d.prevo ? `← ${speciesName(d.prevo)}` : '',
        `Dónde: ${where.length ? where.join(', ') : 'aún no aparece en la región'}`,
      ].filter(Boolean).join('\n'), 14, C.text, { wordWrap: { width: W - 284 }, lineSpacing: 2 }));
    };
    const list = new ListMenu(this, { x: 16, y: 58, w: 212, rows: 10, rowH: 31, size: 20 }, [], {
      move: show, back: () => this.pop(),
      pick: (i) => { if (session.me.seen.includes(order[i])) this.push(this.learnsetScreen(order[i])); },
    });
    root.add(list.container);
    void loadDex().then((d) => {
      order = dexOrder(d);
      list.setItems(items(), false);
      const first = order.findIndex((id) => session.me.seen.includes(id));
      list.index = Math.max(0, first);
      list.render();
      show(list.index);
    });
    return { root, update: (t) => list.update(this.controls, t) };
  }

  private learnsetScreen(id: string): Screen {
    const root = this.page(`${speciesName(id)} · movimientos por nivel`);
    root.add(windowBox(this, 4, 44, W - 8, 336));
    const d = dex()!.species[id];
    const list = new ListMenu(this, { x: 16, y: 58, w: W - 36, rows: 10, rowH: 31, size: 20 }, d.level.map(([lvl, mv]) => {
      const info = dex()!.moves[mv];
      return { label: `Nv.${String(lvl).padStart(2, '0')}  ${moveName(mv)}`, right: info ? `${typeName(info.type)} · ${info.power || '—'}` : '' };
    }), { pick: () => {}, back: () => this.pop() });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Opciones
  private optionsScreen(): Screen {
    const root = this.page('Opciones');
    root.add(windowBox(this, 4, 44, W - 8, 290));
    root.add(windowBox(this, 4, 338, W - 8, 42));
    root.add(label(this, 20, 348, '◀ ▶ o Aceptar para cambiar · Mando: A, B, Start, R', 16, C.dim));
    const TEXT = ['Lenta', 'Normal', 'Rápida', 'Instant.'];
    const s = session.world.settings;
    let waitingKey: keyof typeof options.keys | null = null;
    const rows = (): ListItem[] => [
      { label: 'Velocidad del texto', right: TEXT[options.textSpeed] },
      { label: 'Avance rápido', right: `×${options.gameSpeed}` },
      { label: 'Velocidad de combate', right: BATTLE_SPEED_NAMES[options.battleSpeed] },
      { label: 'Texto de combate', right: options.battleText === 'press' ? 'Al pulsar' : 'Solo' },
      { label: 'Animaciones de ataques', right: options.battleAnims ? 'Sí' : 'No' },
      { label: 'Sprites animados', right: options.animatedSprites ? 'Sí' : 'No' },
      { label: 'Día y noche', right: options.dayNight ? 'Sí' : 'No' },
      { label: 'Cámara', right: ZOOM_NAMES[options.zoom] },
      { label: 'Eficacia en combate', right: options.hints ? 'Sí' : 'No' },
      { label: 'Repartir Experiencia', right: session.me.expShare ? 'Sí' : 'No' },
      { label: 'Tecla Aceptar', right: waitingKey === 'ok' ? 'Pulsa...' : options.keys.ok },
      { label: 'Tecla Cancelar / correr', right: waitingKey === 'back' ? 'Pulsa...' : options.keys.back },
      { label: 'Tecla Menú', right: waitingKey === 'menu' ? 'Pulsa...' : options.keys.menu },
      { label: 'Tecla Avance rápido', right: waitingKey === 'fast' ? 'Pulsa...' : options.keys.fast },
      { label: 'Partida', right: `${s.nuzlocke ? `Nuzlocke ${nuzlockeLevel(s).name.toLowerCase()}` : 'Normal'} · rivales ${s.difficulty === 'dificil' ? 'difícil' : s.difficulty}`, disabled: true },
    ];
    const change = (i: number, dir: number) => {
      if (i === 0) options.textSpeed = ((options.textSpeed + dir + 4) % 4) as 0 | 1 | 2 | 3;
      if (i === 1) options.gameSpeed = (((options.gameSpeed - 1 + dir + 3) % 3) + 1) as 1 | 2 | 3;
      if (i === 2) options.battleSpeed = ((options.battleSpeed + dir + 3) % 3) as 0 | 1 | 2;
      if (i === 3) options.battleText = options.battleText === 'press' ? 'auto' : 'press';
      if (i === 4) options.battleAnims = !options.battleAnims;
      if (i === 5) options.animatedSprites = !options.animatedSprites;
      if (i === 6) options.dayNight = !options.dayNight;
      if (i === 7) { options.zoom = ((options.zoom + dir + 4) % 4) as 0 | 1 | 2 | 3; }
      if (i === 8) options.hints = !options.hints;
      if (i === 9) session.net.send({ t: 'setting', expShare: !session.me.expShare });
      if (i >= 10 && i <= 13) waitingKey = (['ok', 'back', 'menu', 'fast'] as const)[i - 10];
      saveOptions();
      list.setItems(rows());
    };
    const list = new ListMenu(this, { x: 16, y: 56, w: W - 36, rows: 10, rowH: 27, size: 20 }, rows(), { pick: (i) => change(i, 1), back: () => this.pop() });
    root.add(list.container);
    const onKey = (ev: KeyboardEvent) => {
      if (!waitingKey) return;
      const name = ev.key.length === 1 ? ev.key.toUpperCase() : ev.key === 'Enter' ? 'ENTER' : ev.key === 'Shift' ? 'SHIFT' : ev.key === 'Tab' ? 'TAB' : null;
      if (name && !['W', 'A', 'S', 'D', 'M'].includes(name)) { options.keys[waitingKey] = name; saveOptions(); }
      waitingKey = null;
      this.time.delayedCall(50, () => list.setItems(rows()));
    };
    this.input.keyboard!.on('keydown', onKey);
    return {
      root,
      refresh: () => list.setItems(rows()),
      destroy: () => this.input.keyboard!.off('keydown', onKey),
      update: (t) => {
        if (waitingKey) return;
        if (this.controls.repeat('right', t)) change(list.index, 1);
        else if (this.controls.repeat('left', t)) change(list.index, -1);
        else list.update(this.controls, t);
      },
    };
  }
}

export { MEDALS };
