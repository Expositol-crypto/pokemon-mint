// Pokémon persistentes del jugador: creación, estadísticas, experiencia, niveles, movimientos y evoluciones.
// Código puro (sin Cloudflare) para poder probarlo con node:test.
import { Dex } from '@pkmn/sim';
import { PROGRESSION, RULES, expForLevel, growthOf } from '../shared/content';
import type { PokemonView, Stats } from '../shared/protocol';

export interface Mon {
  uid: string;
  species: string;
  level: number;
  exp: number;
  nature: string;
  ability: string;
  ivs: Stats;
  evs: Stats;
  moves: { id: string; pp: number }[];
  hp: number;           // -1 = vida llena (se calcula al usarlo)
  status: string;
  shiny: boolean;
  gender: 'M' | 'F' | 'N';
  dead?: boolean;
  zone?: string | null;
  linked?: string | null;
  /** Mote que le ha puesto su Entrenador (en el Nuzlocke se recomienda ponérselo a todos). */
  nickname?: string;
  /** Objeto equipado (su efecto lo hace el combate; algunos también fuera, como el Huevo Suerte). */
  item?: string;
  /** Poké Ball con la que se capturó. */
  ball?: string;
}

const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
const NATURES = Dex.natures.all().map((n) => n.name);
export type Rand = () => number;

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function maxPP(move: string): number {
  const m = Dex.moves.get(move);
  return m.noPPBoosts ? m.pp : Math.floor((m.pp * 8) / 5);
}

/** Movimientos que aprende por nivel hasta `level` (el nivel más alto de la generación más reciente). */
function learnsetOf(species: string): Record<string, string[]> {
  const sp = Dex.species.get(species);
  return Dex.data.Learnsets[sp.id]?.learnset ?? (sp.changesFrom ? Dex.data.Learnsets[Dex.toID(sp.changesFrom)]?.learnset : undefined) ?? {};
}

export function levelMoves(species: string, upTo: number): { level: number; move: string }[] {
  const ls = learnsetOf(species);
  const out: { level: number; move: string }[] = [];
  for (const [move, how] of Object.entries(ls)) {
    let best = -1, lvl = 0;
    for (const h of how) {
      const m = h.match(/^(\d)L(\d+)$/);
      if (m && Number(m[1]) > best) { best = Number(m[1]); lvl = Number(m[2]); }
    }
    if (best >= 0 && lvl <= upTo && Dex.moves.get(move).exists) out.push({ level: lvl, move });
  }
  return out.sort((a, b) => a.level - b.level || a.move.localeCompare(b.move));
}

/** Los cuatro últimos movimientos que habría aprendido a ese nivel (como un Pokémon salvaje). */
/** ¿Puede aprender este movimiento con una MT? (de cualquier generación, como en los fangames). */
export function canLearnByTM(species: string, move: string): boolean {
  const ls = learnsetOf(species);
  return (ls[move] ?? []).some((src) => /^\d+M/.test(src));
}

export function defaultMoves(species: string, level: number): string[] {
  const all = levelMoves(species, level).map((x) => x.move);
  const uniq = [...new Set(all.reverse())].slice(0, 4).reverse();
  return uniq.length ? uniq : ['tackle'];
}

export function createMon(species: string, level: number, rand: Rand = Math.random, opts: { moves?: string[]; shiny?: boolean; zone?: string | null } = {}): Mon {
  const sp = Dex.species.get(species);
  const abilities = Object.values(sp.abilities).filter(Boolean).slice(0, 2);
  const gr = RULES.species[sp.id]?.[4] ?? 4; // ratio de género en octavos de hembra; -1 sin género
  const gender: Mon['gender'] = sp.gender ? (sp.gender as 'M' | 'F' | 'N') : gr < 0 ? 'N' : rand() * 8 < gr ? 'F' : 'M';
  const ivs = Object.fromEntries(STAT_KEYS.map((k) => [k, Math.floor(rand() * 32)])) as unknown as Stats;
  const moves = opts.moves?.length ? opts.moves : defaultMoves(sp.id, level);
  return {
    uid: uid(),
    species: sp.id,
    level,
    exp: expForLevel(growthOf(sp.id), level),
    nature: NATURES[Math.floor(rand() * NATURES.length)],
    ability: Dex.toID(abilities[Math.floor(rand() * abilities.length)] ?? abilities[0]),
    ivs,
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: moves.map((id) => ({ id, pp: maxPP(id) })),
    hp: -1,
    status: '',
    shiny: opts.shiny ?? rand() * PROGRESSION.shinyOdds < 1,
    gender,
    zone: opts.zone ?? null,
  };
}

export function calcStats(m: Mon): Stats {
  const sp = Dex.species.get(m.species);
  const nat = Dex.natures.get(m.nature);
  const out = {} as Stats;
  for (const k of STAT_KEYS) {
    const base = sp.baseStats[k];
    const core = Math.floor(((2 * base + m.ivs[k] + Math.floor(m.evs[k] / 4)) * m.level) / 100);
    if (k === 'hp') { out.hp = sp.id === 'shedinja' ? 1 : core + m.level + 10; continue; }
    let v = core + 5;
    if (nat.plus === k) v = Math.floor(v * 1.1);
    if (nat.minus === k) v = Math.floor(v * 0.9);
    out[k] = v;
  }
  return out;
}

export const maxHp = (m: Mon) => calcStats(m).hp;
export const currentHp = (m: Mon) => (m.hp < 0 ? maxHp(m) : Math.min(m.hp, maxHp(m)));
export const isAble = (m: Mon) => !m.dead && currentHp(m) > 0;

export function healFully(m: Mon) {
  if (m.dead) return;
  m.hp = -1;
  m.status = '';
  for (const mv of m.moves) mv.pp = maxPP(mv.id);
}

export function toView(m: Mon, cap: number): PokemonView {
  const growth = growthOf(m.species);
  const stats = calcStats(m);
  const known = new Set(m.moves.map((x) => x.id));
  return {
    uid: m.uid,
    species: m.species,
    num: Dex.species.get(m.species).num,
    level: m.level,
    exp: m.exp,
    expLevel: expForLevel(growth, m.level),
    expNext: m.level >= 100 ? 0 : expForLevel(growth, m.level + 1),
    capped: m.level >= cap,
    hp: currentHp(m),
    maxhp: stats.hp,
    stats,
    ivs: m.ivs,
    evs: m.evs,
    nature: m.nature,
    ability: m.ability,
    gender: m.gender,
    shiny: m.shiny,
    ...(m.nickname ? { nickname: m.nickname } : {}),
    ...(m.item ? { item: m.item } : {}),
    status: m.status,
    moves: m.moves.map((x) => ({ id: x.id, pp: x.pp, maxpp: maxPP(x.id) })),
    dead: !!m.dead,
    zone: m.zone ?? null,
    linked: m.linked ?? null,
    learnable: [...new Set(levelMoves(m.species, m.level).map((x) => x.move))].filter((x) => !known.has(x)),
  };
}

/** Experiencia por derrotar a un Pokémon (fórmula de 5.ª gen., escalada por niveles). */
export function expYield(foeSpecies: string, foeLevel: number, myLevel: number, trainer: boolean): number {
  const base = RULES.species[Dex.species.get(foeSpecies).id]?.[2] ?? 50;
  const a = (base * foeLevel) / 5;
  const scale = Math.pow((2 * foeLevel + 10) / (foeLevel + myLevel + 10), 2.5);
  return Math.max(1, Math.floor((a * scale + 1) * (trainer ? PROGRESSION.trainerExpMult : 1)));
}

export type GrowthEvent = { kind: 'level'; level: number } | { kind: 'learn'; move: string } | { kind: 'wants'; move: string } | { kind: 'evolve'; from: string; to: string }

/**
 * Suma experiencia sin pasar del tope de nivel. Sube de nivel, aprende movimientos
 * (si tiene hueco; si no, quedan para el Recordador del menú) y evoluciona por nivel.
 */
export function gainExp(m: Mon, amount: number, cap: number): { gained: number; events: GrowthEvent[] } {
  const growth = growthOf(m.species);
  const limit = expForLevel(growth, Math.min(cap, 100));
  const before = m.exp;
  if (m.level >= cap) return { gained: 0, events: [] };
  m.exp = Math.min(limit, m.exp + amount);
  const events: GrowthEvent[] = [];
  while (m.level < 100 && m.level < cap && m.exp >= expForLevel(growth, m.level + 1)) {
    events.push(...levelUp(m));
  }
  return { gained: m.exp - before, events };
}

/** Parte de la barra de experiencia llena (0 a 1) dentro del nivel actual. */
export function expRatio(m: Mon): number {
  const g = growthOf(m.species);
  const lo = expForLevel(g, m.level), hi = expForLevel(g, m.level + 1);
  return m.level >= 100 || hi <= lo ? 0 : Math.round(Math.max(0, Math.min(1, (m.exp - lo) / (hi - lo))) * 1000) / 1000;
}

/** Sube un nivel (también lo usa el Caramelo Raro). */
export function levelUp(m: Mon): GrowthEvent[] {
  const oldMax = maxHp(m);
  m.level++;
  const growth = growthOf(m.species);
  m.exp = Math.max(m.exp, expForLevel(growth, m.level));
  if (m.hp >= 0) m.hp = Math.max(0, m.hp + (maxHp(m) - oldMax));
  const events: GrowthEvent[] = [{ kind: 'level', level: m.level }];
  events.push(...learnAt(m, m.level));
  const evo = levelEvolution(m);
  if (evo) events.push(...evolve(m, evo));
  return events;
}

function learnAt(m: Mon, level: number): GrowthEvent[] {
  const out: GrowthEvent[] = [];
  for (const { move } of levelMoves(m.species, level).filter((x) => x.level === level)) {
    if (m.moves.some((x) => x.id === move)) continue;
    if (m.moves.length < 4) { m.moves.push({ id: move, pp: maxPP(move) }); out.push({ kind: 'learn', move }); }
    else out.push({ kind: 'wants', move });
  }
  return out;
}

/** Evolución por nivel (también por amistad a partir del nivel 20, ya que no hay amistad en el juego). */
export function levelEvolution(m: Mon): string | null {
  if (m.item === 'everstone') return null; // la Piedra Eterna impide evolucionar
  const sp = Dex.species.get(m.species);
  for (const e of sp.evos) {
    const ev = Dex.species.get(e);
    if (ev.num > 1025 || ev.isNonstandard === 'CAP') continue;
    if (!ev.evoType && ev.evoLevel && m.level >= ev.evoLevel) {
      if (ev.evoCondition && /female|male/.test(ev.evoCondition)) {
        if (ev.evoCondition.includes('female') !== (m.gender === 'F')) continue;
      }
      return ev.id;
    }
    if (ev.evoType === 'levelFriendship' && m.level >= 20) return ev.id;
  }
  return null;
}

/**
 * Evolución con objeto: piedras y objetos de evolución (los que en los juegos se equipan para intercambiar o
 * subir de nivel, aquí se usan directamente, como en muchos fan games), o el Cordón Unión para las que no son por
 * nivel (intercambio, etc.).
 */
export function itemEvolution(m: Mon, item: string): string | null {
  const sp = Dex.species.get(m.species);
  for (const e of sp.evos) {
    const ev = Dex.species.get(e);
    if (ev.num > 1025) continue;
    if (item === 'linkingcord') {
      if (ev.evoType && ev.evoType !== 'useItem') return ev.id;
    } else if (ev.evoItem && Dex.toID(ev.evoItem) === item && ['useItem', 'trade', 'levelHold'].includes(ev.evoType ?? '')) {
      return ev.id;
    }
  }
  return null;
}

export function evolve(m: Mon, to: string): GrowthEvent[] {
  const from = m.species;
  const oldMax = maxHp(m);
  m.species = Dex.species.get(to).id;
  const abilities = Object.values(Dex.species.get(to).abilities).filter(Boolean).map((a) => Dex.toID(a));
  if (!abilities.includes(m.ability as never)) m.ability = abilities[0];
  if (m.hp >= 0) m.hp = Math.max(0, m.hp + (maxHp(m) - oldMax));
  return [{ kind: 'evolve', from, to: m.species }, ...learnAt(m, m.level)];
}

/** Probabilidad de captura (fórmula de 3.ª-4.ª gen.): devuelve si se captura y cuántas sacudidas da. */
export function tryCatch(species: string, hp: number, maxhp: number, status: string, ballMult: number, rand: Rand = Math.random): { caught: boolean; shakes: number } {
  const rate = RULES.species[Dex.species.get(species).id]?.[1] ?? 45;
  const statusMult = status === 'slp' || status === 'frz' ? 2 : status ? 1.5 : 1;
  const a = Math.min(255, ((3 * maxhp - 2 * hp) * rate * ballMult * statusMult) / (3 * maxhp));
  if (a >= 255) return { caught: true, shakes: 3 };
  const b = 1048560 / Math.sqrt(Math.sqrt(16711680 / a));
  let shakes = 0;
  for (; shakes < 4; shakes++) if (rand() * 65536 >= b) break;
  return { caught: shakes === 4, shakes: Math.min(shakes, 3) };
}
