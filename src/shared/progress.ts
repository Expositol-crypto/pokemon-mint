// Comprueba que la historia se puede terminar: simula una partida que va de Pueblo Barajas a donde
// pueda llegar, vence a todo entrenador al que llega, habla con todo el mundo y consigue medallas,
// hasta que ya no cambia nada. Lo usan el validador del contenido y las pruebas.
import { DIRS, GAME, ICE, MAPS, canEnter, condOk, forcedStep, medalFlag, switchOf, tileAt, warpAt, type Flags } from './content';
import type { Dir } from './protocol';

export interface StoryRun { flags: Flags; order: string[]; errors: string[] }

/**
 * Casillas a las que se puede llegar (mapa:x,y) con estas marcas, cruzando puertas y caminos.
 * Tiene en cuenta los puzles de los gimnasios: en el hielo y en las flechas el suelo decide hacia dónde se va
 * (por eso importa con qué dirección se llega), y los interruptores que cambian (toggle) abren unas barreras y
 * cierran otras (se prueban todas las combinaciones a las que se puede llegar). Los interruptores normales
 * (switch) se pulsan una vez y se quedan: de eso se encarga simulateStory entre vuelta y vuelta.
 */
export function reachable(flags: Flags): Set<string> {
  const start = MAPS[GAME.startMap];
  const seen = new Set<string>();
  const states = new Set<string>();
  const effective = new Map<string, Flags>();
  const flagsOf = (ov: string) => {
    let f = effective.get(ov);
    if (!f) {
      f = { ...flags };
      for (const k of ov ? ov.split(',') : []) f[k] = !f[k];
      effective.set(ov, f);
    }
    return f;
  };
  const q: [string, number, number, Dir, string, boolean][] = [];
  /** `warped`: se ha llegado por una puerta o baldosa (no se vuelve a usar sin moverse). */
  const add = (map: string, x: number, y: number, dir: Dir, ov: string, warped = false) => {
    // Un interruptor que cambia, al pisarlo, invierte su marca.
    const sw = switchOf(tileAt(MAPS[map], x, y));
    if (sw?.toggle) {
      const set = new Set(ov ? ov.split(',') : []);
      if (set.has(sw.flag)) set.delete(sw.flag); else set.add(sw.flag);
      ov = [...set].sort().join(',');
    }
    // La dirección con la que se llega solo importa en el hielo (se sigue resbalando hacia ella).
    const k = `${map}:${x},${y}|${tileAt(MAPS[map], x, y) === ICE ? dir : ''}|${ov}|${warped ? 'w' : ''}`;
    if (states.has(k)) return;
    states.add(k);
    seen.add(`${map}:${x},${y}`);
    q.push([map, x, y, dir, ov, warped]);
  };
  add(start.id, start.spawn[0].x, start.spawn[0].y, 'down', '');
  for (let qi = 0; qi < q.length; qi++) {
    const [id, x, y, dir, ov, warped] = q[qi];
    const map = MAPS[id];
    const f = flagsOf(ov);
    const w = warpAt(map, x, y);
    if (w && !warped && MAPS[w.to]) { add(w.to, w.tx, w.ty, dir, ov, true); continue; }
    const forced = forcedStep(map, x, y, dir, f);
    if (forced) { const [dx, dy] = DIRS[forced]; add(id, x + dx, y + dy, forced, ov); continue; }
    for (const [d, [dx, dy]] of Object.entries(DIRS) as [Dir, [number, number]][]) {
      const nx = x + dx, ny = y + dy;
      if (canEnter(map, x, y, nx, ny, f)) add(id, nx, ny, d, ov);
    }
  }
  return seen;
}

export function simulateStory(): StoryRun {
  const flags: Flags = {};
  const order: string[] = [];
  const leaders: number[] = [];
  const set = (f: string) => { if (!flags[f]) { flags[f] = true; order.push(f); return true; } return false; };
  for (let round = 0; round < 200; round++) {
    const seen = reachable(flags);
    let changed = false;
    for (const map of Object.values(MAPS)) {
      for (const e of map.events ?? []) {
        if (!condOk(e.if, flags)) continue;
        const near = Object.values(DIRS).some(([dx, dy]) => seen.has(`${map.id}:${e.x + dx},${e.y + dy}`));
        let spotted = false;
        if (e.type === 'trainer' && e.sight > 0) {
          const [dx, dy] = DIRS[e.dir];
          for (let i = 1; i <= e.sight; i++) if (seen.has(`${map.id}:${e.x + dx * i},${e.y + dy * i}`)) spotted = true;
        }
        if (!near && !spotted) continue;
        if (e.type === 'trainer') {
          changed = set(e.id) || changed;
          if (e.sets) changed = set(e.sets) || changed;
          if (e.medal !== undefined && !leaders.includes(e.medal + 1)) {
            leaders.push(e.medal + 1);
            for (let i = 1; i <= e.medal + 1; i++) changed = set(medalFlag(i)) || changed;
          }
        } else if (e.sets) changed = set(e.sets) || changed;
        if (e.type === 'legend') changed = set(e.id) || changed;
        if (e.type === 'starter') changed = set('story.inicial') || changed;
      }
    }
    // Interruptores que se quedan pulsados: basta con poder pisarlos.
    for (const k of seen) {
      const [id, xy] = k.split(':');
      const [x, y] = xy.split(',').map(Number);
      const sw = switchOf(tileAt(MAPS[id], x, y));
      if (sw && !sw.toggle) changed = set(sw.flag) || changed;
    }
    if (!changed) break;
  }
  const errors: string[] = [];
  for (let i = 1; i <= 14; i++) if (!flags[medalFlag(i)]) errors.push(`no se puede conseguir la medalla ${i}`);
  for (const f of ['trainer.liga.lacre', 'legend.arceus']) if (!flags[f]) errors.push(`no se puede llegar a ${f}`);
  // Las medallas tienen que llegar en orden (cada gimnasio solo se alcanza tras el anterior).
  leaders.forEach((n, i) => { if (n !== i + 1) errors.push(`los gimnasios no llegan en orden: ${leaders.join(', ')}`); });
  return { flags, order, errors: [...new Set(errors)] };
}
