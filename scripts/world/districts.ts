// Distritos nuevos de las ciudades grandes (desde la versión 10). Las ciudades que más pesan en la historia crecen
// por un lado sin salida (o por el de una salida, alargando su avenida hasta el borde nuevo) con un barrio entero de
// calles y manzanas, como los centros de las ciudades de los juegos de 5.ª generación:
// - calles de 2 casillas cada 13 filas y una o dos avenidas que las cruzan; una de las calles sigue la calle del
//   pueblo que queda más cerca (o la salida), para que el distrito sea parte de la ciudad y no un añadido;
// - en cada manzana con calle debajo, edificios con la puerta a la calle: casas, torres de oficinas, un edificio
//   singular con su explanada (museo, hotel, banco...), una plaza con fuente o un mercado con puestos;
// - en las manzanas sin calle debajo, parques con estanque, árboles, bancos, flores y algo escondido;
// - farolas, bocas de riego, bancos y gente por las aceras; un cartel con el nombre del distrito a la entrada.
// El plano del resto del pueblo no se toca (TB.grow mueve todo lo que ya había).

import { BUILDINGS, type P, TB } from './towns';

export type Block = 'casas' | 'torres' | 'plaza' | 'parque' | 'mercado' | 'muelle' | `hito:${string}`;

export interface DistrictCfg {
  /** Por dónde crece la ciudad. Si en ese lado hay una salida, su calle cruza el distrito hasta el borde nuevo. */
  side: 'E' | 'W';
  /** Casillas que crece (con el borde de árboles). */
  width: number;
  /** Nombre del distrito (en su cartel). */
  name: string;
  /** Suelo de las calles y de las plazas ('-' adoquín, ':' baldosa, ';' losa, '%' empedrado, ',' tierra). */
  ground: string;
  plaza?: string;
  /** Ciudad de verdad: aceras (del suelo de las plazas) delante de los edificios, en vez de jardines. */
  urban?: boolean;
  /** Manzanas con calle debajo, por orden (de arriba abajo y de izquierda a derecha); se repite si faltan. */
  blocks: Block[];
  /** Casas para las manzanas 'casas' y edificios con puerta para las 'torres' (se van turnando). */
  houses?: string[];
  towers?: string[];
  /** Edificios sin puerta de las manzanas 'torres'. */
  fillers?: string[];
  seed: number;
}

export interface DistrictOut {
  /** Sprite de cada edificio con puerta nuevo (ya en b.lots), por orden. */
  lots: string[];
  /** Árboles de bayas y objetos escondidos de los parques. */
  berries: P[];
  hidden: P[];
  /** Cartel del distrito. */
  sign: P;
  /** Sitios para la gente de la calle (con su paseo si va andando). */
  people: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right'; walk?: string }[];
}

const BLOCKERS = ['H', 'D', '|', 'h', '~'];

export function district(b: TB, cfg: DistrictCfg): DistrictOut {
  let s = cfg.seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const E = cfg.side === 'E';
  const oldW = b.w;
  const exitCells = b.exits[cfg.side];
  const exitY = exitCells ? Math.min(...exitCells.map((c) => c.y)) : null;
  b.grow(cfg.side, cfg.width);
  // Zona del distrito (sin el borde de árboles de fuera) y la columna del pueblo que da al distrito.
  const ax0 = E ? oldW : 2, ax1 = E ? oldW + cfg.width - 3 : cfg.width - 1;
  const ay0 = 2, ay1 = b.h - 3;
  const edgeX = E ? ax0 - 1 : ax1 + 1, dirIn = E ? -1 : 1;
  b.rect(ax0, ay0, ax1, ay1, '.');
  b.ragged(ax0, ay0, ax1, ay1, cfg.seed);
  const plaza = cfg.plaza ?? cfg.ground;
  // Sin muro de árboles entre el pueblo y el distrito: se quitan los árboles del borde de ese lado (y los sueltos de
  // al lado), para que sea una sola ciudad.
  for (let y = ay0; y <= ay1; y++) for (let k = 0; k < 4; k++) { const x = edgeX + dirIn * k; if (b.at(x, y) === 'T') b.set(x, y, '.'); }
  for (let y = ay0; y <= ay1; y++) if (b.at(E ? ax0 : ax1, y) === 'T') b.set(E ? ax0 : ax1, y, '.');

  // Casillas del pueblo a las que se llega desde el Centro.
  const reach = new Set<string>([`${b.fly.x},${b.fly.y}`]);
  for (const q = [b.fly]; q.length;) {
    const p = q.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= b.w || n.y >= b.h || reach.has(`${n.x},${n.y}`) || !b.walkable(n.x, n.y)) continue;
      reach.add(`${n.x},${n.y}`); q.push(n);
    }
  }
  /** Cuántas casillas hay que abrir desde el distrito para llegar (con 2 de ancho) a la calle del pueblo en la fila y. */
  const carve = (y: number): number | null => {
    for (let k = 0; k < 16; k++) {
      const x = edgeX + dirIn * k;
      if ([y, y + 1].some((yy) => BLOCKERS.includes(b.at(x, yy)))) return null;
      if (reach.has(`${x},${y}`) && reach.has(`${x},${y + 1}`)) return k;
    }
    return null;
  };
  /** La fila y (y la de debajo) es una calle del pueblo cerca del distrito: la principal del distrito la continúa. */
  const ROADS = ['-', ':', ';', '%', '+', ','];
  const isRoad = (y: number) => {
    const road = (x: number) => ROADS.includes(b.at(x, y)) && ROADS.includes(b.at(x, y + 1));
    for (let k = 0; k < 12; k++) { const x = edgeX + dirIn * k; if (road(x) && road(x + dirIn) && road(x + 2 * dirIn)) return true; }
    return false;
  };
  const open = (y: number, k: number, ground: string) => { for (let j = 0; j < k; j++) { b.set(edgeX + dirIn * j, y, ground); b.set(edgeX + dirIn * j, y + 1, ground); } };

  // Calles: la principal sigue la salida o la calle del pueblo más cercana; las demás, cada 13 filas.
  const mid = (ay0 + ay1) / 2;
  let primary = exitY;
  if (primary === null) {
    let best: { y: number; score: number } | null = null;
    for (let y = ay0 + 8; y <= ay1 - 2; y++) {
      const k = carve(y);
      if (k === null) continue;
      const score = k + Math.abs(y - mid) / 6 - (isRoad(y) ? 12 : 0);
      if (!best || score < best.score) best = { y, score };
    }
    if (!best) throw new Error(`distrito ${cfg.name}: no hay por dónde unirlo con el pueblo`);
    primary = best.y;
  }
  // Calles cada 11-13 filas: la separación que deja menos sitio sin usar arriba y abajo.
  let streets: number[] = [];
  let bestLeft = Infinity;
  for (const P of [13, 12, 11]) {
    const st = [primary];
    for (let y = primary - P; y >= ay0 + 7; y -= P) st.unshift(y);
    for (let y = primary + P; y + 1 <= ay1; y += P) st.push(y);
    const top = st[0] - ay0, bottom = ay1 - (st[st.length - 1] + 1);
    const left = Math.max(0, top - 11) + (bottom > 3 ? bottom : bottom * 0.5);
    if (left < bestLeft) { bestLeft = left; streets = st; }
  }
  const ex0 = E ? ax0 : 0, ex1 = E ? b.w - 1 : ax1;
  for (const y of streets) {
    const xs = y === exitY ? [ex0, ex1] : [ax0, ax1];
    b.rect(xs[0], y, xs[1], y + 1, cfg.ground);
    const k = carve(y);
    if (y === primary || (k !== null && k <= 10)) open(y, k ?? 0, cfg.ground);
  }
  if (exitY !== null) b.exits[cfg.side] = [{ x: E ? b.w - 1 : 0, y: exitY }, { x: E ? b.w - 1 : 0, y: exitY + 1 }];
  // Avenidas que unen las calles.
  const areaW = ax1 - ax0 + 1;
  const nAv = areaW >= 34 ? 2 : areaW >= 18 ? 1 : 0;
  const avenues: number[] = [];
  for (let i = 1; i <= nAv; i++) avenues.push(Math.round(ax0 + (areaW * i) / (nAv + 1)) - 1);
  const sTop = streets[0], sBot = streets[streets.length - 1];
  for (const x of avenues) b.rect(x, sTop, x + 1, sBot + 1, cfg.ground);

  const out: DistrictOut = { lots: [], berries: [], hidden: [], sign: { x: E ? ax0 : ax1, y: primary - 1 }, people: [] };
  // El cartel, junto a la entrada de la calle principal; esa columna queda libre en todo el distrito.
  b.set(out.sign.x, out.sign.y, '.');
  const inner = E ? ax0 : ax1;

  // Manzanas: bandas entre calles, partidas por las avenidas.
  const bands: { y0: number; y1: number; street: boolean }[] = [];
  let y = ay0;
  for (const st of streets) { if (st - 1 >= y) bands.push({ y0: y, y1: st - 1, street: true }); y = st + 2; }
  if (ay1 - y >= 3) bands.push({ y0: y, y1: ay1, street: false });
  const segs: [number, number][] = [];
  let x = ax0;
  for (const av of avenues) { segs.push([x, av - 1]); x = av + 2; }
  segs.push([x, ax1]);
  const turn: Record<string, number> = {};
  /** El siguiente de la lista (por turnos) que cabe en `maxW` x `maxH`. */
  const next = (list: string[] | undefined, key: string, maxW: number, maxH: number): string | null => {
    if (!list?.length) return null;
    const t = turn[key] ?? 0;
    for (let k = 0; k < list.length; k++) {
      const sp = list[(t + k) % list.length];
      if (BUILDINGS[sp].w <= maxW && BUILDINGS[sp].h <= maxH) { turn[key] = t + k + 1; return sp; }
    }
    return null;
  };
  const rects: { x0: number; x1: number; y0: number; y1: number; street: boolean; kind?: Block }[] = [];
  for (const band of bands) {
    for (const [sx0, sx1] of segs) {
      // La columna del cartel (junto al pueblo) no se usa.
      const x0 = sx0 === inner ? sx0 + 1 : sx0, x1 = sx1 === inner ? sx1 - 1 : sx1;
      if (x1 - x0 < 3) continue;
      rects.push({ x0, x1, y0: band.y0, y1: band.y1, street: band.street });
    }
  }
  // Cada manzana pedida va a la primera libre en la que cabe (las grandes, donde haya sitio); las que sobran, casas.
  const fits = (k: Block, q: (typeof rects)[number]) => {
    const w = q.x1 - q.x0 + 1, h = q.y1 - q.y0 + 1;
    if (k.startsWith('hito:')) { const d = BUILDINGS[k.slice(5)]; return w >= d.w && h >= d.h; }
    if (k === 'torres') return w >= 7 && h >= 10;
    if (k === 'plaza') return w >= 7 && h >= 7;
    if (k === 'mercado') return w >= 8 && h >= 8;
    if (k === 'muelle') return w >= 7 && h >= 6;
    return w >= 5 && h >= 5;
  };
  for (const k of cfg.blocks) { const q = rects.find((q) => q.street && !q.kind && fits(k, q)); if (q) q.kind = k; }
  for (const q of rects) fill(q.kind ?? (q.street && fits('casas', q) ? 'casas' : 'parque'), q.x0, q.x1, q.y0, q.y1, q.street);
  // Gente: alguien paseando por cada calle y por las avenidas.
  streets.forEach((st, i) => {
    const sx = Math.round((ax0 + ax1) / 2) + (i % 2 ? 3 : -3);
    out.people.push({ x: sx, y: st + (i % 2), dir: i % 2 ? 'left' : 'right', walk: i % 2 ? 'LLL..RRR..' : 'RRR..LLL..' });
  });
  avenues.forEach((av, i) => out.people.push({ x: av + (i % 2), y: sTop + 4, dir: 'down', walk: 'DDD..UUU..' }));
  return out;

  /** Edificios de izquierda a derecha con la puerta en la fila de abajo de la manzana (junto a la calle). */
  function row(x0: number, x1: number, y0: number, y1: number, pick: (maxW: number, maxH: number) => { sprite: string; door: boolean } | null, gapDeco: (gx: number, gw: number) => void) {
    let cx = x0 + (r() < 0.4 ? 1 : 0);
    for (let guard = 0; guard < 12; guard++) {
      const p = pick(x1 - cx + 1, y1 - y0 + 1);
      if (!p) break;
      const { w, h } = BUILDINGS[p.sprite];
      if (p.door) { b.lot(p.sprite, cx, y1 - h + 1); out.lots.push(p.sprite); } else b.prop(p.sprite, cx, y1 - h + 1);
      // Detrás de los edificios bajos, un árbol o un parterre de flores.
      const above = y1 - h + 1 - y0;
      if (above >= 5) b.deco('deco-tree', cx + Math.floor((w - 2) / 2), y1 - h + 1 - 4 - (above >= 6 ? 1 : 0));
      else if (above >= 2) b.paint(cx + 1, y1 - h - 1, cx + w - 2, y1 - h, 'F');
      cx += w;
      const gap = Math.min(x1 - cx + 1, 1 + (r() < 0.5 ? 1 : 0));
      if (gap > 0) gapDeco(cx, gap);
      cx += gap;
    }
    // Lo que sobra a la derecha, jardín.
    if (x1 - cx >= 1) { b.paint(cx, y1 - 1, x1, y1, 'F'); if (x1 - cx >= 2 && y1 - y0 >= 5) b.deco('deco-tree', cx, y1 - 5); }
  }

  function fill(kind: Block, x0: number, x1: number, y0: number, y1: number, street: boolean) {
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    // Acera a lo largo de la calle (las casas y edificios se ponen encima; su puerta da a la acera).
    if (cfg.urban && street && kind !== 'parque') b.rect(x0, y1, x1, y1, plaza);
    const free = (gx: number) => ['.', 'F', plaza].includes(b.at(gx, y1));
    const lamp = (gx: number) => { if (free(gx)) b.deco('deco-lamp', gx, y1 - 2); };
    if (kind === 'casas') {
      row(x0, x1, y0, y1, (mw, mh) => { const sp = next(cfg.houses, 'casas', mw, mh); return sp ? { sprite: sp, door: true } : null; }, (gx, gw) => {
        b.paint(gx, y1 - 1, gx + gw - 1, y1 - 1, 'F');
        if (r() < 0.5) lamp(gx); else if (!cfg.urban) b.paint(gx, y1, gx + gw - 1, y1, 'F');
      });
      return;
    }
    if (kind === 'torres') {
      let first = true;
      row(x0, x1, y0, y1, (mw, mh) => {
        if (first) {
          first = false;
          const t = next(cfg.towers, 'torres', mw, mh) ?? next(cfg.houses, 'casas', mw, mh);
          if (t) return { sprite: t, door: true };
        }
        const f = next(cfg.fillers, 'relleno', mw, mh);
        return f ? { sprite: f, door: false } : null;
      }, (gx) => { if (r() < 0.5) lamp(gx); else if (free(gx)) b.deco('deco-hydrant', gx, y1 - 1); });
      return;
    }
    if (kind.startsWith('hito:')) {
      const sp = kind.slice(5);
      const { w: bw, h: bh } = BUILDINGS[sp];
      if (bw > w || bh > h) return fill('plaza', x0, x1, y0, y1, street);
      const bx = x0 + Math.floor((w - bw) / 2);
      const fore = bh + 2 <= h ? 2 : bh + 1 <= h ? 1 : 0;
      const by = y1 - bh + 1 - fore;
      // Explanada delante (del ancho del edificio y un poco más) y jardines a los lados.
      b.rect(Math.max(x0, bx - 1), y1 - fore + 1, Math.min(x1, bx + bw), y1, plaza);
      b.lot(sp, bx, by);
      out.lots.push(sp);
      if (bx - x0 >= 2) { b.rect(x0, by + 2, bx - 2, y1 - 1, 'F'); b.rect(x0, y1 - 1, bx - 2, y1 - 1, 'h'); b.deco('deco-lamp', bx - 1, y1 - 2); }
      if (x1 - (bx + bw - 1) >= 2) { b.rect(bx + bw + 1, by + 2, x1, y1 - 1, 'F'); b.rect(bx + bw + 1, y1 - 1, x1, y1 - 1, 'h'); b.deco('deco-lamp', bx + bw, y1 - 2); }
      if (fore >= 2 && bw >= 6) { b.deco('deco-statue', bx, y1 - 1); b.deco('deco-statue', bx + bw - 1, y1 - 1); }
      out.people.push({ x: bx + bw - 2, y: y1, dir: 'left' });
      return;
    }
    if (kind === 'plaza' || kind === 'mercado' || kind === 'muelle') {
      const ground = kind === 'muelle' ? ';' : plaza;
      b.rect(x0, y0 + 1, x1, y1, ground);
      b.ragged(x0, y0 + 1, x1, y1, cfg.seed + x0 * 7 + y0);
      b.rect(x0 + 1, y0 + 2, x1 - 1, y1, ground);
      const cx = x0 + Math.floor(w / 2);
      if (kind === 'plaza') {
        if (h >= 9 && w >= 8) b.deco('deco-fountain', cx - 2, y0 + 2);
        else if (h >= 7 && w >= 6) b.deco('deco-monument', cx - 2, y0 + 1);
        else b.deco('deco-statue', cx, y0 + 2);
        if (w >= 10) { b.deco('deco-bench', x0 + 1, y1 - 2); b.deco('deco-bench', x1 - 2, y1 - 2); }
        b.deco('deco-lamp', x0 + 1, y0 + 1); b.deco('deco-lamp', x1 - 1, y0 + 1);
        if (h >= 9 && w >= 12) { b.paint(x0 + 2, y0 + 3, x0 + 3, y0 + 5, 'F'); b.paint(x1 - 3, y0 + 3, x1 - 2, y0 + 5, 'F'); }
        out.people.push({ x: cx - 3, y: y1 - 1, dir: 'right' }, { x: cx + 3, y: y0 + 7 < y1 ? y0 + 7 : y1, dir: 'left' });
      } else if (kind === 'mercado') {
        let px = x0 + 1;
        while (px + 3 <= x1 - 1 && h >= 8) { b.deco('deco-stall', px, y0 + 1); out.people.push({ x: px + 1, y: y0 + 7 <= y1 ? y0 + 7 : y1, dir: 'up' }); px += 6; }
        if (px + 2 <= x1) b.deco('deco-crates', px, y0 + 2);
        b.deco('deco-table', x0 + 1, y1 - 2);
        if (w >= 10) b.deco('deco-kiosk', x1 - 3, y1 - 4);
      } else {
        // Muelle: contenedores y cajas.
        let px = x0 + 1;
        while (px + 4 <= x1 && h >= 6) { b.deco('deco-container', px, y0 + 2); if (h >= 9) b.deco('deco-container', px, y0 + 5); px += 6; }
        b.deco('deco-crates', x0 + 1, y1 - 2);
        out.people.push({ x: x0 + 4, y: y1, dir: 'up' });
      }
      return;
    }
    // Franja fina junto al borde: arboleda.
    if (!street && h <= 5) { b.rect(x0, y0, x1, y1, 'T'); return; }
    // Parque (también las manzanas sin calle): césped, camino de tierra, estanque, árboles, bancos, flores, bayas.
    const pathY = street ? y1 : y0 + Math.floor(h / 2);
    if (!street) b.rect(x0, pathY, x1, pathY, ',');
    const midX = x0 + Math.floor(w / 2);
    if (h >= 4) b.rect(midX, street ? y0 + 1 : y0, midX, street ? y1 : pathY, ',');
    // Estanque a un lado del camino.
    const pw = Math.min(6, midX - x0 - 2), ph = Math.min(4, (street ? h : pathY - y0) - 3);
    if (pw >= 3 && ph >= 2) { b.rect(x0 + 1, y0 + 1, x0 + pw, y0 + ph, '~'); b.paint(x0 + 1, y0 + ph + 1, x0 + pw, y0 + ph + 1, 'F'); }
    // Árboles y bayas al otro lado.
    if (x1 - midX >= 4 && h >= 5) b.deco('deco-tree', midX + 2, y0);
    if (x1 - midX >= 7 && h >= 5) b.deco('deco-tree', midX + 5, y0);
    const berry = { x: x1 - 1, y: street ? y1 - 2 : pathY - 1 };
    if (b.at(berry.x, berry.y) === '.' && r() < 0.8) { out.berries.push(berry); b.set(berry.x, berry.y, '.'); }
    if (h >= 3 && w >= 8) b.deco('deco-bench', midX + 1, street ? y1 - 1 : pathY + 1 <= y1 ? pathY + 1 : pathY - 1);
    // Algo escondido en un rincón.
    const nook = { x: x0, y: street ? y1 - 1 : y1 };
    if (b.walkable(nook.x, nook.y)) out.hidden.push(nook);
    b.paint(x1 - 2, street ? y0 + 1 : y1, x1 - 1, street ? y0 + 1 : y1, 'F');
    out.people.push({ x: midX, y: street ? y1 - 2 : pathY, dir: 'down' });
  }
}
