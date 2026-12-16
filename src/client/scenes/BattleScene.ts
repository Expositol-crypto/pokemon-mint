import Phaser from 'phaser';
import { ITEMS, itemName, moveName, speciesName } from '../../shared/content';
import type { BattleAction, BattleView, MonView, ServerMsg } from '../../shared/protocol';
import { describe, setResolver, typeName, who } from '../battleLog';
import { loadBattleSprite, showBattleSprite, spriteKey } from '../battleSprites';
import { TYPE_COLORS, effectiveness } from '../dex';
import { options } from '../options';
import { session } from '../session';
import type { Controls as ControlsT } from '../ui/controls';
import { Controls } from '../ui/controls';
import { C, H, ListMenu, W, label, windowBox, type ListItem } from '../ui/kit';
import { describeItem } from './MenuScene';

// Combate con la disposición de los juegos: rival arriba a la derecha con su ficha a la izquierda,
// tu Pokémon de espaldas abajo a la izquierda con su ficha a la derecha, caja de texto abajo
// y los menús LUCHAR / MOCHILA / POKÉMON / HUIR en cuadrícula.

interface MonUi { sprite: Phaser.GameObjects.Sprite; bar: Phaser.GameObjects.Rectangle; barW: number; hpText?: Phaser.GameObjects.Text; box: Phaser.GameObjects.Container; uid: string; maxhp: number }

const BOX_Y = H - 96; // caja de texto
const POS = {
  doubles: { ally: [{ x: 96, y: 296 }, { x: 214, y: 306 }], foe: [{ x: 330, y: 172 }, { x: 440, y: 164 }] },
  singles: { ally: [{ x: 136, y: 300 }], foe: [{ x: 384, y: 178 }] },
};
const STATUS_ES: Record<string, string> = { psn: 'ENV', tox: 'ENV', par: 'PAR', slp: 'DOR', brn: 'QUE', frz: 'CON' };
const STATUS_COLOR: Record<string, number> = { psn: 0xa040a0, tox: 0xa040a0, par: 0xc0a000, slp: 0x808080, brn: 0xe05020, frz: 0x40a0e0 };

/** Cuadrícula de opciones con cursor ▶ (2 columnas), para el menú de combate y los movimientos. */
class Grid {
  index = 0;
  readonly container: Phaser.GameObjects.Container;
  constructor(
    private scene: Phaser.Scene,
    private cells: { x: number; y: number; w: number; h: number; label: string; disabled?: boolean; color?: number }[],
    private on: { pick: (i: number) => void; back?: () => void; move?: (i: number) => void },
    private size = 24,
  ) {
    this.container = scene.add.container(0, 0).setDepth(30);
    this.render();
  }
  render() {
    this.container.removeAll(true);
    this.cells.forEach((c, i) => {
      if (c.color !== undefined) {
        const r = this.scene.add.rectangle(c.x, c.y, c.w, c.h, c.color, i === this.index ? 0.45 : 0.2).setOrigin(0).setStrokeStyle(2, c.color);
        this.container.add(r);
      }
      const hit = this.scene.add.rectangle(c.x, c.y, c.w, c.h, 0, 0.001).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => { if (this.index !== i) { this.index = i; this.render(); this.on.move?.(i); } });
      hit.on('pointerdown', () => { this.index = i; this.on.pick(i); });
      this.container.add(hit);
      const ty = c.y + (c.h - this.size) / 2 - 1;
      if (i === this.index) this.container.add(label(this.scene, c.x + 6, ty, '▶', this.size, C.text));
      this.container.add(label(this.scene, c.x + 6 + this.size, ty, c.label, this.size, c.disabled ? C.dim : C.text));
    });
  }
  update(c: ControlsT, time: number) {
    const n = this.cells.length;
    let ni = this.index;
    if (c.repeat('right', time) && this.index % 2 === 0 && this.index + 1 < n) ni = this.index + 1;
    else if (c.repeat('left', time) && this.index % 2 === 1) ni = this.index - 1;
    else if (c.repeat('down', time) && this.index + 2 < n) ni = this.index + 2;
    else if (c.repeat('up', time) && this.index - 2 >= 0) ni = this.index - 2;
    else if (c.pressed('ok')) return this.on.pick(this.index);
    else if (c.pressed('back')) return this.on.back?.();
    if (ni !== this.index) { this.index = ni; this.render(); this.on.move?.(ni); }
  }
  destroy() { this.container.destroy(); }
}

type Mode = { kind: 'idle' } | { kind: 'list'; list: ListMenu } | { kind: 'grid'; grid: Grid };

export class BattleScene extends Phaser.Scene {
  private ui: (MonUi | null)[][] = [[], []];
  private logText!: Phaser.GameObjects.Text;
  private msgBox!: Phaser.GameObjects.Container;
  private menu!: Phaser.GameObjects.Container;
  private queue: string[] = [];
  private playing = false;
  private latest!: BattleView;
  private off?: () => void;
  private chosen = new Set<number>(); // huecos que ya he elegido este turno
  private controls!: Controls;
  private mode: Mode = { kind: 'idle' };
  private speed = 1;

  constructor() { super('battle'); }

  init(data: { log: string[] }) {
    this.queue = [...(data.log ?? [])];
    this.latest = session.battle!;
    this.ui = [[], []];
    this.chosen.clear();
    this.playing = false;
    this.mode = { kind: 'idle' };
  }

  preload() {
    // Fondo y bases de combate estilo Negro/Blanco (kit Essentials BW, créditos en CREDITOS.md).
    for (const k of ['battle-bg-field', 'battle-base-foe-field', 'battle-base-ally-field']) this.load.image(`bw.${k}`, `assets/bw/${k}.png`);
  }

  create() {
    this.controls = new Controls(this);
    this.speed = options.gameSpeed;
    this.add.image(0, 0, 'bw.battle-bg-field').setOrigin(0).setDisplaySize(W, H);
    this.add.image(POS.singles.foe[0].x, 170, 'bw.battle-base-foe-field').setScale(2);
    this.add.image(this.latest.doubles ? 150 : 140, 322, 'bw.battle-base-ally-field').setScale(1.1);

    this.msgBox = this.add.container(0, 0).setDepth(20);
    this.logText = label(this, 24, BOX_Y + 16, '', 22, C.text, { wordWrap: { width: W - 60 }, lineSpacing: 4 }).setDepth(21);
    this.setMessageWidth(W - 8);
    this.menu = this.add.container(0, 0).setDepth(25);

    setResolver((uid) => [...this.latest.allies, ...this.latest.foes].find((m) => m.uid === uid)?.species, this.latest.trainer);
    const b = this.latest;
    for (const m of b.foes) if (m.active >= 0) this.ui[1][m.active] = this.makeMon(m, 1, m.active);
    for (const m of b.allies) if (m.active >= 0) this.ui[0][m.active] = this.makeMon(m, 0, m.active);
    if (b.trainer) this.logText.setText(`¡${b.trainer} quiere luchar!`);

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.cameras.main.fadeIn(250, 255, 255, 255);
    this.pump();
  }

  /** Caja de texto de abajo: ancha mientras se cuenta el combate, más estrecha con el menú al lado. */
  private setMessageWidth(w: number) {
    this.msgBox.removeAll(true);
    this.msgBox.add(windowBox(this, 4, BOX_Y + 2, w, 92));
    this.logText.setWordWrapWidth(w - 44);
  }

  private pos(side: 0 | 1, slot: number) {
    const p = this.latest.doubles ? POS.doubles : POS.singles;
    return (side === 1 ? p.foe : p.ally)[slot] ?? (side === 1 ? p.foe : p.ally)[0];
  }

  /** Ficha de datos (nombre, nivel, barra de PS) al estilo de los juegos. */
  private makeMon(mon: MonView, side: 0 | 1, slot: number, hp = mon.hp): MonUi {
    const pos = this.pos(side, slot);
    // Sprites animados estilo Negro/Blanco: se cargan en segundo plano y aparecen al llegar.
    const key = spriteKey(mon.num, side === 0, mon.shiny);
    const sprite = this.add.sprite(pos.x, pos.y, '__DEFAULT').setOrigin(0.5, 1).setScale(side === 1 ? 1.7 : 2.1).setVisible(false).setDepth(side === 1 ? 2 : 3);
    void loadBattleSprite(this, key, mon.num, side === 0, mon.shiny).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
    const doubles = this.latest.doubles;
    const w = 236, h = side === 0 && !doubles ? 84 : 62;
    const bx = side === 1 ? 6 : W - w - 6;
    const by = side === 1 ? 10 + slot * 66 : doubles ? 150 + slot * 66 : BOX_Y - h - 8;
    const box = this.add.container(bx, by).setDepth(10);
    const g = this.add.graphics();
    g.fillStyle(0x404040, 1); g.fillRoundedRect(0, 0, w, h, 10);
    g.fillStyle(0xf8f8e8, 1); g.fillRoundedRect(3, 3, w - 6, h - 6, 8);
    g.fillStyle(0xd8d8c0, 1); g.fillRect(8, h - 10, w - 16, 3);
    box.add(g);
    const sex = mon.gender === 'M' ? '♂' : mon.gender === 'F' ? '♀' : '';
    box.add(label(this, 14, 6, speciesName(mon.species), 22, C.text));
    if (sex) box.add(label(this, 150, 6, sex, 22, mon.gender === 'F' ? C.bad : C.accent));
    box.add(label(this, w - 12, 8, `Nv.${mon.level}`, 20, C.text).setOrigin(1, 0));
    // Barra de PS
    const barX = 76, barY = 36, barW = w - barX - 14;
    const hb = this.add.graphics();
    hb.fillStyle(0x404040, 1); hb.fillRoundedRect(barX - 36, barY - 3, barW + 40, 14, 4);
    box.add(hb);
    box.add(label(this, barX - 30, barY - 4, 'PS', 14, '#f8c030'));
    box.add(this.add.rectangle(barX, barY, barW, 8, 0x505050).setOrigin(0));
    const bar = this.add.rectangle(barX, barY, barW, 8, 0x58e070).setOrigin(0);
    box.add(bar);
    let hpText: Phaser.GameObjects.Text | undefined;
    if (side === 0 && !doubles) {
      hpText = label(this, w - 14, 50, '', 20, C.text).setOrigin(1, 0);
      box.add(hpText);
    }
    if (mon.status) {
      const st = this.add.rectangle(14, h - 28, 40, 18, STATUS_COLOR[mon.status] ?? 0x808080).setOrigin(0);
      box.add([st, label(this, 34, h - 28, STATUS_ES[mon.status] ?? '', 14, C.light).setOrigin(0.5, 0)]);
    }
    const owner = mon.owner && session.mode === 'coop' ? session.players.find((p) => p.id === mon.owner)?.name : null;
    if (owner && !mon.status) box.add(label(this, 14, h - 30, owner, 14, C.dim));
    const ui: MonUi = { sprite, bar, barW, hpText, box, uid: mon.uid ?? '', maxhp: mon.maxhp };
    this.setHp(ui, hp, mon.maxhp, false);
    if (hp <= 0) { sprite.setAlpha(0); box.setVisible(false); }
    // Entrada: la ficha se desliza desde el borde.
    box.x += side === 1 ? -260 : 260;
    this.tweens.add({ targets: box, x: bx, duration: 250 / this.speed, ease: 'Quad.out' });
    return ui;
  }

  private setHp(ui: MonUi, hp: number, max: number, animate = true) {
    const ratio = Math.max(0, hp) / max;
    const color = ratio > 0.5 ? 0x58e070 : ratio > 0.2 ? 0xf8d038 : 0xf05038;
    ui.bar.setFillStyle(color);
    if (animate) this.tweens.add({ targets: ui.bar, width: ui.barW * ratio, duration: 400 / this.speed });
    else ui.bar.width = ui.barW * ratio;
    ui.hpText?.setText(`${Math.max(0, hp)}/ ${max}`);
  }

  private onMsg(m: ServerMsg) {
    if (m.t === 'dialog') {
      // Un error al elegir (sin objetos, no se puede huir...): se puede volver a elegir.
      this.chosen.clear();
      this.clearMenu();
      this.logText.setText(m.lines.join(' '));
      if (!this.playing && !this.queue.length) this.time.delayedCall(1200, () => this.showMenu());
      return;
    }
    if (m.t !== 'battle' || m.battle.id !== this.latest.id) return;
    this.latest = m.battle;
    session.battle = m.battle;
    if (m.log.length) this.chosen.clear();
    this.queue.push(...m.log);
    if (!m.log.length && !this.playing) this.showMenu();
    else this.pump();
  }

  /** Reproduce las líneas del registro una a una y después muestra el menú. */
  private pump() {
    if (this.playing) return;
    const line = this.queue.shift();
    if (line === undefined) return this.showMenu();
    this.clearMenu();
    this.playing = true;
    const parts = line.split('|').slice(1);
    let wait = 0;
    if (parts[0] === 'switch' || parts[0] === 'drag') {
      const w = who(parts[1]);
      const mon = [...this.latest.allies, ...this.latest.foes].find((x) => x.uid === w.uid);
      const old = this.ui[w.side][w.slot];
      if (old) { old.sprite.destroy(); old.box.destroy(); }
      const [hp] = (parts[3] ?? '').split(' ')[0].split('/').map(Number);
      if (mon && w.slot >= 0) this.ui[w.side][w.slot] = this.makeMon(mon, w.side, w.slot, Number.isFinite(hp) ? hp : mon.hp);
      wait = 300;
    } else if (parts[0] === '-damage' || parts[0] === '-heal' || parts[0] === '-sethp') {
      const w = who(parts[1]);
      const [hp, max] = (parts[2]?.split(' ')[0] ?? '0').split('/').map(Number);
      const ui = w.slot >= 0 ? this.ui[w.side][w.slot] : null;
      if (ui) {
        this.setHp(ui, hp, max || ui.maxhp);
        if (parts[0] === '-damage') this.tweens.add({ targets: ui.sprite, alpha: 0.2, yoyo: true, repeat: 2, duration: 60 / this.speed });
      }
      wait = 450;
    } else if (parts[0] === 'faint') {
      const w = who(parts[1]);
      const ui = this.ui[w.side][w.slot];
      if (ui) {
        this.tweens.add({ targets: ui.sprite, y: ui.sprite.y + 40, alpha: 0, duration: 400 / this.speed });
        this.time.delayedCall(450 / this.speed, () => ui.box.setVisible(false));
      }
    } else if (parts[0] === '-message' && /¡Ya está! ¡.+ atrapado!/.test(parts[1] ?? '')) {
      // Captura: el Pokémon salvaje desaparece en la Poké Ball.
      for (const ui of this.ui[1]) if (ui && !this.latest.foes.some((f) => f.uid === ui.uid)) { this.tweens.add({ targets: ui.sprite, scale: 0, alpha: 0, duration: 300 }); ui.box.setVisible(false); }
    }
    const text = describe(line);
    if (text) { this.logText.setText(text); wait = text === '...' ? 450 : 1100; }
    // Mantener Aceptar acelera los mensajes.
    const fast = this.controls.isDown('ok') ? 3 : 1;
    this.time.delayedCall(wait / this.speed / fast, () => { this.playing = false; this.pump(); });
  }

  private clearMenu() {
    if (this.mode.kind === 'list') this.mode.list.destroy();
    if (this.mode.kind === 'grid') this.mode.grid.destroy();
    this.mode = { kind: 'idle' };
    this.menu.removeAll(true);
    this.setMessageWidth(W - 8);
  }

  /** Lista en una ventana encima de la caja de texto (Mochila, equipo, objetivo). */
  private setList(items: ListItem[], pick: (i: number) => void, back?: () => void, move?: (i: number) => void, rows = 5) {
    this.clearMenu();
    const n = Math.min(rows, items.length);
    const bw = 300, bh = n * 32 + 26;
    this.menu.add(windowBox(this, W - bw - 4, BOX_Y - bh - 2, bw, bh));
    const list = new ListMenu(this, { x: W - bw + 10, y: BOX_Y - bh + 11, w: bw - 28, rows: n, rowH: 32, size: 22 }, items, { pick, back, move });
    list.container.setDepth(26);
    this.mode = { kind: 'list', list };
    move?.(0);
  }

  update(time: number) {
    this.controls.poll();
    if (this.playing) return;
    if (this.mode.kind === 'list') this.mode.list.update(this.controls, time);
    if (this.mode.kind === 'grid') this.mode.grid.update(this.controls, time);
  }

  /** Huecos en los que me toca elegir. */
  private mySlots(): { slot: number; forced: boolean }[] {
    const b = this.latest;
    const active = (slot: number) => b.allies.find((m) => m.active === slot);
    const myBench = b.allies.some((m) => m.active < 0 && !m.fainted && m.owner === session.you);
    const forced = b.mustSwitch.filter((s) => {
      const owner = active(s)?.owner;
      if (owner === session.you) return myBench || !b.allies.some((m) => m.active < 0 && !m.fainted);
      return myBench && !b.allies.some((m) => m.active < 0 && !m.fainted && m.owner === owner);
    }).map((slot) => ({ slot, forced: true }));
    if (b.mustSwitch.length) return forced.filter((x) => !this.chosen.has(x.slot));
    return b.waitingFor.filter((s) => active(s)?.owner === session.you && !this.chosen.has(s)).map((slot) => ({ slot, forced: false }));
  }

  private showMenu() {
    if (this.playing) return;
    const b = this.latest;
    if (b.ended) {
      const msg = b.winner === 'players' ? '¡Has ganado el combate!' : b.winner === 'caught' ? '¡Captura completada!' : b.winner === 'fled' ? '¡Escapaste sin problemas!' : 'Has perdido el combate...';
      this.clearMenu();
      this.logText.setText(msg);
      const grid = new Grid(this, [{ x: W - 200, y: BOX_Y - 56, w: 190, h: 40, label: 'Continuar' }], { pick: () => this.close(), back: () => this.close() }, 22);
      this.menu.add(windowBox(this, W - 208, BOX_Y - 64, 204, 58));
      this.setGridKeep(grid);
      return;
    }
    const mine = this.mySlots();
    if (!mine.length) {
      this.clearMenu();
      this.logText.setText(session.paused ? 'Partida en pausa: tu compañero se ha desconectado.' : 'Esperando a tu compañero...');
      return;
    }
    const { slot, forced } = mine[0];
    if (forced) return this.partyMenu(slot, true);
    const mon = b.allies.find((m) => m.active === slot)!;
    const canRun = b.kind === 'wild';
    this.clearMenu();
    this.setMessageWidth(W - 250);
    this.logText.setText(`¿Qué debería hacer ${speciesName(mon.species)}?`);
    const x0 = W - 242, y0 = BOX_Y + 2;
    this.menu.add(windowBox(this, x0, y0, 238, 92));
    const cell = (i: number, text: string, disabled = false) => ({ x: x0 + 8 + (i % 2) * 112, y: y0 + 10 + Math.floor(i / 2) * 36, w: 110, h: 36, label: text, disabled });
    const grid = new Grid(this, [cell(0, 'LUCHA'), cell(1, 'MOCHILA'), cell(2, 'POKÉMON'), cell(3, 'HUIR', !canRun)], {
      pick: (i) => {
        if (i === 0) this.fightMenu(slot);
        if (i === 1) this.bagMenu(slot);
        if (i === 2) this.partyMenu(slot, false);
        if (i === 3) {
          if (!canRun) { this.logText.setText('¡No puedes huir de un combate contra un entrenador!'); return; }
          session.net.send({ t: 'run' }); this.clearMenu();
        }
      },
    }, 20);
    this.setGridKeep(grid);
  }

  /** Pone la cuadrícula sin borrar las ventanas que ya se han dibujado para ella. */
  private setGridKeep(grid: Grid) {
    if (this.mode.kind === 'list') this.mode.list.destroy();
    if (this.mode.kind === 'grid') this.mode.grid.destroy();
    this.menu.add(grid.container);
    this.mode = { kind: 'grid', grid };
  }

  private fightMenu(slot: number) {
    const b = this.latest;
    const mon = b.allies.find((m) => m.active === slot)!;
    const foes = b.foes.filter((f) => f.active >= 0 && !f.fainted);
    const hint = (type: string) => {
      if (!options.hints || !foes.length) return '';
      const e = Math.max(...foes.map((f) => effectiveness(type, f.types)));
      return e === 0 ? 'No afecta' : e >= 2 ? '¡Súper eficaz!' : e < 1 ? 'Poco eficaz' : 'Eficaz';
    };
    this.clearMenu();
    const y0 = BOX_Y + 2;
    this.msgBox.removeAll(true);
    this.logText.setText('');
    this.menu.add(windowBox(this, 4, y0, W - 180, 92));
    this.menu.add(windowBox(this, W - 172, y0, 168, 92));
    const info = label(this, W - 156, y0 + 14, '', 20, C.text, { lineSpacing: 6 });
    this.menu.add(info);
    const cw = (W - 200) / 2;
    const cells = mon.moves.map((mv, i) => ({
      x: 14 + (i % 2) * cw, y: y0 + 9 + Math.floor(i / 2) * 37, w: cw - 4, h: 35,
      label: moveName(mv.id), disabled: mv.pp <= 0 || mv.disabled, color: TYPE_COLORS[mv.type] ?? 0x8090a0,
    }));
    const describeMove = (i: number) => {
      const mv = mon.moves[i];
      if (!mv) return;
      info.setText(`PP  ${mv.pp}/${mv.maxpp}\n${typeName(mv.type)}${hint(mv.type) ? `\n${hint(mv.type)}` : ''}`);
      info.setFontSize(hint(mv.type) ? 18 : 20);
    };
    const grid = new Grid(this, cells, {
      move: describeMove,
      back: () => this.showMenu(),
      pick: (i) => {
        const mv = mon.moves[i];
        if (mv.pp <= 0 || mv.disabled) return;
        const single = ['normal', 'any', 'adjacentFoe'].includes(mv.target);
        if (b.doubles && single && foes.length > 1) {
          this.logText.setText(`¿A quién atacará con ${moveName(mv.id)}?`);
          this.setList([...foes.map((f) => ({ label: speciesName(f.species), right: options.hints ? hint(mv.type).replace('Eficaz', '') : '' })), { label: 'Atrás' }],
            (j) => (j < foes.length ? this.send(slot, { kind: 'move', move: i, target: foes[j].active }) : this.fightMenu(slot)), () => this.fightMenu(slot), undefined, 3);
          return;
        }
        this.send(slot, { kind: 'move', move: i, target: foes[0]?.active ?? 0 });
      },
    }, 18);
    this.setGridKeep(grid);
    describeMove(0);
  }

  private bagMenu(slot: number) {
    const b = this.latest;
    const bag = session.me.bag;
    const ids = Object.keys(bag).filter((id) => {
      const k = ITEMS[id]?.kind;
      return bag[id] > 0 && (k === 'heal' || k === 'status' || k === 'revive' || k === 'pp' || (k === 'ball' && b.kind === 'wild'));
    }).sort((a, c) => (ITEMS[a].kind === 'ball' ? -1 : 0) - (ITEMS[c].kind === 'ball' ? -1 : 0));
    if (!ids.length) { this.logText.setText('No tienes objetos que usar en combate.'); return; }
    this.setList([...ids.map((id) => ({ label: itemName(id), right: `×${bag[id]}` })), { label: 'Atrás' }], (i) => {
      const id = ids[i];
      if (!id) return this.showMenu();
      if (ITEMS[id].kind === 'ball') {
        if (b.noCatch.includes(session.you)) { this.logText.setText('Nuzlocke: ya tuviste tu encuentro en esta zona.'); return; }
        const foes = b.foes.filter((f) => f.active >= 0 && !f.fainted);
        if (foes.length > 1) {
          this.logText.setText('¿A cuál?');
          this.setList([...foes.map((f) => ({ label: speciesName(f.species) })), { label: 'Atrás' }],
            (j) => (j < foes.length ? this.send(slot, { kind: 'ball', item: id, target: foes[j].active }) : this.bagMenu(slot)), () => this.bagMenu(slot), undefined, 3);
          return;
        }
        return this.send(slot, { kind: 'ball', item: id, target: foes[0]?.active ?? 0 });
      }
      const mons = b.allies.filter((m) => m.owner === session.you);
      this.logText.setText(`¿En quién usar ${itemName(id)}?`);
      this.setList([...mons.map((m) => ({ label: speciesName(m.species), right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}` })), { label: 'Atrás' }],
        (j) => (j < mons.length ? this.send(slot, { kind: 'item', item: id, uid: mons[j].uid! }) : this.bagMenu(slot)), () => this.bagMenu(slot), undefined, 5);
    }, () => this.showMenu(), (i) => { const id = ids[i]; this.logText.setText(id ? describeItem(id) : 'Volver.'); });
  }

  private partyMenu(slot: number, forced: boolean) {
    const b = this.latest;
    const anyMine = b.allies.some((m) => m.owner === session.you && m.active < 0 && !m.fainted);
    const mons = b.allies.filter((m) => (anyMine ? m.owner === session.you : true) && m.active < 0);
    this.setList([...mons.map((m) => ({ label: `${speciesName(m.species)} Nv.${m.level}`, right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}`, disabled: m.fainted })), ...(forced ? [] : [{ label: 'Atrás' }])],
      (j) => {
        const m = mons[j];
        if (!m) return this.showMenu();
        if (m.fainted) return;
        this.send(slot, { kind: 'switch', uid: m.uid! });
      }, forced ? undefined : () => this.showMenu(), undefined, 6);
    this.logText.setText(forced ? '¿Qué Pokémon vas a sacar?' : '¿Cambiar a qué Pokémon?');
  }

  private send(slot: number, action: BattleAction) {
    this.chosen.add(slot);
    session.net.send({ t: 'action', slot, action });
    this.clearMenu();
    this.logText.setText('...');
    this.time.delayedCall(30, () => this.showMenu());
  }

  private close() {
    session.battle = null;
    this.scene.stop();
    this.scene.resume('world');
  }
}
