import Phaser from 'phaser';
import { ARROWS, ICE, OBJECT_SPRITES, gateOpen, switchOf, tileAt, type Flags, type MapData } from '../shared/content';

// Gráficos del mundo estilo Pokémon Negro/Blanco, del kit libre "Pokémon Essentials BW"
// (créditos en CREDITOS.md). Están en public/assets/bw a la resolución de DS (casillas de 16 px)
// y se dibujan al doble (S), como en Essentials: casillas de 32 px en una pantalla de 512x384.
export const T = 16;
export const S = 2;
/** Tamaño de una casilla en pantalla. */
export const TS = T * S;
const BASE = 'assets/bw/';

export const NPC_SPRITES = [
  'npc-enfermera', 'npc-dependiente', 'npc-chica', 'npc-montanero', 'npc-senora', 'npc-abuelo', 'npc-chico', 'npc-joven', 'npc-nino',
  'npc-abuela', 'npc-profesora', 'npc-rival', 'npc-holo', 'npc-holo2', 'npc-tasador', 'npc-lacre', 'npc-ambar', 'npc-ferrea', 'npc-velo',
  'npc-umbria', 'npc-draco', 'npc-prodigio', 'npc-guardia', 'npc-ejecutivo',
  ...Array.from({ length: 14 }, (_, i) => `npc-l${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `npc-t${i + 1}`),
];
const INTERIORS = ['int-centro', 'int-casa', 'int-gym', 'int-lab'];
/** Obstáculos del campo: hojas de 4x4 fotogramas de 16 px (la primera fila, entero; el resto, rompiéndose). */
export const FIELD_SPRITES: Record<string, string> = { bush: 'bw.obj-bush', rock: 'bw.obj-rock' };

/** Carga los gráficos del mundo. Llamar desde preload(). */
export function loadWorldAssets(scene: Phaser.Scene) {
  for (const k of ['grass', 'tallgrass', 'path', 'water', 'tree', 'cave', 'fence', 'hedge', 'cliff', ...Object.values(GROUNDS).map((g) => g.key)]) scene.load.image(`bw.${k}`, `${BASE}${k}.png`);
  for (const s of ['winter', 'autumn', 'spring']) for (const k of ['grass', 'tree', 'tallgrass']) scene.load.image(`bw.${k}-${s}`, `${BASE}${k}-${s}.png`);
  for (const k of Object.keys(OBJECT_SPRITES)) scene.load.image(`bw.${k}`, `${BASE}${k}.png`);
  for (const k of ['obj-bush', 'obj-rock', 'item-balls']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 16, frameHeight: 16 });
  scene.load.spritesheet('bw.berrytrees', `${BASE}berrytrees.png`, { frameWidth: 16, frameHeight: 32 });
  for (const k of ['hero-surf', 'heroine-surf']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 32, frameHeight: 32 });
  for (const k of INTERIORS) { scene.load.image(`bw.${k}`, `${BASE}${k}.png`); scene.load.image(`bw.${k}-hi`, `${BASE}${k}-hi.png`); }
  scene.load.spritesheet('bw.flowers', `${BASE}flowers.png`, { frameWidth: 16, frameHeight: 16 });
  for (const k of ['hero', 'heroine']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 32, frameHeight: 32 });
  for (const k of NPC_SPRITES) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 34, frameHeight: 36 });
}

const img = (scene: Phaser.Scene, key: string) => scene.textures.get(key).getSourceImage() as HTMLImageElement;

/** Suelos de ciudad (se repiten): textura y cada cuántas casillas se repite el dibujo. */
const GROUNDS: Record<string, { key: string; n: number }> = {
  road: { key: 'ground-road', n: 1 }, plaza: { key: 'ground-plaza', n: 2 }, tiles: { key: 'ground-tiles', n: 2 },
  stone: { key: 'ground-stone', n: 2 }, cobble: { key: 'ground-cobble', n: 2 },
};
/** Lo que no se pisa y lleva su propio dibujo encima (edificios y adornos): debajo, el suelo de al lado. */
const UNDER = ['house'];

/** Colores de cada gimnasio: suelo (dos tonos), paredes (arriba, frente y borde) y alfombra. */
export const GYM_PALETTES: Record<string, { floor: [string, string]; line: string; top: string; face: string; edge: string; carpet: string; trim: string }> = {
  sobre: { floor: ['#e8dcc0', '#dccfae'], line: '#c4b48e', top: '#8a6a4a', face: '#6a4a30', edge: '#3a2614', carpet: '#b8402a', trim: '#e8c060' },
  brillo: { floor: ['#cfe6a8', '#c2dc98'], line: '#9ebf74', top: '#5f8a3c', face: '#466a2a', edge: '#243c14', carpet: '#d0a040', trim: '#f6e27a' },
  folio: { floor: ['#e6e0c8', '#ddd6ba'], line: '#bfb694', top: '#5a7a4a', face: '#3e5c32', edge: '#1e3018', carpet: '#3f7a44', trim: '#d8e8a0' },
  mazo: { floor: ['#d4ecf4', '#c4e2ee'], line: '#9cc8d8', top: '#4a7ea8', face: '#33618a', edge: '#173450', carpet: '#2f6fb0', trim: '#ffffff' },
  calcomania: { floor: ['#5a4a46', '#4e3f3b'], line: '#3a2e2b', top: '#8a3a2a', face: '#6a2a1c', edge: '#2a0e08', carpet: '#c8502a', trim: '#f0a040' },
  sello: { floor: ['#eaf4fa', '#dcecf6'], line: '#b8d4e6', top: '#9ab8d0', face: '#7898b4', edge: '#405870', carpet: '#5aa0d8', trim: '#ffffff' },
  voltio: { floor: ['#3c4250', '#343a46'], line: '#262b34', top: '#6a7484', face: '#4c5464', edge: '#181c24', carpet: '#e0c020', trim: '#fff070' },
  relieve: { floor: ['#c8a880', '#bc9a72'], line: '#9a7a52', top: '#8a6a4a', face: '#6a4e34', edge: '#34240e', carpet: '#9a5a30', trim: '#e0b070' },
  torneo: { floor: ['#d8b888', '#ccab7a'], line: '#a88858', top: '#7a3a2a', face: '#5c281a', edge: '#2a0e06', carpet: '#c03030', trim: '#f0d060' },
  arcilla: { floor: ['#d8c08c', '#ccb37e'], line: '#ae9460', top: '#9a7448', face: '#7a5634', edge: '#3a2612', carpet: '#8a6a3a', trim: '#e8d098' },
  toner: { floor: ['#5c4a6c', '#52425f'], line: '#3c3048', top: '#7a5a8a', face: '#5c4270', edge: '#24183a', carpet: '#9a40b0', trim: '#d0a0f0' },
  escarcha: { floor: ['#e8f4fc', '#dceefa'], line: '#b8d8ee', top: '#a8c8e0', face: '#84a8c8', edge: '#406080', carpet: '#5ab0e0', trim: '#ffffff' },
  gradua: { floor: ['#e4dcf0', '#d8cfe8'], line: '#b8acd0', top: '#6a5a9a', face: '#4e407a', edge: '#221a40', carpet: '#7050b0', trim: '#e0d0ff' },
  ilustre: { floor: ['#f4dce8', '#ecd0de'], line: '#d4aec2', top: '#a85a80', face: '#844062', edge: '#401830', carpet: '#d04080', trim: '#ffe0f0' },
  liga: { floor: ['#dcdcdc', '#d0d0d0'], line: '#b0b0b0', top: '#5a5a6a', face: '#40404e', edge: '#18181e', carpet: '#a02030', trim: '#f0d060' },
};

/** Una casilla del suelo de un gimnasio (todo lo que no cambia con los interruptores). */
function drawGymCell(g: CanvasRenderingContext2D, map: MapData, x: number, y: number, pal: (typeof GYM_PALETTES)[string]) {
  const X = x * T, Y = y * T;
  const t = tileAt(map, x, y);
  const at = (dx: number, dy: number) => tileAt(map, x + dx, y + dy);
  const floor = () => {
    g.fillStyle = pal.floor[(x + y) % 2]; g.fillRect(X, Y, T, T);
    g.fillStyle = pal.line; g.fillRect(X, Y + T - 1, T, 1); g.fillRect(X + T - 1, Y, 1, T);
  };
  if (t === 'wall') {
    const wall = (dx: number, dy: number) => { const v = at(dx, dy); return v === 'wall' || v === 'tree'; }; // (fuera del mapa: pared)
    const front = !wall(0, 1);
    // Paredes gruesas: el frente que se ve ocupa dos casillas (la de arriba, con una franja de adorno).
    const upper = !front && !wall(0, 2) && wall(0, -1) && y + 2 < map.rows.length;
    g.fillStyle = front || upper ? pal.face : pal.top; g.fillRect(X, Y, T, T);
    if (front) {
      // Frente de la pared: zócalo oscuro abajo y una línea de luz arriba.
      if (!wall(0, -1)) { g.fillStyle = pal.top; g.fillRect(X, Y, T, 3); }
      g.fillStyle = pal.edge; g.fillRect(X, Y + T - 3, T, 3);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(X, Y + T - 4, T, 1);
      // Paneles verticales.
      g.fillStyle = 'rgba(0,0,0,0.10)'; if (x % 2 === 0) g.fillRect(X + T - 1, Y, 1, T - 3);
    } else if (upper) {
      g.fillStyle = pal.trim; g.fillRect(X, Y + T - 5, T, 2);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(X, Y + T - 3, T, 1);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X, Y + 2, T, 1);
      g.fillStyle = 'rgba(0,0,0,0.10)'; if (x % 2 === 0) g.fillRect(X + T - 1, Y + 3, 1, T - 8);
    } else {
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(X + 2, Y + 2, T - 4, T - 4);
    }
    g.fillStyle = pal.edge;
    if (!wall(-1, 0) && x > 0) g.fillRect(X, Y, 1, T);
    if (!wall(1, 0) && x < map.rows[0].length - 1) g.fillRect(X + T - 1, Y, 1, T);
    if (!wall(0, -1)) g.fillRect(X, Y, T, 1);
    return;
  }
  if (t === 'sky') {
    // Cielo: azul claro con nubecillas (las plataformas flotan encima).
    g.fillStyle = '#9fd4f4'; g.fillRect(X, Y, T, T);
    g.fillStyle = '#b8e2fa'; g.fillRect(X, Y + ((x * 7 + y * 3) % 12), T, 2);
    const h = (x * 31 + y * 17) % 7;
    if (h < 2) { g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.ellipse(X + 5 + h * 4, Y + 8, 5, 2.5, 0, 0, Math.PI * 2); g.ellipse(X + 9 + h * 3, Y + 6, 4, 2.5, 0, 0, Math.PI * 2); g.fill(); }
    // Borde de las plataformas: sombra debajo de lo que no es cielo.
    if (!['sky', 'wall', 'tree'].includes(at(0, -1))) { g.fillStyle = 'rgba(40,80,120,0.35)'; g.fillRect(X, Y, T, 4); }
    return;
  }
  floor();
  if (t === 'carpet' || t === 'stage') {
    const same = (dx: number, dy: number) => at(dx, dy) === t;
    g.fillStyle = t === 'carpet' ? pal.carpet : pal.floor[0];
    g.fillRect(X, Y, T, T);
    g.fillStyle = pal.trim;
    if (!same(-1, 0)) g.fillRect(X, Y, 2, T);
    if (!same(1, 0)) g.fillRect(X + T - 2, Y, 2, T);
    if (!same(0, -1)) g.fillRect(X, Y, T, 2);
    if (!same(0, 1)) g.fillRect(X, Y + T - 2, T, 2);
    if (t === 'stage' && !same(0, 1)) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X, Y + T - 1, T, 1); }
  } else if (t === 'sand') {
    g.fillStyle = '#e2c88c'; g.fillRect(X, Y, T, T);
    g.fillStyle = '#c8aa6a';
    for (const [a, b] of [[2, 3], [9, 2], [5, 9], [12, 11], [3, 13], [13, 6]]) g.fillRect(X + a, Y + b, 1, 1);
  } else if (t === ICE) {
    g.fillStyle = '#bfe6f8'; g.fillRect(X, Y, T, T);
    g.fillStyle = '#e8f8ff';
    for (let k = 0; k < 3; k++) g.fillRect(X + 2 + k * 5, Y + 10 - k * 4, 4, 1);
    g.fillStyle = '#9ccde6'; g.fillRect(X, Y + T - 1, T, 1); g.fillRect(X + T - 1, Y, 1, T);
  } else if (ARROWS[t]) {
    // Cinta o corriente de aire: banda oscura con una flecha.
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(X + 1, Y + 1, T - 2, T - 2);
    g.fillStyle = pal.trim;
    const d = ARROWS[t];
    const pts: [number, number][] = d === 'up' ? [[8, 3], [13, 9], [3, 9]] : d === 'down' ? [[8, 13], [13, 7], [3, 7]] : d === 'left' ? [[3, 8], [9, 3], [9, 13]] : [[13, 8], [7, 3], [7, 13]];
    g.beginPath(); g.moveTo(X + pts[0][0], Y + pts[0][1]); g.lineTo(X + pts[1][0], Y + pts[1][1]); g.lineTo(X + pts[2][0], Y + pts[2][1]); g.closePath(); g.fill();
  } else if (t === 'glass') {
    // Pared de cristal: casi invisible (un brillo muy suave delata dónde está).
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X + 2, Y + 2, T - 4, T - 4);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(X + 3, Y + 3, 1, 5);
  } else if (t === 'pit') {
    // Tierra agrietada: el suelo cede al pisarla (se ve en las grietas oscuras).
    g.fillStyle = 'rgba(80,50,20,0.18)'; g.fillRect(X, Y, T, T);
    g.strokeStyle = pal.edge; g.lineWidth = 1;
    const h = (x * 13 + y * 7) % 4;
    g.beginPath();
    g.moveTo(X + 2 + h, Y + 3); g.lineTo(X + 7, Y + 7); g.lineTo(X + 5, Y + 12);
    g.moveTo(X + 7, Y + 7); g.lineTo(X + 13 - h, Y + 6); g.lineTo(X + 14, Y + 11 - h);
    g.stroke();
  } else if (t === 'pad') {
    g.strokeStyle = pal.trim; g.lineWidth = 2; g.beginPath(); g.ellipse(X + 8, Y + 8, 6, 5, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(160,120,255,0.55)'; g.beginPath(); g.ellipse(X + 8, Y + 8, 3, 2.5, 0, 0, Math.PI * 2); g.fill();
  } else if (t === 'lava') {
    g.fillStyle = '#c8301c'; g.fillRect(X, Y, T, T);
    g.fillStyle = '#f08020';
    for (const [a, b, r] of [[4, 5, 2], [11, 10, 3], [6, 12, 1.5]]) { g.beginPath(); g.arc(X + a, Y + b, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#ffd040'; g.fillRect(X + 11, Y + 9, 1, 1);
  } else if (t === 'counter') {
    g.fillStyle = pal.top; g.fillRect(X + 1, Y + 1, T - 2, T - 5);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(X + 1, Y + 1, T - 2, 1);
    g.fillStyle = pal.face; g.fillRect(X + 1, Y + T - 4, T - 2, 3);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X + 1, Y + T - 1, T - 2, 1);
    // Encima, algo de cada gimnasio: luces de los generadores o probetas.
    g.fillStyle = pal.trim; g.fillRect(X + 4, Y + 4, 2, 2); g.fillRect(X + 9, Y + 5, 3, 2);
  } else if (t === 'shelf') {
    // Estantería de madera llena de cajas de sobres de colores.
    const top = at(0, -1) !== 'shelf';
    g.fillStyle = '#5a3a1e'; g.fillRect(X, Y, T, T);
    g.fillStyle = '#8a5a30'; g.fillRect(X, Y + (top ? 0 : 0), T, top ? 4 : 1);
    if (top) { g.fillStyle = '#b07a46'; g.fillRect(X, Y, T, 2); }
    const colors = ['#d84040', '#3a78d8', '#e8c030', '#40a860', '#a050c8', '#f08030', '#e8e8e8'];
    for (const [sy, sh] of [[5, 4], [11, 3]] as const) {
      for (let k = 0; k < 4; k++) {
        g.fillStyle = colors[(x * 5 + y * 3 + k * 2 + sy) % colors.length];
        g.fillRect(X + 1 + k * 4, Y + sy, 3, sh);
      }
      g.fillStyle = '#3a240e'; g.fillRect(X, Y + sy + sh, T, 1);
    }
    if (at(-1, 0) !== 'shelf') { g.fillStyle = '#3a240e'; g.fillRect(X, Y, 1, T); }
    if (at(1, 0) !== 'shelf') { g.fillStyle = '#3a240e'; g.fillRect(X + T - 1, Y, 1, T); }
  } else if (t === 'seat') {
    // Butaca de teatro: respaldo de terciopelo, asiento y reposabrazos.
    g.fillStyle = '#5a1020'; g.fillRect(X + 1, Y + 2, T - 2, 9);
    g.fillStyle = '#b02840'; g.fillRect(X + 2, Y + 3, T - 4, 7);
    g.fillStyle = '#d04858'; g.fillRect(X + 3, Y + 3, T - 6, 2);
    g.fillStyle = '#8a1c30'; g.fillRect(X + 2, Y + 11, T - 4, 3);
    g.fillStyle = '#2a0810'; g.fillRect(X + 1, Y + 10, 1, 5); g.fillRect(X + T - 2, Y + 10, 1, 5);
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(X + 1, Y + 14, T - 2, 2);
  } else if (t === 'boulder') {
    // Roca de la cantera.
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(X + 8, Y + 13, 7, 3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7a6a5a'; g.beginPath(); g.ellipse(X + 8, Y + 8, 7, 6.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9a8a76'; g.beginPath(); g.ellipse(X + 6.5, Y + 6.5, 4.5, 3.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c0b098'; g.fillRect(X + 5, Y + 4, 3, 1);
    g.fillStyle = '#4e4034'; g.fillRect(X + 9, Y + 10, 3, 1); g.fillRect(X + 4, Y + 11, 2, 1);
  } else if (t === 'mat') {
    // Felpudo de la entrada.
    g.fillStyle = pal.edge; g.fillRect(X, Y + 3, T, T - 6);
    g.fillStyle = pal.carpet; g.fillRect(X, Y + 4, T, T - 8);
    g.fillStyle = 'rgba(255,255,255,0.25)'; for (let k = 1; k < T; k += 3) g.fillRect(X + k, Y + 5, 1, T - 10);
  } else if (t === 'ledge') {
    // Escalón de roca: solo se baja.
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(X, Y + 4, T, 2);
    g.fillStyle = pal.face; g.fillRect(X, Y + 6, T, 7);
    g.fillStyle = pal.top; g.fillRect(X, Y + 7, T, 1);
    g.fillStyle = pal.edge; g.fillRect(X, Y + 13, T, 1);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X, Y + 14, T, 2);
  } else if (t === 'flowers') {
    // (las flores animadas van encima, en su capa)
  }
  // Sombra de las paredes sobre el suelo de debajo.
  if (t !== 'wall' && at(0, -1) === 'wall') { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(X, Y, T, 3); g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(X, Y + 3, T, 2); }
}

/**
 * Lo que cambia con los interruptores de un gimnasio: barreras (cerradas o abiertas) e interruptores (pisados o no).
 * Se vuelve a dibujar cada vez que cambian las marcas de la partida.
 */
export function drawGymSwitches(scene: Phaser.Scene, map: MapData, flags: Flags): Phaser.GameObjects.Graphics | null {
  const cells: [number, number, string][] = [];
  for (let y = 0; y < map.rows.length; y++) for (let x = 0; x < map.rows[0].length; x++) {
    const t = tileAt(map, x, y);
    if (gateOpen(t, flags) !== null || switchOf(t)) cells.push([x, y, t]);
  }
  if (!cells.length) return null;
  const g = scene.add.graphics().setDepth(-0.5);
  // Cómo son las barreras de cada gimnasio: setos (invernadero), puertas correderas (dojo) o barras de luz.
  const style = map.palette === 'brillo' || map.palette === 'folio' ? 'hedge' : map.palette === 'torneo' ? 'door' : 'bars';
  for (const [x, y, t] of cells) {
    const X = x * TS, Y = y * TS, k = S;
    const sw = switchOf(t);
    if (sw && style === 'hedge') {
      // Interruptor con forma de flor: se abre al pisarla.
      const on = !!flags[sw.flag];
      g.fillStyle(0x3a7a2a, 1); g.fillCircle(X + 8 * k, Y + 9 * k, 6 * k);
      g.fillStyle(on ? 0xffe060 : 0xf070b0, 1);
      for (const [px, py] of [[8, 4], [12, 8], [8, 13], [4, 8]]) g.fillCircle(X + px * k, Y + (py + 0.5) * k, (on ? 3 : 2.5) * k);
      g.fillStyle(on ? 0xffffff : 0xffd040, 1); g.fillCircle(X + 8 * k, Y + 8.5 * k, 2 * k);
      continue;
    }
    if (sw) {
      const on = !!flags[sw.flag];
      g.fillStyle(0x30343c, 1); g.fillRoundedRect(X + 2 * k, Y + 3 * k, 12 * k, 10 * k, 3 * k);
      g.fillStyle(sw.toggle ? (on ? 0x3a8cff : 0xff5040) : on ? 0x60d070 : 0xf0c030, 1);
      g.fillRoundedRect(X + 4 * k, Y + (on ? 6 : 4) * k, 8 * k, (on ? 5 : 7) * k, 2 * k);
      continue;
    }
    const open = gateOpen(t, flags)!;
    const kind = t.slice(0, t.indexOf(':'));
    const color = kind === 'gateoff' ? 0xff5040 : kind === 'gateon' ? 0x3a8cff : 0xf0c030;
    if (style === 'hedge') {
      // Seto que se aparta: cerrado, un arbusto con flores; abierto, tierra removida.
      if (open) { g.fillStyle(0x8a6a3a, 0.45); g.fillRect(X + 1 * k, Y + 1 * k, 14 * k, 14 * k); continue; }
      g.fillStyle(0x24501c, 1); g.fillRoundedRect(X, Y + 1 * k, 16 * k, 15 * k, 4 * k);
      g.fillStyle(0x3c7a2c, 1); g.fillRoundedRect(X + 1 * k, Y + 1 * k, 14 * k, 11 * k, 4 * k);
      g.fillStyle(0x5aa040, 1); g.fillCircle(X + 5 * k, Y + 5 * k, 3 * k); g.fillCircle(X + 11 * k, Y + 6 * k, 3 * k);
      g.fillStyle(0xf070b0, 1); g.fillCircle(X + 4 * k, Y + 9 * k, 1.5 * k); g.fillCircle(X + 12 * k, Y + 4 * k, 1.5 * k);
      continue;
    }
    if (style === 'door') {
      // Puerta corredera de papel: cerrada hasta ganar la ronda; abierta, solo el riel.
      if (open) { g.fillStyle(0x5c3a1a, 0.6); g.fillRect(X, Y + 7 * k, 16 * k, 2 * k); continue; }
      g.fillStyle(0x5c3a1a, 1); g.fillRect(X, Y, 16 * k, 16 * k);
      g.fillStyle(0xf4ecd8, 1); g.fillRect(X + 1 * k, Y + 1 * k, 14 * k, 13 * k);
      g.fillStyle(0x8a6a4a, 1);
      g.fillRect(X + 7.5 * k, Y + 1 * k, 1 * k, 13 * k); g.fillRect(X + 1 * k, Y + 5 * k, 14 * k, 1 * k); g.fillRect(X + 1 * k, Y + 10 * k, 14 * k, 1 * k);
      continue;
    }
    if (open) {
      // Barrera abierta: solo se ven los raíles en el suelo.
      g.fillStyle(color, 0.35); g.fillRect(X + 1 * k, Y + 7 * k, 14 * k, 2 * k);
    } else {
      g.fillStyle(0x202228, 1); g.fillRect(X, Y + 12 * k, 16 * k, 4 * k);
      g.fillStyle(color, 0.9);
      for (const bx of [2, 6, 10]) g.fillRect(X + bx * k, Y + 1 * k, 3 * k, 12 * k);
      g.fillStyle(0xffffff, 0.5);
      for (const bx of [2, 6, 10]) g.fillRect(X + bx * k, Y + 1 * k, 1 * k, 12 * k);
    }
  }
  return g;
}

/** Valla blanca y seto con flores: piezas según las vecinas (columna, fila de su hoja). */
function drawFenceCell(g: CanvasRenderingContext2D, src: CanvasImageSource, kind: 'fence' | 'hedge', x: number, y: number, same: (dx: number, dy: number) => boolean) {
  const L = same(-1, 0), R = same(1, 0), U = same(0, -1), D = same(0, 1);
  const last = kind === 'hedge' ? 4 : 2;
  let c: number, r: number;
  if (L || R) { c = !L ? 0 : !R ? last : 1; r = 0; }
  else if (U || D) { c = 0; r = kind === 'fence' && !D ? 3 : 1; }
  else { c = 1; r = 0; }
  g.drawImage(src, c * T, r * T, T, T, x * T, y * T, T, T);
}

/**
 * Dibuja una casilla de un autotile de RPG Maker XP (3x4 casillas, en piezas de 8x8)
 * según qué vecinos son del mismo tipo. `fx` desplaza al fotograma de animación.
 */
function drawAutotile(g: CanvasRenderingContext2D, src: CanvasImageSource, fx: number, px: number, py: number, same: (dx: number, dy: number) => boolean) {
  const H = T / 2;
  for (const oy of [0, 1]) for (const ox of [0, 1]) {
    const dx = ox ? 1 : -1, dy = oy ? 1 : -1;
    const v = same(0, dy), h = same(dx, 0), d = same(dx, dy);
    let mx: number, my: number;
    if (!v && !h) { mx = ox ? 5 : 0; my = oy ? 7 : 2; }        // esquina exterior
    else if (v && !h) { mx = ox ? 5 : 0; my = 4 + oy; }        // borde lateral
    else if (!v && h) { mx = 2 + ox; my = oy ? 7 : 2; }        // borde superior o inferior
    else if (!d) { mx = 4 + ox; my = oy; }                      // esquina interior
    else { mx = 2 + ox; my = 4 + oy; }                          // centro
    g.drawImage(src, fx + mx * H, my * H, H, H, px + ox * H, py + oy * H, H, H);
  }
}

/**
 * Una casilla de puente: tablones cruzados respecto a la marcha, con brillo y sombra, y barandilla con postes en
 * los lados que dan al agua. La dirección del puente sale de hacia dónde sigue más largo.
 */
function drawBridge(g: CanvasRenderingContext2D, x: number, y: number, same: (dx: number, dy: number) => boolean) {
  const X = x * T, Y = y * T;
  const run = (dx: number, dy: number) => { let n = 0; while (n < 16 && same(dx * (n + 1), dy * (n + 1))) n++; return n; };
  const alongY = run(0, -1) + run(0, 1) >= run(-1, 0) + run(1, 0);
  g.fillStyle = '#b07a46'; g.fillRect(X, Y, T, T);
  for (let k = 0; k < 4; k++) {
    g.fillStyle = '#d9a466';
    if (alongY) g.fillRect(X, Y + k * 4, T, 1); else g.fillRect(X + k * 4, Y, 1, T);
    g.fillStyle = '#7c4e2a';
    if (alongY) g.fillRect(X, Y + k * 4 + 3, T, 1); else g.fillRect(X + k * 4 + 3, Y, 1, T);
  }
  // Clavos en los extremos de cada tablón.
  g.fillStyle = '#5a3418';
  for (let k = 0; k < 4; k++) {
    if (alongY) { g.fillRect(X + 4, Y + k * 4 + 1, 1, 1); g.fillRect(X + 11, Y + k * 4 + 1, 1, 1); }
    else { g.fillRect(X + k * 4 + 1, Y + 4, 1, 1); g.fillRect(X + k * 4 + 1, Y + 11, 1, 1); }
  }
  const rail = (rx: number, ry: number, rw: number, rh: number, posts: [number, number, number, number][]) => {
    g.fillStyle = 'rgba(20,40,60,0.35)';
    if (rw < rh) g.fillRect(rx + (rx === X ? rw : -1), ry, 1, rh); else g.fillRect(rx, ry + (ry === Y ? rh : -1), rw, 1);
    g.fillStyle = '#4a2c14'; g.fillRect(rx, ry, rw, rh);
    g.fillStyle = '#8c5c32';
    if (rw < rh) g.fillRect(rx + 1, ry, 1, rh); else g.fillRect(rx, ry + 1, rw, 1);
    g.fillStyle = '#2e1a0a';
    for (const [px, py, pw, ph] of posts) g.fillRect(px, py, pw, ph);
  };
  if (alongY) {
    if (!same(-1, 0)) rail(X, Y, 3, T, [[X, Y + 3, 3, 3], [X, Y + 11, 3, 3]]);
    if (!same(1, 0)) rail(X + T - 3, Y, 3, T, [[X + T - 3, Y + 3, 3, 3], [X + T - 3, Y + 11, 3, 3]]);
  } else {
    if (!same(0, -1)) rail(X, Y, T, 3, [[X + 3, Y, 3, 3], [X + 11, Y, 3, 3]]);
    if (!same(0, 1)) rail(X, Y + T - 3, T, 3, [[X + 3, Y + T - 3, 3, 3], [X + 11, Y + T - 3, 3, 3]]);
  }
}

function layer(scene: Phaser.Scene, key: string, map: MapData, draw: (g: CanvasRenderingContext2D) => void) {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, map.rows[0].length * T, map.rows.length * T)!;
  draw(tex.getContext());
  tex.refresh();
  return scene.add.image(0, 0, key).setOrigin(0).setScale(S).setDepth(-1);
}

/**
 * Interiores: la imagen del kit y, por encima, su capa alta cortada en filas para que cada fila
 * tape a los personajes que están detrás (la enfermera detrás del mostrador, por ejemplo).
 */
function drawInterior(scene: Phaser.Scene, map: MapData) {
  const key = `bw.${map.image}`;
  scene.add.image(0, 0, key).setOrigin(0).setScale(S).setDepth(-1);
  const hi = `${key}-hi`;
  if (!scene.textures.exists(hi)) return;
  for (let r = 0; r < map.rows.length; r++) {
    scene.add.image(0, 0, hi).setOrigin(0).setScale(S).setCrop(0, r * T, map.rows[0].length * T, T).setDepth((r + 1) * TS + 0.6);
  }
}

/** Dibuja el mapa: suelo, agua y flores animadas, árboles y casas (ordenados por profundidad). */
export function drawMap(scene: Phaser.Scene, map: MapData) {
  if (map.image) return drawInterior(scene, map);
  const w = map.rows[0].length, h = map.rows.length;
  const cells = (want: string[], f: (x: number, y: number) => void) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (want.includes(tileAt(map, x, y))) f(x, y);
  };
  const isAt = (types: string[], x: number, y: number, edge: boolean) =>
    x < 0 || y < 0 || x >= w || y >= h ? edge : types.includes(tileAt(map, x, y));

  const cave = map.theme === 'cave';
  const gym = map.theme === 'gym';
  const season = map.season ? `-${map.season}` : '';
  // Suelo: hierba en todo el mapa (o suelo de cueva), caminos y hierba alta encima.
  layer(scene, 'map.ground', map, (g) => {
    if (gym) {
      const pal = GYM_PALETTES[map.palette ?? 'sobre'] ?? GYM_PALETTES.sobre;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) drawGymCell(g, map, x, y, pal);
      const hedge = img(scene, 'bw.hedge');
      cells(['hedge'], (x, y) => drawFenceCell(g, hedge, 'hedge', x, y, (dx, dy) => isAt(['hedge'], x + dx, y + dy, false)));
      return;
    }
    const grass = img(scene, `bw.grass${season}`);
    const rock = img(scene, 'bw.cave');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (cave) g.drawImage(rock, 2 * T, 0, T, T, x * T, y * T, T, T);
      else g.drawImage(grass, (x % 3) * T, (y % 2) * T, T, T, x * T, y * T, T, T);
    }
    if (cave) {
      // Paredes de roca: la de abajo del todo con su borde.
      cells(['tree'], (x, y) => g.drawImage(rock, isAt(['tree'], x, y + 1, true) ? 0 : T, 0, T, T, x * T, y * T, T, T));
      // Zonas de grava oscura (donde salen Pokémon con más facilidad).
      cells(['tallgrass'], (x, y) => { g.fillStyle = 'rgba(10,20,50,0.28)'; g.fillRect(x * T, y * T, T, T); });
    }
    // Paredes de escalada: roca con salientes donde agarrarse.
    cells(['climb'], (x, y) => {
      const X = x * T, Y = y * T;
      g.fillStyle = cave ? '#3a4a78' : '#8a6a48'; g.fillRect(X, Y, T, T);
      g.fillStyle = cave ? '#2a3660' : '#6a4c30';
      for (const [a, b] of [[1, 3], [9, 1], [4, 9], [12, 11], [2, 14]]) g.fillRect(X + a, Y + b, 4, 2);
      g.fillStyle = cave ? '#6a80b8' : '#c09a6a';
      for (const [a, b] of [[1, 2], [9, 0], [4, 8], [12, 10], [2, 13]]) g.fillRect(X + a, Y + b, 4, 1);
    });
    const path = img(scene, 'bw.path');
    cells(['path'], (x, y) => drawAutotile(g, path, 0, x * T, y * T, (dx, dy) => isAt(['path', 'door'], x + dx, y + dy, true)));
    // Suelos de ciudad: adoquín, baldosas, plaza, losas... con un borde suave donde acaban.
    const kinds = Object.keys(GROUNDS);
    const groundAt = (x: number, y: number) => { const t = tileAt(map, x, y); return kinds.includes(t) ? t : null; };
    const paint = (kind: string, x: number, y: number) => {
      const { key, n } = GROUNDS[kind];
      g.drawImage(img(scene, `bw.${key}`), (x % n) * T, (y % n) * T, T, T, x * T, y * T, T, T);
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = groundAt(x, y);
      if (k) {
        paint(k, x, y);
        g.fillStyle = 'rgba(40,40,30,0.22)';
        if (x > 0 && !groundAt(x - 1, y) && !UNDER.includes(tileAt(map, x - 1, y))) g.fillRect(x * T, y * T, 1, T);
        if (x < w - 1 && !groundAt(x + 1, y) && !UNDER.includes(tileAt(map, x + 1, y))) g.fillRect(x * T + T - 1, y * T, 1, T);
        if (y > 0 && !groundAt(x, y - 1) && !UNDER.includes(tileAt(map, x, y - 1))) g.fillRect(x * T, y * T, T, 1);
        if (y < h - 1 && !groundAt(x, y + 1) && !UNDER.includes(tileAt(map, x, y + 1))) g.fillRect(x * T, y * T + T - 1, T, 1);
      } else if (UNDER.includes(tileAt(map, x, y))) {
        // Debajo de un edificio o un adorno: el suelo de la casilla de al lado (para que una farola en la plaza no tenga césped).
        const near = [[0, 1], [-1, 0], [1, 0], [0, -1], [0, 2]].map(([dx, dy]) => groundAt(x + dx, y + dy)).find((v) => v);
        if (near) paint(near, x, y);
      }
    }
    const fence = img(scene, 'bw.fence'), hedge = img(scene, 'bw.hedge');
    cells(['fence'], (x, y) => drawFenceCell(g, fence, 'fence', x, y, (dx, dy) => isAt(['fence'], x + dx, y + dy, false)));
    cells(['hedge'], (x, y) => drawFenceCell(g, hedge, 'hedge', x, y, (dx, dy) => isAt(['hedge'], x + dx, y + dy, false)));
    const tall = img(scene, `bw.tallgrass${season}`);
    if (!cave) cells(['tallgrass'], (x, y) => g.drawImage(tall, x * T, y * T));
    // Bordillos (saltos hacia abajo): un escalón de roca bajito, como un acantilado en pequeño.
    const cliff = img(scene, 'bw.cliff');
    cells(['ledge'], (x, y) => {
      const L = !isAt(['ledge'], x - 1, y, false), R = !isAt(['ledge'], x + 1, y, false);
      const col = L ? 1 : R ? 3 : 2;
      g.drawImage(cliff, col * T, T / 2, T, T / 2, x * T, y * T, T, T / 2);
      g.drawImage(cliff, col * T, 2 * T + 6, T, T - 6, x * T, y * T + 6, T, T - 6);
    });
    // Escaleras talladas en los acantilados: peldaños de piedra con la roca a los lados.
    cells(['stairs'], (x, y) => {
      const X = x * T, Y = y * T;
      g.fillStyle = '#746458'; g.fillRect(X, Y, T, T);
      for (let k = 0; k < T; k += 4) {
        g.fillStyle = '#d6c8b0'; g.fillRect(X, Y + k, T, 2);
        g.fillStyle = '#ac9c88'; g.fillRect(X, Y + k + 2, T, 1);
        g.fillStyle = '#68584c'; g.fillRect(X, Y + k + 3, T, 1);
      }
      g.fillStyle = '#5c3c28';
      if (isAt(['cliff'], x - 1, y, false)) g.fillRect(X, Y, 2, T);
      if (isAt(['cliff'], x + 1, y, false)) g.fillRect(X + T - 2, Y, 2, T);
    });
    // Acantilados: la pared de roca mira siempre hacia abajo (son franjas de 2 de alto) y encima queda el borde de
    // hierba de la parte alta. En los extremos, la roca sobresale un poco por los lados.
    const band = (x: number, y: number) => isAt(['cliff', 'stairs', 'climb'], x, y, false);
    cells(['cliff'], (x, y) => {
      const top = band(x, y + 1);
      const L = !band(x - 1, y), R = !band(x + 1, y);
      const col = L ? 1 : R ? 3 : 2, row = top ? 1 : 2;
      const put = (c: number, r: number, cx: number, cy: number) => g.drawImage(cliff, c * T, r * T, T, T, cx * T, cy * T, T, T);
      put(col, row, x, y);
      if (L) put(0, row, x - 1, y);
      if (R) put(4, row, x + 1, y);
      if (top && !band(x, y - 1)) {
        put(col, 0, x, y - 1);
        if (L) put(0, 0, x - 1, y - 1);
        if (R) put(4, 0, x + 1, y - 1);
      }
    });
  });

  // Agua (8 fotogramas) y flores (4 fotogramas): una capa por fotograma.
  const water = img(scene, 'bw.water');
  const waterFrames = Math.floor(water.width / 48);
  // Bajo los puentes también hay agua (el río sigue por debajo).
  const wet = ['water', 'bridge', 'pool', 'walk', 'reef'];
  const waterLayers = Array.from({ length: waterFrames }, (_, f) => layer(scene, `map.water.${f}`, map, (g) =>
    cells(wet, (x, y) => drawAutotile(g, water, f * 48, x * T, y * T, (dx, dy) => isAt(wet, x + dx, y + dy, true)))).setVisible(f === 0));
  const flowers = img(scene, 'bw.flowers');
  const flowerLayers = [0, 1, 2, 3].map((f) => layer(scene, `map.flowers.${f}`, map, (g) =>
    cells(['flowers'], (x, y) => g.drawImage(flowers, f * T, 0, T, T, x * T, y * T, T, T))).setVisible(f === 0));
  // Puentes: tablones de madera sobre el agua, con barandilla donde el puente da al agua.
  // (en los gimnasios, las pasarelas sobre la piscina)
  const decks = ['bridge', 'walk'];
  if (map.rows.some((row) => [...row].some((ch) => decks.includes(map.legend[ch])))) layer(scene, 'map.bridge', map, (g) => cells(decks, (x, y) => drawBridge(g, x, y, (dx, dy) => isAt(decks, x + dx, y + dy, false))));
  let tick = 0;
  scene.time.addEvent({
    delay: 180, loop: true, callback: () => {
      tick++;
      waterLayers.forEach((l, i) => l.setVisible(i === tick % waterFrames));
      flowerLayers.forEach((l, i) => l.setVisible(i === Math.floor(tick / 2) % 4));
    },
  });

  // Árboles: de 2 casillas de ancho. Cada árbol cubre un bloque de 2x2 casillas de "tree".
  const covered = new Set<string>();
  const tree = (x: number, y: number) => isAt(['tree'], x, y, false) && !covered.has(`${x},${y}`);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (cave || gym) break;
    if (!tree(x, y)) continue;
    const wide = tree(x + 1, y);
    const tall = tree(x, y + 1) && (!wide || tree(x + 1, y + 1));
    for (let yy = y; yy <= y + (tall ? 1 : 0); yy++) for (let xx = x; xx <= x + (wide ? 1 : 0); xx++) covered.add(`${xx},${yy}`);
    const cx = wide ? (x + 1) * T : x * T + T / 2;
    const lastRow = y + (tall ? 1 : 0);
    // En el borde de abajo del mapa el árbol baja un poco más para no tapar tanto el camino.
    const bottom = (lastRow + 1) * T + (lastRow === h - 1 ? 14 : 4);
    scene.add.image(cx * S, bottom * S, `bw.tree${season}`).setOrigin(0.5, 1).setScale(S).setDepth(bottom * S);
  }

  // Casas y otros objetos grandes: su posición es la casilla superior izquierda.
  for (const o of map.objects ?? []) {
    const def = OBJECT_SPRITES[o.sprite];
    const bottom = (o.y + def.h) * TS;
    scene.add.image((o.x * T + def.offsetX) * S, o.y * TS, `bw.${o.sprite}`).setOrigin(0).setScale(S).setDepth(bottom);
  }
}

/** Arbustos y rocas que se cortan o rompen: un sprite por casilla (se quitan al cruzarlos). */
export function drawFieldObstacles(scene: Phaser.Scene, map: MapData): Map<string, Phaser.GameObjects.Sprite> {
  const out = new Map<string, Phaser.GameObjects.Sprite>();
  for (let y = 0; y < map.rows.length; y++) for (let x = 0; x < map.rows[0].length; x++) {
    const key = FIELD_SPRITES[tileAt(map, x, y)];
    if (!key) continue;
    // Por encima de los árboles de alrededor (que se dibujan de 2x2 y lo taparían).
    out.set(`${x},${y}`, scene.add.sprite(x * TS, (y + 1) * TS, key, 0).setOrigin(0, 1).setScale(S).setDepth((y + 3) * TS + 20));
  }
  return out;
}

/** Animaciones de caminar del personaje (hoja de 4x4: abajo, izquierda, derecha, arriba). */
export const DIR_ROW = { down: 0, left: 1, right: 2, up: 3 } as const;

export function characterKey(color: number, surf = false) {
  return (color === 0x3b7dd8 ? 'bw.heroine' : 'bw.hero') + (surf ? '-surf' : '');
}

export function makeCharacterAnims(scene: Phaser.Scene, key: string) {
  for (const [dir, row] of Object.entries(DIR_ROW)) {
    const name = `${key}.${dir}`;
    if (scene.anims.exists(name)) continue;
    scene.anims.create({ key: name, frames: scene.anims.generateFrameNumbers(key, { frames: [1, 2, 3, 0].map((f) => row * 4 + f) }), frameRate: 8, repeat: -1 });
  }
}
