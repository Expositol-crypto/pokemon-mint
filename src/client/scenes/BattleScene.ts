import Phaser from 'phaser';
import { ITEMS, itemName, moveName, speciesName } from '../../shared/content';
import type { BattleAction, BattleView, MonView, ServerMsg } from '../../shared/protocol';
import { describe, setResolver, typeName, who } from '../battleLog';
import { loadBattleSprite, showBattleSprite, spriteKey } from '../battleSprites';
import { type FxMon, fxTextures, playBoost, playCrit, playHeal, playMove, playSendOut, playStatus, playWeather } from '../battleAnims';
import { TYPE_COLORS, dex, effectiveness } from '../dex';
import { BATTLE_SPEEDS, TEXT_MS, options } from '../options';
import { session } from '../session';
import type { Controls as ControlsT } from '../ui/controls';
import { Controls } from '../ui/controls';
import { C, H, ListMenu, W, autoFit, label, monName, uiCamera, windowBox, type ListItem } from '../ui/kit';
import { describeItem } from './MenuScene';

// Combate con la disposición de los juegos: rival arriba a la derecha con su ficha a la izquierda,
// tu Pokémon de espaldas abajo a la izquierda con su ficha a la derecha, caja de texto abajo
// y los menús LUCHAR / MOCHILA / POKÉMON / HUIR en cuadrícula.

interface MonUi {
  sprite: Phaser.GameObjects.Sprite; bar: Phaser.GameObjects.Rectangle; barW: number; hpText?: Phaser.GameObjects.Text; box: Phaser.GameObjects.Container; uid: string; maxhp: number;
  lv: Phaser.GameObjects.Text; exp?: Phaser.GameObjects.Rectangle; expW: number; hpNow: number;
}

const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const BOX_Y = H - 96; // caja de texto
const POS = {
  doubles: { ally: [{ x: 96, y: 296 }, { x: 214, y: 306 }], foe: [{ x: 330, y: 172 }, { x: 440, y: 164 }] },
  singles: { ally: [{ x: 136, y: 300 }], foe: [{ x: 384, y: 178 }] },
};
const STATUS_ES: Record<string, string> = { psn: 'ENV', tox: 'ENV', par: 'PAR', slp: 'DOR', brn: 'QUE', frz: 'CON' };
const STATUS_COLOR: Record<string, number> = { psn: 0xa040a0, tox: 0xa040a0, par: 0xc0a000, slp: 0x808080, brn: 0xe05020, frz: 0x40a0e0 };

/** Botón hexagonal de los juegos de DS (LUCHAR, MOCHILA... y los movimientos). */
function hexButton(scene: Phaser.Scene, x: number, y: number, w: number, h: number, color: number, sel: boolean, filled = false) {
  const g = scene.add.graphics();
  const c = h / 2;
  const pts = (i: number) => [
    new Phaser.Math.Vector2(x + c * 0.6 + i, y + i), new Phaser.Math.Vector2(x + w - c * 0.6 - i, y + i), new Phaser.Math.Vector2(x + w - i, y + c),
    new Phaser.Math.Vector2(x + w - c * 0.6 - i, y + h - i), new Phaser.Math.Vector2(x + c * 0.6 + i, y + h - i), new Phaser.Math.Vector2(x + i, y + c),
  ];
  g.fillStyle(sel ? 0xffffff : 0x101010, 1); g.fillPoints(pts(0), true);
  g.fillStyle(color, 1); g.fillPoints(pts(2), true);
  const inner = Phaser.Display.Color.IntegerToColor(color);
  const dark = Phaser.Display.Color.GetColor(inner.red * 0.25, inner.green * 0.25, inner.blue * 0.25);
  if (!filled && !sel) { g.fillStyle(dark, 1); g.fillPoints(pts(5), true); }
  else { g.fillStyle(0xffffff, 0.18); g.fillRect(x + c * 0.6, y + 4, w - c * 1.2, h / 2 - 4); }
  return g;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

interface Cell { x: number; y: number; w: number; h: number; label: string; color: number; sub?: string; disabled?: boolean; filled?: boolean }

/** Cuadrícula de botones (2 columnas): menú de combate y movimientos. */
class Grid {
  index = 0;
  readonly container: Phaser.GameObjects.Container;
  constructor(
    private scene: Phaser.Scene,
    private cells: Cell[],
    private on: { pick: (i: number) => void; back?: () => void; move?: (i: number) => void },
    private size = 22,
  ) {
    this.container = scene.add.container(0, 0).setDepth(30);
    this.render();
  }
  render() {
    this.container.removeAll(true);
    this.cells.forEach((c, i) => {
      const sel = i === this.index;
      const color = c.disabled ? 0x606060 : c.color;
      this.container.add(hexButton(this.scene, c.x, c.y, c.w, c.h, color, sel, c.filled));
      const lit = sel || c.filled;
      const textColor = lit ? C.light : hex(color);
      const ty = c.sub ? c.y + 3 : c.y + (c.h - this.size) / 2 - 1;
      this.container.add(label(this.scene, c.x + c.w / 2, ty, c.label, this.size, textColor, { stroke: lit ? '#202020' : '#000000', strokeThickness: lit ? 4 : 0, shadow: undefined }).setOrigin(0.5, 0));
      if (c.sub) this.container.add(label(this.scene, c.x + c.w / 2, c.y + c.h - 20, c.sub, 15, C.light, { stroke: '#202020', strokeThickness: 3 }).setOrigin(0.5, 0));
      const hit = this.scene.add.rectangle(c.x, c.y, c.w, c.h, 0, 0.001).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => { if (this.index !== i) { this.index = i; this.render(); this.on.move?.(i); } });
      hit.on('pointerdown', () => { this.index = i; this.on.pick(i); });
      this.container.add(hit);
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
  /** Velocidad de combate (Opciones), aparte del avance rápido del mapa. */
  private speed = 1;
  /** Cada combate nuevo cambia el número: lo que quedara del anterior deja de reproducirse. */
  private gen = 0;
  /** Lo que hace la próxima pulsación de Aceptar mientras se reproduce el turno (completar o pasar el texto). */
  private onPress: (() => void) | null = null;
  /** La última línea fue un ataque con su animación de golpe (el daño que sigue no vuelve a parpadear). */
  private animatedHit = false;
  private moreArrow!: Phaser.GameObjects.Text;

  constructor() { super('battle'); }

  init(data: { log: string[] }) {
    this.queue = [...(data.log ?? [])];
    this.latest = session.battle!;
    this.ui = [[], []];
    this.chosen.clear();
    this.playing = false;
    this.mode = { kind: 'idle' };
    this.gen++;
    this.onPress = null;
    this.animatedHit = false;
  }

  preload() {
    // Fondo y bases de combate estilo Negro/Blanco (kit Essentials BW, créditos en CREDITOS.md).
    for (const k of ['battle-bg-field', 'battle-base-foe-field', 'battle-base-ally-field']) this.load.image(`bw.${k}`, `assets/bw/${k}.png`);
  }

  create() {
    uiCamera(this);
    this.controls = new Controls(this);
    this.speed = BATTLE_SPEEDS[options.battleSpeed] ?? 1;
    fxTextures(this);
    this.add.image(0, 0, 'bw.battle-bg-field').setOrigin(0).setDisplaySize(W, H);
    this.add.image(POS.singles.foe[0].x, 170, 'bw.battle-base-foe-field').setScale(2);
    this.add.image(this.latest.doubles ? 150 : 140, 322, 'bw.battle-base-ally-field').setScale(1.1);

    this.msgBox = this.add.container(0, 0).setDepth(20);
    this.logText = autoFit(label(this, 20, BOX_Y + 16, '', 22, C.light, { wordWrap: { width: W - 60 }, lineSpacing: 6, stroke: '#101010', strokeThickness: 4 }).setDepth(21), 70, 22);
    this.setMessageWidth(W - 8);
    // Flecha de «sigue» cuando el texto espera a que se pulse Aceptar.
    this.moreArrow = label(this, W - 26, H - 30, '▼', 18, C.light, { stroke: '#101010', strokeThickness: 3 }).setDepth(22).setVisible(false);
    this.tweens.add({ targets: this.moreArrow, y: H - 26, yoyo: true, repeat: -1, duration: 300 });
    this.input.on('pointerdown', () => { if (this.playing) this.onPress?.(); });
    this.menu = this.add.container(0, 0).setDepth(25);

    setResolver((uid) => [...this.latest.allies, ...this.latest.foes].find((m) => m.uid === uid), this.latest.trainer);
    const b = this.latest;
    for (const m of b.foes) if (m.active >= 0) this.ui[1][m.active] = this.makeMon(m, 1, m.active);
    for (const m of b.allies) if (m.active >= 0) this.ui[0][m.active] = this.makeMon(m, 0, m.active);
    if (b.trainer) this.logText.setText(`¡${b.trainer} quiere luchar!`);

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.cameras.main.fadeIn(250, 255, 255, 255);
    this.pump();
  }

  /** Franja oscura de abajo con el texto en blanco (como en Negro/Blanco). `w`: ancho del texto. */
  private setMessageWidth(w: number) {
    this.msgBox.removeAll(true);
    const g = this.add.graphics();
    g.fillGradientStyle(0x283040, 0x283040, 0x10141c, 0x10141c, 0.94);
    g.fillRect(0, BOX_Y, W, H - BOX_Y);
    g.fillStyle(0x8898b8, 1); g.fillRect(0, BOX_Y, W, 2);
    g.fillStyle(0x404858, 1); g.fillRect(0, BOX_Y + 2, W, 2);
    this.msgBox.add(g);
    this.logText.setWordWrapWidth(w - 40);
  }

  private pos(side: 0 | 1, slot: number) {
    const p = this.latest.doubles ? POS.doubles : POS.singles;
    return (side === 1 ? p.foe : p.ally)[slot] ?? (side === 1 ? p.foe : p.ally)[0];
  }

  /**
   * Ficha de datos como en Negro/Blanco: nombre y nivel en blanco sobre el combate y debajo una
   * franja oscura con los tipos, la etiqueta PS y la barra (la tuya, con números y experiencia).
   */
  private makeMon(mon: MonView, side: 0 | 1, slot: number, hp = mon.hp): MonUi {
    const pos = this.pos(side, slot);
    // Sprites animados estilo Negro/Blanco: se cargan en segundo plano y aparecen al llegar.
    const key = spriteKey(mon.num, side === 0, mon.shiny);
    const sprite = this.add.sprite(pos.x, pos.y, '__DEFAULT').setOrigin(0.5, 1).setScale(side === 1 ? 1.7 : 2.1).setVisible(false).setDepth(side === 1 ? 2 : 3);
    void loadBattleSprite(this, key, mon.num, side === 0, mon.shiny).then((ok) => { if (ok && sprite.active) showBattleSprite(sprite, key, options.animatedSprites); });
    const doubles = this.latest.doubles;
    const mine = side === 0;
    const full = mine && !doubles; // con números de PS y barra de experiencia
    const w = 290;
    const bx = mine ? W - w : 0;
    const by = mine ? (doubles ? 142 + slot * 64 : BOX_Y - 92) : 8 + slot * 64;
    const box = this.add.container(bx, by).setDepth(10);
    const txt = (x: number, y: number, t: string, size: number, color: string = C.light) => label(this, x, y, t, size, color, { stroke: '#181818', strokeThickness: 4, shadow: undefined });
    // Nombre, sexo y nivel.
    const nx = mine ? 30 : 8;
    const name = txt(nx, 0, monName(mon), 22);
    box.add(name);
    const sex = mon.gender === 'M' ? '♂' : mon.gender === 'F' ? '♀' : '';
    if (sex) box.add(txt(nx + name.width + 4, 0, sex, 22, mon.gender === 'F' ? '#ff8080' : '#70b8ff'));
    const lv = txt(w - 14, 2, `Nv${mon.level}`, 18).setOrigin(1, 0);
    box.add(lv);
    // Franja con la barra de PS (con punta de flecha hacia el centro de la pantalla).
    const g = this.add.graphics();
    const y0 = 28, bh = 20;
    const band = (fill: number, inset: number) => {
      g.fillStyle(fill, 1);
      const pts = mine
        ? [[16 + inset, y0 + inset], [w, y0 + inset], [w, y0 + bh - inset], [16 + inset, y0 + bh - inset], [4 + inset, y0 + bh / 2]]
        : [[0, y0 + inset], [w - 16 - inset, y0 + inset], [w - 4 - inset, y0 + bh / 2], [w - 16 - inset, y0 + bh - inset], [0, y0 + bh - inset]];
      g.fillPoints(pts.map(([px, py]) => new Phaser.Math.Vector2(px, py)), true);
    };
    band(0xf0f0f0, 0);
    band(0x383838, 2);
    box.add(g);
    // Tipos (pastillas de color) y estado.
    const types = mon.types ?? [];
    let tx = mine ? 24 : 6;
    for (const t of types.slice(0, 2)) {
      box.add(this.add.rectangle(tx, y0 + 3, 34, 14, TYPE_COLORS[t] ?? 0x888888).setOrigin(0).setStrokeStyle(1, 0xffffff));
      box.add(label(this, tx + 17, y0 + 3, typeName(t).slice(0, 3).toUpperCase(), 11, C.light, { stroke: '#202020', strokeThickness: 2, shadow: undefined }).setOrigin(0.5, 0));
      tx += 37;
    }
    if (mon.status) {
      const sx = nx + name.width + (sex ? 26 : 6);
      box.add(this.add.rectangle(sx, 5, 38, 16, STATUS_COLOR[mon.status] ?? 0x808080).setOrigin(0).setStrokeStyle(1, 0xffffff));
      box.add(label(this, sx + 19, 5, STATUS_ES[mon.status] ?? '', 13, C.light, { stroke: '#202020', strokeThickness: 2, shadow: undefined }).setOrigin(0.5, 0));
    }
    const barX = mine ? 132 : 112, barW = mine ? w - barX - 12 : w - barX - 26;
    box.add(label(this, barX - 26, y0 + 2, 'PS', 14, '#f8d038', { stroke: '#181818', strokeThickness: 3, shadow: undefined }));
    box.add(this.add.rectangle(barX - 2, y0 + 5, barW + 4, 10, 0xffffff).setOrigin(0));
    box.add(this.add.rectangle(barX, y0 + 7, barW, 6, 0x505050).setOrigin(0));
    const bar = this.add.rectangle(barX, y0 + 7, barW, 6, 0x58e070).setOrigin(0);
    box.add(bar);
    let hpText: Phaser.GameObjects.Text | undefined;
    let exp: Phaser.GameObjects.Rectangle | undefined;
    const expW = w - 32;
    if (full) {
      hpText = txt(w - 14, y0 + bh + 2, '', 22).setOrigin(1, 0);
      box.add(hpText);
      // Experiencia (de PokemonView del jugador, si está en el equipo).
      const pv = session.me.team.find((m) => m.uid === mon.uid);
      const ratio = pv?.expNext ? (pv.exp - pv.expLevel) / (pv.expNext - pv.expLevel) : 0;
      box.add(this.add.rectangle(24, y0 + bh + 34, w - 30, 6, 0x303030).setOrigin(0));
      exp = this.add.rectangle(25, y0 + bh + 35, expW * Math.max(0, Math.min(1, ratio)), 4, 0x40a8f8).setOrigin(0);
      box.add(exp);
    }
    const owner = mon.owner && session.mode === 'coop' ? session.players.find((p) => p.id === mon.owner)?.name : null;
    if (owner && !full) box.add(txt(mine ? 30 : 8, y0 + bh + 2, owner, 14, '#d0d8e8'));
    const ui: MonUi = { sprite, bar, barW, hpText, box, uid: mon.uid ?? '', maxhp: mon.maxhp, lv, exp, expW, hpNow: hp };
    this.setHp(ui, hp, mon.maxhp, false);
    if (hp <= 0) { sprite.setAlpha(0); box.setVisible(false); }
    // Entrada: la ficha se desliza desde el borde.
    box.x += mine ? 280 : -280;
    this.tweens.add({ targets: box, x: bx, duration: 250 / this.speed, ease: 'Quad.out' });
    if (mine && !doubles) this.drawPartyBalls();
    return ui;
  }

  /** Poké Balls de tu equipo a la izquierda, encima del texto (llena, debilitado o vacía). */
  private partyBalls?: Phaser.GameObjects.Container;
  private drawPartyBalls() {
    this.partyBalls?.destroy();
    const c = this.add.container(0, 0).setDepth(10);
    const mine = this.latest.allies.filter((m) => !m.owner || m.owner === session.you);
    for (let i = 0; i < 6; i++) {
      const m = mine[i];
      const x = W - 290 + 38 + i * 19, y = BOX_Y - 92 + 28 + 20 + 15;
      const g = this.add.graphics();
      g.fillStyle(0x181818, 1); g.fillCircle(x, y, 8);
      if (m) {
        g.fillStyle(m.fainted || m.hp <= 0 ? 0x707070 : m.status ? 0xf0a020 : 0xe03838, 1); g.slice(x, y, 6, Math.PI, 0, false); g.fillPath();
        g.fillStyle(0xf0f0f0, 1); g.slice(x, y, 6, 0, Math.PI, false); g.fillPath();
        g.fillStyle(0x181818, 1); g.fillRect(x - 6, y - 1, 12, 2); g.fillCircle(x, y, 2);
      } else { g.fillStyle(0x505050, 1); g.fillCircle(x, y, 5); }
      c.add(g);
    }
    this.partyBalls = c;
  }

  private allyUi(uid: string): MonUi | undefined {
    return this.ui[0].find((u) => u && u.uid === uid) ?? undefined;
  }

  /** Ventana de subida de nivel: cada característica con lo que ha subido, como en los juegos. */
  private showStatGains(before: number[], after: number[]) {
    const names = ['PS', 'Ataque', 'Defensa', 'At. Esp.', 'Def. Esp.', 'Velocidad'];
    const x = W - 214, y = 120;
    const c = this.add.container(0, 0).setDepth(40);
    c.add(windowBox(this, x, y, 210, 6 * 26 + 22));
    names.forEach((n, i) => {
      c.add(label(this, x + 16, y + 12 + i * 26, n, 19, C.text));
      c.add(label(this, x + 196, y + 12 + i * 26, `+${after[i] - before[i]}`, 19, C.text).setOrigin(1, 0));
    });
    // Primero lo que ha subido y después el total.
    this.time.delayedCall(1300 / this.speed, () => {
      c.list.filter((o, j) => j > 0 && j % 2 === 0).forEach((o, i) => (o as Phaser.GameObjects.Text).setText(String(after[i])));
    });
    this.time.delayedCall(2600 / this.speed, () => c.destroy());
  }

  /** Pone los PS: la barra baja (o sube) poco a poco, cambia de color al pasar de mitad y de un quinto, y los números cuentan. */
  private setHp(ui: MonUi, hp: number, max: number, animate: boolean | number = true) {
    const to = Math.max(0, hp);
    const color = (r: number) => (r > 0.5 ? 0x58e070 : r > 0.2 ? 0xf8d038 : 0xf05038);
    const from = Math.max(0, Math.min(ui.hpNow ?? to, max));
    ui.hpNow = to;
    if (animate === false) {
      ui.bar.width = ui.barW * (to / max);
      ui.bar.setFillStyle(color(to / max));
      ui.hpText?.setText(`${to}/ ${max}`);
      return;
    }
    const duration = typeof animate === 'number' ? animate : 400 / this.speed;
    this.tweens.addCounter({
      from, to, duration,
      onUpdate: (tw) => {
        const v = tw.getValue() ?? to;
        if (!ui.bar.active) return;
        ui.bar.width = ui.barW * (Math.max(0, v) / max);
        ui.bar.setFillStyle(color(v / max));
        ui.hpText?.setText(`${Math.round(Math.max(0, v))}/ ${max}`);
      },
      onComplete: () => { if (ui.bar.active) { ui.bar.width = ui.barW * (to / max); ui.bar.setFillStyle(color(to / max)); ui.hpText?.setText(`${to}/ ${max}`); } },
    });
  }

  private onMsg(m: ServerMsg) {
    if (m.t === 'dialog') {
      // Un error al elegir (sin objetos, no se puede huir...): se puede volver a elegir.
      this.chosen.clear();
      this.clearMenu();
      this.logText.setText(m.lines.join(' ').replace(/\[\[|\]\]/g, ''));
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

  /** Reproduce las líneas del registro una a una (con su texto y su animación) y después muestra el menú. */
  private pump() {
    if (this.playing) return;
    if (!this.queue.length) return this.showMenu();
    this.clearMenu();
    this.playing = true;
    void this.run(this.gen);
  }

  private async run(gen: number) {
    while (this.queue.length) {
      this.damageFirst();
      const line = this.queue.shift()!;
      try { await this.playLine(line); } catch (e) { console.error('combate', line, e); }
      if (gen !== this.gen) return;
    }
    this.playing = false;
    this.showMenu();
  }

  /**
   * El simulador dice «¡Es súper eficaz!» (o «golpe crítico») antes del daño; en los juegos primero baja la barra y
   * después sale el mensaje. Si el turno empieza por esos avisos seguidos de daño, el daño va delante.
   */
  private damageFirst() {
    const cmd = (l: string) => l.split('|')[1];
    const marks = ['-supereffective', '-resisted', '-crit'];
    if (!marks.includes(cmd(this.queue[0] ?? ''))) return;
    let n = 0;
    while (n < this.queue.length && (marks.includes(cmd(this.queue[n])) || cmd(this.queue[n]) === '-damage')) n++;
    const run = this.queue.splice(0, n);
    this.queue.unshift(...run.filter((l) => cmd(l) === '-damage'), ...run.filter((l) => cmd(l) !== '-damage'));
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => { if (ms <= 0) r(); else this.time.delayedCall(ms, () => r()); });
  }

  /** Espera `ms` o a que se pulse Aceptar (lo que antes pase). */
  private waitOrPress(ms: number): Promise<void> {
    return new Promise((done) => {
      const ev = this.time.delayedCall(Math.max(1, ms), () => { this.onPress = null; done(); });
      this.onPress = () => { ev.remove(false); this.onPress = null; done(); };
    });
  }

  /**
   * Escribe el texto letra a letra en la caja y lo deja el tiempo justo para leerlo (más cuanto más largo) o,
   * con «Texto de combate: Al pulsar», hasta que se pulse Aceptar. Pulsar mientras se escribe lo completa.
   * `hold`: 'read' (normal), 'short' (antes de una animación) o un mínimo en ms.
   */
  private async say(text: string, hold: 'read' | 'short' | number = 'read') {
    this.logText.setText(text); // ajusta el tamaño de la letra con el texto entero
    const full = this.logText.getWrappedText(text).join('\n');
    const raw = (s: string) => Phaser.GameObjects.Text.prototype.setText.call(this.logText, s);
    const per = (TEXT_MS[options.textSpeed] * 0.8) / this.speed;
    if (per > 0 && full.length > 3) {
      raw('');
      await new Promise<void>((done) => {
        let shown = 0;
        const ev = this.time.addEvent({
          delay: per, loop: true,
          callback: () => { shown += 1; raw(full.slice(0, shown)); if (shown >= full.length) { ev.remove(false); this.onPress = null; done(); } },
        });
        this.onPress = () => { ev.remove(false); raw(full); this.onPress = null; done(); };
      });
    }
    raw(full);
    if (hold === 'short') return this.wait(320 / this.speed);
    const auto = Math.max(typeof hold === 'number' ? hold : 0, 500 + 26 * full.length) / this.speed;
    if (options.battleText === 'press' && full !== '...') {
      this.moreArrow.setVisible(true);
      await new Promise<void>((done) => { this.onPress = () => { this.onPress = null; done(); }; });
      this.moreArrow.setVisible(false);
      return;
    }
    // Mantener Aceptar pulsado acelera los mensajes.
    await this.waitOrPress(full === '...' ? 420 / this.speed : this.controls.isDown('ok') ? auto * 0.3 : auto);
  }

  /** Dónde está un Pokémon en pantalla, para las animaciones. */
  private fxMon(side: 0 | 1, slot: number): FxMon | null {
    const ui = slot >= 0 ? this.ui[side][slot] : null;
    const p = this.pos(side, Math.max(0, slot));
    const sp = ui?.sprite.active ? ui.sprite : undefined;
    const h = sp && sp.visible ? Math.max(40, sp.displayHeight) : 80;
    return { x: sp?.x ?? p.x, y: (sp?.y ?? p.y) - h * 0.5, h, side, sprite: sp };
  }

  /** Ataque: el texto «¡X ha usado Y!» y, debajo, su animación sobre el objetivo (o sobre todos si es en área). */
  private async moveLine(parts: string[], text: string | null) {
    if (text) await this.say(text, options.battleAnims ? 'short' : 'read');
    if (!options.battleAnims || parts.some((p) => /^\[(still|notarget|miss)\]$/.test(p))) return;
    const d = dex()?.moves[toId(parts[2] ?? '')];
    if (!d) return;
    const u = who(parts[1]);
    const user = this.fxMon(u.side, u.slot);
    if (!user?.sprite) return;
    const foeSide = (1 - u.side) as 0 | 1;
    const spread = ['allAdjacentFoes', 'allAdjacent', 'all', 'foeSide'].includes(d.target);
    let targets: FxMon[] = [];
    if (spread) {
      targets = [0, 1].map((s) => this.fxMon(foeSide, s)).filter((t): t is FxMon => !!t?.sprite && t.sprite.alpha > 0);
      if (d.target === 'allAdjacent') { const ally = this.fxMon(u.side, 1 - u.slot); if (ally?.sprite && ally.sprite.alpha > 0 && this.latest.doubles) targets.push(ally); }
    } else if (parts[3]) {
      const t = who(parts[3]);
      const m = this.fxMon(t.side, t.slot);
      if (m?.sprite && !(t.side === u.side && t.slot === u.slot)) targets = [m];
    }
    const ms = playMove(this, { type: d.type, cat: d.cat, power: d.power, target: d.target }, user, targets, this.speed);
    this.animatedHit = d.cat !== 'Status';
    await this.wait(ms);
  }

  /** Reproduce una línea del registro: su animación y su texto. */
  private async playLine(line: string) {
    const parts = line.split('|').slice(1);
    const cmd = parts[0];
    const text = describe(line);
    const anim = options.battleAnims;
    const sp = this.speed;
    if (cmd === 'move') return this.moveLine(parts, text);
    if (cmd === 'switch' || cmd === 'drag') {
      const w = who(parts[1]);
      const mon = [...this.latest.allies, ...this.latest.foes].find((x) => x.uid === w.uid);
      const old = this.ui[w.side][w.slot];
      if (old) { old.sprite.destroy(); old.box.destroy(); }
      const [hp] = (parts[3] ?? '').split(' ')[0].split('/').map(Number);
      let t = 300 / sp;
      if (mon && w.slot >= 0) {
        const ui = this.makeMon(mon, w.side, w.slot, Number.isFinite(hp) ? hp : mon.hp);
        this.ui[w.side][w.slot] = ui;
        const fx = this.fxMon(w.side, w.slot);
        if (anim && fx) {
          if (w.side === 1 && !this.latest.trainer) {
            // Pokémon salvaje: aparece desde la sombra.
            ui.sprite.setTint(0x202028);
            this.time.delayedCall(380 / sp, () => ui.sprite.active && ui.sprite.clearTint());
            t = 420 / sp;
          } else t = playSendOut(this, { ...fx, sprite: ui.sprite }, sp);
        }
      }
      await Promise.all([this.wait(t), text ? this.say(text) : null]);
      return;
    }
    if (cmd === '-damage' || cmd === '-heal' || cmd === '-sethp') {
      const w = who(parts[1]);
      const [hp, max] = (parts[2]?.split(' ')[0] ?? '0').split('/').map(Number);
      const ui = w.slot >= 0 ? this.ui[w.side][w.slot] : null;
      if (!ui) return;
      const before = ui.hpNow;
      const fx = this.fxMon(w.side, w.slot);
      let t = 0;
      if (cmd === '-damage' && !this.animatedHit) {
        // Daño sin animación de ataque (veneno, quemadura, retroceso...): parpadeo y, si viene de un estado, su efecto.
        const from = parts.find((p) => p.startsWith('[from]')) ?? '';
        if (anim && fx && /psn|tox|brn/.test(from)) t = playStatus(this, fx, /brn/.test(from) ? 'brn' : 'psn', sp);
        this.tweens.add({ targets: ui.sprite, alpha: 0.2, yoyo: true, repeat: 2, duration: 60 / sp });
      }
      if (cmd === '-heal' && anim && fx) t = playHeal(this, fx, sp);
      this.animatedHit = false;
      const drain = Math.min(1100, Math.max(320, (Math.abs(before - hp) / (max || ui.maxhp)) * 1300)) / sp;
      this.setHp(ui, hp, max || ui.maxhp, drain);
      await this.wait(Math.max(drain, t) + 120 / sp);
      if (text) await this.say(text);
      return;
    }
    if (cmd === 'faint') {
      const w = who(parts[1]);
      const ui = this.ui[w.side][w.slot];
      if (ui) {
        this.tweens.add({ targets: ui.sprite, y: ui.sprite.y + 40, alpha: 0, duration: 420 / sp });
        this.time.delayedCall(450 / sp, () => ui.box.setVisible(false));
        await this.wait(480 / sp);
      }
      if (text) await this.say(text);
      return;
    }
    if (cmd === '-boost' || cmd === '-unboost' || cmd === '-status' || cmd === '-crit' || cmd === '-weather') {
      let t = 0;
      if (anim) {
        if (cmd === '-crit') t = playCrit(this, sp);
        else if (cmd === '-weather') t = parts[1] && parts[1] !== 'none' ? playWeather(this, parts[1], sp) : 0;
        else {
          const w = who(parts[1]);
          const fx = this.fxMon(w.side, w.slot);
          if (fx?.sprite) t = cmd === '-status' ? playStatus(this, fx, parts[2], sp) : playBoost(this, fx, cmd === '-boost', sp);
        }
      }
      await Promise.all([this.wait(t), text ? this.say(text) : null]);
      return;
    }
    if (cmd === 'mint-exp') {
      // La barra de experiencia se llena (y se vacía al subir de nivel).
      const ui = this.allyUi(parts[1]);
      if (ui?.exp) {
        ui.exp.width = ui.expW * Number(parts[2]);
        this.tweens.add({ targets: ui.exp, width: ui.expW * Number(parts[3]), duration: 800 / sp });
        await this.wait(850 / sp);
      }
      return;
    }
    if (cmd === 'mint-level') {
      // Sube de nivel en el propio combate: nivel, PS y la ventana con las características nuevas.
      const ui = this.allyUi(parts[1]);
      if (ui) {
        ui.lv.setText(`Nv${parts[2]}`);
        ui.maxhp = Number(parts[4]);
        this.setHp(ui, Number(parts[3]), ui.maxhp);
        this.tweens.add({ targets: ui.sprite, scaleX: ui.sprite.scaleX * 1.08, scaleY: ui.sprite.scaleY * 1.08, yoyo: true, duration: 150 / sp });
        if (anim) { const fx = this.fxMon(0, this.ui[0].indexOf(ui)); if (fx) playBoost(this, fx, true, sp); }
        this.showStatGains(parts[5].split(',').map(Number), parts[6].split(',').map(Number));
        await this.wait(200 / sp);
      }
      return;
    }
    if (cmd === '-message' && /ha lanzado una (.+)!$/.test(parts[1] ?? '')) {
      const t = this.throwBall(/ha lanzado una (.+)!$/.exec(parts[1])![1]);
      await Promise.all([this.wait(t), text ? this.say(text) : null]);
      return;
    }
    if (cmd === '-message' && parts[1] === '...' && this.catching) {
      // Cada sacudida de la Poké Ball.
      const ball = this.catching.ball;
      this.tweens.add({ targets: ball, angle: { from: -28, to: 28 }, yoyo: true, duration: 160 / sp, onComplete: () => ball.setAngle(0) });
    } else if (cmd === '-message' && this.catching && /se ha escapado|Parecía que lo tenías|Casi lo consigues|Casi lo atrapas|no sirve aquí/.test(parts[1] ?? '')) {
      // Se escapa: la Poké Ball se abre con un destello y el Pokémon vuelve a salir.
      const { ball, ui, scale } = this.catching;
      this.catching = null;
      this.flash(ball.x, ball.y);
      ball.destroy();
      if (ui?.sprite.active) this.tweens.add({ targets: ui.sprite, scale, alpha: 1, duration: 250 / sp });
    } else if (cmd === '-message' && /¡Ya está! ¡.+ atrapado!/.test(parts[1] ?? '')) {
      // Captura: la Poké Ball se queda quieta, salen estrellitas y desaparece.
      if (this.catching) {
        const { ball } = this.catching;
        this.catching = null;
        for (let k = 0; k < 3; k++) {
          const star = this.add.star(ball.x, ball.y - 6, 5, 3, 7, 0xffe040).setDepth(30);
          this.tweens.add({ targets: star, x: ball.x + (k - 1) * 30, y: ball.y - 40, alpha: 0, angle: 180, duration: 700 / sp, onComplete: () => star.destroy() });
        }
        this.tweens.add({ targets: ball, alpha: 0, delay: 900 / sp, duration: 300, onComplete: () => ball.destroy() });
      }
      for (const ui of this.ui[1]) if (ui && !this.latest.foes.some((f) => f.uid === ui.uid)) { ui.sprite.setAlpha(0); ui.box.setVisible(false); }
    }
    if (text) await this.say(text, /ha subido al nivel/.test(text) ? 2600 : 'read');
  }

  /** Poké Ball en vuelo (captura en curso): el Pokémon salvaje está dentro. */
  private catching: { ball: Phaser.GameObjects.Container; ui: MonUi | null; scale: number } | null = null;

  /** Dibuja una Poké Ball (la Super y la Ultra con sus colores) como un contenedor. */
  private ballGraphic(item: string) {
    const top = /Super/.test(item) ? 0x3878e8 : /Ultra/.test(item) ? 0x303030 : /Master/.test(item) ? 0x8040c0 : 0xe83030;
    const g = this.add.graphics();
    g.fillStyle(0x202020, 1); g.fillCircle(0, 0, 12);
    g.fillStyle(top, 1); g.slice(0, 0, 10.5, Math.PI, 0, false); g.fillPath();
    if (/Ultra/.test(item)) { g.fillStyle(0xf8d030, 1); g.fillRect(-9, -7, 5, 4); g.fillRect(4, -7, 5, 4); }
    g.fillStyle(0xf8f8f8, 1); g.slice(0, 0, 10.5, 0, Math.PI, false); g.fillPath();
    g.fillStyle(0x202020, 1); g.fillRect(-11, -1.5, 22, 3);
    g.fillStyle(0xf8f8f8, 1); g.fillCircle(0, 0, 3.5);
    g.lineStyle(1.5, 0x202020, 1); g.strokeCircle(0, 0, 3.5);
    return this.add.container(0, 0, [g]).setDepth(30);
  }

  private flash(x: number, y: number) {
    const f = this.add.circle(x, y, 10, 0xffffff, 0.9).setDepth(31);
    this.tweens.add({ targets: f, scale: 4, alpha: 0, duration: 300 / this.speed, onComplete: () => f.destroy() });
  }

  /** Lanzamiento: la Poké Ball vuela en arco, el Pokémon entra en ella con un destello y la bola cae al suelo. */
  private throwBall(item: string): number {
    const ui = this.ui[1].find((u) => u && u.sprite.active && u.sprite.alpha > 0) ?? null;
    if (!ui) return 0;
    const ball = this.ballGraphic(item);
    const sx = 60, sy = 300, tx = ui.sprite.x, ty = ui.sprite.y - ui.sprite.displayHeight * 0.55;
    ball.setPosition(sx, sy);
    const scale = ui.sprite.scale;
    this.catching = { ball, ui, scale };
    const d = 520 / this.speed;
    this.tweens.addCounter({
      from: 0, to: 1, duration: d,
      onUpdate: (tw) => { const t = tw.getValue() ?? 0; ball.setPosition(sx + (tx - sx) * t, sy + (ty - sy) * t - Math.sin(t * Math.PI) * 120); ball.setAngle(t * 720); },
      onComplete: () => {
        ball.setAngle(0);
        this.flash(tx, ty);
        this.tweens.add({ targets: ui.sprite, scale: 0, alpha: 0, duration: 220 / this.speed });
        this.tweens.add({ targets: ball, y: ui.sprite.y - 10, delay: 260 / this.speed, duration: 260 / this.speed, ease: 'Bounce.out' });
      },
    });
    return d + 600 / this.speed;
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
    if (this.playing) {
      if (this.controls.pressed('ok') || this.controls.pressed('back')) this.onPress?.();
      return;
    }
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
      this.setMessageWidth(W - 200);
      const grid = new Grid(this, [{ x: W - 186, y: BOX_Y + 26, w: 176, h: 44, label: 'CONTINUAR', color: 0x3080e0 }], { pick: () => this.close(), back: () => this.close() }, 22);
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
    this.setMessageWidth(W - 262);
    this.logText.setText(`¿Qué hará ${monName(mon)}?`);
    const x0 = W - 254, y0 = BOX_Y + 4;
    const colors = [0xe04058, 0xf0a020, 0x40c040, 0x3080e0];
    const cell = (i: number, text: string, disabled = false): Cell => ({ x: x0 + (i % 2) * 126, y: y0 + Math.floor(i / 2) * 45, w: 122, h: 42, label: text, color: colors[i], disabled });
    const grid = new Grid(this, [cell(0, 'LUCHAR'), cell(1, 'MOCHILA'), cell(2, 'POKÉMON'), cell(3, 'HUIR', !canRun)], {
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
    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.55); panel.fillRoundedRect(W - 150, y0, 146, 92, 8);
    panel.lineStyle(2, 0xffffff, 0.7); panel.strokeRoundedRect(W - 150, y0, 146, 92, 8);
    this.menu.add(panel);
    const info = label(this, W - 138, y0 + 8, '', 18, C.light, { lineSpacing: 4, stroke: '#000000', strokeThickness: 3 });
    const typePill = this.add.graphics();
    this.menu.add([typePill, info]);
    const cw = (W - 164) / 2;
    const cells: Cell[] = mon.moves.map((mv, i) => ({
      x: 6 + (i % 2) * (cw + 4), y: y0 + Math.floor(i / 2) * 47, w: cw, h: 45,
      label: moveName(mv.id), sub: `PP ${mv.pp}/${mv.maxpp}`, disabled: mv.pp <= 0 || mv.disabled, color: TYPE_COLORS[mv.type] ?? 0x8090a0,
    }));
    const describeMove = (i: number) => {
      const mv = mon.moves[i];
      if (!mv) return;
      typePill.clear();
      typePill.fillStyle(TYPE_COLORS[mv.type] ?? 0x8090a0, 1); typePill.fillRoundedRect(W - 140, y0 + 8, 126, 24, 6);
      typePill.lineStyle(2, 0xffffff, 1); typePill.strokeRoundedRect(W - 140, y0 + 8, 126, 24, 6);
      const h = hint(mv.type);
      const pow = mv.category === 'Status' ? 'Estado' : mv.power ? `${mv.category === 'Special' ? 'Esp.' : 'Fís.'} ${mv.power}` : '—';
      info.setText(`${typeName(mv.type).toUpperCase()}\n${pow}\n${h || `PP ${mv.pp}/${mv.maxpp}`}`);
      info.setPosition(W - 77, y0 + 10).setOrigin(0.5, 0).setAlign('center');
      info.setColor(h === '¡Súper eficaz!' ? '#ffd040' : h === 'Poco eficaz' || h === 'No afecta' ? '#c0c0c0' : C.light);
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
    }, 19);
    this.setGridKeep(grid);
    describeMove(0);
  }

  private bagMenu(slot: number) {
    const b = this.latest;
    const bag = session.me.bag;
    const ids = Object.keys(bag).filter((id) => {
      const k = ITEMS[id]?.kind;
      return bag[id] > 0 && (k === 'heal' || k === 'status' || k === 'revive' || k === 'pp' || k === 'battle' || (k === 'ball' && b.kind === 'wild'));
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
      if (ITEMS[id].kind === 'battle') {
        // Objetos de combate (Ataque X...): para el Pokémon que está luchando en este hueco.
        const here = b.allies.find((m) => m.active === slot);
        return here?.uid ? this.send(slot, { kind: 'item', item: id, uid: here.uid }) : undefined;
      }
      const mons = b.allies.filter((m) => m.owner === session.you);
      this.logText.setText(`¿En quién usar ${itemName(id)}?`);
      this.setList([...mons.map((m) => ({ label: monName(m), right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}` })), { label: 'Atrás' }],
        (j) => (j < mons.length ? this.send(slot, { kind: 'item', item: id, uid: mons[j].uid! }) : this.bagMenu(slot)), () => this.bagMenu(slot), undefined, 5);
    }, () => this.showMenu(), (i) => { const id = ids[i]; this.logText.setText(id ? describeItem(id) : 'Volver.'); });
  }

  private partyMenu(slot: number, forced: boolean) {
    const b = this.latest;
    const anyMine = b.allies.some((m) => m.owner === session.you && m.active < 0 && !m.fainted);
    const mons = b.allies.filter((m) => (anyMine ? m.owner === session.you : true) && m.active < 0);
    this.setList([...mons.map((m) => ({ label: `${monName(m)} Nv.${m.level}`, right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}`, disabled: m.fainted })), ...(forced ? [] : [{ label: 'Atrás' }])],
      (j) => {
        const m = mons[j];
        if (!m) return this.showMenu();
        if (m.fainted) return;
        this.send(slot, { kind: 'switch', uid: m.uid! });
      }, forced ? undefined : () => this.showMenu(), undefined, 6);
    // El cursor empieza en el primero que puede luchar.
    const first = mons.findIndex((m) => !m.fainted);
    if (first > 0 && this.mode.kind === 'list') { this.mode.list.index = first; this.mode.list.render(); }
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
