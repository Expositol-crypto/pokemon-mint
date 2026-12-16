// Menú de pausa estilo Añil: Pokédex, Pokémon, Mochila, Pokévial, Mapa, Caja, Radar, Opciones y Guardar.
// También abre la Tienda y la Caja desde el mapa. Cada pantalla es una "Screen" apilada.
import Phaser from 'phaser';
import {
  ENCOUNTERS, ITEMS, MAPS, MEDALS, SHOP, abilityName, itemName, moveName, natureName, speciesName, typeName, whereFound,
  type ItemDef,
} from '../../shared/content';
import type { PokemonView, ServerMsg } from '../../shared/protocol';
import { loadBattleSprite, showBattleSprite, spriteKey } from '../battleSprites';
import { TYPE_COLORS, dex, dexOrder, loadDex } from '../dex';
import { options, saveOptions } from '../options';
import { mePlayer, session } from '../session';
import { Controls } from '../ui/controls';
import { C, Dialog, H, ListMenu, W, bar, label, monIcon, panel, type ListItem } from '../ui/kit';

interface Screen { root: Phaser.GameObjects.Container; update(time: number): void; refresh?(): void; destroy?(): void }

const POCKETS: { id: ItemDef['pocket']; name: string }[] = [
  { id: 'medicine', name: 'Medicinas' }, { id: 'balls', name: 'Poké Balls' }, { id: 'items', name: 'Objetos' }, { id: 'key', name: 'Especiales' },
];
const STATUS_ES: Record<string, string> = { psn: 'ENV', tox: 'ENV', par: 'PAR', slp: 'DOR', brn: 'QUE', frz: 'CON' };
const STAT_ES: [keyof PokemonView['stats'], string][] = [['hp', 'PS'], ['atk', 'Ataque'], ['def', 'Defensa'], ['spa', 'At. Esp.'], ['spd', 'Def. Esp.'], ['spe', 'Velocidad']];
const GENDER = { M: '♂', F: '♀', N: '' };

export function describeItem(id: string): string {
  const d = ITEMS[id];
  if (!d) return '';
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
  }
}

export class MenuScene extends Phaser.Scene {
  private controls!: Controls;
  private stack: Screen[] = [];
  private dialog!: Dialog;
  private off?: () => void;
  private header!: Phaser.GameObjects.Container;

  constructor() { super('menu'); }

  create(data: { screen?: 'shop' | 'pc' }) {
    this.stack = [];
    this.controls = new Controls(this);
    this.dialog = new Dialog(this, 300000);
    this.add.rectangle(0, 0, W, H, 0x000000, 0.45).setOrigin(0);
    this.header = this.add.container(0, 0).setDepth(1000);
    void loadDex();
    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => { this.off?.(); this.dialog.close(); });
    if (data?.screen === 'shop') this.push(this.shopScreen(), true);
    else if (data?.screen === 'pc') this.push(this.boxScreen(), true);
    else this.push(this.rootScreen());
  }

  private onMsg(m: ServerMsg) {
    if (m.t === 'me' || m.t === 'world') { this.drawHeader(); this.top()?.refresh?.(); }
    if (m.t === 'dialog') this.dialog.show(m.lines);
    if (m.t === 'saved') this.dialog.show([m.reason === 'manual' ? 'Partida guardada en la nube.' : 'Autoguardado.']);
    if (m.t === 'battleStart') this.scene.stop(); // el mundo abre el combate
  }

  private top() { return this.stack[this.stack.length - 1]; }
  private closeOnPop = false;

  private push(s: Screen, closeWhenEmpty = false) {
    if (closeWhenEmpty) this.closeOnPop = true;
    this.top()?.root.setVisible(false);
    this.stack.push(s);
    this.drawHeader();
  }
  private pop() {
    const s = this.stack.pop();
    s?.destroy?.();
    s?.root.destroy();
    if (!this.stack.length || (this.closeOnPop && this.stack.length === 0)) return this.close();
    this.top()!.root.setVisible(true);
    this.top()!.refresh?.();
    this.drawHeader();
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

  // ------------------------------------------------------------------ cabecera
  private drawHeader() {
    this.header.removeAll(true);
    const me = session.me, w = session.world;
    const p = mePlayer();
    this.header.add(panel(this, 6, 6, 300, 34, C.bg));
    this.header.add(label(this, 14, 10, `${p?.name ?? ''}  ·  ${me.money} ₽  ·  Medallas ${w.medals}/8`, 10, C.text));
    const tags = [w.settings.nuzlocke ? 'Nuzlocke' : '', w.settings.randomEncounters ? 'Aleatorio' : '', w.settings.soulLink ? 'Soul Link' : '',
      w.settings.difficulty !== 'normal' ? `Dificultad ${w.settings.difficulty === 'dificil' ? 'difícil' : 'experta'}` : ''].filter(Boolean).join(' · ');
    this.header.add(label(this, 14, 24, `Tope de nivel ${w.levelCap}  ·  Pokédex ${me.caught.length}/${me.seen.length}${tags ? '  ·  ' + tags : ''}`, 8, C.accent));
  }

  // ------------------------------------------------------------------ menú principal
  private rootScreen(): Screen {
    const root = this.add.container(0, 0);
    const nuz = session.world.settings.nuzlocke;
    const entries: { label: string; sub?: string; go: () => void }[] = [
      { label: 'Pokédex', go: () => this.push(this.pokedexScreen()) },
      { label: 'Pokémon', go: () => this.push(this.partyScreen()) },
      { label: 'Mochila', go: () => this.push(this.bagScreen()) },
      { label: 'Pokévial', go: () => this.vial() },
      { label: 'Mapa', go: () => this.push(this.mapScreen()) },
      { label: 'Caja', go: () => this.push(this.boxScreen()) },
      ...(nuz ? [] : [{ label: 'Radar', go: () => this.push(this.radarScreen()) }]),
      { label: 'Opciones', go: () => this.push(this.optionsScreen()) },
      { label: 'Guardar', go: () => session.net.send({ t: 'save' }) },
      { label: 'Volver al juego', go: () => this.close() },
    ];
    root.add(panel(this, W - 150, 46, 144, entries.length * 20 + 12, C.bg));
    const items = (): ListItem[] => entries.map((e) => ({
      label: e.label,
      right: e.label === 'Pokévial' ? `${session.me.vial.uses}/${session.me.vial.max}` : e.label === 'Pokémon' ? `${session.me.team.length}/6` : undefined,
    }));
    const list = new ListMenu(this, { x: W - 146, y: 52, w: 136, rows: entries.length, rowH: 20 }, items(), {
      pick: (i) => entries[i].go(), back: () => this.close(),
    });
    root.add(list.container);
    // Resumen del equipo a la izquierda.
    const team = this.add.container(0, 0);
    root.add(team);
    const drawTeam = () => {
      team.removeAll(true);
      session.me.team.forEach((m, i) => {
        const y = 50 + i * 44;
        team.add(panel(this, 8, y, 200, 40, C.panel));
        monIcon(this, 28, y + 18, m.num, team);
        team.add(label(this, 48, y + 4, `${speciesName(m.species)} ${GENDER[m.gender]}${m.shiny ? ' ★' : ''}`, 10));
        team.add(label(this, 200, y + 4, `Nv.${m.level}`, 9, m.capped ? C.warn : C.text).setOrigin(1, 0));
        team.add(bar(this, 48, y + 20, 110, m.hp / m.maxhp));
        team.add(label(this, 200, y + 17, `${m.hp}/${m.maxhp}`, 8, C.dim).setOrigin(1, 0));
        team.add(bar(this, 48, y + 30, 150, m.expNext ? (m.exp - m.expLevel) / (m.expNext - m.expLevel) : 1, 'exp'));
      });
    };
    drawTeam();
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); drawTeam(); } };
  }

  private vial() {
    const v = session.me.vial;
    if (v.uses <= 0) return this.say(['El Pokévial está vacío. Se rellena en cualquier Centro Pokémon.']);
    this.push(this.confirmScreen(`¿Usar el Pokévial? Cura por completo a tu equipo. Quedan ${v.uses} de ${v.max} usos.`, () => session.net.send({ t: 'vial' })));
  }

  private confirmScreen(question: string, yes: () => void): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 90, 110, 300, 96, C.bg));
    root.add(label(this, 102, 120, question, 10, C.text, { wordWrap: { width: 276 } }));
    const list = new ListMenu(this, { x: 160, y: 164, w: 160, rows: 2 }, [{ label: 'Sí' }, { label: 'No' }], {
      pick: (i) => { this.pop(); if (i === 0) yes(); }, back: () => this.pop(),
    });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Pokémon
  private partyScreen(pickFor?: { title: string; onPick: (m: PokemonView) => void; graveyard?: boolean }): Screen {
    const root = this.add.container(0, 0);
    const source = () => (pickFor?.graveyard ? session.me.graveyard : session.me.team);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, pickFor?.title ?? 'Pokémon · Aceptar: opciones · Cancelar: volver', 9, C.accent));
    const detail = this.add.container(0, 0);
    root.add(detail);
    let swapFrom = -1;
    const items = (): ListItem[] => source().map((m, i) => ({
      label: `${swapFrom === i ? '⇅ ' : ''}${speciesName(m.species)} ${GENDER[m.gender]}${m.shiny ? '★' : ''}`,
      sub: `${m.dead ? 'Caído' : m.hp <= 0 ? 'Debilitado' : STATUS_ES[m.status] ?? ''} PS ${m.hp}/${m.maxhp}`,
      right: `Nv.${m.level}${m.capped ? '!' : ''}`,
      color: m.hp <= 0 || m.dead ? C.bad : undefined,
    }));
    const showDetail = (i: number) => {
      detail.removeAll(true);
      const m = source()[i];
      if (!m) { detail.add(label(this, 250, 80, pickFor?.graveyard ? 'No hay Pokémon caídos.' : 'No tienes Pokémon.', 10, C.dim)); return; }
      this.monCard(detail, m, 236, 66);
    };
    const list = new ListMenu(this, { x: 14, y: 68, w: 210, rows: 6, rowH: 40 }, items(), {
      move: showDetail,
      back: () => { if (swapFrom >= 0) { swapFrom = -1; list.setItems(items()); } else this.pop(); },
      pick: (i) => {
        const m = source()[i];
        if (!m) return;
        if (pickFor) { this.pop(); pickFor.onPick(m); return; }
        if (swapFrom >= 0) {
          session.net.send({ t: 'order', from: swapFrom, to: i });
          swapFrom = -1;
          return;
        }
        this.push(this.choiceScreen(`${speciesName(m.species)}`, [
          ['Datos', () => this.push(this.summaryScreen(i))],
          ['Recordar movimientos', () => this.push(this.relearnScreen(m.uid))],
          ['Mover', () => { swapFrom = i; list.setItems(items()); }],
          ['Pasar a la Caja', () => session.net.send({ t: 'box', uid: m.uid })],
        ]));
      },
    });
    root.add(list.container);
    showDetail(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); showDetail(list.index); } };
  }

  /** Tarjeta con lo principal de un Pokémon (usada en varias pantallas). */
  private monCard(c: Phaser.GameObjects.Container, m: PokemonView, x: number, y: number) {
    const d = dex()?.species[m.species];
    const sprite = this.add.sprite(x + 50, y + 84, '__DEFAULT').setOrigin(0.5, 1).setVisible(false).setScale(1.3);
    c.add(sprite);
    const key = spriteKey(m.num, false, m.shiny);
    void loadBattleSprite(this, key, m.num, false, m.shiny).then((ok) => { if (ok) showBattleSprite(sprite, key, options.animatedSprites); });
    c.add(label(this, x + 108, y, `${speciesName(m.species)} ${GENDER[m.gender]}${m.shiny ? ' ★ variocolor' : ''}`, 11));
    c.add(label(this, x + 108, y + 15, `Nv. ${m.level}${m.capped ? '  ·  Tope alcanzado' : ''}`, 9, m.capped ? C.warn : C.text));
    let tx = x + 108;
    for (const t of d?.types ?? []) {
      const w = 48;
      c.add(this.add.rectangle(tx, y + 30, w, 12, TYPE_COLORS[t] ?? 0x888888).setOrigin(0));
      c.add(label(this, tx + w / 2, y + 30, typeName(t), 8, '#fff').setOrigin(0.5, 0));
      tx += w + 4;
    }
    c.add(label(this, x + 108, y + 46, `${natureName(m.nature)} · ${abilityName(m.ability)}`, 9, C.dim));
    c.add(label(this, x + 108, y + 60, `PS ${m.hp}/${m.maxhp}`, 9));
    c.add(bar(this, x + 160, y + 62, 64, m.hp / m.maxhp));
    const toNext = m.expNext ? m.expNext - m.exp : 0;
    c.add(label(this, x + 108, y + 74, m.capped ? 'Experiencia en pausa (tope de nivel)' : m.expNext ? `Exp. para subir: ${toNext}` : 'Nivel máximo', 8, m.capped ? C.warn : C.dim));
    c.add(bar(this, x + 108, y + 86, 116, m.expNext ? (m.exp - m.expLevel) / (m.expNext - m.expLevel) : 1, 'exp'));
    m.moves.forEach((mv, i) => {
      const info = dex()?.moves[mv.id];
      const my = y + 100 + i * 26;
      c.add(this.add.rectangle(x, my, 228, 24, info ? TYPE_COLORS[info.type] ?? 0x445566 : 0x445566, 0.35).setOrigin(0));
      c.add(label(this, x + 6, my + 2, moveName(mv.id), 10));
      c.add(label(this, x + 222, my + 2, `PP ${mv.pp}/${mv.maxpp}`, 9).setOrigin(1, 0));
      if (info) c.add(label(this, x + 6, my + 13, `${typeName(info.type)} · ${info.cat === 'Status' ? 'Estado' : info.cat === 'Physical' ? 'Físico' : 'Especial'}${info.power ? ` · Pot. ${info.power}` : ''}${info.acc ? ` · Prec. ${info.acc}` : ''}`, 8, C.dim));
    });
  }

  private choiceScreen(title: string, choices: [string, () => void][]): Screen {
    const root = this.add.container(0, 0);
    const h = choices.length * 20 + 34;
    root.add(panel(this, W - 200, H - h - 8, 192, h, C.bg));
    root.add(label(this, W - 190, H - h - 2, title, 10, C.accent));
    const list = new ListMenu(this, { x: W - 196, y: H - h + 16, w: 184, rows: choices.length + 1, rowH: 20 },
      [...choices.map(([l]) => ({ label: l })), { label: 'Cancelar' }], {
        pick: (i) => { this.pop(); choices[i]?.[1](); }, back: () => this.pop(),
      });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  private summaryScreen(start: number): Screen {
    const root = this.add.container(0, 0);
    let i = start;
    const body = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(body);
    const draw = () => {
      body.removeAll(true);
      const m = session.me.team[i];
      if (!m) return;
      this.monCard(body, m, 14, 54);
      const x = 260;
      body.add(label(this, x, 54, 'Características      Valor  IV  EV', 9, C.accent));
      STAT_ES.forEach(([k, n], j) => {
        body.add(label(this, x, 68 + j * 14, n, 9));
        body.add(label(this, x + 130, 68 + j * 14, String(m.stats[k]), 9).setOrigin(1, 0));
        body.add(label(this, x + 156, 68 + j * 14, String(m.ivs[k]), 9, m.ivs[k] === 31 ? C.good : C.dim).setOrigin(1, 0));
        body.add(label(this, x + 186, 68 + j * 14, String(m.evs[k]), 9, C.dim).setOrigin(1, 0));
      });
      const d = dex()?.species[m.species];
      const where = m.zone ? MAPS[m.zone]?.name ?? m.zone : 'Pueblo Barajas (inicial)';
      body.add(label(this, x, 160, `Capturado en: ${where}`, 9, C.dim, { wordWrap: { width: 200 } }));
      if (m.linked) body.add(label(this, x, 174, 'Soul Link activo', 9, C.warn));
      if (d) body.add(label(this, x, 190, d.flavor, 8, C.dim, { wordWrap: { width: 200 } }));
      body.add(label(this, W - 14, H - 16, '◀ ▶ cambiar de Pokémon', 8, C.dim).setOrigin(1, 1));
    };
    draw();
    return {
      root, refresh: draw,
      update: (t) => {
        const n = session.me.team.length;
        if (this.controls.repeat('right', t) || this.controls.repeat('down', t)) { i = (i + 1) % n; draw(); }
        else if (this.controls.repeat('left', t) || this.controls.repeat('up', t)) { i = (i - 1 + n) % n; draw(); }
        else if (this.controls.pressed('back') || this.controls.pressed('ok')) this.pop();
      },
    };
  }

  /** Recordador de movimientos (gratis, como en el Añil): todos los que aprende por nivel hasta su nivel. */
  private relearnScreen(uid: string): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    const mon = () => [...session.me.team, ...session.me.box].find((m) => m.uid === uid);
    root.add(label(this, 16, 52, `Recordar movimientos · ${speciesName(mon()?.species ?? '')}`, 10, C.accent));
    const info = label(this, 260, 72, '', 9, C.text, { wordWrap: { width: 200 } });
    root.add(info);
    const items = (): ListItem[] => (mon()?.learnable ?? []).map((id) => {
      const d = dex()?.moves[id];
      return { label: moveName(id), right: d ? typeName(d.type) : '', sub: d ? `${d.power ? `Pot. ${d.power} · ` : ''}PP ${d.pp}` : '' };
    });
    const describe = (i: number) => {
      const id = mon()?.learnable[i];
      const d = id ? dex()?.moves[id] : undefined;
      info.setText(id ? `${moveName(id)}\n${d ? `${typeName(d.type)} · ${d.cat === 'Status' ? 'Estado' : d.cat === 'Physical' ? 'Físico' : 'Especial'}\nPotencia ${d.power || '—'} · Precisión ${d.acc || '—'} · PP ${d.pp}\n\n${d.desc}` : ''}` : 'No hay movimientos que recordar ahora.');
    };
    const list = new ListMenu(this, { x: 14, y: 70, w: 236, rows: 7, rowH: 30 }, items(), {
      move: describe, back: () => this.pop(),
      pick: (i) => {
        const m = mon();
        const id = m?.learnable[i];
        if (!m || !id) return;
        if (m.moves.length < 4) { session.net.send({ t: 'learn', uid, move: id, replace: -1 }); return; }
        this.push(this.choiceScreen(`¿Qué olvida para aprender ${moveName(id)}?`,
          m.moves.map((mv, j) => [moveName(mv.id), () => session.net.send({ t: 'learn', uid, move: id, replace: j })] as [string, () => void])));
      },
    });
    root.add(list.container);
    describe(0);
    void loadDex().then(() => { list.setItems(items()); describe(list.index); });
    return { root, update: (t) => list.update(this.controls, t), refresh: () => { list.setItems(items()); describe(list.index); } };
  }

  // ------------------------------------------------------------------ Mochila
  private bagScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    let pocket = 0;
    const tabs = this.add.container(0, 0);
    root.add(tabs);
    const desc = label(this, 250, 80, '', 10, C.text, { wordWrap: { width: 210 } });
    root.add(desc);
    const ids = () => Object.keys(session.me.bag).filter((id) => ITEMS[id]?.pocket === POCKETS[pocket].id && session.me.bag[id] > 0);
    const items = (): ListItem[] => ids().map((id) => ({ label: itemName(id), right: `×${session.me.bag[id]}` }));
    const drawTabs = () => {
      tabs.removeAll(true);
      POCKETS.forEach((p, i) => tabs.add(label(this, 16 + i * 80, 52, p.name, 10, i === pocket ? C.accent : C.dim)));
      tabs.add(label(this, W - 14, 52, '◀ ▶ bolsillo', 8, C.dim).setOrigin(1, 0));
    };
    const describe = (i: number) => { const id = ids()[i]; desc.setText(id ? `${itemName(id)}\n\n${describeItem(id)}` : 'Este bolsillo está vacío.'); };
    const list = new ListMenu(this, { x: 14, y: 72, w: 226, rows: 12, rowH: 18 }, items(), {
      move: describe, back: () => this.pop(),
      pick: (i) => { const id = ids()[i]; if (id) this.useFromBag(id); },
    });
    root.add(list.container);
    drawTabs(); describe(0);
    return {
      root,
      refresh: () => { list.setItems(items()); describe(list.index); },
      update: (t) => {
        if (this.controls.repeat('right', t)) { pocket = (pocket + 1) % POCKETS.length; drawTabs(); list.setItems(items(), false); describe(0); return; }
        if (this.controls.repeat('left', t)) { pocket = (pocket + POCKETS.length - 1) % POCKETS.length; drawTabs(); list.setItems(items(), false); describe(0); return; }
        list.update(this.controls, t);
      },
    };
  }

  private useFromBag(id: string) {
    const def = ITEMS[id];
    if (def.kind === 'ball') return this.say(['Las Poké Balls se usan en combate contra Pokémon salvajes.']);
    if (def.kind === 'sacredash') {
      if (!session.me.graveyard.length) return this.say(['No hay ningún Pokémon caído.']);
      return this.push(this.partyScreen({ title: '¿A quién devolver la vida?', graveyard: true, onPick: (m) => session.net.send({ t: 'useItem', item: id, uid: m.uid }) }));
    }
    this.push(this.partyScreen({
      title: `Usar ${itemName(id)} · ¿en qué Pokémon?`,
      onPick: (m) => {
        if (def.kind === 'pp' && !def.all) {
          this.push(this.choiceScreen('¿Qué movimiento?', m.moves.map((mv, j) => [`${moveName(mv.id)} ${mv.pp}/${mv.maxpp}`, () => session.net.send({ t: 'useItem', item: id, uid: m.uid, move: j })] as [string, () => void])));
        } else if (def.kind === 'iv' && !def.all) {
          this.push(this.choiceScreen('¿Qué característica?', STAT_ES.map(([, n], j) => [n, () => session.net.send({ t: 'useItem', item: id, uid: m.uid, move: j })] as [string, () => void])));
        } else session.net.send({ t: 'useItem', item: id, uid: m.uid });
      },
    }));
  }

  // ------------------------------------------------------------------ Tienda
  private shopScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, 'Tienda Pokémon', 10, C.accent));
    const desc = label(this, 260, 74, '', 10, C.text, { wordWrap: { width: 200 } });
    root.add(desc);
    const describe = (i: number) => {
      const id = SHOP[i];
      desc.setText(id ? `${itemName(id)}\n${ITEMS[id].price} ₽\n\n${describeItem(id)}\n\nTienes: ${session.me.bag[id] ?? 0}` : '');
    };
    const list = new ListMenu(this, { x: 14, y: 70, w: 236, rows: 12, rowH: 18 }, SHOP.map((id) => ({ label: itemName(id), right: `${ITEMS[id].price} ₽` })), {
      move: describe, back: () => this.pop(),
      pick: (i) => this.push(this.quantityScreen(SHOP[i])),
    });
    root.add(list.container);
    describe(0);
    return { root, update: (t) => list.update(this.controls, t), refresh: () => describe(list.index) };
  }

  private quantityScreen(id: string): Screen {
    const root = this.add.container(0, 0);
    let n = 1;
    const price = ITEMS[id].price;
    root.add(panel(this, 120, 120, 240, 80, C.bg));
    const t = label(this, 132, 130, '', 10, C.text);
    root.add(t);
    const draw = () => t.setText(`${itemName(id)}\nCantidad: ◀ ${n} ▶   Total: ${n * price} ₽\nTienes ${session.me.money} ₽\nAceptar: comprar · Cancelar: volver`);
    draw();
    const max = Math.max(1, Math.min(99, Math.floor(session.me.money / price)));
    return {
      root,
      update: (time) => {
        if (this.controls.repeat('right', time)) n = Math.min(max, n + 1);
        else if (this.controls.repeat('left', time)) n = Math.max(1, n - 1);
        else if (this.controls.repeat('up', time)) n = Math.min(max, n + 10);
        else if (this.controls.repeat('down', time)) n = Math.max(1, n - 10);
        else if (this.controls.pressed('ok')) { session.net.send({ t: 'buy', item: id, qty: n }); this.pop(); return; }
        else if (this.controls.pressed('back')) { this.pop(); return; }
        draw();
      },
    };
  }

  // ------------------------------------------------------------------ Caja
  private boxScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, 'Equipo', 10, C.accent));
    root.add(label(this, 246, 52, 'Caja', 10, C.accent));
    root.add(label(this, W - 14, H - 14, 'Aceptar: mover · ◀ ▶ cambiar de lado' + (session.world.settings.nuzlocke ? ' · C: cementerio' : ''), 8, C.dim).setOrigin(1, 1));
    let side = 0;
    const row = (m: PokemonView): ListItem => ({ label: `${speciesName(m.species)}${m.shiny ? '★' : ''}`, right: `Nv.${m.level}`, color: m.hp <= 0 ? C.bad : undefined });
    const lists = [
      new ListMenu(this, { x: 14, y: 68, w: 220, rows: 12, rowH: 18 }, session.me.team.map(row), {
        pick: (i) => { const m = session.me.team[i]; if (m) session.net.send({ t: 'box', uid: m.uid }); }, back: () => this.pop(),
      }),
      new ListMenu(this, { x: 244, y: 68, w: 220, rows: 12, rowH: 18 }, session.me.box.map(row), {
        pick: (i) => { const m = session.me.box[i]; if (m) session.net.send({ t: 'box', uid: m.uid }); }, back: () => this.pop(),
      }),
    ];
    root.add(lists.map((l) => l.container));
    const dim = () => lists.forEach((l, i) => l.container.setAlpha(i === side ? 1 : 0.5));
    dim();
    const cKey = this.input.keyboard!.addKey('C');
    return {
      root,
      refresh: () => { lists[0].setItems(session.me.team.map(row)); lists[1].setItems(session.me.box.map(row)); },
      update: (t) => {
        if (this.controls.pressed('left') || this.controls.pressed('right')) { side = 1 - side; dim(); return; }
        if (session.world.settings.nuzlocke && Phaser.Input.Keyboard.JustDown(cKey)) { this.push(this.graveyardScreen()); return; }
        lists[side].update(this.controls, t);
      },
    };
  }

  private graveyardScreen(): Screen {
    return this.partyScreen({
      title: 'Cementerio (Nuzlocke) · la Ceniza Sagrada devuelve a la vida', graveyard: true,
      onPick: (m) => {
        if ((session.me.bag.sacredash ?? 0) > 0) session.net.send({ t: 'useItem', item: 'sacredash', uid: m.uid });
        else this.say([`${speciesName(m.species)} descansa en paz. Necesitas una Ceniza Sagrada.`]);
      },
    });
  }

  // ------------------------------------------------------------------ Mapa y viaje rápido
  private mapScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, 'Mapa · viaje rápido a los sitios visitados', 10, C.accent));
    const places = Object.values(MAPS).filter((m) => m.flyPoint);
    const here = mePlayer()?.map;
    const list = new ListMenu(this, { x: 14, y: 72, w: 240, rows: 10, rowH: 20 }, places.map((m) => ({
      label: m.name, right: m.id === here ? 'Estás aquí' : session.me.visited.includes(m.id) ? '' : 'Sin visitar', disabled: !session.me.visited.includes(m.id),
    })), {
      back: () => this.pop(),
      pick: (i) => {
        const m = places[i];
        if (!session.me.visited.includes(m.id)) return this.say(['Aún no has estado allí.']);
        if (m.id === here) return;
        this.push(this.confirmScreen(`¿Viajar a ${m.name}?${session.mode === 'coop' ? ' Tu compañero viajará contigo.' : ''}`, () => { session.net.send({ t: 'travel', map: m.id }); this.close(); }));
      },
    });
    root.add(list.container);
    root.add(label(this, 270, 76, 'Región de prueba\n\nPueblo Barajas\n     │\n  Ruta 1\n     │\n Gimnasio provisional', 10, C.dim));
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Radar
  private radarScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    const map = MAPS[mePlayer()?.map ?? ''];
    const table = map ? ENCOUNTERS[map.encounters] : undefined;
    root.add(label(this, 16, 52, `Radar · ${map?.name ?? ''}${session.world.settings.randomEncounters ? ' (encuentros aleatorios activados)' : ''}`, 10, C.accent));
    const total = table?.slots.reduce((s, x) => s + x.weight, 0) ?? 1;
    const items: ListItem[] = (table?.slots ?? []).map((s) => {
      const seen = session.me.seen.includes(s.species), caught = session.me.caught.includes(s.species);
      return { label: seen ? speciesName(s.species) : '???', right: `${caught ? '● ' : seen ? '○ ' : ''}${Math.round((s.weight / total) * 100)}%` };
    });
    root.add(label(this, 270, 76, `Niveles ${table?.levels.join('-') ?? ''}\n\n● capturado\n○ visto\n??? sin ver`, 10, C.dim));
    const list = new ListMenu(this, { x: 14, y: 72, w: 240, rows: 11, rowH: 20 }, items, { pick: () => {}, back: () => this.pop() });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Pokédex
  private pokedexScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, 'Pokédex', 10, C.accent));
    const info = this.add.container(0, 0);
    root.add(info);
    let order: string[] = [];
    const items = (): ListItem[] => order.map((id) => {
      const seen = session.me.seen.includes(id), caught = session.me.caught.includes(id);
      const num = dex()!.species[id].num;
      return { label: `${String(num).padStart(4, '0')} ${seen ? speciesName(id) : '----------'}`, right: caught ? '●' : seen ? '○' : '', color: seen ? undefined : C.dim };
    });
    const show = (i: number) => {
      info.removeAll(true);
      const id = order[i];
      const d = id ? dex()?.species[id] : undefined;
      if (!d) return;
      if (!session.me.seen.includes(id)) { info.add(label(this, 250, 80, 'Aún no has visto este Pokémon.', 10, C.dim)); return; }
      const sprite = this.add.sprite(300, 150, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
      info.add(sprite);
      const key = spriteKey(d.num, false);
      void loadBattleSprite(this, key, d.num, false).then((ok) => { if (ok) showBattleSprite(sprite, key, options.animatedSprites); });
      info.add(label(this, 356, 74, `${speciesName(id)}\n${d.types.map(typeName).join(' / ')}\n${d.height} m · ${d.weight} kg`, 9));
      const evo = d.evos.map((e) => `→ ${speciesName(e.id)} (${e.level ? `Nv. ${e.level}` : e.item ? itemName(e.item) : e.type === 'trade' ? 'Cordón Unión' : e.type === 'levelFriendship' ? 'amistad: Nv. 20' : 'Cordón Unión'})`).join('\n');
      const where = whereFound(id);
      info.add(label(this, 250, 156, [
        d.flavor,
        evo ? `\n${d.prevo ? `← ${speciesName(d.prevo)}\n` : ''}${evo}` : d.prevo ? `\n← ${speciesName(d.prevo)}` : '',
        `\nDónde: ${where.length ? where.join(', ') : 'no aparece en esta región aún'}`,
        `Base: ${Object.values(d.stats).join('/')}`,
      ].join('\n'), 8, C.dim, { wordWrap: { width: 214 } }));
    };
    const list = new ListMenu(this, { x: 14, y: 70, w: 226, rows: 13, rowH: 18 }, [], {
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
    root.add(label(this, W - 14, H - 14, 'Aceptar: movimientos que aprende', 8, C.dim).setOrigin(1, 1));
    return { root, update: (t) => list.update(this.controls, t) };
  }

  private learnsetScreen(id: string): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, `${speciesName(id)} · movimientos por nivel`, 10, C.accent));
    const d = dex()!.species[id];
    const list = new ListMenu(this, { x: 14, y: 70, w: 452, rows: 13, rowH: 18 }, d.level.map(([lvl, mv]) => {
      const info = dex()!.moves[mv];
      return { label: `Nv.${String(lvl).padStart(3, ' ')}  ${moveName(mv)}`, right: info ? `${typeName(info.type)} · ${info.power || '—'} · PP ${info.pp}` : '' };
    }), { pick: () => {}, back: () => this.pop() });
    root.add(list.container);
    return { root, update: (t) => list.update(this.controls, t) };
  }

  // ------------------------------------------------------------------ Opciones
  private optionsScreen(): Screen {
    const root = this.add.container(0, 0);
    root.add(panel(this, 6, 46, W - 12, H - 52, C.bg));
    root.add(label(this, 16, 52, 'Opciones · ◀ ▶ o Aceptar para cambiar', 10, C.accent));
    const TEXT = ['Lenta', 'Normal', 'Rápida', 'Instantánea'];
    const s = session.world.settings;
    let waitingKey: keyof typeof options.keys | null = null;
    const rows = (): ListItem[] => [
      { label: 'Velocidad del texto', right: TEXT[options.textSpeed] },
      { label: 'Velocidad del juego (avance rápido)', right: `×${options.gameSpeed}` },
      { label: 'Sprites animados', right: options.animatedSprites ? 'Sí' : 'No' },
      { label: 'Día y noche', right: options.dayNight ? 'Sí' : 'No' },
      { label: 'Indicar eficacia en combate', right: options.hints ? 'Sí' : 'No' },
      { label: 'Repartir Experiencia', right: session.me.expShare ? 'Sí' : 'No' },
      { label: 'Tecla Aceptar', right: waitingKey === 'ok' ? 'Pulsa una tecla...' : options.keys.ok },
      { label: 'Tecla Cancelar', right: waitingKey === 'back' ? 'Pulsa una tecla...' : options.keys.back },
      { label: 'Tecla Menú', right: waitingKey === 'menu' ? 'Pulsa una tecla...' : options.keys.menu },
      { label: 'Tecla Avance rápido', right: waitingKey === 'fast' ? 'Pulsa una tecla...' : options.keys.fast },
      { label: 'Partida', right: `${s.nuzlocke ? 'Nuzlocke' : 'Normal'}${s.randomEncounters ? ' · aleatoria' : ''} · ${s.difficulty}`, disabled: true },
    ];
    const change = (i: number, dir: number) => {
      if (i === 0) options.textSpeed = ((options.textSpeed + dir + 4) % 4) as 0 | 1 | 2 | 3;
      if (i === 1) options.gameSpeed = (((options.gameSpeed - 1 + dir + 3) % 3) + 1) as 1 | 2 | 3;
      if (i === 2) options.animatedSprites = !options.animatedSprites;
      if (i === 3) options.dayNight = !options.dayNight;
      if (i === 4) options.hints = !options.hints;
      if (i === 5) session.net.send({ t: 'setting', expShare: !session.me.expShare });
      if (i >= 6 && i <= 9) waitingKey = (['ok', 'back', 'menu', 'fast'] as const)[i - 6];
      saveOptions();
      list.setItems(rows());
    };
    const list = new ListMenu(this, { x: 14, y: 70, w: 452, rows: 11, rowH: 20 }, rows(), { pick: (i) => change(i, 1), back: () => this.pop() });
    root.add(list.container);
    root.add(label(this, 16, H - 22, 'Mando: cruceta/stick, A aceptar, B cancelar, Start menú, R avance rápido.', 8, C.dim));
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
