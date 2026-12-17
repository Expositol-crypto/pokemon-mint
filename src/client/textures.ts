import Phaser from 'phaser';
import { OBJECT_SPRITES, tileAt, type MapData } from '../shared/content';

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
  for (const k of ['grass', 'tallgrass', 'path', 'water', 'tree', 'cave']) scene.load.image(`bw.${k}`, `${BASE}${k}.png`);
  for (const k of Object.keys(OBJECT_SPRITES)) scene.load.image(`bw.${k}`, `${BASE}${k}.png`);
  for (const k of ['obj-bush', 'obj-rock']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 16, frameHeight: 16 });
  for (const k of ['hero-surf', 'heroine-surf']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 32, frameHeight: 32 });
  for (const k of INTERIORS) { scene.load.image(`bw.${k}`, `${BASE}${k}.png`); scene.load.image(`bw.${k}-hi`, `${BASE}${k}-hi.png`); }
  scene.load.spritesheet('bw.flowers', `${BASE}flowers.png`, { frameWidth: 16, frameHeight: 16 });
  for (const k of ['hero', 'heroine']) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 32, frameHeight: 32 });
  for (const k of NPC_SPRITES) scene.load.spritesheet(`bw.${k}`, `${BASE}${k}.png`, { frameWidth: 34, frameHeight: 36 });
}

const img = (scene: Phaser.Scene, key: string) => scene.textures.get(key).getSourceImage() as HTMLImageElement;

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
  // Suelo: hierba en todo el mapa (o suelo de cueva), caminos y hierba alta encima.
  layer(scene, 'map.ground', map, (g) => {
    const grass = img(scene, 'bw.grass');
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
    const tall = img(scene, 'bw.tallgrass');
    if (!cave) cells(['tallgrass'], (x, y) => g.drawImage(tall, x * T, y * T));
    // Bordillos (saltos hacia abajo): un escalón de hierba con su sombra.
    cells(['ledge'], (x, y) => {
      const l = isAt(['ledge'], x - 1, y, false) ? 0 : 2, r = isAt(['ledge'], x + 1, y, false) ? 0 : 2;
      const X = x * T + l, Wd = T - l - r, Y = y * T;
      const band = (yy: number, hh: number, c: string) => { g.fillStyle = c; g.fillRect(X, Y + yy, Wd, hh); };
      band(4, 2, '#a8f0e0');   // borde iluminado
      band(6, 7, '#409080');   // cara del escalón
      band(7, 1, '#60b0a0');
      band(10, 1, '#387868');
      band(13, 1, '#205048');  // línea de abajo
      band(14, 2, 'rgba(16,64,56,0.4)'); // sombra en la hierba
    });
  });

  // Agua (8 fotogramas) y flores (4 fotogramas): una capa por fotograma.
  const water = img(scene, 'bw.water');
  const waterFrames = Math.floor(water.width / 48);
  // Bajo los puentes también hay agua (el río sigue por debajo).
  const wet = ['water', 'bridge'];
  const waterLayers = Array.from({ length: waterFrames }, (_, f) => layer(scene, `map.water.${f}`, map, (g) =>
    cells(wet, (x, y) => drawAutotile(g, water, f * 48, x * T, y * T, (dx, dy) => isAt(wet, x + dx, y + dy, true)))).setVisible(f === 0));
  const flowers = img(scene, 'bw.flowers');
  const flowerLayers = [0, 1, 2, 3].map((f) => layer(scene, `map.flowers.${f}`, map, (g) =>
    cells(['flowers'], (x, y) => g.drawImage(flowers, f * T, 0, T, T, x * T, y * T, T, T))).setVisible(f === 0));
  // Puentes: tablones de madera sobre el agua, con barandilla donde el puente da al agua.
  if (map.rows.some((row) => [...row].some((ch) => map.legend[ch] === 'bridge'))) layer(scene, 'map.bridge', map, (g) => cells(['bridge'], (x, y) => drawBridge(g, x, y, (dx, dy) => isAt(['bridge'], x + dx, y + dy, false))));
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
    if (cave) break;
    if (!tree(x, y)) continue;
    const wide = tree(x + 1, y);
    const tall = tree(x, y + 1) && (!wide || tree(x + 1, y + 1));
    for (let yy = y; yy <= y + (tall ? 1 : 0); yy++) for (let xx = x; xx <= x + (wide ? 1 : 0); xx++) covered.add(`${xx},${yy}`);
    const cx = wide ? (x + 1) * T : x * T + T / 2;
    const lastRow = y + (tall ? 1 : 0);
    // En el borde de abajo del mapa el árbol baja un poco más para no tapar tanto el camino.
    const bottom = (lastRow + 1) * T + (lastRow === h - 1 ? 14 : 4);
    scene.add.image(cx * S, bottom * S, 'bw.tree').setOrigin(0.5, 1).setScale(S).setDepth(bottom * S);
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
