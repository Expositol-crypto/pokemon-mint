// Piezas de interfaz comunes (estilo del menú del Añil: paneles oscuros con acento menta).
import Phaser from 'phaser';
import { TEXT_MS, options } from '../options';
import type { Controls } from './controls';

export const FONT = { fontFamily: 'monospace', resolution: 3 } as const;
export const C = {
  bg: 0x0f1c26, panel: 0x182b38, panel2: 0x213b4b, border: 0x5ee6a8, sel: 0x2f6b58, selBorder: 0x8ff3c6,
  text: '#ffffff', dim: '#9fb3c0', accent: '#5ee6a8', warn: '#ffb35c', bad: '#ff7a7a', good: '#7dff9a',
};
export const W = 480, H = 320;

export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, fill = C.panel, alpha = 0.96) {
  const g = scene.add.graphics();
  g.fillStyle(fill, alpha);
  g.fillRoundedRect(x, y, w, h, 6);
  g.lineStyle(2, C.border, 1);
  g.strokeRoundedRect(x, y, w, h, 6);
  return g;
}

export function label(scene: Phaser.Scene, x: number, y: number, str: string, size = 10, color: string = C.text, extra: Phaser.Types.GameObjects.Text.TextStyle = {}) {
  return scene.add.text(x, y, str, { ...FONT, fontSize: `${size}px`, color, ...extra });
}

/** Barra de vida o de experiencia. */
export function bar(scene: Phaser.Scene, x: number, y: number, w: number, ratio: number, kind: 'hp' | 'exp' = 'hp') {
  const g = scene.add.graphics();
  g.fillStyle(0x0a0a0a, 1);
  g.fillRect(x, y, w, 5);
  const r = Math.max(0, Math.min(1, ratio));
  const color = kind === 'exp' ? 0x4aa8ff : r > 0.5 ? 0x48d048 : r > 0.2 ? 0xf8c030 : 0xe04040;
  g.fillStyle(color, 1);
  g.fillRect(x + 1, y + 1, Math.round((w - 2) * r), 3);
  return g;
}

export interface ListItem { label: string; sub?: string; right?: string; color?: string; disabled?: boolean }

/**
 * Lista navegable con teclado, mando y ratón. Desplaza sola si hay más filas de las que caben.
 */
export class ListMenu {
  index = 0;
  private top = 0;
  private objs: Phaser.GameObjects.GameObject[] = [];
  private items: ListItem[] = [];
  readonly container: Phaser.GameObjects.Container;

  constructor(
    private scene: Phaser.Scene,
    private box: { x: number; y: number; w: number; rows: number; rowH?: number },
    items: ListItem[],
    private on: { pick: (i: number) => void; back?: () => void; move?: (i: number) => void },
  ) {
    this.container = scene.add.container(0, 0);
    this.setItems(items);
  }

  get rowH() { return this.box.rowH ?? 18; }

  setItems(items: ListItem[], keepIndex = true) {
    this.items = items;
    if (!keepIndex) this.index = 0;
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    this.render();
  }

  render() {
    for (const o of this.objs) o.destroy();
    this.objs = [];
    const { x, y, w, rows } = this.box;
    const rh = this.rowH;
    if (this.index < this.top) this.top = this.index;
    if (this.index >= this.top + rows) this.top = this.index - rows + 1;
    const end = Math.min(this.items.length, this.top + rows);
    for (let i = this.top; i < end; i++) {
      const it = this.items[i];
      const ry = y + (i - this.top) * rh;
      const sel = i === this.index;
      const bg = this.scene.add.rectangle(x, ry, w, rh - 2, sel ? C.sel : 0x000000, sel ? 1 : 0.001).setOrigin(0)
        .setInteractive({ useHandCursor: true });
      if (sel) bg.setStrokeStyle(1, C.selBorder);
      bg.on('pointerover', () => { if (this.index !== i) { this.index = i; this.render(); this.on.move?.(i); } });
      bg.on('pointerdown', () => { this.index = i; this.on.pick(i); });
      const color = it.disabled ? C.dim : it.color ?? C.text;
      const subY = it.sub ? 1 : Math.round((rh - 2 - 11) / 2);
      const t = label(this.scene, x + 6, ry + subY, `${sel ? '▶ ' : '  '}${it.label}`, 10, color);
      this.objs.push(bg, t);
      if (it.sub) this.objs.push(label(this.scene, x + 18, ry + 12, it.sub, 8, C.dim));
      if (it.right) this.objs.push(label(this.scene, x + w - 6, ry + subY, it.right, 10, color).setOrigin(1, 0));
    }
    if (this.top > 0) this.objs.push(label(this.scene, x + w - 10, y - 9, '▲', 8, C.accent));
    if (end < this.items.length) this.objs.push(label(this.scene, x + w - 10, y + rows * rh - 4, '▼', 8, C.accent));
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

/**
 * Cuadro de diálogo abajo de la pantalla. Escribe el texto letra a letra (velocidad en Opciones);
 * Aceptar pasa a la siguiente línea.
 */
export class Dialog {
  private box?: Phaser.GameObjects.Container;
  private text?: Phaser.GameObjects.Text;
  private lines: string[] = [];
  private full = '';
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
    this.box.add(panel(this.scene, 8, H - 66, W - 16, 58, C.bg, 0.95));
    this.text = label(this.scene, 20, H - 58, '', 11, C.text, { wordWrap: { width: W - 48 }, lineSpacing: 3 });
    const hint = label(this.scene, W - 22, H - 20, '▼', 9, C.accent);
    this.scene.tweens.add({ targets: hint, alpha: 0.2, yoyo: true, repeat: -1, duration: 400 });
    const hit = this.scene.add.rectangle(8, H - 66, W - 16, 58, 0, 0.001).setOrigin(0).setInteractive();
    hit.on('pointerdown', () => this.advance());
    this.box.add([this.text, hint, hit]);
    this.next();
  }

  private next() {
    const line = this.lines.shift();
    if (line === undefined) { const d = this.done; this.close(); d?.(); return; }
    this.full = line;
    this.shown = 0;
    this.timer?.remove();
    const ms = TEXT_MS[options.textSpeed];
    if (!ms) { this.shown = line.length; this.text!.setText(line); return; }
    this.text!.setText('');
    this.timer = this.scene.time.addEvent({
      delay: ms, repeat: line.length - 1, callback: () => { this.shown++; this.text?.setText(this.full.slice(0, this.shown)); },
    });
  }

  advance() {
    if (!this.box) return;
    if (this.shown < this.full.length) { this.timer?.remove(); this.shown = this.full.length; this.text!.setText(this.full); return; }
    this.next();
  }

  update(c: Controls) {
    if (this.box && (c.pressed('ok') || c.pressed('back'))) this.advance();
  }

  close() {
    this.timer?.remove();
    this.box?.destroy();
    this.box = undefined;
    this.text = undefined;
  }
}

/** Icono pequeño de un Pokémon (sprite de menú de PokéAPI, se carga en segundo plano). */
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const ICONS = `${SPRITES}/versions/generation-vii/icons`; // iconos hasta el n.º 807; después, el sprite reducido
export function monIcon(scene: Phaser.Scene, x: number, y: number, num: number, parent?: Phaser.GameObjects.Container) {
  const key = `icon.${num}`;
  const img = scene.add.image(x, y, '__DEFAULT').setVisible(false);
  parent?.add(img);
  const small = num > 807;
  const show = () => { if (img.active) img.setTexture(key).setVisible(true).setScale(small ? 0.4 : 1); };
  if (scene.textures.exists(key)) show();
  else {
    scene.load.image(key, small ? `${SPRITES}/${num}.png` : `${ICONS}/${num}.png`);
    scene.load.once(`filecomplete-image-${key}`, show);
    if (!scene.load.isLoading()) scene.load.start();
  }
  return img;
}
