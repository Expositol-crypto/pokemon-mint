// Lógica de combate sobre @pkmn/sim (el motor de Pokémon Showdown).
// Es código puro (sin Cloudflare) para poder probarlo con node:test.
import { Battle, Dex, Teams } from '@pkmn/sim';
import type { PokemonSet } from '@pkmn/sim';
import { ENCOUNTERS, STARTERS, type EncounterTable } from '../shared/content';
import type { BattleView, MonView } from '../shared/protocol';

export const FORMAT = 'gen9doublescustomgame@@@!Team Preview';

export interface MonSpec { owner: string | null; species: string; moves: string[]; level: number }

export interface BattleMeta {
  id: string;
  allyOwners: (string | null)[];
  pending: Record<number, { move: number; target?: number }>;
  logIndex: number;
  fled: boolean;
}

export function toSet(m: MonSpec): PokemonSet {
  const sp = Dex.species.get(m.species);
  return {
    name: sp.name,
    species: sp.name,
    item: '',
    ability: sp.abilities[0],
    moves: m.moves,
    nature: 'Hardy',
    gender: '',
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    level: m.level,
  };
}

export function rollEncounter(table: EncounterTable, rand: () => number = Math.random): MonSpec[] {
  const total = table.slots.reduce((s, x) => s + x.weight, 0);
  const out: MonSpec[] = [];
  for (let i = 0; i < table.count; i++) {
    let r = rand() * total;
    const slot = table.slots.find((s) => (r -= s.weight) < 0) ?? table.slots[0];
    const [lo, hi] = table.levels;
    out.push({ owner: null, species: slot.species, moves: slot.moves, level: lo + Math.floor(rand() * (hi - lo + 1)) });
  }
  return out;
}

/** Equipo aliado: en cooperativo, el inicial de cada jugador; en solitario, inicial + compañero. */
export function alliesFor(players: { id: string; starter: string }[]): MonSpec[] {
  const lvl = STARTERS.level;
  const starterOf = (id: string) => STARTERS.starters.find((s) => s.id === id) ?? STARTERS.starters[0];
  if (players.length >= 2) {
    return players.slice(0, 2).map((p) => {
      const s = starterOf(p.starter);
      return { owner: p.id, species: s.species, moves: s.moves, level: lvl };
    });
  }
  const p = players[0];
  const s = starterOf(p.starter);
  return [
    { owner: p.id, species: s.species, moves: s.moves, level: lvl },
    { owner: p.id, species: STARTERS.soloPartner.species, moves: STARTERS.soloPartner.moves, level: lvl },
  ];
}

export function startBattle(id: string, allies: MonSpec[], foes: MonSpec[], seed?: number[]): { battle: Battle; meta: BattleMeta } {
  const battle = new Battle({ formatid: FORMAT as any, seed: (seed ?? randomSeed()) as any });
  battle.setPlayer('p1', { name: 'Jugadores', team: Teams.pack(allies.map(toSet)) });
  battle.setPlayer('p2', { name: 'Salvajes', team: Teams.pack(foes.map(toSet)) });
  return { battle, meta: { id, allyOwners: allies.map((a) => a.owner), pending: {}, logIndex: 0, fled: false } };
}

export function randomSeed(): number[] {
  return [0, 0, 0, 0].map(() => Math.floor(Math.random() * 0x10000));
}

export const serialize = (b: Battle) => JSON.stringify(b.toJSON());
export const deserialize = (s: string) => Battle.fromJSON(s);

function monView(b: Battle, sideIdx: number, slot: number, owner: string | null): MonView {
  const p = b.sides[sideIdx].pokemon[slot];
  return {
    slot,
    owner,
    species: p.species.id,
    num: p.species.num,
    level: p.level,
    hp: p.hp,
    maxhp: p.maxhp,
    status: p.status,
    fainted: p.fainted || p.hp <= 0,
    moves: p.moveSlots.map((m) => {
      const mv = Dex.moves.get(m.id);
      return { id: m.id, pp: m.pp, maxpp: m.maxpp, target: mv.target, type: mv.type, disabled: !!m.disabled };
    }),
  };
}

export function view(b: Battle, meta: BattleMeta): BattleView {
  const allies = b.sides[0].pokemon.map((_, i) => monView(b, 0, i, meta.allyOwners[i] ?? null));
  const foes = b.sides[1].pokemon.map((_, i) => monView(b, 1, i, null));
  const winner = meta.fled ? 'fled' : b.ended ? (b.winner === 'Jugadores' ? 'players' : 'wild') : null;
  return {
    id: meta.id,
    turn: b.turn,
    allies,
    foes,
    waitingFor: b.ended || meta.fled ? [] : allies.filter((a) => !a.fainted && !(a.slot in meta.pending)).map((a) => a.slot),
    ended: b.ended || meta.fled,
    winner,
  };
}

/** Las líneas públicas nuevas del registro del simulador desde la última llamada. */
export function drainLog(b: Battle, meta: BattleMeta): string[] {
  const lines = b.log.slice(meta.logIndex);
  meta.logIndex = b.log.length;
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('|split|')) { i++; continue; } // la línea siguiente es la privada; la pública va después
    out.push(lines[i]);
  }
  return out;
}

function needsTarget(target: string) {
  return target === 'normal' || target === 'any' || target === 'adjacentFoe';
}

function choiceString(b: Battle, sideIdx: number, picks: Record<number, { move: number; target?: number }>): string {
  const side = b.sides[sideIdx];
  const foe = b.sides[1 - sideIdx];
  return side.active
    .map((mon, slot) => {
      if (!mon || mon.fainted) return 'pass';
      const pick = picks[slot] ?? { move: 0 };
      const ms = mon.moveSlots[pick.move] ?? mon.moveSlots[0];
      const target = Dex.moves.get(ms.id).target;
      if (!needsTarget(target)) return `move ${pick.move + 1}`;
      let t = pick.target ?? 0;
      if (!foe.active[t] || foe.active[t].fainted) t = foe.active.findIndex((f) => f && !f.fainted);
      return `move ${pick.move + 1} ${Math.max(t, 0) + 1}`;
    })
    .join(', ');
}

/** IA salvaje: un movimiento al azar contra un objetivo al azar. */
export function wildPicks(b: Battle, rand: () => number = Math.random): Record<number, { move: number; target?: number }> {
  const picks: Record<number, { move: number; target?: number }> = {};
  const allies = b.sides[0].active;
  b.sides[1].active.forEach((mon, slot) => {
    if (!mon || mon.fainted) return;
    const usable = mon.moveSlots.map((m, i) => ({ m, i })).filter((x) => x.m.pp > 0 && !x.m.disabled);
    const choice = usable.length ? usable[Math.floor(rand() * usable.length)].i : 0;
    const alive = allies.map((a, i) => ({ a, i })).filter((x) => x.a && !x.a.fainted);
    picks[slot] = { move: choice, target: alive.length ? alive[Math.floor(rand() * alive.length)].i : 0 };
  });
  return picks;
}

/** Guarda la elección de un hueco; si ya han elegido todos, resuelve el turno. Devuelve true si se jugó el turno. */
export function submitChoice(b: Battle, meta: BattleMeta, slot: number, move: number, target?: number): boolean {
  const mon = b.sides[0].active[slot];
  if (!mon || mon.fainted || b.ended) return false;
  if (move < 0 || move >= mon.moveSlots.length) return false;
  meta.pending[slot] = { move, target };
  const waiting = b.sides[0].active.some((m, i) => m && !m.fainted && !(i in meta.pending));
  if (waiting) return false;
  b.choose('p1', choiceString(b, 0, meta.pending));
  b.choose('p2', choiceString(b, 1, wildPicks(b)));
  meta.pending = {};
  return true;
}

export { ENCOUNTERS };
