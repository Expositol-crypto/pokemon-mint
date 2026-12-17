// Comprueba que la historia se puede terminar: simula una partida que va de Pueblo Barajas a donde
// pueda llegar, vence a todo entrenador al que llega, habla con todo el mundo y consigue medallas,
// hasta que ya no cambia nada. Lo usan el validador del contenido y las pruebas.
import { DIRS, GAME, MAPS, canEnter, condOk, medalFlag, warpAt, type Flags } from './content';

export interface StoryRun { flags: Flags; order: string[]; errors: string[] }

/** Casillas a las que se puede llegar (mapa:x,y) con estas marcas, cruzando puertas y caminos. */
export function reachable(flags: Flags): Set<string> {
  const start = MAPS[GAME.startMap];
  const seen = new Set<string>();
  const q: [string, number, number][] = [];
  const add = (map: string, x: number, y: number) => {
    const k = `${map}:${x},${y}`;
    if (seen.has(k)) return;
    seen.add(k);
    q.push([map, x, y]);
  };
  add(start.id, start.spawn[0].x, start.spawn[0].y);
  for (let qi = 0; qi < q.length; qi++) {
    const [id, x, y] = q[qi];
    const map = MAPS[id];
    const w = warpAt(map, x, y);
    if (w && MAPS[w.to]) { add(w.to, w.tx, w.ty); continue; }
    for (const [dx, dy] of Object.values(DIRS)) {
      const nx = x + dx, ny = y + dy;
      if (canEnter(map, x, y, nx, ny, flags)) add(id, nx, ny);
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
    if (!changed) break;
  }
  const errors: string[] = [];
  for (let i = 1; i <= 14; i++) if (!flags[medalFlag(i)]) errors.push(`no se puede conseguir la medalla ${i}`);
  for (const f of ['trainer.liga.lacre', 'legend.arceus']) if (!flags[f]) errors.push(`no se puede llegar a ${f}`);
  // Las medallas tienen que llegar en orden (cada gimnasio solo se alcanza tras el anterior).
  leaders.forEach((n, i) => { if (n !== i + 1) errors.push(`los gimnasios no llegan en orden: ${leaders.join(', ')}`); });
  return { flags, order, errors: [...new Set(errors)] };
}
