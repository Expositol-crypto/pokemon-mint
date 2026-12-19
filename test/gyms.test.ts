// Gimnasios con puzle (v7): hielo, cintas, interruptores, baldosas, agujeros y oscuridad. Cada uno se puede
// superar y sus entrenadores cierran el paso: no se llega al líder sin pelear con ellos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRS, ICE, MAPS, canEnter, forcedStep, gateOpen, switchOf, tileAt, warpAt, type Flags, type MapData, type MapEvent } from '../src/shared/content';
import type { Dir } from '../src/shared/protocol';

/** Lo que se pisa dentro de un mapa desde la entrada, como lo mueve el servidor; `ban`: casillas que no se pisan. */
function reach(map: MapData, flags: Flags, ban = new Set<string>()) {
  const seen = new Set<string>(), states = new Set<string>();
  const q: [number, number, Dir, string, boolean][] = [];
  const add = (x: number, y: number, dir: Dir, ov: string, warped = false) => {
    if (ban.has(`${x},${y}`)) return;
    const sw = switchOf(tileAt(map, x, y));
    if (sw?.toggle) { const s = new Set(ov ? ov.split(',') : []); if (s.has(sw.flag)) s.delete(sw.flag); else s.add(sw.flag); ov = [...s].sort().join(','); }
    const k = `${x},${y}|${tileAt(map, x, y) === ICE ? dir : ''}|${ov}|${warped}`;
    if (states.has(k)) return;
    states.add(k); seen.add(`${x},${y}`); q.push([x, y, dir, ov, warped]);
  };
  add(map.spawn[0].x, map.spawn[0].y, 'up', '');
  for (let i = 0; i < q.length; i++) {
    const [x, y, dir, ov, warped] = q[i];
    const f = { ...flags };
    for (const k of ov ? ov.split(',') : []) f[k] = !f[k];
    const w = warpAt(map, x, y);
    if (w && !warped) { if (w.to === map.id) add(w.tx, w.ty, dir, ov, true); continue; }
    const fd = forcedStep(map, x, y, dir, f);
    if (fd) { const [dx, dy] = DIRS[fd]; add(x + dx, y + dy, fd, ov); continue; }
    for (const [d, [dx, dy]] of Object.entries(DIRS) as [Dir, [number, number]][]) if (canEnter(map, x, y, x + dx, y + dy, f)) add(x + dx, y + dy, d, ov);
  }
  return seen;
}
type T = Extract<MapEvent, { type: 'trainer' }>;
/** Se le ve (a su lado o en su línea de vista) desde alguna casilla pisada. */
const meets = (t: T, seen: Set<string>) => {
  if (Object.values(DIRS).some(([dx, dy]) => seen.has(`${t.x + dx},${t.y + dy}`))) return true;
  const [dx, dy] = DIRS[t.dir];
  for (let i = 1; i <= t.sight; i++) if (seen.has(`${t.x + dx * i},${t.y + dy * i}`)) return true;
  return false;
};
/** Juega el gimnasio: pisa interruptores y vence a quien se encuentre, hasta que no cambia nada. */
function play(map: MapData, ban = new Set<string>()): Flags {
  const flags: Flags = {};
  for (let round = 0; round < 50; round++) {
    const seen = reach(map, flags, ban);
    let changed = false;
    for (const k of seen) {
      const [x, y] = k.split(',').map(Number);
      const sw = switchOf(tileAt(map, x, y));
      if (sw && !sw.toggle && !flags[sw.flag]) { flags[sw.flag] = true; changed = true; }
    }
    for (const e of map.events ?? []) {
      if (e.type !== 'trainer' || !meets(e, seen)) continue;
      if (!flags[e.id]) { flags[e.id] = true; changed = true; }
      if (e.sets && !flags[e.sets]) { flags[e.sets] = true; changed = true; }
    }
    if (!changed) break;
  }
  return flags;
}
const gyms = Object.values(MAPS).filter((m) => m.theme === 'gym');
// Un cuarto entrenador en un rincón aparte, para quien quiera más combates.
const OPTIONAL = new Set(['trainer.gym13.d']);

test('hay 14 gimnasios, cada uno con su propio interior', () => {
  assert.equal(gyms.length, 14);
  assert.equal(new Set(gyms.map((m) => m.palette)).size, 14, 'cada uno con sus colores');
  assert.equal(new Set(gyms.map((m) => m.rows.join('\n'))).size, 14, 'y su propio plano');
});

for (const map of gyms) {
  test(`${map.id}: se llega al líder y sus entrenadores cierran el paso`, () => {
    const leader = (map.events ?? []).find((e) => e.type === 'trainer' && e.id.endsWith('.lider')) as T;
    const flags = play(map);
    assert.ok(flags[leader.id], 'se llega al líder');
    for (const t of (map.events ?? []).filter((e) => e.type === 'trainer' && e !== leader) as T[]) {
      assert.ok(flags[t.id], `${t.id}: se llega a él`);
      if (OPTIONAL.has(t.id)) continue;
      // Sin pasar por su lado ni por su vista no se llega al líder.
      const ban = new Set<string>();
      const [dx, dy] = DIRS[t.dir];
      for (let i = 1; i <= t.sight; i++) ban.add(`${t.x + dx * i},${t.y + dy * i}`);
      for (const [ax, ay] of Object.values(DIRS)) ban.add(`${t.x + ax},${t.y + ay}`);
      assert.ok(!play(map, ban)[leader.id], `${t.id}: no se le puede esquivar`);
    }
  });
}

test('hielo y cintas: se sigue resbalando o se va a donde manda la flecha, hasta chocar', () => {
  const ice = MAPS['map.gimnasio-ciudad-escarcha'];
  const cell = (pred: (t: string) => boolean) => {
    for (let y = 0; y < ice.rows.length; y++) for (let x = 0; x < ice.rows[0].length; x++) if (pred(tileAt(ice, x, y))) return { x, y };
    throw new Error('no hay');
  };
  // En el hielo se sigue en la misma dirección mientras se pueda; contra una pared (o alguien), no obliga.
  for (let y = 0; y < ice.rows.length; y++) for (let x = 0; x < ice.rows[0].length; x++) {
    if (tileAt(ice, x, y) !== ICE) continue;
    for (const d of Object.keys(DIRS) as Dir[]) {
      const [dx, dy] = DIRS[d];
      assert.equal(forcedStep(ice, x, y, d), canEnter(ice, x, y, x + dx, y + dy) ? d : null);
    }
  }
  const floor = cell((t) => t === 'floor');
  assert.equal(forcedStep(ice, floor.x, floor.y, 'up'), null, 'en el suelo normal no se resbala');
  const belts = MAPS['map.gimnasio-ciudad-calcomania'];
  for (let y = 0; y < belts.rows.length; y++) for (let x = 0; x < belts.rows[0].length; x++) {
    const t = tileAt(belts, x, y);
    if (t.startsWith('arrow-')) assert.equal(forcedStep(belts, x, y, 'down'), t.slice(6), `cinta en (${x},${y})`);
  }
});

test('barreras: se abren con su interruptor, o se alternan', () => {
  assert.equal(gateOpen('gate:gym2.flor1', {}), false);
  assert.equal(gateOpen('gate:gym2.flor1', { 'gym2.flor1': true }), true);
  assert.equal(gateOpen('gateon:gym7.carga', { 'gym7.carga': true }), true);
  assert.equal(gateOpen('gateoff:gym7.carga', { 'gym7.carga': true }), false);
  assert.equal(gateOpen('gateoff:gym7.carga', {}), true);
  assert.equal(gateOpen('floor', {}), null);
  assert.deepEqual(switchOf('switch:gym2.flor1'), { flag: 'gym2.flor1', toggle: false });
  assert.deepEqual(switchOf('toggle:gym7.carga'), { flag: 'gym7.carga', toggle: true });
  // En el gimnasio de Voltio la barrera de cada color está abierta justo cuando la otra está cerrada.
  const volt = MAPS['map.gimnasio-ciudad-voltio'];
  const tiles = Object.values(volt.legend);
  assert.ok(tiles.includes('toggle:gym7.carga') && tiles.includes('gateon:gym7.carga') && tiles.includes('gateoff:gym7.carga'));
});

test('baldosas y agujeros: llevan a otro sitio del mismo gimnasio, y las baldosas van y vuelven', () => {
  const pads = MAPS['map.gimnasio-ciudad-gradua'];
  const padWarps = (pads.warps ?? []).filter((w) => tileAt(pads, w.x, w.y) === 'pad');
  assert.ok(padWarps.length >= 6);
  for (const w of padWarps) {
    assert.equal(w.to, pads.id);
    assert.ok(padWarps.some((b) => b.x === w.tx && b.y === w.ty && b.tx === w.x && b.ty === w.y), `la baldosa (${w.x},${w.y}) tiene vuelta`);
  }
  const pits = MAPS['map.gimnasio-villa-arcilla'];
  const holes = (pits.warps ?? []).filter((w) => tileAt(pits, w.x, w.y) === 'pit');
  assert.ok(holes.length > 0);
  for (const w of holes) assert.deepEqual([w.to, w.tx, w.ty], [pits.id, pits.spawn[0].x, pits.spawn[0].y], 'caer devuelve a la entrada');
  assert.ok(MAPS['map.gimnasio-ciudad-ilustre'].dark, 'el teatro de Ilustre está a oscuras');
});
