// Todo el contenido del juego vive en /content como datos versionados.
// Este módulo es el único punto de entrada: cliente y servidor leen de aquí.
import game from '../../content/game.json';
import pueblo from '../../content/maps/pueblo-barajas.json';
import ruta1 from '../../content/maps/ruta-1.json';
import centroBarajas from '../../content/maps/centro-barajas.json';
import casaBarajas1 from '../../content/maps/casa-barajas-1.json';
import casaBarajas2 from '../../content/maps/casa-barajas-2.json';
import rutaPrueba from '../../content/encounters/ruta-prueba.json';
import encRuta1 from '../../content/encounters/ruta-1.json';
import starters from '../../content/species/starters.json';
import items from '../../content/items.json';
import progression from '../../content/progression.json';
import rules from '../../content/data/rules.json';
import names from '../../content/data/names.json';
import experience from '../../content/data/experience.json';
import type { Dir } from './protocol';

export interface TrainerMon { species: string; level: number; moves?: string[] }
export type MapEvent =
  | { type: 'sign'; x: number; y: number; text: string }
  | { type: 'npc'; x: number; y: number; dir: Dir; sprite: string; name: string; text: string }
  /** Enfermera, dependiente o PC. Si tiene sprite, se dibuja a la persona en esa casilla. */
  | { type: 'heal' | 'shop' | 'pc'; x: number; y: number; text: string; sprite?: string; dir?: Dir }
  /** Persona que regala un objeto o una MT una vez a cada jugador; después dice `after`. */
  | { type: 'gift'; id: string; x: number; y: number; dir: Dir; sprite: string; name: string; text: string; item: string; qty: number; after: string }
  | { type: 'item'; id: string; x: number; y: number; item: string; qty: number }
  | {
    type: 'trainer'; id: string; x: number; y: number; dir: Dir; sight: number; sprite: string; name: string;
    intro: string; defeat: string; reward: number; team: TrainerMon[]; leader?: boolean; medal?: number;
  };

export interface MapData {
  id: string;
  name: string;
  tileSize: number;
  legend: Record<string, string>;
  solid: string[];
  encounterTile: string;
  /** Tabla de encuentros ("" en interiores). */
  encounters: string;
  encounterRate?: number;
  /** Interiores: imagen ya dibujada (public/assets/bw/<image>.png y <image>-hi.png por encima). */
  image?: string;
  interior?: boolean;
  spawn: { x: number; y: number }[];
  /** Objetos grandes (casas...) dibujados encima del suelo; x, y es su casilla superior izquierda. */
  objects?: { sprite: string; x: number; y: number }[];
  /** Casillas que llevan a otro mapa. */
  warps?: { x: number; y: number; to: string; tx: number; ty: number }[];
  events?: MapEvent[];
  /** Punto de llegada del viaje rápido (si existe, el sitio aparece en el mapa al visitarlo). */
  flyPoint?: { x: number; y: number };
  /** Delante del Centro Pokémon: aquí se vuelve al perder un combate. */
  healPoint?: { x: number; y: number };
  rows: string[];
}

/** Objetos de mapa que existen en public/assets/bw: casillas que ocupan y ajuste del dibujo en píxeles. */
export const OBJECT_SPRITES: Record<string, { w: number; h: number; offsetX: number }> = {
  'house-small': { w: 5, h: 6, offsetX: -3 },
};

export interface EncounterSlot { species: string; weight: number; moves?: string[] }
export interface EncounterTable { id: string; name: string; count: number; levels: [number, number]; slots: EncounterSlot[] }
export interface StarterDef { id: string; species: string; moves: string[] }

export type ItemKind = 'ball' | 'heal' | 'status' | 'revive' | 'pp' | 'level' | 'evolution' | 'nature' | 'iv' | 'sacredash' | 'tm' | 'expshare';
export interface ItemDef {
  kind: ItemKind; price: number; pocket: 'balls' | 'medicine' | 'items' | 'tms' | 'key';
  mult?: number; hp?: number; cure?: boolean; list?: string[]; fraction?: number; pp?: number; all?: boolean; nature?: string;
  /** MT: movimiento que enseña y su número. */
  move?: string; num?: number;
  /** Infinito: siempre hay en la Mochila y no se gasta (Caramelo Raro). */
  infinite?: boolean;
}

export const GAME = game;
export const MAPS: Record<string, MapData> = {
  [pueblo.id]: pueblo as unknown as MapData,
  [ruta1.id]: ruta1 as unknown as MapData,
  [centroBarajas.id]: centroBarajas as unknown as MapData,
  [casaBarajas1.id]: casaBarajas1 as unknown as MapData,
  [casaBarajas2.id]: casaBarajas2 as unknown as MapData,
};
export const ENCOUNTERS: Record<string, EncounterTable> = {
  [rutaPrueba.id]: rutaPrueba as EncounterTable,
  [encRuta1.id]: encRuta1 as EncounterTable,
};
export const STARTERS = starters as { level: number; starters: StarterDef[]; soloPartner: { species: string; moves: string[] } };
export const ITEMS = items.items as Record<string, ItemDef>;
export const SHOP = items.shop as string[];
export const STARTING_BAG = items.startingBag as Record<string, number>;
/** Objetos infinitos: se ponen en la Mochila de todos (partidas nuevas y antiguas). */
export function ensureInfinite(bag: Record<string, number>) {
  for (const [id, d] of Object.entries(ITEMS)) if (d.infinite && !(bag[id] > 0)) bag[id] = 1;
}
export const STARTING_MONEY = items.startingMoney;
export const PROGRESSION = progression as {
  levelCaps: number[]; vialUses: number[]; shinyOdds: number; expShareFraction: number; trainerExpMult: number;
  difficulty: Record<string, { levelBonus: number; ai: 'random' | 'basic' | 'expert'; extraMons: number }>;
};
/** id de especie -> [número, ratio de captura, experiencia base, curva de experiencia, ratio de género]. */
export const RULES = rules as unknown as { species: Record<string, [number, number, number, number, number]>; randomPool: string[] };
export const NAMES = names as {
  species: Record<string, string>; moves: Record<string, string>; abilities: Record<string, string>;
  items: Record<string, string>; natures: Record<string, string>; types: Record<string, string>;
};
const EXP = experience as Record<string, number[]>;
/** Compatibilidad con el contenido del prototipo. */
export const ES = { species: NAMES.species, moves: NAMES.moves, types: NAMES.types };

export const MEDALS = ['Medalla Brote', 'Medalla Ola', 'Medalla Chispa', 'Medalla Roca', 'Medalla Viento', 'Medalla Sombra', 'Medalla Hielo', 'Medalla Dragón'];

export function levelCap(medals: number): number {
  const c = PROGRESSION.levelCaps;
  return c[Math.min(medals, c.length - 1)];
}
export function vialUses(medals: number): number {
  const v = PROGRESSION.vialUses;
  return v[Math.min(medals, v.length - 1)];
}
/** Experiencia total necesaria para estar en un nivel con una curva dada. */
export function expForLevel(growth: number, level: number): number {
  const curve = EXP[String(growth)] ?? EXP['2'];
  return curve[Math.max(1, Math.min(100, level))];
}
export function growthOf(species: string): number {
  return RULES.species[species]?.[3] ?? 2;
}

export function tileAt(map: MapData, x: number, y: number): string {
  const row = map.rows[y];
  if (!row || x < 0 || x >= row.length) return 'tree';
  return map.legend[row[x]] ?? 'grass';
}

export function isSolid(map: MapData, x: number, y: number): boolean {
  return map.solid.includes(tileAt(map, x, y));
}

export function eventAt(map: MapData, x: number, y: number): MapEvent | undefined {
  return map.events?.find((e) => e.x === x && e.y === y);
}

/** Sólido teniendo en cuenta personas, carteles y objetos aún sin recoger. */
export function isBlocked(map: MapData, x: number, y: number, flags: Record<string, boolean> = {}): boolean {
  if (isSolid(map, x, y)) return true;
  const e = eventAt(map, x, y);
  if (!e) return false;
  if (e.type === 'item') return !flags[e.id];
  return true;
}

/** Saltos (bordillos): solo se cruzan hacia abajo, y desde uno solo se puede seguir bajando. */
export const LEDGE = 'ledge';

/** ¿Se puede pasar de (fx,fy) a la casilla vecina (x,y)? Tiene en cuenta los saltos. */
export function canEnter(map: MapData, fx: number, fy: number, x: number, y: number, flags: Record<string, boolean> = {}): boolean {
  if (isBlocked(map, x, y, flags)) return false;
  const down = x === fx && y === fy + 1;
  if (tileAt(map, x, y) === LEDGE && !down) return false;
  if (tileAt(map, fx, fy) === LEDGE && !down) return false;
  return true;
}

/**
 * Con quién se habla mirando en una dirección: la casilla de delante o, si es un mostrador,
 * lo que haya detrás (como la enfermera o el dependiente). Devuelve null si no hay nadie.
 */
export function reachEvent(map: MapData, x: number, y: number, dir: Dir): MapEvent | null {
  const [dx, dy] = DIRS[dir];
  for (let i = 1; i <= 3; i++) {
    const tx = x + dx * i, ty = y + dy * i;
    const e = eventAt(map, tx, ty);
    if (e) return e;
    if (tileAt(map, tx, ty) !== 'counter') return null;
  }
  return null;
}

/** ¿Se puede hablar desde (x, y) con lo que hay en (tx, ty)? Al lado o al otro lado de un mostrador. */
export function canReach(map: MapData, x: number, y: number, tx: number, ty: number): boolean {
  const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
  if (dx && dy) return false;
  const dir = (dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up') as Dir;
  const e = reachEvent(map, x, y, dir);
  return !!e && e.x === tx && e.y === ty;
}

export const DIRS: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function warpAt(map: MapData, x: number, y: number) {
  return map.warps?.find((w) => w.x === x && w.y === y);
}

/** Dónde se encuentra cada especie (para la Pokédex y el Radar). */
export function whereFound(species: string): string[] {
  const out: string[] = [];
  for (const map of Object.values(MAPS)) {
    const t = map.encounters ? ENCOUNTERS[map.encounters] : undefined;
    if (t?.slots.some((s) => s.species === species)) out.push(map.name);
  }
  return out;
}

export const speciesName = (id: string) => NAMES.species[id] ?? id;
export const moveName = (id: string) => NAMES.moves[id] ?? id;
export const itemName = (id: string) => {
  const d = ITEMS[id];
  if (d?.kind === 'tm' && d.move) return `MT${String(d.num ?? 0).padStart(2, '0')} ${moveName(d.move)}`;
  return NAMES.items[id] ?? id;
};
export const typeName = (t: string) => NAMES.types[t] ?? t;
export const natureName = (n: string) => NAMES.natures[n] ?? n;
export const abilityName = (a: string) => NAMES.abilities[a] ?? a;
