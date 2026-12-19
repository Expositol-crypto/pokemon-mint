// Lógica de combate sobre @pkmn/sim (el motor de Pokémon Showdown).
// Es código puro (sin Cloudflare) para poder probarlo con node:test.
//
// - Cada Pokémon entra en el simulador con su uid como mote: así el registro ("p1a: 3f9a...")
//   identifica sin ambigüedad de quién es cada línea, aunque el simulador reordene el equipo.
// - Usar un objeto o lanzar una Poké Ball gasta el turno: se aplica antes del turno y el Pokémon
//   recibe el estado "mustrecharge" (no se mueve ese turno, como en los juegos).
// - Capturar: el Pokémon salvaje se retira del combate (se debilita sin mostrarlo) y pasa al equipo.
import { Battle, Dex, Teams } from '@pkmn/sim';
import type { PokemonSet } from '@pkmn/sim';
import { ENCOUNTERS, ITEMS, MAPS, RULES, itemName, speciesName, type EncounterTable, type Prize } from '../shared/content';
import type { BattleAction, BattleView, MonView } from '../shared/protocol';
import { createMon, currentHp, isAble, maxPP, tryCatch, type Mon, type Rand } from './pokemon';

export const DOUBLES = 'gen9doublescustomgame@@@!Team Preview';
export const SINGLES = 'gen9customgame@@@!Team Preview';

export type AiLevel = 'random' | 'basic' | 'expert';

/** Un Pokémon que entra en combate y quién lo controla. */
export interface Fighter { owner: string | null; ownerName?: string; mon: Mon }

export interface BattleMeta {
  id: string;
  kind: 'wild' | 'trainer';
  doubles: boolean;
  trainer: { id: string; name: string; reward: number; defeat: string; medal?: number; sets?: string; prizes?: Prize[] } | null;
  /** Combate contra un legendario del mapa: su marca (desaparece al capturarlo). */
  legend?: string;
  ai: AiLevel;
  /** uid -> dueño (aliados). */
  owners: Record<string, string>;
  ownerNames: Record<string, string>;
  /** Pokémon salvajes o del rival tal como se generaron (para capturarlos). */
  foes: Mon[];
  pending: Record<number, BattleAction>;
  logIndex: number;
  fled: boolean;
  caught: { by: string; mon: Mon }[];
  endedByCatch: boolean;
  /** Pokémon rival -> aliados que han luchado contra él (para repartir experiencia). */
  participants: Record<string, string[]>;
  /** Rivales ya contados como derrotados. */
  defeated: string[];
  zone: string;
  noCatch: string[];
  /** Objetos gastados en el último turno (el servidor los descuenta de la Mochila de su dueño). */
  usedItems: ItemUse[];
  /** Motes de los Pokémon de los jugadores (uid → mote). */
  nicks?: Record<string, string>;
  /** Hueco vacío del lado salvaje en cooperativo (un solo Pokémon contra los dos): no se ve ni da experiencia. */
  ghost?: string;
  /** Mensajes que esperan al final del combate (evoluciones, como en los juegos). */
  after?: string[];
  /** Especies que ya ha capturado cada jugador (para la Acopio Ball). */
  dex?: Record<string, string[]>;
}

export interface ItemUse { owner: string; item: string }

const SHOWDOWN_NAME = (uid: string) => uid;

export function toSet(m: Mon): PokemonSet {
  const sp = Dex.species.get(m.species);
  return {
    name: SHOWDOWN_NAME(m.uid),
    species: sp.name,
    item: m.item ?? '',
    ability: m.ability || Dex.toID(sp.abilities[0]),
    moves: m.moves.map((x) => x.id),
    nature: m.nature,
    gender: m.gender === 'N' ? '' : m.gender,
    evs: m.evs,
    ivs: m.ivs,
    level: m.level,
    shiny: m.shiny,
  };
}

/** Pokémon de agua de la lista al azar (los que salen nadando por el mar). */
let waterPool: string[] | null = null;
export const randomWaterPool = () => (waterPool ??= RULES.randomPool.filter((s) => Dex.species.get(s).types.includes('Water')));

export function rollEncounter(table: EncounterTable, opts: { count: number; random?: boolean; zone?: string; water?: boolean }, rand: Rand = Math.random): Mon[] {
  const total = table.slots.reduce((s, x) => s + x.weight, 0);
  const out: Mon[] = [];
  for (let i = 0; i < opts.count; i++) {
    const [lo, hi] = table.levels;
    const level = lo + Math.floor(rand() * (hi - lo + 1));
    let species: string;
    let moves: string[] | undefined;
    if (opts.random) {
      const pool = opts.water && randomWaterPool().length ? randomWaterPool() : RULES.randomPool;
      species = pool[Math.floor(rand() * pool.length)];
    } else {
      let r = rand() * total;
      const slot = table.slots.find((s) => (r -= s.weight) < 0) ?? table.slots[0];
      species = slot.species;
      moves = slot.moves;
    }
    out.push(createMon(species, level, rand, { moves, zone: opts.zone }));
  }
  return out;
}

/**
 * Equipo aliado. En cooperativo los Pokémon se intercalan (A1, B1, A2, B2...) para que cada
 * jugador saque el suyo; como mucho 3 de cada uno (el simulador admite 6 por lado).
 */
export function alliesFor(players: { id: string; name?: string; team: Mon[] }[]): Fighter[] {
  const able = players.map((p) => p.team.filter(isAble).slice(0, players.length > 1 ? 3 : 6).map((mon) => ({ owner: p.id, ownerName: p.name, mon })));
  const out: Fighter[] = [];
  for (let i = 0; i < 6; i++) for (const list of able) if (list[i]) out.push(list[i]);
  return out.slice(0, 6);
}

export function startBattle(opts: {
  id: string; kind: 'wild' | 'trainer'; allies: Fighter[]; foes: Mon[]; zone: string;
  trainer?: BattleMeta['trainer']; ai?: AiLevel; noCatch?: string[]; seed?: number[]; doubles?: boolean; legend?: string;
  dex?: Record<string, string[]>;
}): { battle: Battle; meta: BattleMeta } {
  // Dobles en cooperativo (un Pokémon de cada jugador) y en los combates importantes (`doubles`),
  // donde en solitario se controlan dos Pokémon; si no, combates individuales. En cooperativo, un
  // salvaje sale solo (un Pokémon contra los dos jugadores), como un encuentro normal.
  const owners = new Set(opts.allies.map((a) => a.owner));
  const coopWild = opts.kind === 'wild' && owners.size >= 2 && opts.foes.length >= 1;
  const doubles = (owners.size >= 2 || !!opts.doubles) && opts.allies.length >= 2 && (opts.foes.length >= 2 || coopWild);
  const battle = new Battle({ formatid: (doubles ? DOUBLES : SINGLES) as any, seed: (opts.seed ?? randomSeed()) as any });
  battle.setPlayer('p1', { name: 'Jugadores', team: Teams.pack(opts.allies.map((a) => toSet(a.mon))) });
  // Vida, estado y PP que traen del mapa (antes de que empiece el combate).
  battle.sides[0].pokemon.forEach((p, i) => {
    const m = opts.allies[i].mon;
    p.hp = Math.min(p.maxhp, currentHp(m));
    p.moveSlots.forEach((ms, j) => { ms.pp = Math.min(ms.maxpp, m.moves[j]?.pp ?? ms.maxpp); });
    if (m.status) p.setStatus(m.status as any);
  });
  // El simulador necesita dos Pokémon por lado en dobles: con un solo salvaje se pone un segundo que se
  // retira al empezar (su hueco queda vacío, como cuando se captura a uno de dos).
  const ghost = doubles && opts.foes.length === 1 ? { ...structuredClone(opts.foes[0]), uid: `ghost-${opts.foes[0].uid}` } : null;
  battle.setPlayer('p2', { name: opts.trainer?.name ?? 'Salvajes', team: Teams.pack([...opts.foes, ...(ghost ? [ghost] : [])].map(toSet)) });
  const meta: BattleMeta = {
    id: opts.id, kind: opts.kind, doubles, trainer: opts.trainer ?? null, ai: opts.ai ?? 'random',
    owners: Object.fromEntries(opts.allies.map((a) => [a.mon.uid, a.owner ?? ''])),
    ownerNames: Object.fromEntries(opts.allies.map((a) => [a.mon.uid, a.ownerName ?? ''])),
    foes: opts.foes, pending: {}, logIndex: 0, fled: false, caught: [], endedByCatch: false,
    participants: {}, defeated: [], zone: opts.zone, noCatch: opts.noCatch ?? [], usedItems: [],
    nicks: Object.fromEntries(opts.allies.filter((a) => a.mon.nickname).map((a) => [a.mon.uid, a.mon.nickname!])),
  };
  if (opts.legend) meta.legend = opts.legend;
  if (opts.dex) meta.dex = opts.dex;
  if (ghost) {
    meta.ghost = ghost.uid;
    const g = battle.sides[1].pokemon.find((p) => uidOf(p) === ghost.uid);
    if (g) { g.hp = 0; g.faint(); battle.resolveFaints(); if (!battle.ended) battle.makeRequest(); }
  }
  trackParticipants(battle, meta);
  return { battle, meta };
}

export function randomSeed(): number[] {
  return [0, 0, 0, 0].map(() => Math.floor(Math.random() * 0x10000));
}

export const serialize = (b: Battle) => JSON.stringify(b.toJSON());
export const deserialize = (s: string) => Battle.fromJSON(s);

const uidOf = (p: { set: { name: string } }) => p.set.name;

function monView(b: Battle, sideIdx: number, slot: number, meta: BattleMeta): MonView {
  const p = b.sides[sideIdx].pokemon[slot];
  const uid = uidOf(p);
  return {
    slot,
    active: p.isActive ? p.position : -1,
    owner: sideIdx === 0 ? meta.owners[uid] ?? null : null,
    uid,
    species: p.species.id,
    ...(sideIdx === 0 && meta.nicks?.[uid] ? { nickname: meta.nicks[uid] } : {}),
    num: p.species.num,
    level: p.level,
    hp: p.hp,
    maxhp: p.maxhp,
    status: p.status,
    fainted: p.fainted || p.hp <= 0,
    shiny: !!p.set.shiny,
    gender: p.gender,
    types: p.getTypes(),
    moves: p.moveSlots.map((m) => {
      const mv = Dex.moves.get(m.id);
      return { id: m.id, pp: m.pp, maxpp: m.maxpp, target: mv.target, type: mv.type, disabled: !!m.disabled, power: mv.basePower, category: mv.category };
    }),
  };
}

/** Huecos aliados que tienen que sacar a otro Pokémon. */
function forcedSlots(b: Battle): number[] {
  const side = b.sides[0];
  if (side.requestState !== 'switch') return [];
  return side.active.map((p, i) => (p && p.switchFlag ? i : -1)).filter((i) => i >= 0);
}

function benchFor(b: Battle, meta: BattleMeta, owner: string | null): number[] {
  const side = b.sides[0];
  return side.pokemon.map((p, i) => ({ p, i }))
    .filter(({ p }) => !p.isActive && !p.fainted && p.hp > 0 && (owner === null || meta.owners[uidOf(p)] === owner))
    .map(({ i }) => i);
}

export function view(b: Battle, meta: BattleMeta): BattleView {
  const allies = b.sides[0].pokemon.map((_, i) => monView(b, 0, i, meta));
  const foes = b.sides[1].pokemon.map((_, i) => monView(b, 1, i, meta)).filter((f) => f.uid !== meta.ghost && !meta.caught.some((c) => c.mon.uid === f.uid));
  const ended = b.ended || meta.fled;
  const winner = meta.fled ? 'fled' : meta.endedByCatch ? 'caught' : b.ended ? (b.winner === 'Jugadores' ? 'players' : 'wild') : null;
  const side = b.sides[0];
  const moveTurn = side.requestState === 'move';
  return {
    id: meta.id,
    kind: meta.kind,
    trainer: meta.trainer?.name ?? null,
    doubles: meta.doubles,
    turn: b.turn,
    allies,
    foes,
    waitingFor: ended || !moveTurn ? [] : side.active.map((p, i) => (p && !p.fainted && !(i in meta.pending) ? i : -1)).filter((i) => i >= 0),
    mustSwitch: ended ? [] : forcedSlots(b).filter((i) => !(i in meta.pending)),
    ended,
    winner,
    noCatch: meta.noCatch,
  };
}

/** Las líneas públicas nuevas del registro del simulador desde la última llamada. */
export function drainLog(b: Battle, meta: BattleMeta): string[] {
  const lines = b.log.slice(meta.logIndex);
  meta.logIndex = b.log.length;
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('|split|')) { i++; continue; } // la línea siguiente es la privada; la pública va después
    if (l.startsWith('|-mustrecharge|') || /^\|cant\|[^|]+\|recharge/.test(l)) continue; // turno gastado en un objeto
    if (meta.ghost && /^\|[^|]+\|p2b[:|]/.test(l)) continue; // el hueco vacío del salvaje en cooperativo
    out.push(l);
  }
  return out;
}

function needsTarget(target: string) {
  return target === 'normal' || target === 'any' || target === 'adjacentFoe';
}

function usableMoves(p: Battle['sides'][0]['active'][0]) {
  return p.moveSlots.map((m, i) => ({ m, i })).filter((x) => x.m.pp > 0 && !x.m.disabled);
}

function moveChoice(b: Battle, meta: BattleMeta, sideIdx: number, slot: number, move: number, target?: number): string {
  const mon = b.sides[sideIdx].active[slot];
  const foe = b.sides[1 - sideIdx];
  const usable = usableMoves(mon);
  if (!usable.length) return 'move 1'; // Forcejeo
  const pick = usable.find((x) => x.i === move) ?? usable[0];
  const mv = Dex.moves.get(pick.m.id);
  if (!meta.doubles || !needsTarget(mv.target)) return `move ${pick.i + 1}`;
  let t = target ?? 0;
  if (!foe.active[t] || foe.active[t].fainted) t = foe.active.findIndex((f) => f && !f.fainted);
  return `move ${pick.i + 1} ${Math.max(t, 0) + 1}`;
}

// ---- IA de los rivales ----
const FIRST_TURN_ONLY = ['fakeout', 'firstimpression', 'matblock'];
type Picks = Record<number, { move: number; target?: number }>;

export function aiPicks(b: Battle, level: AiLevel, rand: Rand = Math.random): Picks {
  const picks: Picks = {};
  const targets = b.sides[0].active.map((a, i) => ({ a, i })).filter((x) => x.a && !x.a.fainted);
  b.sides[1].active.forEach((mon, slot) => {
    if (!mon || mon.fainted) return;
    const usable = usableMoves(mon);
    if (!usable.length || !targets.length) { picks[slot] = { move: 0, target: 0 }; return; }
    if (level === 'random') {
      picks[slot] = { move: usable[Math.floor(rand() * usable.length)].i, target: targets[Math.floor(rand() * targets.length)].i };
      return;
    }
    let best = { score: -1, move: usable[0].i, target: targets[0].i };
    for (const { m, i } of usable) {
      const mv = Dex.moves.get(m.id);
      // Movimientos que solo funcionan el primer turno en el campo.
      if (FIRST_TURN_ONLY.includes(mv.id) && mon.activeTurns > 1) continue;
      for (const t of targets) {
        let score: number;
        if (mv.category === 'Status') {
          score = 15 + rand() * 20; // a veces mejora o pone estados
        } else if (level === 'expert') {
          const dmg = b.actions.getDamage(mon, t.a, Dex.getActiveMove(mv.id), true);
          const d = typeof dmg === 'number' ? dmg : 0;
          score = d >= t.a.hp ? 1000 + d : (d / Math.max(1, t.a.maxhp)) * 100;
        } else {
          if (!Dex.getImmunity(mv.type, t.a.getTypes())) { score = 0; }
          else {
            const eff = Math.pow(2, Dex.getEffectiveness(mv.type, t.a.getTypes()));
            const stab = mon.getTypes().includes(mv.type) ? 1.5 : 1;
            score = (mv.basePower || 40) * eff * stab * (0.85 + rand() * 0.3);
          }
        }
        if (score > best.score) best = { score, move: i, target: t.i };
      }
    }
    picks[slot] = { move: best.move, target: best.target };
  });
  return picks;
}

/** El rival saca a su siguiente Pokémon cuando uno se debilita. */
function settleFoe(b: Battle) {
  for (let guard = 0; guard < 6 && !b.ended; guard++) {
    const side = b.sides[1];
    if (side.requestState !== 'switch') return;
    const used = new Set<number>();
    const choice = side.active.map((p) => {
      if (!p || !p.switchFlag) return 'pass';
      const next = side.pokemon.findIndex((q, i) => !q.isActive && !q.fainted && q.hp > 0 && !used.has(i));
      if (next < 0) return 'pass';
      used.add(next);
      return `switch ${next + 1}`;
    }).join(', ');
    if (!b.choose('p2', choice)) return;
  }
}

/** Quién ha luchado contra cada rival (para la experiencia). */
export function trackParticipants(b: Battle, meta: BattleMeta) {
  const allies = b.sides[0].active.filter((p) => p && !p.fainted).map(uidOf);
  for (const f of b.sides[1].active) {
    if (!f || f.fainted) continue;
    const list = (meta.participants[uidOf(f)] ??= []);
    for (const a of allies) if (!list.includes(a)) list.push(a);
  }
}

/** Rivales debilitados desde la última llamada (no cuenta los capturados). */
export function newlyDefeated(b: Battle, meta: BattleMeta): { uid: string; species: string; level: number }[] {
  const out = [];
  for (const p of b.sides[1].pokemon) {
    const uid = uidOf(p);
    if ((p.fainted || p.hp <= 0) && uid !== meta.ghost && !meta.defeated.includes(uid) && !meta.caught.some((c) => c.mon.uid === uid)) {
      meta.defeated.push(uid);
      out.push({ uid, species: p.species.id, level: p.level });
    }
  }
  return out;
}

export interface ActionResult { ok: boolean; error?: string; played: boolean; log: string[] }

/**
 * Guarda la acción de un hueco. Cuando todos los huecos aliados han elegido, se aplica todo:
 * objetos y Poké Balls primero, después el turno del simulador. Devuelve el registro nuevo.
 */
export function submitAction(b: Battle, meta: BattleMeta, player: { id: string; name: string; bag: Record<string, number> }, slot: number, action: BattleAction, rand: Rand = Math.random): ActionResult {
  const fail = (error: string): ActionResult => ({ ok: false, error, played: false, log: [] });
  if (b.ended || meta.fled) return fail('El combate ha terminado.');
  const side = b.sides[0];
  const mon = side.active[slot];
  const forced = forcedSlots(b);
  if (!mon) return fail('Ese hueco está vacío.');
  if (meta.owners[uidOf(mon)] !== player.id) {
    // Si el Pokémon de un jugador cae y solo queda banquillo del compañero, ese hueco lo controla el compañero.
    const ownerHasBench = benchFor(b, meta, meta.owners[uidOf(mon)]).length > 0;
    if (!(forced.includes(slot) && !ownerHasBench && benchFor(b, meta, player.id).length)) return fail('Ese Pokémon no es tuyo.');
  }
  if (slot in meta.pending) return fail('Ya has elegido.');

  if (forced.length) {
    if (!forced.includes(slot) || action.kind !== 'switch') return fail('Tienes que sacar a otro Pokémon.');
  } else if (side.requestState !== 'move' || mon.fainted) {
    return fail('Ahora no puedes elegir.');
  }

  // Validaciones de cada acción.
  if (action.kind === 'switch') {
    const idx = side.pokemon.findIndex((p) => uidOf(p) === action.uid);
    const target = side.pokemon[idx];
    if (!target || target.isActive || target.fainted || target.hp <= 0) return fail('Ese Pokémon no puede salir.');
    if (meta.owners[action.uid] !== player.id && benchFor(b, meta, player.id).length) return fail('Solo puedes sacar a tus Pokémon.');
    if (Object.values(meta.pending).some((a) => a.kind === 'switch' && a.uid === action.uid)) return fail('Ese Pokémon ya va a salir.');
    if (!forced.length && mon.trapped) return fail('¡No puede cambiarse!');
  }
  if (action.kind === 'item' || action.kind === 'ball') {
    const def = ITEMS[action.item];
    if (!def || (player.bag[action.item] ?? 0) - reserved(meta, action.item) <= 0) return fail('No te quedan.');
    if (action.kind === 'ball') {
      if (def.kind !== 'ball') return fail('Eso no es una Poké Ball.');
      if (meta.kind === 'trainer') return fail('¡No se pueden capturar los Pokémon de otro entrenador!');
    } else if (!['heal', 'status', 'revive', 'pp', 'battle'].includes(def.kind)) return fail('Ese objeto no se puede usar en combate.');
    else if (def.kind === 'battle' && !side.pokemon.find((p) => uidOf(p) === action.uid)?.isActive) return fail('Solo sirve con un Pokémon que esté luchando.');
  }
  meta.pending[slot] = action;

  // ¿Falta alguien por elegir?
  const need = forced.length ? forced : side.active.map((p, i) => (p && !p.fainted ? i : -1)).filter((i) => i >= 0);
  // En un cambio forzado, si el dueño no tiene banquillo (ni lo tiene el compañero) el hueco se queda vacío.
  if (need.some((i) => !(i in meta.pending) && !(forced.length && benchFor(b, meta, null).length === 0))) {
    return { ok: true, played: false, log: [] };
  }
  return { ok: true, played: true, log: resolveTurn(b, meta, forced, rand) };
}

/** Objetos ya apartados por otras elecciones de este turno. */
function reserved(meta: BattleMeta, item: string) {
  return Object.values(meta.pending).filter((a) => (a.kind === 'item' || a.kind === 'ball') && a.item === item).length;
}


function resolveTurn(b: Battle, meta: BattleMeta, forced: number[], rand: Rand): string[] {
  const side = b.sides[0];
  const out: string[] = drainLog(b, meta);
  const pending = meta.pending;
  meta.pending = {};
  meta.usedItems = [];

  if (forced.length) {
    const used = new Set<number>();
    const choice = side.active.map((p, i) => {
      const a = pending[i];
      if (!forced.includes(i)) return 'pass';
      let idx = a?.kind === 'switch' ? side.pokemon.findIndex((q) => uidOf(q) === a.uid) : -1;
      if (idx < 0 || used.has(idx)) idx = benchFor(b, meta, null).find((x) => !used.has(x)) ?? -1;
      if (idx < 0) return 'pass';
      used.add(idx);
      return `switch ${idx + 1}`;
    }).join(', ');
    if (!b.choose('p1', choice)) b.choose('p1', 'default');
    settleFoe(b);
    trackParticipants(b, meta);
    out.push(...drainLog(b, meta));
    return out;
  }

  // 1) Objetos y Poké Balls, antes que nada.
  for (const [slotStr, a] of Object.entries(pending)) {
    const slot = Number(slotStr);
    if (a.kind !== 'item' && a.kind !== 'ball') continue;
    const user = side.active[slot];
    const who = meta.ownerNames[uidOf(user)] || 'Entrenador';
    meta.usedItems.push({ owner: meta.owners[uidOf(user)], item: a.item });
    if (a.kind === 'item') useItemInBattle(b, a.item, a.uid, who);
    else throwBall(b, meta, a.item, a.target ?? 0, meta.owners[uidOf(user)], who, rand);
    out.push(...drainLog(b, meta));
    if (b.ended) { // la última captura termina el combate
      if (meta.caught.length) meta.endedByCatch = true;
      return out.filter((l) => !l.startsWith('|faint|') || !meta.caught.some((c) => l.includes(c.mon.uid)));
    }
    user.addVolatile('mustrecharge');
    drainLog(b, meta);
  }
  if (meta.caught.length) {
    // Al capturar uno de dos, el simulador puede pedir un cambio al rival.
    settleFoe(b);
    drainLog(b, meta);
  }

  // 2) El turno normal.
  const p1 = side.active.map((p, i) => {
    if (!p || p.fainted) return 'pass';
    const a = pending[i];
    // El que ha usado un objeto está "recargando": su único movimiento es Recarga, sin objetivo.
    if (a && (a.kind === 'item' || a.kind === 'ball')) return 'move 1';
    if (!a) return moveChoice(b, meta, 0, i, 0);
    if (a.kind === 'switch') return `switch ${side.pokemon.findIndex((q) => uidOf(q) === a.uid) + 1}`;
    return moveChoice(b, meta, 0, i, a.move, a.target);
  }).join(', ');
  const picks = aiPicks(b, meta.kind === 'wild' ? 'random' : meta.ai, rand);
  const p2 = b.sides[1].active.map((p, i) => (!p || p.fainted ? 'pass' : moveChoice(b, meta, 1, i, picks[i]?.move ?? 0, picks[i]?.target))).join(', ');
  // Si el simulador rechazara una elección (no debería), se juega la acción por defecto para no bloquear el combate.
  if (!b.choose('p1', p1)) b.choose('p1', 'default');
  if (b.sides[1].requestState === 'move' && !b.choose('p2', p2)) b.choose('p2', 'default');
  settleFoe(b);
  trackParticipants(b, meta);
  out.push(...drainLog(b, meta));
  return out;
}

function findMon(b: Battle, uid: string) {
  return b.sides[0].pokemon.find((p) => uidOf(p) === uid);
}

function useItemInBattle(b: Battle, item: string, uid: string, who: string) {
  const def = ITEMS[item];
  const p = findMon(b, uid);
  b.add('-message', `¡${who} ha usado ${itemName(item)}!`);
  const name = p ? speciesName(p.species.id) : '';
  if (!p) return;
  const nothing = () => b.add('-message', 'No ha tenido ningún efecto...');
  switch (def.kind) {
    case 'heal': {
      if (p.fainted || p.hp <= 0) return nothing();
      if (def.cure && p.status) p.cureStatus();
      const amount = def.hp ? def.hp : p.maxhp;
      const healed = p.heal(amount);
      if (!healed && !def.cure) return nothing();
      if (p.isActive) b.add('-heal', p, p.getHealth, `[from] item: ${Dex.items.get(item).name}`);
      b.add('-message', `${name} ha recuperado salud.`);
      return;
    }
    case 'status': {
      if (!p.status || !def.list?.includes(p.status)) return nothing();
      p.cureStatus();
      return;
    }
    case 'revive': {
      if (!p.fainted && p.hp > 0) return nothing();
      if (p.isActive) return nothing();
      p.fainted = false;
      p.faintQueued = false;
      p.status = '' as any;
      p.hp = Math.max(1, Math.floor(p.maxhp * (def.fraction ?? 0.5)));
      p.side.pokemonLeft++;
      b.add('-message', `¡${name} se ha recuperado!`);
      return;
    }
    case 'pp': {
      for (const ms of p.moveSlots) ms.pp = Math.min(ms.maxpp, ms.pp + (def.pp ?? 10));
      b.add('-message', `${name} ha recuperado PP.`);
      return;
    }
    case 'battle': {
      if (!p.isActive || p.fainted) return nothing();
      if (item === 'direhit') {
        if (p.volatiles['focusenergy']) return nothing();
        p.addVolatile('focusenergy');
        return;
      }
      if (item === 'guardspec') {
        if (!p.side.addSideCondition('mist')) return nothing();
        return;
      }
      const boosts = def.boosts ?? {};
      const changed = p.boostBy(boosts as any);
      if (!changed) return nothing();
      for (const [stat, n] of Object.entries(boosts)) b.add('-boost', p, stat, String(n));
      return;
    }
  }
}

const DUSK_HOURS = (h: number) => h >= 21 || h < 5;
function hourInSpain(): number {
  try {
    return Number(new Intl.DateTimeFormat('es-ES', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Madrid' }).format(new Date()));
  } catch {
    return new Date().getUTCHours() + 1;
  }
}

/** Multiplicador de captura de cada Poké Ball (las especiales dependen del Pokémon, del turno o del sitio). */
export function ballMult(b: Battle, meta: BattleMeta, item: string, foe: { species: { id: string; types: string[]; baseStats: { spe: number }; weightkg: number; evos: string[] }; level: number; gender: string }, owner: string, hour = hourInSpain()): number {
  const def = ITEMS[item];
  const sp = foe.species;
  const mine = b.sides[0].active.filter((p) => p && !p.fainted && meta.owners[uidOf(p)] === owner);
  switch (def.ball) {
    case 'net': return sp.types.includes('Water') || sp.types.includes('Bug') ? 3.5 : 1;
    case 'nest': return foe.level < 30 ? Math.max(1, (41 - foe.level) / 10) : 1;
    case 'repeat': return meta.dex?.[owner]?.some((s) => Dex.toID(s) === sp.id) ? 3.5 : 1;
    case 'timer': return Math.min(4, 1 + (Math.max(1, b.turn) - 1) * 0.3);
    case 'quick': return b.turn <= 1 ? 5 : 1;
    case 'dusk': return MAPS[meta.zone]?.theme === 'cave' || DUSK_HOURS(hour) ? 3 : 1;
    case 'fast': return sp.baseStats.spe >= 100 ? 4 : 1;
    case 'level': {
      const lv = Math.max(0, ...mine.map((p) => p.level));
      return lv >= foe.level * 4 ? 8 : lv >= foe.level * 2 ? 4 : lv > foe.level ? 2 : 1;
    }
    case 'moon': return sp.evos.some((e) => Dex.species.get(e).evoItem === 'Moon Stone') ? 4 : 1;
    case 'heavy': return sp.weightkg >= 300 ? 3 : sp.weightkg >= 200 ? 2.5 : sp.weightkg >= 100 ? 2 : 1;
    case 'love': return mine.some((p) => p.species.baseSpecies === Dex.species.get(sp.id).baseSpecies && p.gender && foe.gender && p.gender !== foe.gender) ? 8 : 1;
    case 'master': return 255;
  }
  return def.mult ?? 1;
}

function throwBall(b: Battle, meta: BattleMeta, item: string, target: number, owner: string, who: string, rand: Rand) {
  const foes = b.sides[1].active;
  let foe = foes[target];
  if (!foe || foe.fainted) foe = foes.find((f) => f && !f.fainted)!;
  if (!foe) return;
  b.add('-message', `¡${who} ha lanzado una ${itemName(item)}!`);
  // Cláusula shiny: un Pokémon variocolor se puede capturar aunque ya hayas tenido tu encuentro.
  if (meta.noCatch.includes(owner) && !foe.set.shiny) {
    b.add('-message', 'Nuzlocke: ya tuviste tu encuentro en esta zona. La Poké Ball no sirve aquí.');
    return;
  }
  const { caught, shakes } = tryCatch(foe.species.id, foe.hp, foe.maxhp, foe.status, ballMult(b, meta, item, foe, owner), rand);
  const name = speciesName(foe.species.id);
  for (let i = 0; i < shakes; i++) b.add('-message', '...');
  if (!caught) {
    b.add('-message', ['¡Oh, no! ¡El Pokémon se ha escapado!', '¡Vaya! ¡Parecía que lo tenías!', '¡Argh! ¡Casi lo consigues!', '¡Qué pena! ¡Casi lo atrapas!'][shakes]);
    return;
  }
  b.add('-message', `¡Ya está! ¡${name} atrapado!`);
  const base = meta.foes.find((m) => m.uid === uidOf(foe));
  const mon: Mon = base ? structuredClone(base) : createMon(foe.species.id, foe.level, rand);
  mon.hp = foe.hp;
  mon.status = foe.status;
  mon.moves = foe.moveSlots.map((ms) => ({ id: ms.id, pp: Math.min(ms.pp, maxPP(ms.id)) }));
  mon.zone = meta.zone;
  mon.ball = item;
  if (ITEMS[item].ball === 'heal') { mon.hp = -1; mon.status = ''; for (const m of mon.moves) m.pp = maxPP(m.id); }
  delete mon.item;
  meta.caught.push({ by: owner, mon });
  // Se retira del combate sin experiencia: se marca como debilitado y se resuelve.
  foe.hp = 0;
  foe.faint();
  b.resolveFaints();
  if (!b.ended) b.makeRequest();
}

/** Lo que queda de cada aliado al terminar (para copiarlo a su Pokémon guardado). */
export function allyResults(b: Battle): { uid: string; hp: number; maxhp: number; status: string; pp: number[]; item: string; lastItem: string }[] {
  return b.sides[0].pokemon.map((p) => ({
    uid: uidOf(p), hp: p.fainted ? 0 : p.hp, maxhp: p.maxhp, status: p.fainted ? '' : p.status, pp: p.moveSlots.map((m) => m.pp),
    item: p.item ?? '', lastItem: p.lastItem ?? '',
  }));
}

export { ENCOUNTERS };

const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;

/**
 * Aplica al Pokémon del simulador lo que ha cambiado en el guardado al subir de nivel en mitad
 * del combate: nivel, características, PS máximos y movimientos nuevos (si tiene hueco).
 * Devuelve las características antes y después para mostrarlas, o null si no está en el combate.
 */
export function growInBattle(b: Battle, uid: string, level: number, moves: { id: string; pp: number }[]) {
  const p = b.sides[0].pokemon.find((x) => uidOf(x) === uid);
  if (!p) return null;
  const before = STAT_KEYS.map((k) => (k === 'hp' ? p.maxhp : p.baseStoredStats[k]));
  p.set.level = level;
  (p as { level: number }).level = level;
  const stats = b.spreadModify(p.species.baseStats, p.set);
  if (!p.transformed) {
    p.baseStoredStats = stats;
    for (const k of STAT_KEYS) if (k !== 'hp') p.storedStats[k] = stats[k];
  }
  const newMax = stats.hp;
  if (p.hp > 0) p.hp = Math.max(1, Math.min(newMax, p.hp + newMax - p.maxhp));
  p.baseMaxhp = newMax;
  p.maxhp = newMax;
  for (const mv of moves) {
    if (p.baseMoveSlots.length >= 4 || p.baseMoveSlots.some((x) => x.id === mv.id)) continue;
    const d = Dex.moves.get(mv.id);
    const slot = { move: d.name, id: d.id, pp: mv.pp, maxpp: mv.pp, target: d.target, disabled: false, used: false };
    p.baseMoveSlots.push(slot);
    if (!p.transformed && p.moveSlots.length < 4) p.moveSlots.push(slot);
  }
  const after = STAT_KEYS.map((k) => (k === 'hp' ? p.maxhp : p.baseStoredStats[k]));
  return { hp: p.hp, maxhp: p.maxhp, before, after };
}
