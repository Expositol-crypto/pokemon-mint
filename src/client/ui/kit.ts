// Piezas de interfaz comunes, al estilo de los Pokémon clásicos (y del Añil, hecho con Essentials):
// ventanas blancas con borde azul, texto gris oscuro con sombra, cursor ▶ y letra "Power Clear".
import Phaser from 'phaser';
import { TEXT_MS, options } from '../options';
import type { Controls } from './controls';
import { speciesName } from '../../shared/content';

/**
 * Las pantallas de interfaz se diseñan a 512x384 (la resolución de Pokémon Essentials) y se ven
 * a 1,25x en un juego de 640x480. El mundo se dibuja al doble (casillas de 32 px) a 640x480,
 * así se ven 20x15 casillas: la cámara queda un poco más lejos que en Essentials.
 */
export const W = 512, H = 384;
export const GW = 640, GH = 480;
export const UI_ZOOM = GW / W;

/** Cámara de una escena de interfaz: dibuja en coordenadas de 512x384 y las amplía. */
export function uiCamera(scene: Phaser.Scene) {
  scene.cameras.main.setOrigin(0, 0).setZoom(UI_ZOOM).setScroll(0, 0);
}

export const FONT_FAMILY = '"Power Clear", "Trebuchet MS", sans-serif';
export const FONT = { fontFamily: FONT_FAMILY, resolution: 3 } as const;

export const C = {
  // ventanas claras
  win: 0xf8f8f8, winBorder: 0x5a6b8c, winInner: 0xa8c0e0,
  text: '#404040', shadow: '#c8c8c8',
  // paneles azules (pantalla de equipo)
  panel: 0x2a6fb0, panelDark: 0x1d4f86, panelSel: 0x58a8e8, panelBorder: 0xd8f0ff, panelSelBorder: 0xff6040,
  panelFaint: 0x8a3030, panelFaintSel: 0xc05050,
  light: '#ffffff', lightShadow: '#304060',
  bg: 0x10314f,
  accent: '#2060c0', dim: '#7a7a7a', bad: '#d03030', good: '#20a040', warn: '#d07000',
};

/** Ventana blanca de Pokémon con doble borde. */
export function windowBox(scene: Phaser.Scene, x: number, y: number, w: number, h: number) {
  const g = scene.add.graphics();
  g.fillStyle(C.winBorder, 1); g.fillRoundedRect(x, y, w, h, 8);
  g.fillStyle(C.winInner, 1); g.fillRoundedRect(x + 3, y + 3, w - 6, h - 6, 6);
  g.fillStyle(C.win, 1); g.fillRoundedRect(x + 6, y + 6, w - 12, h - 12, 4);
  return g;
}

/** Panel azul (equipo, datos...). */
export function bluePanel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, opts: { sel?: boolean; faint?: boolean; cut?: number; empty?: boolean; swap?: boolean } = {}) {
  const g = scene.add.graphics();
  const cut = opts.cut ?? 12;
  if (opts.empty) {
    g.fillStyle(0x000000, 0.25);
    g.fillPoints([
      new Phaser.Math.Vector2(x + cut, y), new Phaser.Math.Vector2(x + w, y), new Phaser.Math.Vector2(x + w, y + h - cut),
      new Phaser.Math.Vector2(x + w - cut, y + h), new Phaser.Math.Vector2(x, y + h), new Phaser.Math.Vector2(x, y + cut),
    ], true);
    return g;
  }
  const fill = opts.faint ? (opts.sel ? C.panelFaintSel : C.panelFaint) : opts.sel ? C.panelSel : C.panel;
  const shape = (inset: number) => [
    new Phaser.Math.Vector2(x + cut + inset, y + inset), new Phaser.Math.Vector2(x + w - inset, y + inset),
    new Phaser.Math.Vector2(x + w - inset, y + h - cut - inset), new Phaser.Math.Vector2(x + w - cut - inset, y + h - inset),
    new Phaser.Math.Vector2(x + inset, y + h - inset), new Phaser.Math.Vector2(x + inset, y + cut + inset),
  ];
  g.fillStyle(opts.swap ? 0x60e060 : opts.sel ? C.panelSelBorder : C.panelBorder, 1); g.fillPoints(shape(0), true);
  g.fillStyle(fill, 1); g.fillPoints(shape(3), true);
  g.fillStyle(0xffffff, 0.12); g.fillRect(x + 6, y + 5, w - 12, (h - 10) / 2);
  return g;
}

/** Fondo de pantalla de menú (azul con cuadrícula suave). */
export function screenBg(scene: Phaser.Scene) {
  const g = scene.add.graphics();
  g.fillGradientStyle(0x1b5e9a, 0x1b5e9a, 0x0d2d4e, 0x0d2d4e, 1);
  g.fillRect(0, 0, W, H);
  g.lineStyle(1, 0xffffff, 0.06);
  for (let x = 0; x < W; x += 16) g.lineBetween(x, 0, x, H);
  for (let y = 0; y < H; y += 16) g.lineBetween(0, y, W, y);
  return g;
}

/** Texto con la sombra de los juegos. Gris sobre ventana blanca; blanco (C.light) sobre panel azul. */
export function label(scene: Phaser.Scene, x: number, y: number, str: string, size = 22, color: string = C.text, extra: Phaser.Types.GameObjects.Text.TextStyle = {}) {
  const light = color === C.light || color === '#fff' || color === '#ffffff';
  return scene.add.text(x, y, str, {
    ...FONT, fontSize: `${size}px`, color,
    shadow: { offsetX: 2, offsetY: 2, color: light ? C.lightShadow : C.shadow, fill: true, blur: 0 },
    ...extra,
  });
}

/** Barra de PS o de experiencia. */
export function bar(scene: Phaser.Scene, x: number, y: number, w: number, ratio: number, kind: 'hp' | 'exp' = 'hp') {
  const g = scene.add.graphics();
  const r = Math.max(0, Math.min(1, ratio));
  g.fillStyle(0x303030, 1); g.fillRect(x, y, w, 8);
  g.fillStyle(0x505050, 1); g.fillRect(x + 2, y + 2, w - 4, 4);
  const color = kind === 'exp' ? 0x40a8f8 : r > 0.5 ? 0x58e070 : r > 0.2 ? 0xf8d038 : 0xf05038;
  g.fillStyle(color, 1); g.fillRect(x + 2, y + 2, Math.round((w - 4) * r), 4);
  return g;
}

export interface ListItem { label: string; sub?: string; right?: string; color?: string; disabled?: boolean }

/** Lista con cursor ▶ (teclado, mando y ratón). Desplaza sola si hay más filas de las que caben. */
export class ListMenu {
  index = 0;
  private top = 0;
  private objs: Phaser.GameObjects.GameObject[] = [];
  private items: ListItem[] = [];
  readonly container: Phaser.GameObjects.Container;

  constructor(
    private scene: Phaser.Scene,
    private box: { x: number; y: number; w: number; rows: number; rowH?: number; size?: number; light?: boolean },
    items: ListItem[],
    private on: { pick: (i: number) => void; back?: () => void; move?: (i: number) => void },
  ) {
    this.container = scene.add.container(0, 0);
    this.setItems(items);
  }

  get rowH() { return this.box.rowH ?? 30; }

  setItems(items: ListItem[], keepIndex = true) {
    this.items = items;
    if (!keepIndex) { this.index = 0; this.top = 0; }
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    this.render();
  }

  render() {
    for (const o of this.objs) o.destroy();
    this.objs = [];
    const { x, y, w, rows } = this.box;
    const rh = this.rowH;
    const size = this.box.size ?? 22;
    const base = this.box.light ? C.light : C.text;
    if (this.index < this.top) this.top = this.index;
    if (this.index >= this.top + rows) this.top = this.index - rows + 1;
    const end = Math.min(this.items.length, this.top + rows);
    for (let i = this.top; i < end; i++) {
      const it = this.items[i];
      const ry = y + (i - this.top) * rh;
      const sel = i === this.index;
      const hit = this.scene.add.rectangle(x, ry, w, rh, 0x000000, 0.001).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => { if (this.index !== i) { this.index = i; this.render(); this.on.move?.(i); } });
      hit.on('pointerdown', () => { this.index = i; this.on.pick(i); });
      const color = it.disabled ? C.dim : it.color ?? base;
      const ty = ry + (it.sub ? 0 : Math.round((rh - size) / 2) - 1);
      this.objs.push(hit);
      if (sel) this.objs.push(label(this.scene, x + 2, ty, '▶', size, base));
      this.objs.push(label(this.scene, x + size, ty, it.label, size, color));
      if (it.sub) this.objs.push(label(this.scene, x + size + 8, ry + size, it.sub, Math.round(size * 0.75), this.box.light ? C.light : C.dim));
      if (it.right) this.objs.push(label(this.scene, x + w - 4, ty, it.right, size, color).setOrigin(1, 0));
    }
    if (this.top > 0) this.objs.push(label(this.scene, x + w - 14, y - 16, '▲', 14, base));
    if (end < this.items.length) this.objs.push(label(this.scene, x + w - 14, y + rows * rh - 6, '▼', 14, base));
    this.container.add(this.objs);
  }

  update(c: Controls, time: number) {
    if (!this.items.length) { if (c.pressed('back')) this.on.back?.(); return; }
    if (c.repeat('down', time)) { this.index = (this.index + 1) % this.items.length; this.render(); this.on.move?.(this.index); }
    else if (c.repeat('up', time)) { this.index = (this.index - 1 + this.items.length) % this.items.length; this.render(); this.on.move?.(this.index); }
    else if (c.pressed('ok')) this.on.pick(this.index);
    else if (c.pressed('back')) this.on.back?.();
  }

  destroy() { this.container.destroy(); }
}

/** Reduce la letra de un texto hasta que quepa en su recuadro (alto máximo). */
export function fitText(t: Phaser.GameObjects.Text, maxH: number, base: number, min = 14) {
  let size = base;
  t.setFontSize(size);
  while (t.height > maxH && size > min) { size -= 1; t.setFontSize(size); }
  return t;
}
/** Hace que un texto se ajuste solo a su recuadro cada vez que cambia. */
export function autoFit(t: Phaser.GameObjects.Text, maxH: number, base: number) {
  const set = t.setText.bind(t);
  (t as { setText: (v: string | string[]) => Phaser.GameObjects.Text }).setText = (v) => { set(v); return fitText(t, maxH, base); };
  return t;
}

/** Nombre de un Pokémon: su mote si tiene, si no el de la especie. */
export const monName = (m: { species: string; nickname?: string }) => m.nickname || speciesName(m.species);

/** Color de lo que se recibe (objetos, Pokémon): en los textos va entre [[ ]]. */
export const HIGHLIGHT = { color: '#2858c8', shadow: '#a8c0f0' };
/** Quita las marcas [[ ]] de un texto (para sitios sin colores). */
export const plain = (s: string) => s.replace(/\[\[|\]\]/g, '');

/**
 * Caja de diálogo con el texto letra a letra. Lo que va entre [[ ]] sale de otro color: las palabras se
 * colocan una a una (con salto de línea propio) para poder pintar cada trozo con su color.
 */
export class Dialog {
  private box?: Phaser.GameObjects.Container;
  private words: { obj: Phaser.GameObjects.Text; text: string; start: number }[] = [];
  private lines: string[] = [];
  private total = 0;
  private shown = 0;
  private timer?: Phaser.Time.TimerEvent;
  private done?: () => void;

  constructor(private scene: Phaser.Scene, private depth = 200000) {}

  get open() { return !!this.box; }

  show(lines: string[], done?: () => void) {
    this.close();
    this.lines = lines.filter((l) => l.trim().length);
    this.done = done;
    if (!this.lines.length) { done?.(); return; }
    this.box = this.scene.add.container(0, 0).setDepth(this.depth).setScrollFactor(0);
    this.box.add(windowBox(this.scene, 4, H - 100, W - 8, 96));
    const hint = label(this.scene, W - 34, H - 34, '▼', 16, C.text);
    this.scene.tweens.add({ targets: hint, y: H - 30, yoyo: true, repeat: -1, duration: 300 });
    const hit = this.scene.add.rectangle(0, H - 100, W, 100, 0, 0.001).setOrigin(0).setInteractive();
    hit.on('pointerdown', () => this.advance());
    this.box.add([hint, hit]);
    this.next();
  }

  private static space = 0;
  private spaceWidth() {
    if (!Dialog.space) {
      const a = label(this.scene, 0, 0, 'a a', 24), bb = label(this.scene, 0, 0, 'aa', 24);
      Dialog.space = Math.max(6, a.width - bb.width + 2);
      a.destroy(); bb.destroy();
    }
    return Dialog.space;
  }

  /**
   * Coloca las palabras de una línea (con sus colores) dentro de la caja. Caben dos renglones: lo que
   * sobra pasa a una página siguiente (como en los juegos), así el texto nunca se sale del recuadro.
   */
  private layout(line: string) {
    for (const w of this.words) w.obj.destroy();
    this.words = [];
    const toks: { text: string; hi: boolean }[] = [];
    line.split(/(\[\[.*?\]\])/).forEach((part) => {
      if (!part) return;
      const hi = part.startsWith('[[') && part.endsWith(']]');
      for (const t of (hi ? part.slice(2, -2) : part).split(/(\s+)/)) if (t) toks.push({ text: t, hi });
    });
    const x0 = 24, y0 = H - 86, maxW = W - 64, lineH = 30, maxLines = 2;
    let x = x0, row = 0, count = 0;
    for (let i = 0; i < toks.length; i++) {
      const tok = toks[i];
      const space = /^\s+$/.test(tok.text);
      if (space && x === x0) continue;
      const w = space ? this.spaceWidth() * tok.text.length : this.measure(tok.text);
      if (!space && x + w > x0 + maxW && x > x0) {
        row++; x = x0;
        if (row >= maxLines) {
          // El resto va a la página siguiente (conservando los colores).
          let rest = '', open = false;
          for (const t of toks.slice(i)) {
            if (t.hi && !open) { rest += '[['; open = true; }
            if (!t.hi && open) { rest += ']]'; open = false; }
            rest += t.text;
          }
          if (open) rest += ']]';
          this.lines.unshift(rest.trimStart());
          break;
        }
      }
      const obj = label(this.scene, x, y0 + row * lineH, space ? '' : tok.text, 24, tok.hi ? HIGHLIGHT.color : C.text,
        tok.hi ? { shadow: { offsetX: 2, offsetY: 2, color: HIGHLIGHT.shadow, fill: true, blur: 0 } } : {});
      this.box!.add(obj);
      this.words.push({ obj, text: space ? '' : tok.text, start: count });
      count += space ? 0 : tok.text.length;
      x += w;
    }
    this.total = count;
  }

  private measure(text: string) {
    const t = label(this.scene, 0, 0, text, 24);
    const w = t.width - 2;
    t.destroy();
    return w;
  }

  private render() {
    for (const w of this.words) w.obj.setText(w.text.slice(0, Math.max(0, this.shown - w.start)));
  }

  private next() {
    const line = this.lines.shift();
    if (line === undefined) { const d = this.done; this.close(); d?.(); return; }
    this.layout(line);
    this.shown = 0;
    this.timer?.remove();
    const ms = TEXT_MS[options.textSpeed];
    if (!ms) { this.shown = this.total; this.render(); return; }
    this.render();
    this.timer = this.scene.time.addEvent({
      delay: ms, repeat: this.total - 1, callback: () => { this.shown++; this.render(); },
    });
  }

  advance() {
    if (!this.box) return;
    if (this.shown < this.total) { this.timer?.remove(); this.shown = this.total; this.render(); return; }
    this.next();
  }

  update(c: Controls) {
    if (this.box && (c.pressed('ok') || c.pressed('back'))) this.advance();
  }

  close() {
    this.timer?.remove();
    this.box?.destroy();
    this.box = undefined;
    this.words = [];
  }
}

/** Icono pequeño de un Pokémon (sprite de menú de PokéAPI, se carga en segundo plano). */
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const ICONS = `${SPRITES}/versions/generation-vii/icons`; // iconos hasta el n.º 807; después, el sprite reducido
export function monIcon(scene: Phaser.Scene, x: number, y: number, num: number, parent?: Phaser.GameObjects.Container, scale = 1) {
  const key = `icon.${num}`;
  const img = scene.add.image(x, y, '__DEFAULT').setVisible(false);
  parent?.add(img);
  const small = num > 807;
  const show = () => { if (img.active) img.setTexture(key).setVisible(true).setScale((small ? 0.4 : 1) * scale); };
  if (scene.textures.exists(key)) show();
  else {
    scene.load.image(key, small ? `${SPRITES}/${num}.png` : `${ICONS}/${num}.png`);
    scene.load.once(`filecomplete-image-${key}`, show);
    if (!scene.load.isLoading()) scene.load.start();
  }
  return img;
}
