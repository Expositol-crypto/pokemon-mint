// Piezas de las pantallas de Caja, movimientos y mapa, al estilo de los juegos de GBA y DS:
// marcos redondeados de color, etiquetas de tipo y tarjetas de movimiento.
import Phaser from 'phaser';
import { moveName, typeName } from '../../shared/content';
import { TYPE_COLORS, dex } from '../dex';
import { C, label } from './kit';

export const darken = (c: number, f = 0.6) => {
  const k = Phaser.Display.Color.IntegerToColor(c);
  return Phaser.Display.Color.GetColor(k.red * f, k.green * f, k.blue * f);
};

/** Recuadro redondeado con borde (los marcos crema de la Caja, los paneles de datos...). */
export function frame(scene: Phaser.Scene, x: number, y: number, w: number, h: number, fill: number, border = 0x404040, r = 8, bw = 3) {
  const g = scene.add.graphics();
  g.fillStyle(border, 1); g.fillRoundedRect(x, y, w, h, r);
  g.fillStyle(fill, 1); g.fillRoundedRect(x + bw, y + bw, w - bw * 2, h - bw * 2, Math.max(2, r - bw));
  return g;
}

/** Etiqueta de tipo: AGUA, LUCHA... en una pastilla de su color. */
export function typePill(scene: Phaser.Scene, x: number, y: number, type: string, w = 64, h = 20) {
  const c = scene.add.container(0, 0);
  const col = TYPE_COLORS[type] ?? 0x8090a0;
  c.add(frame(scene, x, y, w, h, col, darken(col, 0.55), 6, 2));
  c.add(label(scene, x + w / 2, y + h / 2 - 8, typeName(type).toUpperCase(), Math.min(15, h - 4), C.light, { stroke: '#202020', strokeThickness: 3, shadow: undefined }).setOrigin(0.5, 0));
  return c;
}

export function catName(cat?: string) {
  return cat === 'Physical' ? 'Físico' : cat === 'Special' ? 'Especial' : cat === 'Status' ? 'Estado' : '—';
}

/** Icono de categoría: físico (estallido naranja), especial (ondas azules) o de estado (gris). */
export function catIcon(scene: Phaser.Scene, x: number, y: number, cat?: string) {
  const g = scene.add.graphics();
  const col = cat === 'Physical' ? 0xe05028 : cat === 'Special' ? 0x4878d8 : 0x909090;
  g.fillStyle(0x303030, 1); g.fillRoundedRect(x, y, 44, 20, 4);
  g.fillStyle(col, 1); g.fillRoundedRect(x + 2, y + 2, 40, 16, 3);
  g.fillStyle(0xffffff, 0.9);
  if (cat === 'Physical') g.fillPoints([[x + 22, y + 4], [x + 25, y + 9], [x + 31, y + 7], [x + 27, y + 11], [x + 31, y + 16], [x + 22, y + 13], [x + 13, y + 16], [x + 17, y + 11], [x + 13, y + 7], [x + 19, y + 9]].map(([a, b]) => new Phaser.Math.Vector2(a, b)), true);
  else if (cat === 'Special') { g.lineStyle(2, 0xffffff, 0.9); g.strokeCircle(x + 22, y + 10, 5); g.strokeCircle(x + 22, y + 10, 2); }
  else { g.fillCircle(x + 16, y + 10, 3); g.fillCircle(x + 28, y + 10, 3); }
  return g;
}

/**
 * Tarjeta de movimiento como en los datos del Pokémon de los juegos de DS: nombre, tipo y PP en
 * una tarjeta blanca con borde naranja (amarillo si está elegida).
 */
export function moveCard(scene: Phaser.Scene, x: number, y: number, w: number, h: number, mv: { id: string; pp: number; maxpp: number } | null, opts: { sel?: boolean; tag?: string } = {}) {
  const c = scene.add.container(0, 0);
  if (!mv) {
    c.add(frame(scene, x, y, w, h, 0xe8e0d0, 0xb0a090, 14, 3).setAlpha(0.6));
    c.add(label(scene, x + 20, y + h / 2 - 10, '—', 20, C.dim));
    return c;
  }
  const d = dex()?.moves[mv.id];
  c.add(frame(scene, x, y, w, h, opts.sel ? 0xfff4c8 : 0xfcfcf4, opts.sel ? 0xf8c030 : 0xe88838, 14, opts.sel ? 4 : 3));
  c.add(label(scene, x + 18, y + 4, moveName(mv.id), 21, C.text));
  if (opts.tag) c.add(label(scene, x + w - 14, y + 6, opts.tag, 15, '#d04040').setOrigin(1, 0));
  if (d) c.add(typePill(scene, x + 14, y + h - 25, d.type, 70, 19));
  const low = mv.pp <= Math.ceil(mv.maxpp / 4);
  c.add(label(scene, x + w - 16, y + h - 26, `PP ${mv.pp}/${mv.maxpp}`, 19, mv.pp === 0 ? '#d03030' : low ? '#d08020' : C.text).setOrigin(1, 0));
  return c;
}

/** Datos de un movimiento: categoría, potencia, precisión y descripción. */
export function moveInfo(id: string | undefined) {
  const d = id ? dex()?.moves[id] : undefined;
  return {
    d,
    power: d?.power ? String(d.power) : '—',
    acc: d?.acc ? String(d.acc) : '—',
    desc: d?.desc ?? '',
  };
}
