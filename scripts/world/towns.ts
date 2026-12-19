// Planos de las 15 ciudades de Naipa. Cada una tiene su forma, su tamaño y su ambiente (puerto, cantera, ciénaga,
// ciudad nevada...), con las ideas de los juegos y de los fangames bien valorados:
// - el Centro Pokémon es de los primeros edificios que se ven al llegar, y el gimnasio destaca (con valla o jardín);
// - una plaza o un parque con fuente, bancos y farolas; calles de adoquín o baldosa y caminos de tierra;
// - edificios sin puerta y adornos (puestos, cajas, contenedores, faro, monumentos) para que no parezca vacía;
// - salidas claras en el borde, sin callejones sin salida, y bordes de árboles irregulares.
// El resto (interiores, puertas, gente) lo pone buildTown en build.ts.

import { OBJECT_SPRITES } from '../../src/shared/content';

export type Side = 'N' | 'S' | 'E' | 'W';
type Dir = 'up' | 'down' | 'left' | 'right';
export interface P { x: number; y: number }

/**
 * Edificios de los pueblos (public/assets/bw): casillas que ocupan y puerta(s), contadas desde la izquierda.
 * Tiene que coincidir con OBJECT_SPRITES de src/shared/content.ts.
 */
export const BUILDINGS: Record<string, { w: number; h: number; door: number[] }> = {
  'obj-center': { w: 7, h: 9, door: [3] },
  'obj-gym': { w: 7, h: 9, door: [3] },
  'bld-center': { w: 7, h: 5, door: [3] },
  'bld-gym-a': { w: 9, h: 9, door: [4] },
  'bld-gym-b': { w: 9, h: 10, door: [4] },
  'house-small': { w: 5, h: 6, door: [1] },
  'bld-house-blue': { w: 5, h: 7, door: [2] },
  'bld-house-orange': { w: 8, h: 8, door: [4] },
  'bld-apartment': { w: 5, h: 9, door: [1] },
  'bld-house-teal': { w: 6, h: 5, door: [2] },
  'bld-house-dark': { w: 5, h: 8, door: [2] },
  'bld-house-dark2': { w: 5, h: 8, door: [2] },
  'bld-shop-flower': { w: 5, h: 7, door: [2] },
  'bld-shop-cafe': { w: 5, h: 9, door: [4] },
  'bld-hall': { w: 7, h: 7, door: [3] },
  'bld-house-small2': { w: 5, h: 5, door: [2] },
  // Ciudades grandes (versión 10). Sin puerta (`door: []`): edificios de relleno que no se pueden visitar.
  'bld-tower': { w: 7, h: 10, door: [3] },
  'bld-office': { w: 7, h: 10, door: [] },
  'bld-museum': { w: 8, h: 9, door: [4, 5, 6] },
  'bld-hotel': { w: 5, h: 11, door: [2] },
  'bld-flat': { w: 5, h: 8, door: [1] },
  'bld-house-terra': { w: 7, h: 7, door: [3] },
  'bld-house-terra2': { w: 6, h: 7, door: [2] },
  'bld-dome': { w: 6, h: 7, door: [2, 3] },
  'bld-tower-round': { w: 4, h: 8, door: [] },
  'bld-block': { w: 5, h: 10, door: [] },
};

/** Adornos: cuántas filas de abajo no se pueden pisar (las de arriba se pasan por detrás) y su tamaño. */
export const DECOR: Record<string, number> = Object.fromEntries(Object.entries(OBJECT_SPRITES).filter(([, d]) => d.base).map(([k, d]) => [k, d.base!]));
const DECOR_SIZE: Record<string, [number, number]> = Object.fromEntries(Object.entries(OBJECT_SPRITES).filter(([, d]) => d.base).map(([k, d]) => [k, [d.w, d.h]]));

/** Caracteres del plano de un pueblo (los mismos que las rutas, más los suelos y vallas de ciudad). */
export const TOWN_LEGEND: Record<string, string> = {
  '.': 'grass', ',': 'path', '"': 'tallgrass', T: 'tree', '~': 'water', F: 'flowers', _: 'ledge', H: 'house', D: 'door', '=': 'bridge',
  '-': 'road', '+': 'plaza', ':': 'tiles', ';': 'stone', '%': 'cobble', '|': 'fence', h: 'hedge',
};
export const TOWN_SOLID = ['tree', 'water', 'house', 'fence', 'hedge'];
const WALK = new Set(['.', ',', '"', 'F', '-', '+', ':', ';', '%', '=', 'D', '_']);

export interface Spot extends P { dir: Dir; walk?: string; idle?: 'still' | 'look' }

/** Constructor de un pueblo: un plano de caracteres, edificios, adornos y los sitios importantes. */
export class TB {
  g: string[][];
  objects: { sprite: string; x: number; y: number }[] = [];
  center!: P;
  gym: P | null = null;
  gymSprite: string | null = null;
  lots: { sprite: string; door: P; doors: P[] }[] = [];
  exits: Partial<Record<Side, P[]>> = {};
  sign!: P;
  fly!: P;
  /** Sitios para la gente de la historia (las que se turnan en la misma casilla), por orden. */
  story: Spot[] = [];
  /** Sitios con sentido para la gente de ambiente (junto a la fuente, a un puesto, a un banco...). */
  spots: Spot[] = [];
  season?: 'winter' | 'autumn' | 'spring';
  constructor(public w: number, public h: number, fill = 'T') {
    this.g = Array.from({ length: h }, () => Array.from({ length: w }, () => fill));
  }
  at(x: number, y: number) { return this.g[y]?.[x] ?? 'T'; }
  set(x: number, y: number, ch: string) { if (this.g[y]?.[x] !== undefined) this.g[y][x] = ch; }
  rect(x0: number, y0: number, x1: number, y1: number, ch: string) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, ch);
  }
  /** Como rect, pero sin pisar edificios, adornos ni puertas. */
  paint(x0: number, y0: number, x1: number, y1: number, ch: string) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!['H', 'D', '|', 'h'].includes(this.at(x, y))) this.set(x, y, ch);
  }
  /** Borde de árboles irregular: entrantes y salientes de 1 casilla a lo largo de un rectángulo interior. */
  ragged(x0: number, y0: number, x1: number, y1: number, seed: number) {
    let s = seed;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let x = x0; x <= x1; x += 2) {
      if (r() < 0.35) this.rect(x, y0, x + 1, y0, 'T');
      if (r() < 0.35) this.rect(x, y1, x + 1, y1, 'T');
    }
    for (let y = y0; y <= y1; y += 2) {
      if (r() < 0.35) this.rect(x0, y, x0, y + 1, 'T');
      if (r() < 0.35) this.rect(x1, y, x1, y + 1, 'T');
    }
  }
  /** Edificio con puerta: lo de arriba (tejado) se puede pasar por detrás y conserva el suelo que había. */
  building(sprite: string, x: number, y: number): P {
    const { w, h, door } = BUILDINGS[sprite];
    for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + w; xx++) if (['T', 'H', '|', 'h', '~'].includes(this.at(xx, yy))) this.set(xx, yy, '.');
    for (let yy = y + 2; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, 'H');
    for (const d of door) this.set(x + d, y + h - 1, 'D');
    this.objects.push({ sprite, x, y });
    return { x: x + (door[0] ?? 0), y: y + h - 1 };
  }
  /** Casa de la calle (el orden de las parcelas es el de las casas del pueblo). Las puertas anchas tienen varias casillas. */
  lot(sprite: string, x: number, y: number) {
    const door = this.building(sprite, x, y);
    this.lots.push({ sprite, door, doors: BUILDINGS[sprite].door.map((d) => ({ x: x + d, y: y + BUILDINGS[sprite].h - 1 })) });
  }
  /** Edificio de relleno, sin puerta (torres de oficinas, bloques de pisos...). */
  prop(sprite: string, x: number, y: number) { this.building(sprite, x, y); }
  deco(sprite: string, x: number, y: number) {
    const [w, h] = DECOR_SIZE[sprite];
    for (let yy = y + h - DECOR[sprite]; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, 'H');
    this.objects.push({ sprite, x, y });
  }
  /** Salida de 2 casillas en un borde (`at`: x para N y S, y para E y O), con su suelo hasta dentro. */
  exit(side: Side, at: number, ground: string, depth = 3) {
    const cells = side === 'N' ? [{ x: at, y: 0 }, { x: at + 1, y: 0 }] : side === 'S' ? [{ x: at, y: this.h - 1 }, { x: at + 1, y: this.h - 1 }]
      : side === 'W' ? [{ x: 0, y: at }, { x: 0, y: at + 1 }] : [{ x: this.w - 1, y: at }, { x: this.w - 1, y: at + 1 }];
    this.exits[side] = cells;
    for (const c of cells) for (let k = 0; k < depth; k++) {
      const x = c.x + (side === 'W' ? k : side === 'E' ? -k : 0), y = c.y + (side === 'N' ? k : side === 'S' ? -k : 0);
      this.set(x, y, ground);
    }
  }
  /** Valla alrededor de un rectángulo, con huecos (casillas que se dejan abiertas). */
  fence(x0: number, y0: number, x1: number, y1: number, gaps: P[] = [], ch = '|', sides = 'NSEW') {
    const put = (x: number, y: number) => { if (!gaps.some((g) => g.x === x && g.y === y) && !['H', 'D'].includes(this.at(x, y))) this.set(x, y, ch); };
    for (let x = x0; x <= x1; x++) { if (sides.includes('N')) put(x, y0); if (sides.includes('S')) put(x, y1); }
    for (let y = y0; y <= y1; y++) { if (sides.includes('W')) put(x0, y); if (sides.includes('E')) put(x1, y); }
  }
  spot(x: number, y: number, dir: Dir, idle: 'still' | 'look' = 'look') { this.spots.push({ x, y, dir, idle }); }
  walker(x: number, y: number, dir: Dir, walk: string) { this.spots.push({ x, y, dir, walk }); }
  storySpot(x: number, y: number, dir: Dir) { this.story.push({ x, y, dir }); }
  walkable(x: number, y: number) { return WALK.has(this.at(x, y)); }
  rows() { return this.g.map((r) => r.join('')); }
  /** Agranda el plano `n` casillas por un lado (con árboles) y mueve todo lo ya puesto para que siga en su sitio. */
  grow(side: Side, n: number) {
    const dx = side === 'W' ? n : 0, dy = side === 'N' ? n : 0;
    const w2 = this.w + (side === 'E' || side === 'W' ? n : 0), h2 = this.h + (side === 'N' || side === 'S' ? n : 0);
    const g2 = Array.from({ length: h2 }, () => Array.from({ length: w2 }, () => 'T'));
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g2[y + dy][x + dx] = this.g[y][x];
    this.g = g2; this.w = w2; this.h = h2;
    const sh = (p: P) => { p.x += dx; p.y += dy; };
    this.objects.forEach(sh); sh(this.center); if (this.gym) sh(this.gym); this.lots.forEach((l) => { sh(l.door); l.doors.forEach(sh); });
    for (const cells of Object.values(this.exits)) cells!.forEach(sh);
    sh(this.sign); sh(this.fly); this.story.forEach(sh); this.spots.forEach(sh);
  }
}

/** Casas que caben en un barrio (de hasta 7 de alto, para que quepan encima de la calle). */
const BARRIO_HOUSES = ['bld-house-blue', 'house-small', 'bld-house-teal', 'bld-house-small2'];

/**
 * Barrio nuevo en un lado del pueblo sin salida: una calle con `count` casas (con su puerta a la calle), jardines
 * vallados con flores, farolas, un banco, un árbol de bayas y un camino que lo une al pueblo atravesando los árboles
 * por donde la calle de dentro queda más cerca. Así cada ciudad crece sin tocar su plano. Devuelve el sprite de cada
 * casa nueva (ya añadidas a `b.lots`) y dónde va el árbol de bayas.
 */
export function barrio(b: TB, side: 'N' | 'S', count: number, seed: number): { sprites: string[]; berry: P | null } {
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const D = side === 'N' ? 12 : 13;
  const oldH = b.h;
  b.grow(side, D);
  // Filas del barrio: casas encima de la calle (con la puerta abajo, a la calle) y árboles alrededor.
  const top = side === 'N' ? 2 : oldH + 1;           // primera fila de casas
  const street = top + 7;                              // calle (2 filas)
  const x0 = 2, x1 = b.w - 3;
  b.rect(x0, top, x1, street + 1, '.');
  b.rect(x0, street, x1, street + 1, ',');
  b.ragged(x0, top, x1, street + 1, seed);
  b.rect(x0 + 1, street, x1 - 1, street + 1, ',');
  // Camino al pueblo: la columna (de 2) donde una casilla de paso del pueblo queda más cerca de la calle.
  const dir = side === 'N' ? 1 : -1;
  const from = side === 'N' ? street + 2 : street - 1;  // primera fila, saliendo de la calle hacia el pueblo
  const inTown = (y: number) => (side === 'N' ? y >= D : y < oldH);
  // Casillas del pueblo a las que se llega desde el Centro (para no unir el barrio con un rincón cerrado).
  const reach = new Set<string>([`${b.fly.x},${b.fly.y}`]);
  for (const q = [b.fly]; q.length;) {
    const p = q.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= b.w || n.y >= b.h || reach.has(`${n.x},${n.y}`) || !b.walkable(n.x, n.y)) continue;
      reach.add(`${n.x},${n.y}`); q.push(n);
    }
  }
  let best: { x: number; y: number; score: number } | null = null;
  for (let x = x0 + 2; x <= x1 - 3; x++) {
    for (let k = 0; k < 16; k++) {
      const y = from + dir * k;
      if ([x, x + 1].some((xx) => ['H', 'D', '|', 'h', '~'].includes(b.at(xx, y)))) break;
      if (inTown(y) && reach.has(`${x},${y}`) && reach.has(`${x + 1},${y}`)) {
        const score = k + Math.abs(x - b.w / 2) / 40;
        if (!best || score < best.score) best = { x, y, score };
        break;
      }
    }
  }
  if (!best) throw new Error('barrio: no hay por dónde unir el barrio con el pueblo');
  const cx = best.x;
  for (let y = from; y !== best.y; y += dir) { b.set(cx, y, ','); b.set(cx + 1, y, ','); }
  // Casas a los lados del camino, con un hueco entre ellas (jardín vallado o flores).
  const sprites: string[] = [];
  const slots: number[] = [];
  // Dos tramos (a cada lado del camino al pueblo); en cada uno, casas con 2 casillas de jardín entre ellas.
  const segs: [number, number][] = [[x0 + 1, cx - 1], [cx + 2, x1 - 1]];
  let k = 0;
  for (const [a, z] of segs) {
    let x = a;
    while (slots.length < count) {
      let sp = BARRIO_HOUSES[(Math.floor(seed / 7) + k) % BARRIO_HOUSES.length];
      if (x + BUILDINGS[sp].w - 1 > z) sp = BARRIO_HOUSES.find((q) => x + BUILDINGS[q].w - 1 <= z) ?? '';
      if (!sp) break;
      slots.push(x); sprites.push(sp); k++;
      x += BUILDINGS[sp].w + 1 + (r() < 0.5 ? 1 : 0);
    }
  }
  // De izquierda a derecha, para que las casas tengan un orden fijo.
  const order = slots.map((_, i) => i).sort((i, j) => slots[i] - slots[j]);
  const sx = order.map((i) => slots[i]), ss = order.map((i) => sprites[i]);
  slots.splice(0, slots.length, ...sx); sprites.splice(0, sprites.length, ...ss);
  slots.forEach((hx, i) => {
    const sp = sprites[i], { h } = BUILDINGS[sp];
    b.lot(sp, hx, street - h);
  });
  // Entre casa y casa: jardín con flores (o una farola) y, en uno, el árbol de bayas.
  let berry: P | null = null;
  for (let i = 0; i < slots.length; i++) {
    const gx = slots[i] + BUILDINGS[sprites[i]].w;
    const nx = slots[i + 1] ?? x1;
    if (gx > cx - 2 && gx < cx + 3) continue;
    if (nx - gx >= 2) {
      if (!berry && r() < 0.7 && b.at(gx, street - 2) === '.') { berry = { x: gx, y: street - 2 }; b.rect(gx, street - 1, gx, street - 1, 'F'); }
      else b.rect(gx, street - 2, Math.min(nx - 1, gx + 1), street - 1, 'F');
    }
  }
  b.walker(cx - 2, street, 'left', 'LL..RR..');
  b.spot(Math.min(x1 - 2, cx + 4), street + 1, 'up', 'look');
  return { sprites, berry };
}

export interface TownCtx { gymSprite: string | null; houses: (string | undefined)[]; tallgrass: boolean }
type Blueprint = (b: TB, c: TownCtx) => void;

// ------------------------------------------------------------------ los planos
// Convenciones: 'T' árboles, '.' césped, ',' tierra, '-' adoquín, '+' plaza, ':' baldosa, ';' losa, '%' empedrado.

export const TOWNS: Record<string, { w: number; h: number; draw: Blueprint }> = {
  // Ciudad Sobre: la primera ciudad. Avenida de adoquín desde la Ruta 1 hasta una plaza con fuente; el gimnasio
  // al norte, con su jardín vallado; el Bazar de Tomás en la plaza.
  'ciudad-sobre': {
    w: 36, h: 30,
    draw(b, c) {
      b.rect(2, 2, 33, 27, '.');
      b.ragged(2, 2, 33, 27, 11);
      // Avenida norte-sur, calle oeste-este y plaza.
      b.exit('S', 17, '-', 4);
      b.rect(17, 10, 18, 28, '-');
      b.exit('W', 15, '-', 3);
      b.rect(0, 15, 31, 16, '-');
      b.rect(10, 11, 25, 20, '+');
      // Gimnasio al norte con su jardín vallado.
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 14, 10 - 9);
      b.rect(16, 10, 20, 10, '-');
      b.fence(11, 2, 25, 10, [16, 17, 18, 19, 20].map((x) => ({ x, y: 10 })), '|', 'SEW');
      b.rect(12, 3, 13, 9, 'F'); b.rect(23, 3, 24, 9, 'F');
      // Fuente en medio de la plaza, con bancos y farolas.
      b.deco('deco-fountain', 16, 12);
      b.deco('deco-bench', 12, 18); b.deco('deco-bench', 22, 18);
      for (const [x, y] of [[10, 11], [25, 11], [10, 20], [25, 20]]) b.deco('deco-lamp', x, y - 2);
      // Centro Pokémon junto a la entrada sur, a la izquierda de la avenida.
      b.center = b.building('bld-center', 9, 21);
      b.paint(9, 26, 16, 26, '-');
      for (const y of [22, 25]) { b.deco('deco-lamp', 16, y - 2); b.deco('deco-lamp', 19, y - 2); }
      // Casas: la de Tomás (noroeste), la del vecino (sureste) y el Bazar mirando a la calle (este).
      b.lot(c.houses[0] ?? 'bld-house-blue', 3, 5);
      b.paint(5, 12, 5, 14, ',');
      b.lot(c.houses[1] ?? 'bld-house-teal', 25, 21);
      b.paint(25, 26, 30, 26, ','); b.paint(31, 17, 31, 26, ',');
      b.lot(c.houses[2] ?? 'bld-shop-cafe', 27, 6);
      b.deco('deco-table', 32, 11); b.deco('deco-pot', 26, 13);
      // Arboleda y flores.
      b.lot(c.houses[3] ?? 'bld-house-small2', 3, 19);
      b.paint(5, 24, 5, 26, ','); b.paint(5, 26, 8, 26, ',');
      b.deco('deco-tree', 29, 1); b.deco('deco-tree', 8, 18);
      b.rect(20, 22, 23, 23, 'F');
      b.sign = { x: 15, y: 27 }; b.set(15, 27, '.');
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(28, 17, 'left');
      b.spot(15, 19, 'up', 'still'); b.spot(20, 19, 'up', 'look'); b.spot(14, 15, 'right', 'still');
      b.walker(20, 22, 'right', 'RRR..LLL..'); b.walker(13, 20, 'right', 'RRRR..LLLL..');
    },
  },
  // Pueblo Brillo: pueblo de flores y caminos de tierra; el gimnasio-invernadero entre setos y el herbolario.
  'pueblo-brillo': {
    w: 30, h: 26,
    draw(b, c) {
      b.season = 'spring';
      b.rect(2, 2, 27, 23, '.');
      b.ragged(2, 2, 27, 23, 23);
      b.exit('E', 13, ',', 3); b.exit('N', 14, ',', 3);
      b.rect(3, 13, 29, 14, ','); b.rect(14, 0, 15, 14, ',');
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 4, 2);
      b.paint(8, 12, 8, 12, ',');
      b.rect(3, 4, 3, 11, 'h'); b.rect(13, 4, 13, 11, 'h');
      b.center = b.building('bld-center', 17, 6);
      b.paint(20, 11, 20, 12, ',');
      b.lot(c.houses[0] ?? 'bld-house-orange', 3, 15);
      b.lot(c.houses[1] ?? 'bld-house-teal', 22, 16);
      b.lot(c.houses[2] ?? 'bld-shop-flower', 15, 16);
      b.paint(7, 23, 24, 23, ','); b.paint(12, 15, 12, 23, ','); b.paint(24, 21, 24, 23, ',');
      b.rect(17, 2, 26, 4, '"'); b.rect(25, 5, 26, 11, '"');
      b.rect(5, 12, 7, 12, 'F'); b.rect(9, 12, 12, 12, 'F'); b.rect(16, 12, 19, 12, 'F'); b.rect(21, 12, 26, 12, 'F');
      b.rect(13, 16, 13, 21, 'F'); b.rect(20, 16, 21, 22, 'F');
      b.deco('deco-pot', 14, 21); b.deco('deco-bench', 16, 15); b.deco('deco-plant', 26, 21);
      b.deco('deco-lamp', 16, 9); b.deco('deco-lamp', 11, 15);
      b.sign = { x: 16, y: 12 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(11, 12, 'right'); b.storySpot(18, 15, 'down');
      b.spot(16, 14, 'down', 'still'); b.spot(10, 17, 'right', 'look'); b.spot(22, 13, 'up', 'look');
      b.walker(21, 15, 'right', 'RR..LL..'); b.walker(25, 15, 'down', 'DD..UU..');
    },
  },
  // Ciudad Folio: la ciudad del papel. Plaza de losas ante el gimnasio, el almacén de papel con sus cajas y
  // hileras de árboles (de ellos sale el papel).
  'ciudad-folio': {
    w: 34, h: 30,
    draw(b, c) {
      b.rect(2, 2, 31, 27, '.');
      b.ragged(2, 2, 31, 27, 31);
      b.exit('S', 16, ';', 4); b.exit('E', 14, ';', 3);
      b.rect(16, 10, 17, 29, ';'); b.rect(17, 14, 33, 15, ';');
      b.rect(10, 10, 23, 19, ';');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 12, 1);
      b.rect(10, 3, 11, 9, 'h'); b.rect(21, 3, 22, 9, 'h');
      b.center = b.building('bld-center', 19, 21);
      b.paint(17, 26, 22, 26, ';');
      b.lot(c.houses[0] ?? 'bld-house-orange', 2, 11);
      b.paint(6, 19, 9, 19, ',');
      b.deco('deco-crates', 2, 20); b.deco('deco-crates', 6, 21); b.deco('deco-container', 3, 24);
      b.lot(c.houses[1] ?? 'bld-shop-cafe', 25, 4);
      b.paint(29, 13, 29, 13, ';');
      b.lot(c.houses[2] ?? 'bld-house-blue', 3, 2);
      b.paint(5, 9, 5, 10, ','); b.paint(5, 10, 9, 10, ',');
      b.lot(c.houses[3] ?? 'bld-house-teal', 9, 22);
      b.paint(11, 27, 16, 27, ',');
      for (const x of [20, 24, 28]) b.deco('deco-tree', x, 16);
      b.deco('deco-board', 13, 17); b.deco('deco-bench', 19, 18);
      for (const [x, y] of [[10, 10], [23, 10], [10, 19], [23, 19]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 15, y: 26 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.spot(14, 16, 'up', 'still'); b.spot(20, 12, 'left', 'look'); b.spot(12, 12, 'right', 'look');
      b.walker(27, 22, 'right', 'RR..LL..'); b.walker(11, 14, 'right', 'RRRR..LLLL..');
    },
  },
  // Puerto Mazo: calle mayor entre los dos caminos, muelle empedrado con contenedores, embarcaderos y un faro.
  'puerto-mazo': {
    w: 40, h: 30,
    draw(b, c) {
      b.rect(2, 2, 37, 20, '.');
      b.ragged(2, 2, 37, 9, 41);
      b.rect(0, 21, 39, 29, '~');
      b.exit('W', 9, '-', 3); b.exit('E', 9, '-', 3);
      // Al sur, el mar: nadando se llega a la Ruta 24 y a Isla Comodín (desde la versión 9).
      b.exit('S', 20, '~', 1);
      b.rect(0, 9, 39, 10, '-');
      b.rect(2, 16, 37, 20, '%');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 16, 0);
      b.center = b.building('bld-center', 6, 4);
      b.lot(c.houses[0] ?? 'house-small', 2, 11);
      b.lot(c.houses[1] ?? 'bld-house-teal', 9, 11);
      b.lot(c.houses[2] ?? 'bld-shop-cafe', 28, 0);
      b.lot(c.houses[3] ?? 'bld-house-blue', 33, 11);
      b.paint(7, 11, 8, 15, '%'); b.paint(15, 11, 32, 15, '%');
      b.rect(12, 21, 13, 25, '='); b.rect(26, 21, 27, 24, '=');
      b.rect(30, 22, 37, 26, '%'); b.rect(28, 23, 29, 24, '=');
      b.deco('deco-lighthouse', 32, 18);
      b.deco('deco-container', 16, 16); b.deco('deco-container', 21, 16); b.deco('deco-crates', 3, 18); b.deco('deco-crates', 27, 16);
      for (const x of [5, 11, 17, 23, 29]) b.deco('deco-lamp', x, 18);
      for (const x of [4, 13, 26, 36]) b.deco('deco-lamp', x, 6);
      b.deco('deco-table', 34, 6); b.deco('deco-bench', 14, 13);
      b.sign = { x: 3, y: 8 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(24, 20, 'down');
      b.spot(13, 20, 'down', 'still'); b.spot(10, 20, 'down', 'look'); b.spot(19, 14, 'up', 'look');
      b.walker(30, 12, 'right', 'RR..LL..'); b.walker(7, 17, 'right', 'RRR..LLL..');
    },
  },
  // Ciudad Calcomanía: la gran imprenta. Plaza de baldosas, quiosco de prensa, carteles y cajas de papel.
  'ciudad-calcomania': {
    w: 36, h: 30,
    draw(b, c) {
      b.rect(2, 2, 33, 27, '.');
      b.ragged(2, 2, 33, 27, 53);
      b.exit('W', 16, ':', 3); b.exit('N', 22, ':', 3);
      b.rect(0, 16, 12, 17, ':'); b.rect(22, 0, 23, 12, ':');
      b.rect(12, 12, 29, 20, ':');
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 13, 1);
      b.paint(17, 11, 17, 11, ':');
      b.center = b.building('bld-center', 25, 21);
      b.paint(28, 26, 28, 26, ':'); b.paint(24, 21, 24, 26, ':'); b.paint(24, 26, 27, 26, ':');
      b.lot(c.houses[0] ?? 'bld-house-dark', 2, 3);
      b.paint(4, 11, 4, 15, ',');
      b.lot(c.houses[1] ?? 'bld-apartment', 3, 18);
      b.paint(4, 27, 11, 27, ','); b.paint(11, 21, 11, 27, ',');
      b.lot(c.houses[2] ?? 'bld-shop-flower', 7, 4);
      b.paint(9, 11, 9, 15, ','); b.paint(4, 15, 11, 15, ',');
      b.lot(c.houses[3] ?? 'bld-house-small2', 27, 4);
      b.paint(29, 9, 29, 11, ':');
      b.deco('deco-kiosk', 15, 21); b.deco('deco-board', 19, 13); b.deco('deco-board', 25, 13);
      b.deco('deco-crates', 30, 13); b.deco('deco-crates', 13, 23); b.deco('deco-hydrant', 21, 21);
      for (const [x, y] of [[12, 12], [29, 12], [12, 20], [29, 20]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 3, y: 15 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.spot(16, 15, 'up', 'look'); b.spot(20, 18, 'up', 'still'); b.spot(14, 18, 'down', 'look');
      b.walker(19, 23, 'right', 'RRR..LLL..'); b.walker(30, 17, 'left', 'LLL..RRR..');
    },
  },
  // Altos de Sello: pueblo de montaña en dos terrazas (se baja saltando y se sube por la escalera del centro).
  'altos-de-sello': {
    w: 30, h: 28,
    draw(b, c) {
      b.season = 'autumn';
      b.rect(2, 2, 27, 26, '.');
      b.ragged(2, 2, 27, 26, 61);
      b.exit('S', 14, ',', 3); b.exit('E', 8, ';', 3);
      b.rect(14, 8, 15, 27, ','); b.rect(14, 8, 29, 9, ';');
      b.rect(2, 13, 13, 13, '_'); b.rect(16, 13, 27, 13, '_');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 4, 2);
      b.paint(8, 11, 13, 11, ',');
      b.lot(c.houses[0] ?? 'bld-house-blue', 18, 1);
      b.center = b.building('bld-center', 4, 15);
      b.paint(7, 20, 13, 20, ',');
      b.lot(c.houses[1] ?? 'house-small', 19, 14);
      b.paint(16, 20, 20, 20, ',');
      b.lot(c.houses[2] ?? 'bld-house-small2', 8, 21);
      b.paint(10, 26, 13, 26, ',');
      b.rect(22, 21, 27, 25, '"'); b.rect(23, 2, 27, 6, '"');
      b.deco('deco-bench', 24, 10); b.deco('deco-board', 26, 11); b.deco('deco-lamp', 16, 5); b.deco('deco-lamp', 13, 17);
      b.rect(16, 11, 21, 12, 'F');
      b.sign = { x: 16, y: 23 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(16, 10, 'left');
      b.spot(23, 11, 'up', 'still'); b.spot(5, 12, 'down', 'look'); b.spot(17, 16, 'left', 'look');
      b.walker(3, 22, 'right', 'RRR..LLL..'); b.walker(24, 16, 'down', 'DD..UU..');
    },
  },
  // Ciudad Voltio: cuadrícula de calles con farolas por todas partes, bocas de riego y un quiosco.
  'ciudad-voltio': {
    w: 38, h: 30,
    draw(b, c) {
      b.rect(2, 2, 35, 27, '.');
      b.ragged(2, 2, 35, 27, 71);
      b.exit('W', 13, '-', 3); b.exit('S', 18, '-', 3);
      b.rect(0, 13, 35, 14, '-'); b.rect(18, 13, 19, 29, '-'); b.rect(2, 25, 35, 26, '-');
      b.rect(13, 15, 24, 21, ':');
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 14, 2);
      b.paint(18, 12, 18, 12, '-');
      b.center = b.building('bld-center', 4, 6);
      b.paint(7, 11, 7, 12, '-');
      b.lot(c.houses[0] ?? 'bld-apartment', 4, 16);
      b.paint(5, 25, 5, 25, '-');
      b.lot(c.houses[1] ?? 'bld-shop-cafe', 27, 3);
      b.paint(31, 12, 31, 12, '-');
      b.lot(c.houses[2] ?? 'bld-house-dark2', 25, 16);
      b.paint(27, 24, 27, 24, '-');
      b.lot(c.houses[3] ?? 'bld-house-teal', 30, 17);
      b.paint(32, 22, 32, 24, '-');
      b.deco('deco-kiosk', 10, 16); b.deco('deco-board', 21, 16); b.deco('deco-bench', 14, 20);
      for (const x of [3, 9, 15, 22, 28, 34]) b.deco('deco-lamp', x, 10);
      for (const x of [3, 9, 15, 22, 28, 34]) b.deco('deco-lamp', x, 22);
      for (const [x, y] of [[12, 15], [25, 12], [17, 23]]) b.deco('deco-hydrant', x, y - 1);
      b.sign = { x: 17, y: 27 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.spot(22, 19, 'up', 'still'); b.spot(15, 17, 'right', 'look'); b.spot(11, 21, 'up', 'look');
      b.walker(20, 18, 'right', 'RR..LL..'); b.walker(6, 15, 'right', 'RRR..LLL..');
    },
  },
  // Cantera Relieve: patio de la cantera, de losa, con la estatua que tallan; bordillos de roca al este.
  'cantera-relieve': {
    w: 34, h: 30,
    draw(b, c) {
      b.rect(2, 2, 31, 27, '.');
      b.ragged(2, 2, 31, 27, 83);
      b.exit('N', 16, ';', 3); b.exit('S', 16, ';', 3); b.exit('W', 14, ';', 3);
      b.rect(16, 0, 17, 29, ';'); b.rect(0, 14, 17, 15, ';');
      b.rect(10, 10, 23, 18, ';');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 22, 0);
      b.paint(26, 9, 26, 9, ';'); b.paint(24, 9, 26, 9, ';');
      b.center = b.building('bld-center', 8, 4);
      b.paint(11, 9, 11, 9, ';');
      b.deco('deco-monument', 19, 11);
      b.lot(c.houses[0] ?? 'bld-house-dark', 2, 17);
      b.lot(c.houses[1] ?? 'house-small', 24, 19);
      b.lot(c.houses[2] ?? 'bld-house-small2', 9, 20);
      b.lot(c.houses[3] ?? 'bld-house-teal', 2, 8);
      b.paint(4, 25, 26, 25, ','); b.paint(11, 19, 11, 24, ',');
      b.paint(4, 13, 4, 13, ',');
      b.rect(25, 11, 31, 11, '_'); b.rect(27, 15, 30, 15, '_');
      b.deco('deco-crates', 12, 16); b.deco('deco-crates', 25, 17); b.deco('deco-crates', 29, 22);
      b.deco('deco-lamp', 15, 8); b.deco('deco-lamp', 18, 20);
      b.sign = { x: 15, y: 24 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(18, 16, 'right');
      b.spot(14, 13, 'right', 'look'); b.spot(20, 17, 'up', 'still'); b.spot(6, 16, 'up', 'look');
      b.walker(19, 23, 'right', 'RRR..LLL..'); b.walker(27, 13, 'left', 'LL..RR..');
    },
  },
  // Ciudad Torneo: gran plaza con el trofeo en el centro, gradas de bancos y la taquilla.
  'ciudad-torneo': {
    w: 38, h: 30,
    draw(b, c) {
      b.rect(2, 2, 35, 28, '.');
      b.ragged(2, 2, 35, 28, 97);
      b.exit('N', 18, ':', 3); b.exit('W', 14, ':', 3);
      b.rect(18, 0, 19, 10, ':'); b.rect(0, 14, 10, 15, ':');
      b.rect(10, 10, 27, 21, ':');
      b.deco('deco-monument', 17, 11);
      for (const x of [12, 14, 22, 24]) b.deco('deco-bench', x, 19);
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 22, 0);
      b.center = b.building('bld-center', 8, 2);
      b.paint(11, 7, 11, 9, ':');
      b.lot(c.houses[0] ?? 'bld-house-blue', 3, 17);
      b.paint(5, 24, 12, 24, ','); b.paint(12, 21, 12, 27, ',');
      b.lot(c.houses[1] ?? 'bld-shop-cafe', 29, 12);
      b.paint(27, 21, 33, 21, ':');
      b.lot(c.houses[2] ?? 'bld-house-small2', 14, 22);
      b.lot(c.houses[3] ?? 'bld-house-teal', 21, 22);
      b.paint(12, 27, 30, 27, ',');
      b.deco('deco-stall', 3, 7);
      for (const [x, y] of [[10, 10], [27, 10], [10, 21], [27, 21]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 17, y: 9 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(13, 9, 'down');
      b.spot(16, 18, 'up', 'still'); b.spot(21, 16, 'left', 'look'); b.spot(25, 13, 'left', 'look');
      b.walker(29, 27, 'left', 'LLL..RRR..'); b.walker(13, 12, 'right', 'RR..LL..');
    },
  },
  // Villa Arcilla: pueblo de las excavaciones, con las ruinas valladas (bustos y estatuas antiguas).
  'villa-arcilla': {
    w: 32, h: 28,
    draw(b, c) {
      b.season = 'autumn';
      b.rect(2, 2, 29, 25, '.');
      b.ragged(2, 2, 29, 25, 101);
      b.exit('W', 12, '%', 3); b.exit('E', 12, '%', 3); b.exit('N', 17, ',', 3);
      b.rect(0, 12, 31, 13, '%'); b.rect(17, 0, 18, 13, ',');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 2, 1);
      b.paint(6, 10, 6, 11, '%');
      b.center = b.building('bld-center', 20, 6);
      b.paint(23, 11, 23, 11, '%');
      b.lot(c.houses[0] ?? 'bld-house-dark2', 17, 16);
      b.lot(c.houses[1] ?? 'house-small', 23, 16);
      b.lot(c.houses[2] ?? 'bld-house-small2', 11, 4);
      b.paint(13, 9, 13, 11, ',');
      b.paint(14, 14, 14, 24, ','); b.paint(14, 24, 24, 24, ','); b.paint(24, 22, 24, 24, ',');
      b.rect(4, 16, 12, 22, ',');
      b.fence(3, 15, 12, 23, [{ x: 8, y: 15 }, { x: 9, y: 15 }]);
      b.paint(8, 14, 9, 14, ',');
      b.deco('deco-bust', 5, 17); b.deco('deco-bust', 10, 17); b.deco('deco-statue', 7, 20); b.deco('deco-crates', 9, 20);
      b.rect(26, 2, 29, 4, '"'); b.paint(26, 20, 29, 25, '"');
      b.deco('deco-board', 15, 10); b.deco('deco-lamp', 19, 11);
      b.sign = { x: 16, y: 14 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(20, 14, 'up');
      b.spot(8, 18, 'down', 'still'); b.spot(11, 21, 'left', 'look'); b.spot(4, 11, 'right', 'look');
      b.walker(22, 3, 'right', 'RR..LL..'); b.walker(5, 22, 'right', 'RR..LL..');
    },
  },
  // Ciénaga Tóner: charcas, pasarelas de madera sobre el agua y hierba alta por todas partes.
  'cienaga-toner': {
    w: 34, h: 30,
    draw(b, c) {
      b.rect(2, 2, 31, 27, '.');
      b.ragged(2, 2, 31, 27, 113);
      b.exit('W', 10, ',', 3); b.exit('E', 10, ',', 3); b.exit('S', 20, ',', 3);
      b.rect(0, 10, 33, 11, ','); b.rect(20, 10, 21, 29, ',');
      b.rect(3, 14, 13, 24, '~'); b.rect(8, 12, 9, 24, '='); b.rect(4, 25, 13, 25, ','); b.rect(8, 25, 9, 26, ',');
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 12, 0);
      b.center = b.building('bld-center', 23, 3);
      b.paint(26, 8, 26, 9, ',');
      b.lot(c.houses[0] ?? 'bld-house-dark', 3, 2);
      b.lot(c.houses[1] ?? 'house-small', 24, 16);
      b.paint(21, 22, 25, 22, ',');
      b.lot(c.houses[2] ?? 'bld-house-small2', 14, 15);
      b.paint(16, 20, 19, 20, ',');
      b.paint(27, 13, 31, 26, '"'); b.paint(14, 23, 18, 27, '"'); b.rect(2, 12, 7, 12, '"');
      b.deco('deco-bench', 10, 26); b.deco('deco-lamp', 7, 23); b.deco('deco-lamp', 22, 13); b.deco('deco-board', 10, 12);
      b.sign = { x: 19, y: 13 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(14, 12, 'down');
      b.spot(5, 26, 'up', 'still'); b.spot(22, 17, 'left', 'look'); b.spot(11, 9, 'down', 'look');
      b.walker(28, 8, 'left', 'LL..RR..'); b.walker(22, 26, 'up', 'UU..DD..');
    },
  },
  // Ciudad Escarcha: la ciudad nevada. Plaza de losas con el gran abeto, bancos y farolas.
  'ciudad-escarcha': {
    w: 34, h: 28,
    draw(b, c) {
      b.season = 'winter';
      b.rect(2, 2, 31, 25, '.');
      b.ragged(2, 2, 31, 25, 127);
      b.exit('E', 13, ';', 3); b.exit('N', 10, ';', 3);
      b.rect(10, 0, 11, 14, ';'); b.rect(3, 13, 33, 14, ';');
      b.rect(14, 15, 23, 22, ';');
      b.rect(18, 17, 19, 18, 'T');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 14, 2);
      b.paint(18, 11, 18, 12, ';');
      b.center = b.building('bld-center', 24, 5);
      b.paint(27, 10, 27, 12, ';');
      b.lot(c.houses[0] ?? 'bld-house-blue', 3, 3);
      b.paint(5, 10, 5, 12, ',');
      b.lot(c.houses[1] ?? 'house-small', 3, 16);
      b.lot(c.houses[2] ?? 'bld-house-small2', 25, 17);
      b.lot(c.houses[3] ?? 'bld-house-teal', 8, 17);
      b.paint(4, 22, 13, 22, ','); b.paint(10, 22, 10, 22, ','); b.paint(24, 22, 27, 22, ',');
      b.deco('deco-bench', 15, 20); b.deco('deco-bench', 21, 20); b.deco('deco-statue', 14, 15); b.deco('deco-statue', 23, 15);
      for (const [x, y] of [[13, 15], [24, 21]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 29, y: 15 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(12, 12, 'right');
      b.spot(18, 19, 'up', 'still'); b.spot(16, 17, 'right', 'look'); b.spot(21, 16, 'left', 'look');
      b.walker(5, 23, 'right', 'RRR..LLL..'); b.walker(30, 17, 'down', 'DD..UU..');
    },
  },
  // Ciudad Gradua: avenidas de baldosa, jardines geométricos de setos, bustos y la casa de subastas.
  'ciudad-gradua': {
    w: 38, h: 30,
    draw(b, c) {
      b.rect(2, 2, 35, 27, '.');
      b.ragged(2, 2, 35, 27, 131);
      b.exit('S', 18, ':', 3); b.exit('W', 12, ':', 3);
      b.rect(18, 12, 19, 29, ':'); b.rect(0, 12, 35, 13, ':');
      b.lot(c.houses[0] ?? 'bld-hall', 15, 3);
      b.paint(18, 10, 18, 11, ':');
      b.rect(10, 4, 13, 4, 'h'); b.rect(23, 4, 26, 4, 'h'); b.rect(10, 9, 13, 9, 'h'); b.rect(23, 9, 26, 9, 'h');
      b.rect(11, 5, 12, 8, 'F'); b.rect(24, 5, 25, 8, 'F');
      b.gymSprite = 'bld-gym-a';
      b.gym = b.building(b.gymSprite, 27, 1);
      b.paint(31, 10, 31, 11, ':');
      b.center = b.building('bld-center', 3, 4);
      b.paint(6, 9, 6, 11, ':');
      b.rect(10, 15, 25, 24, ':');
      b.lot(c.houses[1] ?? 'bld-house-dark2', 3, 16);
      b.paint(5, 24, 9, 24, ',');
      b.lot(c.houses[2] ?? 'house-small', 26, 17);
      b.lot(c.houses[3] ?? 'bld-house-blue', 31, 16);
      b.paint(25, 23, 33, 23, ',');
      for (const [x, y] of [[12, 16], [22, 16]]) { b.rect(x, y, x + 2, y, 'h'); b.rect(x, y + 3, x + 2, y + 3, 'h'); }
      b.deco('deco-bust', 13, 17); b.deco('deco-bust', 23, 17);
      b.deco('deco-statue', 16, 21); b.deco('deco-statue', 21, 21); b.deco('deco-fountain', 17, 14);
      for (const [x, y] of [[10, 15], [25, 15], [10, 24], [25, 24]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 17, y: 26 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(16, 11, 'down');
      b.spot(14, 22, 'right', 'still'); b.spot(23, 22, 'left', 'look'); b.spot(21, 11, 'down', 'look');
      b.walker(11, 23, 'right', 'RRR..LLL..'); b.walker(34, 14, 'down', 'DD..UU..');
    },
  },
  // Ciudad Ilustre: arte y jardines. Galería al aire libre (carteles), esculturas, terrazas de café y setos.
  'ciudad-ilustre': {
    w: 34, h: 30,
    draw(b, c) {
      b.season = 'spring';
      b.rect(2, 2, 31, 27, '.');
      b.ragged(2, 2, 31, 27, 149);
      b.exit('E', 15, '%', 3); b.exit('N', 12, '%', 3);
      b.rect(12, 0, 13, 16, '%'); b.rect(6, 15, 33, 16, '%');
      b.gymSprite = 'bld-gym-b';
      b.gym = b.building(b.gymSprite, 16, 2);
      b.paint(20, 12, 20, 14, '%');
      b.rect(15, 4, 15, 11, 'h'); b.rect(25, 4, 25, 11, 'h');
      b.center = b.building('bld-center', 25, 8);
      b.paint(28, 13, 28, 14, '%');
      b.lot(c.houses[0] ?? 'bld-house-orange', 2, 4);
      b.paint(6, 12, 6, 14, '%');
      b.rect(10, 18, 24, 25, ':');
      b.paint(12, 17, 13, 17, '%');
      b.lot(c.houses[1] ?? 'bld-house-teal', 25, 19);
      b.paint(24, 24, 27, 24, ',');
      b.lot(c.houses[2] ?? 'bld-house-small2', 3, 19);
      b.paint(5, 24, 10, 24, ',');
      b.deco('deco-monument', 15, 18);
      b.deco('deco-board', 11, 19); b.deco('deco-board', 21, 19); b.deco('deco-table', 11, 22); b.deco('deco-table', 22, 22);
      b.rect(2, 25, 7, 27, '"'); b.rect(27, 2, 31, 6, '"');
      b.paint(9, 3, 11, 11, 'F'); b.rect(26, 26, 31, 27, 'F');
      for (const [x, y] of [[10, 18], [24, 18]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 14, y: 14 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(11, 14, 'right');
      b.spot(16, 24, 'up', 'still'); b.spot(13, 21, 'right', 'look'); b.spot(20, 21, 'left', 'look');
      b.walker(29, 18, 'down', 'DD..UU..'); b.walker(17, 17, 'right', 'RR..LL..');
    },
  },
  // Meseta Baraja: la explanada de la Liga, con estatuas a los lados de la avenida y el monumento de la Liga.
  'meseta-baraja': {
    w: 32, h: 30,
    draw(b, c) {
      b.rect(2, 2, 29, 27, '.');
      b.ragged(2, 2, 29, 27, 151);
      b.exit('S', 15, ';', 3);
      b.rect(15, 9, 16, 29, ';');
      b.rect(8, 10, 23, 20, ';');
      b.building('obj-gym', 12, 0);
      b.center = b.building('bld-center', 2, 13);
      b.paint(5, 18, 7, 18, ';');
      b.lot(c.houses[0] ?? 'bld-house-blue', 24, 11);
      b.paint(26, 18, 26, 19, ',');
      b.lot(c.houses[1] ?? 'house-small', 2, 20);
      b.paint(3, 26, 14, 26, ',');
      b.lot(c.houses[2] ?? 'bld-house-small2', 24, 21);
      b.paint(17, 26, 26, 26, ','); b.paint(24, 19, 26, 19, ',');
      b.lot(c.houses[3] ?? 'bld-house-teal', 8, 21);
      b.deco('deco-monument', 18, 12);
      for (const y of [22, 25]) { b.deco('deco-statue', 13, y - 1); b.deco('deco-statue', 18, y - 1); }
      for (const [x, y] of [[8, 10], [23, 10], [8, 20], [23, 20]]) b.deco('deco-lamp', x, y - 2);
      b.sign = { x: 14, y: 21 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.spot(12, 15, 'right', 'look'); b.spot(17, 17, 'up', 'still'); b.spot(21, 15, 'left', 'look');
      b.walker(9, 12, 'right', 'RR..LL..'); b.walker(20, 23, 'right', 'RR..LL..');
    },
  },
  // Isla Comodín (desde la versión 9): isla en medio del mar, al sur de Puerto Mazo. Solo se llega nadando.
  // Playa alrededor, un faro sobre las rocas del noreste, la plaza con la estatua del Comodín y un muelle.
  'isla-comodin': {
    w: 38, h: 32,
    draw(b, c) {
      b.rect(0, 0, 37, 31, '~');
      b.rect(4, 4, 33, 27, ',');
      b.rect(6, 6, 31, 25, '.');
      // Esquinas redondeadas de la playa.
      for (const [x, y] of [[4, 4], [5, 4], [4, 5], [33, 4], [32, 4], [33, 5], [4, 27], [5, 27], [4, 26], [33, 27], [32, 27], [33, 26]]) b.set(x, y, '~');
      // Llegadas: al norte (desde Puerto Mazo) y al oeste (hacia el Remolino), nadando.
      b.exit('N', 18, '~', 1); b.exit('W', 14, '~', 1);
      // Caminos de arena: de la playa norte a la del sur y de la playa oeste a la del este.
      b.rect(18, 4, 19, 27, ','); b.rect(4, 12, 33, 13, ',');
      // Plaza con la estatua del Comodín.
      b.rect(14, 14, 23, 18, ':');
      b.deco('deco-monument', 17, 13);
      // Centro Pokémon y casas.
      b.center = b.building('bld-center', 8, 7);
      b.lot(c.houses[0] ?? 'bld-house-teal', 21, 7);
      b.lot(c.houses[1] ?? 'house-small', 7, 14);
      b.paint(8, 20, 8, 20, ',');
      b.lot(c.houses[2] ?? 'bld-house-small2', 26, 15);
      b.paint(24, 14, 25, 20, ','); b.paint(26, 20, 28, 20, ',');
      b.lot(c.houses[3] ?? 'bld-house-blue', 12, 19);
      b.paint(13, 26, 17, 26, ',');
      // El faro, sobre una explanada de piedra en la punta noreste.
      b.rect(28, 1, 35, 8, '%');
      b.rect(26, 4, 27, 5, '%');
      b.deco('deco-lighthouse', 30, 0);
      // Muelle de madera en la playa norte y cajas de pescadores.
      b.rect(12, 1, 13, 3, '=');
      b.deco('deco-crates', 8, 4);
      // Hierba alta (como en las rutas) y unos árboles.
      if (c.tallgrass) { b.rect(6, 21, 10, 25, '"'); b.rect(20, 21, 23, 25, '"'); }
      for (const [x, y] of [[6, 6], [7, 6], [6, 7], [31, 24], [31, 25], [30, 25], [16, 6], [16, 7], [31, 16], [31, 17]]) b.set(x, y, 'T');
      b.deco('deco-tree', 27, 22); b.deco('deco-tree', 6, 8);
      b.deco('deco-bench', 14, 17); b.deco('deco-bench', 22, 17);
      for (const [x, y] of [[14, 14], [23, 14]]) b.deco('deco-lamp', x, y - 2);
      b.rect(10, 13, 11, 13, 'F'); b.rect(15, 8, 16, 10, 'F'); b.rect(29, 21, 30, 22, 'F'); b.rect(24, 23, 25, 24, 'F');
      b.sign = { x: 16, y: 5 };
      b.fly = { x: b.center.x, y: b.center.y + 1 };
      b.storySpot(20, 5, 'down');
      b.spot(16, 17, 'right', 'look'); b.spot(21, 15, 'left', 'still'); b.spot(5, 13, 'right', 'look'); b.spot(29, 6, 'up', 'look');
      b.walker(9, 13, 'right', 'RRRR..LLLL..'); b.walker(20, 24, 'down', 'DD..UU..');
    },
  },
};
