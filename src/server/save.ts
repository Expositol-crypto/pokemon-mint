// Guardado de la partida con versión y migraciones.
// Regla: nunca cambies el formato sin añadir aquí una migración de la versión N a N+1.
import { GAME } from '../shared/content';
import type { Dir, RoomMode } from '../shared/protocol';

export interface SavedPlayer { id: string; name: string; starter: string; color: number; x: number; y: number; dir: Dir; map: string }

export interface RoomSave {
  saveVersion: number;
  mode: RoomMode;
  createdAt: number;
  savedAt: number;              // último punto de guardado
  members: string[];            // ids públicos que pueden entrar (1 en solitario, 2 en cooperativo)
  players: SavedPlayer[];       // se rellenan al entrar cada miembro por primera vez
  flags: Record<string, boolean>; // progreso compartido de la historia (vacío en el prototipo)
}

export const CURRENT_SAVE_VERSION = GAME.saveVersion;

type Migration = (s: any) => any;
export const MIGRATIONS: Record<number, Migration> = {
  // v1 -> v2: los ids de jugador pasan a ser públicos (derivados de la clave).
  1: (s) => ({ ...s, saveVersion: 2 }),
  // v2 -> v3: lista de miembros (partida por pareja) y hora del último guardado.
  2: (s) => ({ ...s, saveVersion: 3, members: s.players.map((p: SavedPlayer) => p.id), savedAt: s.createdAt }),
};

export function migrate(raw: any): RoomSave {
  let s = raw;
  while (s.saveVersion < CURRENT_SAVE_VERSION) {
    const m = MIGRATIONS[s.saveVersion];
    if (!m) throw new Error(`Falta la migración del guardado v${s.saveVersion}`);
    s = m(s);
  }
  return s as RoomSave;
}

export function newSave(mode: RoomMode, members: string[]): RoomSave {
  const now = Date.now();
  return { saveVersion: CURRENT_SAVE_VERSION, mode, createdAt: now, savedAt: now, members, players: [], flags: {} };
}

/** Cada cuánto se guarda solo la partida mientras hay alguien jugando. */
export const AUTOSAVE_MS = 5 * 60 * 1000;

/**
 * Convierte una sala de la versión 1 (guardada por código de sala, con las claves secretas
 * como ids) al sistema actual: ids públicos, una partida por pareja o una en solitario.
 * Devuelve null si no se puede asignar a una partida (p. ej. un cooperativo al que nunca entró nadie más).
 */
export async function convertLegacyRoom(raw: any, toPublic: (key: string) => Promise<string>): Promise<RoomSave | null> {
  if (!raw || raw.saveVersion !== 1 || !Array.isArray(raw.players) || raw.players.length === 0) return null;
  const players: SavedPlayer[] = [];
  for (const p of raw.players as SavedPlayer[]) players.push({ ...p, id: await toPublic(p.id) });
  const mode: RoomMode = raw.mode === 'coop' && players.length === 2 ? 'coop' : 'solo';
  const kept = mode === 'solo' ? players.slice(0, 1) : players.slice(0, 2);
  return migrate({ ...raw, mode, players: kept });
}
