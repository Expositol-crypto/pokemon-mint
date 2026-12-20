// Lista de partidas de cada jugador: varias en solitario y varias en cooperativo (cada una, de una pareja concreta).
import { GAME, MAPS } from '../shared/content';
import type { PairGame, RoomSummary } from '../shared/protocol';
import type { RoomSave } from './save';

/** Partidas en solitario que puede tener un jugador a la vez (para empezar otra, se borra alguna). */
export const MAX_SOLO = 10;
/** Partidas cooperativas que puede tener una misma pareja. */
export const MAX_PAIR = 10;
/** Entradas que guarda la lista de cada jugador. */
export const INDEX_SIZE = 40;

/** Resumen de una partida para la lista de un jugador (`names`: nombres de quien aún no ha entrado nunca). */
export function summarize(save: RoomSave, room: string, me: string, names: Record<string, string> = {}, now = Date.now()): RoomSummary {
  const mine = save.players.find((p) => p.id === me);
  const partnerId = save.members.find((id) => id !== me) ?? null;
  const partner = save.players.find((p) => p.id === partnerId);
  const nameOf = (id: string) => save.players.find((p) => p.id === id)?.name ?? names[id];
  return {
    room,
    mode: save.mode,
    players: save.members.map(nameOf).filter((n): n is string => !!n),
    partner: partner?.name ?? (partnerId ? names[partnerId] ?? null : null),
    partnerId,
    lastPlayed: now,
    savedAt: save.savedAt,
    createdAt: save.createdAt,
    medals: save.medals,
    place: MAPS[mine?.map ?? GAME.startMap]?.name,
    settings: save.settings,
    team: (mine?.team ?? []).map((m) => ({ species: m.species, level: m.level })),
  };
}

/** Pone una partida la primera de la lista (si ya estaba, la sustituye). */
export function upsert(list: RoomSummary[], entry: RoomSummary, size = INDEX_SIZE): RoomSummary[] {
  return [entry, ...list.filter((r) => r.room && r.room !== entry.room)].slice(0, size);
}

/**
 * Partidas cooperativas que pueden ser de la pareja (a, b), mirando las listas de los dos. Las entradas antiguas no
 * dicen con quién se jugó: también entran, y luego se comprueba en cada partida quiénes son sus miembros.
 */
export function pairCandidates(lists: RoomSummary[][], a: string, b: string, also: string[] = []): string[] {
  const out = new Set(also);
  for (const list of lists) {
    for (const r of list) {
      if (r.mode !== 'coop' || !r.room) continue;
      if (r.partnerId == null || r.partnerId === a || r.partnerId === b) out.add(r.room);
    }
  }
  return [...out].slice(0, 16);
}

/** ¿Es una partida cooperativa justo de esta pareja? */
export function isPairGame(info: { mode: string; members: string[] } | null, a: string, b: string): boolean {
  if (!info || info.mode !== 'coop' || info.members.length !== 2) return false;
  const [x, y] = [...info.members].sort();
  const [p, q] = [a, b].sort();
  return x === p && y === q;
}

/** Lo que se enseña de una partida de la pareja al elegir cuál seguir. */
export function pairGame(room: string, save: Pick<RoomSave, 'savedAt' | 'createdAt' | 'medals' | 'settings'> & { place?: string }): PairGame {
  return { room, savedAt: save.savedAt, createdAt: save.createdAt, medals: save.medals, settings: save.settings, ...(save.place ? { place: save.place } : {}) };
}
