// Guardado de la sala con versión y migraciones.
// Regla: nunca cambies el formato sin añadir aquí una migración de la versión N a N+1.
import { GAME } from '../shared/content';
import type { Dir, RoomMode } from '../shared/protocol';

export interface SavedPlayer { id: string; name: string; starter: string; color: number; x: number; y: number; dir: Dir; map: string }

export interface RoomSave {
  saveVersion: number;
  mode: RoomMode;
  createdAt: number;
  players: SavedPlayer[];      // máximo 2; el orden decide quién es el jugador 1
  flags: Record<string, boolean>; // progreso compartido de la historia (vacío en el prototipo)
}

export const CURRENT_SAVE_VERSION = GAME.saveVersion;

type Migration = (s: any) => any;
export const MIGRATIONS: Record<number, Migration> = {
  // v1 -> v2: los ids de jugador pasan a ser públicos (derivados de la clave). El cambio
  // de cada id se hace al volver a entrar ese jugador (ver Room.hello), aquí solo se sube la versión.
  1: (s) => ({ ...s, saveVersion: 2 }),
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

export function newSave(mode: RoomMode): RoomSave {
  return { saveVersion: CURRENT_SAVE_VERSION, mode, createdAt: Date.now(), players: [], flags: {} };
}
