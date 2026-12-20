// Guardado de la partida con versión y migraciones.
// Regla: nunca cambies el formato sin añadir aquí una migración de la versión N a N+1.
import { GAME, MAPS, STARTERS, STARTING_BAG, STARTING_MONEY, ensureInfinite, switchOf, vialUses } from '../shared/content';
import { DEFAULT_SETTINGS, type Dir, type GameSettings, type NuzlockeLevel, type RoomMode } from '../shared/protocol';
import { newLootSeed } from '../shared/loot';
import { createMon, type Mon } from './pokemon';

export interface SavedPlayer {
  id: string; name: string; starter: string; color: number; x: number; y: number; dir: Dir; map: string;
  // Desde la v4: cada jugador tiene sus Pokémon, su Mochila y su Pokédex.
  team: Mon[];
  box: Mon[];
  graveyard: Mon[];
  bag: Record<string, number>;
  money: number;
  seen: string[];
  caught: string[];
  vial: number;           // usos que le quedan al Pokévial
  expShare: boolean;
  visited: string[];      // mapas visitados (viaje rápido)
  lastHeal: { map: string; x: number; y: number };
  /** Pasos que le quedan al Repelente. */
  repel?: number;
}

export interface RoomSave {
  saveVersion: number;
  mode: RoomMode;
  createdAt: number;
  savedAt: number;              // último punto de guardado
  members: string[];            // ids públicos que pueden entrar (1 en solitario, 2 en cooperativo)
  players: SavedPlayer[];       // se rellenan al entrar cada miembro por primera vez
  flags: Record<string, boolean>; // progreso compartido: entrenadores vencidos, objetos recogidos...
  medals: number;
  settings: GameSettings;
  /** Nuzlocke: zonas donde cada jugador ya tuvo su primer encuentro. */
  nuzlockeZones: Record<string, string[]>;
  /**
   * Desde la v9: semilla de los objetos del suelo (src/shared/loot.ts). Cada partida nueva tiene la suya, así que
   * cada una tiene cosas distintas en las Poké Balls del suelo y las MT en otros sitios. null: los de siempre.
   */
  lootSeed: number | null;
}

export const CURRENT_SAVE_VERSION = GAME.saveVersion;

function homeHeal() {
  const start = MAPS[GAME.startMap];
  const hp = start.healPoint ?? start.spawn[0];
  return { map: start.id, x: hp.x, y: hp.y };
}

/** Los Pokémon con los que empieza un jugador: su inicial (y en solitario, el compañero de siempre). */
export function startingTeam(starter: string, solo: boolean): Mon[] {
  const def = STARTERS.starters.find((s) => s.id === starter) ?? STARTERS.starters[0];
  const team = [createMon(def.species, STARTERS.level, Math.random, { moves: def.moves, shiny: false })];
  if (solo) team.push(createMon(STARTERS.soloPartner.species, STARTERS.level, Math.random, { moves: STARTERS.soloPartner.moves, shiny: false }));
  return team;
}

/** Completa un jugador con lo que añadió la v4 (Pokémon, Mochila, dinero...). */
export function withV4Fields(p: Partial<SavedPlayer> & { id: string; starter: string }, solo: boolean): SavedPlayer {
  const team = p.team ?? startingTeam(p.starter, solo);
  const bag = p.bag ?? { ...STARTING_BAG };
  ensureInfinite(bag);
  return {
    ...(p as SavedPlayer),
    team,
    box: p.box ?? [],
    graveyard: p.graveyard ?? [],
    bag,
    money: p.money ?? STARTING_MONEY,
    seen: p.seen ?? team.map((m) => m.species),
    caught: p.caught ?? team.map((m) => m.species),
    vial: p.vial ?? vialUses(0),
    expShare: p.expShare ?? true,
    visited: p.visited ?? [GAME.startMap],
    lastHeal: p.lastHeal ?? homeHeal(),
  };
}

type Migration = (s: any) => any;
export const MIGRATIONS: Record<number, Migration> = {
  // v1 -> v2: los ids de jugador pasan a ser públicos (derivados de la clave).
  1: (s) => ({ ...s, saveVersion: 2 }),
  // v2 -> v3: lista de miembros (partida por pareja) y hora del último guardado.
  2: (s) => ({ ...s, saveVersion: 3, members: s.players.map((p: SavedPlayer) => p.id), savedAt: s.createdAt }),
  // v3 -> v4: equipo, Caja, Mochila, dinero, Pokédex y Pokévial por jugador; medallas y opciones de partida.
  // Cada jugador conserva su inicial (y en solitario, su compañero) a nivel 6, como en la versión anterior.
  3: (s) => ({
    ...s,
    saveVersion: 4,
    players: s.players.map((p: SavedPlayer) => withV4Fields(p, s.mode === 'solo')),
    flags: s.flags ?? {},
    medals: 0,
    settings: { ...DEFAULT_SETTINGS },
    nuzlockeZones: {},
  }),
  // v4 -> v5: las medallas pasan a ser también marcas (medal.1 ... medal.14) para las condiciones de los mapas
  // (bloqueos, obstáculos del campo, historia). La antigua Líder Hoja de la Ruta 1 se retira: su medalla cuenta como la primera.
  4: (s) => {
    const flags = { ...(s.flags ?? {}) };
    for (let i = 1; i <= (s.medals ?? 0); i++) flags[`medal.${i}`] = true;
    if ((s.medals ?? 0) > 0) flags['story.robo'] = true;
    return { ...s, saveVersion: 5, flags };
  },
  // v5 -> v6: ahora la Profesora da el primer Pokémon y en ese momento se eligen las reglas. Las partidas
  // que ya tienen Pokémon cuentan como si ya hubiera pasado (y conservan las reglas con las que se crearon).
  5: (s) => {
    const flags = { ...(s.flags ?? {}) };
    if (s.players.some((p: SavedPlayer) => p.team?.length || p.box?.length)) { flags['story.inicial'] = true; flags['story.reglas'] = true; }
    return { ...s, saveVersion: 6, flags };
  },
  // v6 -> v7 (contenido v10): Folio, Escarcha e Ilustre crecen por el oeste con un distrito nuevo y todo su plano se
  // corre a la derecha. Quien guardó dentro de ellas (o se curó allí por última vez) se corre lo mismo, para
  // aparecer donde estaba y no en mitad del distrito nuevo.
  6: (s) => ({
    ...s, saveVersion: 7,
    players: s.players.map((p: SavedPlayer) => ({
      ...p,
      x: p.x + (GREW_WEST_V10[p.map] ?? 0),
      ...(p.lastHeal ? { lastHeal: { ...p.lastHeal, x: p.lastHeal.x + (GREW_WEST_V10[p.lastHeal.map] ?? 0) } } : {}),
    })),
  }),
  // v7 -> v8 (contenido v11): las rutas de tierra y las dos cuevas se han rehecho enteras (campos abiertos con
  // acantilados, bordillos, lagos y bosques). Quien guardó en una de ellas (o se curó allí por última vez) vuelve a
  // su entrada, y si ya había vencido a alguien en ella, sus entrenadores nuevos cuentan también como vencidos.
  7: (s) => {
    const flags: Record<string, boolean> = { ...(s.flags ?? {}) };
    for (const id of REDONE_V11) {
      const prefix = `trainer.${id.replace(/^map\./, '')}.`;
      if (!MAPS[id] || !Object.keys(flags).some((f) => f.startsWith(prefix) && flags[f])) continue;
      for (const e of MAPS[id].events ?? []) if (e.type === 'trainer' && e.id.startsWith(prefix)) flags[e.id] = true;
    }
    const entrance = (at: { map: string; x: number; y: number }) => (REDONE_V11.includes(at.map) && MAPS[at.map] ? { ...at, ...MAPS[at.map].spawn[0] } : at);
    return {
      ...s, saveVersion: 8, flags,
      players: s.players.map((p: SavedPlayer) => ({ ...entrance(p), ...(p.lastHeal ? { lastHeal: entrance(p.lastHeal) } : {}) })),
    };
  },
  // v8 -> v9: las partidas nuevas llevan objetos del suelo al azar (lootSeed). Las que ya existían siguen con los de
  // siempre: a mitad de partida no cambia lo que hay en el suelo.
  8: (s) => ({ ...s, saveVersion: 9, lootSeed: null }),
};

/** Las rutas rehechas en el contenido v11: todas las de tierra que salen del generador (la Ruta 1 es a mano) y las cuevas. */
export const REDONE_V11: string[] = [...Array.from({ length: 22 }, (_, i) => `map.ruta-${i + 2}`), 'map.cueva-relieve', 'map.calle-victoria'];

/** Cuántas casillas creció por el oeste cada ciudad en el contenido v10 (las mismas que en scripts/world/ensanches.ts). */
export const GREW_WEST_V10: Record<string, number> = { 'map.ciudad-folio': 24, 'map.ciudad-escarcha': 24, 'map.ciudad-ilustre': 26 };

export function migrate(raw: any): RoomSave {
  let s = raw;
  while (s.saveVersion < CURRENT_SAVE_VERSION) {
    const m = MIGRATIONS[s.saveVersion];
    if (!m) throw new Error(`Falta la migración del guardado v${s.saveVersion}`);
    s = m(s);
  }
  return s as RoomSave;
}

/**
 * Rutas rediseñadas: si una partida tiene vencido a algún entrenador de una ruta que ya no existe (porque la ruta se
 * volvió a generar con otros entrenadores), es que el jugador ya pasó por ella. Los entrenadores nuevos de esa ruta
 * cuentan también como vencidos, para no tener que volver a pelear con todos al volver atrás. Las rutas que el
 * jugador aún no ha pisado no cambian. Se puede aplicar las veces que haga falta: siempre deja lo mismo.
 */
export function adoptRedesignedRoutes(s: RoomSave): RoomSave {
  for (const map of Object.values(MAPS)) {
    const prefix = `trainer.${map.id.replace(/^map\./, '')}.`;
    const ids = (map.events ?? []).filter((e) => e.type === 'trainer').map((e) => (e as { id: string }).id).filter((id) => id.startsWith(prefix));
    if (!ids.length) continue;
    const now = new Set(ids);
    const passed = Object.keys(s.flags).some((f) => f.startsWith(prefix) && s.flags[f] && !now.has(f));
    if (passed) for (const id of ids) s.flags[id] = true;
  }
  // Gimnasios rediseñados (v7): si ya venció al líder, el gimnasio queda como lo dejó al ganar: todos sus
  // entrenadores vencidos y las barreras de un solo uso abiertas (las que se alternan se quedan como estén).
  for (const map of Object.values(MAPS)) {
    const leader = (map.events ?? []).find((e) => e.type === 'trainer' && /^trainer\.gym\d+\.lider$/.test((e as { id: string }).id)) as { id: string } | undefined;
    if (!leader || !s.flags[leader.id]) continue;
    for (const e of map.events ?? []) {
      if (e.type === 'trainer') s.flags[(e as { id: string }).id] = true;
      if (e.sets) s.flags[e.sets] = true;
    }
    for (const tile of Object.values(map.legend)) { const sw = switchOf(tile); if (sw && !sw.toggle) s.flags[sw.flag] = true; }
  }
  return s;
}

export const cleanLevel = (v: unknown): NuzlockeLevel => (v === 'facil' || v === 'dificil' ? v : 'normal');

export function cleanSettings(raw: unknown): GameSettings {
  const r = (raw ?? {}) as Partial<GameSettings>;
  const nuzlocke = !!r.nuzlocke;
  return {
    nuzlocke,
    randomEncounters: !!r.randomEncounters,
    difficulty: r.difficulty === 'dificil' || r.difficulty === 'experta' ? r.difficulty : 'normal',
    soulLink: nuzlocke && !!r.soulLink,
    ...(nuzlocke ? { nuzlockeLevel: cleanLevel(r.nuzlockeLevel) } : {}),
  };
}

export function newSave(mode: RoomMode, members: string[], settings: GameSettings = DEFAULT_SETTINGS): RoomSave {
  const now = Date.now();
  return {
    saveVersion: CURRENT_SAVE_VERSION, mode, createdAt: now, savedAt: now, members, players: [], flags: {},
    medals: 0, settings: { ...settings, soulLink: mode === 'coop' && settings.soulLink }, nuzlockeZones: {},
    lootSeed: newLootSeed(),
  };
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
