// Dibujo del mapa de la región en pixel art: mar con franjas de profundidad, playas, bosque, prados,
// montañas rocosas, un lago e islotes. Se genera una sola vez a partir de los caminos de region.json,
// así que la isla siempre rodea las ciudades y rutas aunque cambien.
type Pt = [number, number];

const CELL = 4;

/** Ruido suave (value noise) determinista. */
function makeNoise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const at = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = smooth(x - xi), yf = smooth(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x: number, y: number) => at(x / 40, y / 40) * 0.6 + at(x / 16, y / 16) * 0.3 + at(x / 7, y / 7) * 0.1;
}

function distToSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

export interface RegionArtInput {
  width: number; height: number;
  lines: Pt[][];
  towns: Pt[];
  /** Sitios con montañas alrededor (cuevas, mesetas...). */
  mountains: Pt[];
  /** Rutas por el mar: alrededor, agua (aunque haya tierra cerca); `isles`, islas con ciudad. */
  seaLines?: Pt[][];
  isles?: Pt[];
}

export function drawRegionArt(input: RegionArtInput): HTMLCanvasElement {
  const { width, height } = input;
  const cv = document.createElement('canvas');
  cv.width = width; cv.height = height;
  const ctx = cv.getContext('2d')!;
  const noise = makeNoise(11), detail = makeNoise(29);
  const cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
  const segs: [Pt, Pt][] = input.lines.flatMap((l) => l.slice(1).map((p, i) => [l[i], p] as [Pt, Pt]));
  // Distancia de cada celda al camino más cercano, y tierra/agua con bordes irregulares.
  const dist = new Float32Array(cols * rows);
  const landF = new Float32Array(cols * rows); // > 0 tierra
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const p: Pt = [i * CELL + 2, j * CELL + 2];
    let d = Infinity;
    for (const [a, b] of segs) d = Math.min(d, distToSeg(p, a, b));
    dist[j * cols + i] = d;
    landF[j * cols + i] = 30 + noise(p[0], p[1]) * 34 - d;
  }
  // Rutas del mar: un golfo alrededor (salvo pegado a los caminos de tierra) y sus islas.
  const seaSegs: [Pt, Pt][] = (input.seaLines ?? []).flatMap((l) => l.slice(1).map((p, i) => [l[i], p] as [Pt, Pt]));
  if (seaSegs.length) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const p: Pt = [i * CELL + 2, j * CELL + 2], k = j * cols + i;
    let ds = Infinity;
    for (const [a, b] of seaSegs) ds = Math.min(ds, distToSeg(p, a, b));
    const R = 19 + noise(p[0] + 31, p[1] + 17) * 10;
    if (ds < R && dist[k] > 6) landF[k] = Math.min(landF[k], -(R - ds) * 2);
    for (const [x, y] of input.isles ?? []) landF[k] = Math.max(landF[k], 14 + noise(p[0] + 5, p[1] + 9) * 5 - Math.hypot(p[0] - x, p[1] - y));
  }
  // Islotes en el mar: unos pocos, lejos de la costa.
  const islets: [number, number, number][] = [];
  for (let k = 0, tries = 0; k < 7 && tries < 400; tries++) {
    const x = 20 + detail(tries * 13, 5) * 997 % (width - 40), y = 20 + detail(7, tries * 17) * 991 % (height - 80);
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    if (landF[j * cols + i] > -22) continue;
    if (islets.some(([ix, iy]) => Math.hypot(ix - x, iy - y) < 50)) continue;
    islets.push([x, y, 6 + (tries % 3) * 3]);
    k++;
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const p: Pt = [i * CELL + 2, j * CELL + 2];
    for (const [x, y, r] of islets) landF[j * cols + i] = Math.max(landF[j * cols + i], r + noise(p[0] + 99, p[1]) * 8 - Math.hypot(p[0] - x, p[1] - y));
  }
  // Lago: el punto de tierra más alejado de los caminos (en el interior).
  let lake: Pt = [0, 0], lakeBest = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i;
    if (landF[k] > 14 && dist[k] > lakeBest && dist[k] < 60) { lakeBest = dist[k]; lake = [i * CELL + 2, j * CELL + 2]; }
  }
  // Distancia a la tierra (para las franjas del mar), por barrido simple.
  const seaD = new Float32Array(cols * rows).fill(999);
  for (let k = 0; k < seaD.length; k++) if (landF[k] > 0) seaD[k] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (i > 0) seaD[k] = Math.min(seaD[k], seaD[k - 1] + 1);
      if (j > 0) seaD[k] = Math.min(seaD[k], seaD[k - cols] + 1);
    }
    for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) {
      const k = j * cols + i;
      if (i < cols - 1) seaD[k] = Math.min(seaD[k], seaD[k + 1] + 1);
      if (j < rows - 1) seaD[k] = Math.min(seaD[k], seaD[k + cols] + 1);
    }
  }
  const px = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, x = i * CELL, y = j * CELL;
    const p: Pt = [x + 2, y + 2];
    const n = detail(p[0], p[1]);
    if (landF[k] <= 0) {
      // Mar: franjas de profundidad escalonadas.
      const s = seaD[k];
      px(x, y, CELL, CELL, s <= 2 ? '#58a0e0' : s <= 5 ? '#3c80cc' : s <= 9 ? '#2c64b4' : '#1f4a98');
      if (s > 9 && n > 0.78) px(x, y + 1, 2, 1, '#2c5aa8');
      continue;
    }
    const inLake = Math.hypot(p[0] - lake[0], p[1] - lake[1]) < 13 + noise(p[0] + 50, p[1]) * 8;
    if (inLake) { px(x, y, CELL, CELL, '#3c80cc'); if (n > 0.7) px(x + 1, y + 1, 2, 1, '#58a0e0'); continue; }
    const coast = landF[k] < 5;
    if (coast) { px(x, y, CELL, CELL, '#e0cc8c'); if (n > 0.6) px(x + 1, y + 2, 1, 1, '#c8b070'); continue; }
    const mtn = input.mountains.some(([mx, my]) => Math.hypot(p[0] - mx, p[1] - my) < 26 + noise(p[0] + 7, p[1] + 3) * 26);
    if (mtn && dist[k] > 5) {
      // Roca con luces arriba a la izquierda y sombras abajo; nieve en lo más alto.
      const hgt = noise(p[0] * 1.7, p[1] * 1.7);
      px(x, y, CELL, CELL, hgt > 0.62 ? '#dfe6f0' : '#8c96aa');
      px(x, y, 2, 1, hgt > 0.62 ? '#ffffff' : '#c0c8d8');
      px(x + 2, y + 3, 2, 1, '#5c6478');
      continue;
    }
    const town = input.towns.some(([tx, ty]) => Math.hypot(p[0] - tx, p[1] - ty) < 15);
    const plain = town || n < 0.32 || dist[k] < 4;
    if (plain) {
      px(x, y, CELL, CELL, '#5aa448');
      if (n > 0.55) px(x + (n > 0.8 ? 2 : 0), y + 1, 1, 1, '#7cc060');
      continue;
    }
    // Bosque: copas de árbol en pixel art.
    px(x, y, CELL, CELL, '#2a6a30');
    px(x + 1, y, 2, 1, '#4a9a40');
    px(x, y + 1, 1, 1, '#4a9a40');
    px(x + 2, y + 2, 2, 2, '#1c4a22');
    if (n > 0.7) px(x + 1, y + 1, 1, 1, '#6cbc54');
  }
  return cv;
}
