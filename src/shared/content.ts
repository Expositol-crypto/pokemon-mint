// Todo el contenido del juego vive en /content como datos versionados.
// Este módulo es el único punto de entrada: cliente y servidor leen de aquí.
import game from '../../content/game.json';
import { ENCOUNTER_FILES, MAP_FILES } from './maps.gen';
import region from '../../content/region.json';
import starters from '../../content/species/starters.json';
import items from '../../content/items.json';
import progression from '../../content/progression.json';
import rules from '../../content/data/rules.json';
import names from '../../content/data/names.json';
import experience from '../../content/data/experience.json';
import type { Dir } from './protocol';

export interface TrainerMon { species: string; level: number; moves?: string[] }
/**
 * Condición de un evento: solo existe (se ve, ocupa su casilla y se puede hablar con él) si están
 * todas las marcas de `flag` y ninguna de `not`. Las medallas son marcas: medal.1 ... medal.14.
 */
export interface Cond { flag?: string | string[]; not?: string | string[] }
interface Base {
  x: number; y: number; if?: Cond; /** Marca que se pone al hablar con él (o al vencerle). */ sets?: string;
  /** Paseo de una persona: U, D, L, R (un paso) o . (pausa), un carácter por segundo, en bucle (vuelve a su sitio). */
  walk?: string;
  /** Si no pasea: 'still' se queda quieto mirando a su sitio; 'look' mira a un lado y a otro de vez en cuando. */
  idle?: 'still' | 'look';
}
export interface Prize { item: string; qty: number; nuzlocke?: boolean }
/**
 * Lo que pide una misión para darse por cumplida (todo lo que se ponga): objetos de la Mochila (se entregan), un
 * Pokémon del equipo de una de las especies o de un tipo (solo hay que enseñarlo), marcas (combates ganados,
 * pasos de la misión) o un número de especies capturadas en la Pokédex.
 */
export interface QuestWant { item?: string; qty?: number; species?: string[]; type?: string; flag?: string | string[]; caught?: number }
/** Recompensa de una misión (para cada jugador): un objeto, dinero o un Pokémon. */
export interface QuestReward { item?: string; qty?: number; money?: number; species?: string; level?: number }
export type MapEvent = Base & (
  | { type: 'sign'; text: string }
  | { type: 'npc'; dir: Dir; sprite: string; name: string; text: string }
  /** Enfermera, dependiente o PC. Si tiene sprite, se dibuja a la persona en esa casilla. `shop`: qué tienda es (si no, la del Centro). */
  | { type: 'heal' | 'shop' | 'pc'; text: string; sprite?: string; dir?: Dir; shop?: string; name?: string }
  /** Persona que regala un objeto o una MT una vez a cada jugador; después dice `after`. */
  | { type: 'gift'; id: string; dir: Dir; sprite: string; name: string; text: string; item: string; qty: number; after: string }
  /** Objeto en el suelo. `hidden`: escondido (no se ve; brilla de vez en cuando y se coge mirando hacia él). */
  | { type: 'item'; id: string; item: string; qty: number; hidden?: boolean }
  /** Don Prodigio: cambia un Pokémon del equipo por la especie que se elija, al mismo nivel (una vez por jugador). */
  | { type: 'trade'; id: string; dir: Dir; sprite: string; name: string; text: string; after: string }
  /** La Profesora: da el primer Pokémon (en Nuzlocke, uno al azar). `after`: lo que dice luego. */
  | { type: 'starter'; dir: Dir; sprite: string; name: string; text: string; after: string }
  /**
   * Árbol de bayas: da `qty` bayas de su clase y vuelve a dar fruto al día siguiente (marca `${id}@${día}`, ver
   * berryDay). En cooperativo, las bayas son para los dos.
   */
  | { type: 'berry'; id: string; berry: string; qty: number }
  /**
   * Misión secundaria: quien la encarga. Marcas: `${id}.start` al encargarla y `${id}` al cumplirla. `give`: lo
   * que da al empezar (un paquete que entregar...). `hint`: lo que dice mientras tanto (también sale en el diario).
   */
  | {
    type: 'quest'; id: string; dir: Dir; sprite: string; name: string; title: string; text: string; hint: string;
    done: string; after: string; want: QuestWant; give?: Prize; reward: QuestReward;
  }
  /**
   * Paso de una misión en otro sitio (a quien entregar el paquete, el niño perdido...). Solo hace algo con la
   * misión empezada: entonces se lleva `take` (si no lo tienes, dice `need`), da `give`, dice `text` y pone la
   * marca `${quest}.${step}`. Antes dice `before` (si no, nada); después, `after`.
   */
  | {
    type: 'questStep'; quest: string; step: string; dir: Dir; sprite: string; name: string; text: string; after: string;
    before?: string; need?: string; take?: Prize; give?: Prize;
  }
  /** Pokémon legendario quieto en el mapa: se lucha contra él al hablarle y desaparece al capturarlo. */
  | { type: 'legend'; id: string; species: string; level: number; text: string }
  | {
    type: 'trainer'; id: string; dir: Dir; sight: number; sprite: string; name: string;
    intro: string; defeat: string; reward: number; team: TrainerMon[]; leader?: boolean; medal?: number;
    /** Combate doble también en solitario (gimnasios, rival, Sindicato, Liga y parejas de las rutas). */
    doubles?: boolean;
    /** Entrenador corriente de ruta (aunque luche en dobles, piensa según la dificultad elegida). */
    casual?: boolean;
    /** Premios al vencerle, para cada jugador (MT, chapas; `nuzlocke`: solo en partidas Nuzlocke). */
    prizes?: Prize[];
  });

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
  /** Aspecto: 'cave' dibuja paredes de roca y suelo de cueva; 'gym', un gimnasio por casillas (suelo, paredes y puzle). */
  theme?: 'cave' | 'gym';
  /** Estación del exterior: cambia el color de la hierba y de los árboles (sin estación, la de siempre). */
  season?: Season;
  /** Gimnasios: colores del suelo y de las paredes (los define el cliente, en GYM_PALETTES). */
  palette?: string;
  /** Sala a oscuras: solo se ve alrededor del jugador (como en los gimnasios con focos). */
  dark?: boolean;
  /** Para el mapa de la región: el lugar al que pertenece (las casas y Centros, su ciudad). */
  area?: string;
  rows: string[];
}

/** Objetos de mapa que existen en public/assets/bw: casillas que ocupan y ajuste del dibujo en píxeles. */
/** `base`: en los adornos, cuántas filas de abajo no se pueden pisar (por las de arriba se pasa por detrás). */
export const OBJECT_SPRITES: Record<string, { w: number; h: number; offsetX: number; base?: number }> = {
  'house-small': { w: 5, h: 6, offsetX: -3 },
  'obj-center': { w: 7, h: 9, offsetX: 0 },
  'obj-gym': { w: 7, h: 9, offsetX: 0 },
  // Desde la v0.8: edificios variados (scripts/assets/extract_buildings.py), con su sombra a la derecha y abajo.
  'bld-center': { w: 7, h: 5, offsetX: 0 },
  'bld-gym-a': { w: 9, h: 9, offsetX: 0 },
  'bld-gym-b': { w: 9, h: 10, offsetX: 0 },
  'bld-house-blue': { w: 5, h: 7, offsetX: 0 },
  'bld-house-orange': { w: 8, h: 8, offsetX: 0 },
  'bld-apartment': { w: 5, h: 9, offsetX: 0 },
  'bld-house-teal': { w: 6, h: 5, offsetX: 0 },
  'bld-house-dark': { w: 5, h: 8, offsetX: 0 },
  'bld-house-dark2': { w: 5, h: 8, offsetX: 0 },
  'bld-shop-flower': { w: 5, h: 7, offsetX: 0 },
  'bld-shop-cafe': { w: 5, h: 9, offsetX: 0 },
  // Desde la versión 7 (scripts/assets/extract_decor.py): edificios y decoración de calles, plazas y puertos.
  'bld-hall': { w: 7, h: 7, offsetX: 0 },
  'bld-house-small2': { w: 5, h: 5, offsetX: 0 },
  // Ciudades grandes (versión 10).
  'bld-tower': { w: 7, h: 10, offsetX: 0 },
  'bld-office': { w: 7, h: 10, offsetX: 0 },
  'bld-museum': { w: 8, h: 9, offsetX: 0 },
  'bld-hotel': { w: 5, h: 11, offsetX: 0 },
  'bld-flat': { w: 5, h: 8, offsetX: 0 },
  'bld-house-terra': { w: 7, h: 7, offsetX: 0 },
  'bld-house-terra2': { w: 6, h: 7, offsetX: 0 },
  'bld-dome': { w: 6, h: 7, offsetX: 0 },
  'bld-tower-round': { w: 4, h: 8, offsetX: 0 },
  'bld-block': { w: 5, h: 10, offsetX: 0 },
  'deco-lamp': { w: 1, h: 3, offsetX: 0, base: 1 },
  'deco-bench': { w: 2, h: 1, offsetX: 0, base: 1 },
  'deco-crates': { w: 3, h: 2, offsetX: 0, base: 2 },
  'deco-table': { w: 2, h: 3, offsetX: 0, base: 1 },
  'deco-stall': { w: 4, h: 6, offsetX: 0, base: 4 },
  'deco-tree': { w: 2, h: 4, offsetX: 0, base: 2 },
  'deco-statue': { w: 1, h: 2, offsetX: 0, base: 2 },
  'deco-fountain': { w: 4, h: 7, offsetX: 0, base: 5 },
  'deco-board': { w: 2, h: 2, offsetX: 0, base: 1 },
  'deco-bust': { w: 1, h: 2, offsetX: 0, base: 2 },
  'deco-plant': { w: 2, h: 2, offsetX: 0, base: 2 },
  'deco-pot': { w: 1, h: 2, offsetX: 0, base: 1 },
  'deco-hydrant': { w: 1, h: 2, offsetX: 0, base: 1 },
  'deco-monument': { w: 4, h: 6, offsetX: 0, base: 3 },
  'deco-container': { w: 5, h: 3, offsetX: 0, base: 3 },
  'deco-kiosk': { w: 3, h: 5, offsetX: 0, base: 3 },
  'deco-lighthouse': { w: 4, h: 8, offsetX: 0, base: 5 },
  // Desde la versión 9 (scripts/assets/extract_items.py): rocas de adorno en las rutas y en el mar.
  'deco-boulder': { w: 1, h: 1, offsetX: 0, base: 1 },
  'deco-searock': { w: 2, h: 2, offsetX: 0, base: 2 },
  'deco-searock2': { w: 2, h: 2, offsetX: 0, base: 2 },
  'deco-searock-s': { w: 1, h: 1, offsetX: 0, base: 1 },
};

export type Season = 'winter' | 'autumn' | 'spring';

/**
 * Cómo se ve cada objeto en el suelo (public/assets/bw/item-balls.png, scripts/assets/extract_items.py): las Poké
 * Balls se ven como lo que son, las MT en una Ball dorada y los objetos de misión en una Ball menta; lo demás, en
 * una Poké Ball normal.
 */
export const BALL_FRAMES = ['pokeball', 'greatball', 'ultraball', 'masterball', 'premierball', 'netball', 'nestball', 'duskball', 'quickball',
  'timerball', 'repeatball', 'healball', 'fastball', 'levelball', 'moonball', 'heavyball', 'loveball', 'tm', 'quest'];
export function groundFrame(item: string): number {
  const d = ITEMS[item];
  const key = d?.kind === 'tm' ? 'tm' : d?.kind === 'quest' ? 'quest' : item;
  return Math.max(0, BALL_FRAMES.indexOf(key));
}
/** Árboles de bayas que hay dibujados (public/assets/bw/berrytrees.png): dos filas de 4 fotogramas por baya. */
export const BERRY_TREES = ['oranberry', 'sitrusberry', 'pechaberry', 'cheriberry', 'chestoberry', 'rawstberry', 'aspearberry', 'persimberry',
  'lumberry', 'leppaberry', 'liechiberry', 'salacberry', 'petayaberry', 'occaberry', 'passhoberry', 'yacheberry'];
/** El día (UTC) para los árboles de bayas: cada día vuelven a dar fruto. */
export const berryDay = (now = Date.now()) => Math.floor(now / 86_400_000);
export const berryFlag = (id: string, now = Date.now()) => `${id}@${berryDay(now)}`;
/** Marcas de las misiones. */
export const questStart = (id: string) => `${id}.start`;

export interface EncounterSlot { species: string; weight: number; moves?: string[] }
export interface EncounterTable { id: string; name: string; count: number; levels: [number, number]; slots: EncounterSlot[] }
export interface StarterDef { id: string; species: string; moves: string[] }

export type ItemKind = 'ball' | 'heal' | 'status' | 'revive' | 'pp' | 'level' | 'evolution' | 'nature' | 'iv' | 'sacredash' | 'tm' | 'expshare'
  | 'ev' | 'ability' | 'repel' | 'escape' | 'battle' | 'held' | 'valuable' | 'quest';
export type Pocket = 'items' | 'medicine' | 'balls' | 'berries' | 'held' | 'battle' | 'tms' | 'key';
export type BallKind = 'net' | 'nest' | 'repeat' | 'timer' | 'quick' | 'dusk' | 'heal' | 'fast' | 'level' | 'moon' | 'heavy' | 'love' | 'master';
export interface ItemDef {
  kind: ItemKind; price: number; pocket: Pocket;
  mult?: number; hp?: number; cure?: boolean; list?: string[]; fraction?: number; pp?: number; all?: boolean; nature?: string;
  /** Poké Balls especiales: cuándo funcionan mejor. */
  ball?: BallKind;
  /** Vitaminas y bayas: característica y puntos de esfuerzo que suman (o restan). */
  stat?: 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe'; amount?: number;
  /** Repelentes: pasos que dura. */
  steps?: number;
  /** Objetos de combate: subidas de características. */
  boosts?: Record<string, number>;
  /** Lo que pagan en la tienda (si no, la mitad del precio). */
  sell?: number;
  /** También se puede equipar (algunos objetos de evolución). */
  hold?: boolean;
  /** Descripción para la Mochila y la tienda. */
  desc?: string;
  /** Nombre propio (los objetos de misión, que no existen en los juegos). */
  name?: string;
  /** MT: movimiento que enseña y su número. */
  move?: string; num?: number;
  /** Infinito: siempre hay en la Mochila y no se gasta (Caramelo Raro). */
  infinite?: boolean;
}

export const GAME = game;
/** Todos los mapas (el índice lo genera scripts/world/build.ts). */
export const MAPS: Record<string, MapData> = Object.fromEntries((MAP_FILES as MapData[]).map((m) => [m.id, m]));
export const ENCOUNTERS: Record<string, EncounterTable> = Object.fromEntries((ENCOUNTER_FILES as EncounterTable[]).map((e) => [e.id, e]));
/** Mapa de la región para el menú: lugares (con su posición en pantalla) y caminos. */
export const REGION = region as { name: string; nodes: { x: number; y: number; name: string; map: string; town: boolean; fly: boolean }[]; roads: [number, number][]; lines?: [number, number][][]; seaLines?: [number, number][][] };
/** El lugar del mapa de la región al que pertenece un mapa (las casas y Centros, a su ciudad). */
export function areaOf(mapId: string): string {
  const m = MAPS[mapId];
  if (!m) return mapId;
  if (m.area) return m.area;
  if (!m.interior) return m.id;
  return Object.values(MAPS).find((o) => !o.interior && o.warps?.some((w) => w.to === mapId))?.id ?? mapId;
}
export const STARTERS = starters as { level: number; starters: StarterDef[]; soloPartner: { species: string; moves: string[] } };
export const ITEMS = items.items as Record<string, ItemDef>;
export interface ShopDef { name: string; tiers: [number, string[]][] }
/** Tiendas: el Centro y las tiendas especiales de algunas ciudades. Lo que venden se desbloquea con las medallas. */
export const SHOPS = items.shops as unknown as Record<string, ShopDef>;
/** Lo que vende una tienda con estas medallas, y con cuántas medallas habrá más. */
export function shopStock(shop: string, medals: number): { items: string[]; next: number | null } {
  const def = SHOPS[shop] ?? SHOPS.centro;
  const items = def.tiers.filter(([m]) => m <= medals).flatMap(([, list]) => list);
  const next = def.tiers.find(([m]) => m > medals)?.[0] ?? null;
  return { items, next };
}
/** ¿Se puede equipar? (objetos para equipar, bayas y algunos de evolución). */
export const holdable = (id: string) => ITEMS[id]?.kind === 'held' || !!ITEMS[id]?.hold;
/** Lo que pagan por un objeto en la tienda (0 = no se vende). */
export function sellPrice(id: string): number {
  const d = ITEMS[id];
  if (!d || d.infinite || d.pocket === 'key' || d.kind === 'tm') return 0;
  return d.sell ?? Math.floor(d.price / 2);
}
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
export const RULES = rules as unknown as { species: Record<string, [number, number, number, number, number]>; randomPool: string[]; legendary: string[] };
/** Especies que puede dar Don Prodigio: todas menos legendarios y singulares. */
export const canTradeFor = (species: string) => !!RULES.species[species] && !RULES.legendary.includes(species);
export const NAMES = names as {
  species: Record<string, string>; moves: Record<string, string>; abilities: Record<string, string>;
  items: Record<string, string>; natures: Record<string, string>; types: Record<string, string>;
};
const EXP = experience as Record<string, number[]>;
/** Compatibilidad con el contenido del prototipo. */
export const ES = { species: NAMES.species, moves: NAMES.moves, types: NAMES.types };

export const MEDALS = [
  'Medalla Sobre', 'Medalla Holo', 'Medalla Folio', 'Medalla Aduana', 'Medalla Tinta', 'Medalla Sello', 'Medalla Directo',
  'Medalla Relieve', 'Medalla Torneo', 'Medalla Arcilla', 'Medalla Tóner', 'Medalla Escarcha', 'Medalla Gradua', 'Medalla Ilustre',
];
/** Marca de la medalla n (de 1 a 14). */
export const medalFlag = (n: number) => `medal.${n}`;

/** Obstáculos del campo y la medalla que permite cruzarlos (como las MO, pero sin enseñar nada). */
export const FIELD: Record<string, { medal: number; name: string; verb: string }> = {
  bush: { medal: 3, name: 'Tijeras', verb: 'cortar el arbusto' },
  water: { medal: 4, name: 'Montura de surf', verb: 'nadar' },
  rock: { medal: 8, name: 'Mazo', verb: 'romper la roca' },
  climb: { medal: 10, name: 'Montura de escalada', verb: 'escalar la pared' },
};
export const fieldOpen = (tile: string, flags: Flags) => !!FIELD[tile] && !!flags[medalFlag(FIELD[tile].medal)];

/**
 * Puzles de gimnasio. Las casillas con parámetro se escriben «tipo:marca» en la leyenda del mapa:
 * - switch:M  interruptor: al pisarlo se pone la marca M (y se queda puesta).
 * - toggle:M  interruptor que cambia: cada vez que se pisa, la marca M se pone o se quita.
 * - gate:M / gateon:M  barrera que se abre con la marca M; gateoff:M  barrera abierta solo SIN la marca.
 */
export function gateOpen(tile: string, flags: Flags): boolean | null {
  const i = tile.indexOf(':');
  if (i < 0) return null;
  const kind = tile.slice(0, i), flag = tile.slice(i + 1);
  if (kind === 'gate' || kind === 'gateon') return !!flags[flag];
  if (kind === 'gateoff') return !flags[flag];
  return null;
}
export function switchOf(tile: string): { flag: string; toggle: boolean } | null {
  if (tile.startsWith('switch:')) return { flag: tile.slice(7), toggle: false };
  if (tile.startsWith('toggle:')) return { flag: tile.slice(7), toggle: true };
  return null;
}
/** Hielo: se resbala hasta chocar. Flechas (cintas, viento): empujan hacia su lado. */
export const ICE = 'ice';
export const ARROWS: Record<string, Dir> = { 'arrow-up': 'up', 'arrow-down': 'down', 'arrow-left': 'left', 'arrow-right': 'right' };
/**
 * Si desde (x, y), llegando con la dirección `dir`, el suelo obliga a seguir: hacia dónde (null si se anda libre).
 * En el hielo se sigue recto hasta chocar; en una flecha, hacia donde apunta (si se puede).
 */
export function forcedStep(map: MapData, x: number, y: number, dir: Dir, flags: Flags = {}): Dir | null {
  const t = tileAt(map, x, y);
  const want = t === ICE ? dir : ARROWS[t];
  if (!want) return null;
  const [dx, dy] = DIRS[want];
  return canEnter(map, x, y, x + dx, y + dy, flags) ? want : null;
}

export type Flags = Record<string, boolean>;
const list = (v?: string | string[]) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
export function condOk(c: Cond | undefined, flags: Flags): boolean {
  if (!c) return true;
  return list(c.flag).every((f) => flags[f]) && !list(c.not).some((f) => flags[f]);
}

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

/** Sólido (sin contar personas). Los obstáculos del campo dejan de serlo con su medalla. */
export function isSolid(map: MapData, x: number, y: number, flags: Flags = {}): boolean {
  if (y < 0 || y >= map.rows.length || x < 0 || x >= map.rows[0].length) return true; // fuera del mapa
  const t = tileAt(map, x, y);
  if (fieldOpen(t, flags)) return false;
  const gate = gateOpen(t, flags);
  if (gate !== null) return !gate;
  return map.solid.includes(t) || !!FIELD[t];
}

/** El evento que hay ahora en una casilla (el primero cuya condición se cumple). */
export function eventAt(map: MapData, x: number, y: number, flags: Flags = {}, now = Date.now()): MapEvent | undefined {
  return map.events?.find((e) => { const p = eventPos(e, now); return p.x === x && p.y === y && condOk(e.if, flags); });
}

/** Un paso del paseo cada segundo (el reloj es el mismo para el servidor y los jugadores). */
export const WALK_MS = 1000;
const WALK_DIRS: Record<string, Dir> = { U: 'up', D: 'down', L: 'left', R: 'right' };
/** Dónde está ahora una persona que pasea (y hacia dónde mira); las demás, en su sitio. */
export function eventPos(e: { x: number; y: number; walk?: string }, now = Date.now()): { x: number; y: number; dir?: Dir; step: number } {
  if (!e.walk) return { x: e.x, y: e.y, step: 0 };
  const step = Math.floor(now / WALK_MS);
  const k = step % e.walk.length;
  let x = e.x, y = e.y, dir: Dir | undefined;
  for (let i = 0; i < k; i++) {
    const d = WALK_DIRS[e.walk[i]];
    if (!d) continue;
    x += DIRS[d][0]; y += DIRS[d][1]; dir = d;
  }
  return { x, y, dir, step };
}

/** Sólido teniendo en cuenta personas, carteles y objetos aún sin recoger. */
export function isBlocked(map: MapData, x: number, y: number, flags: Flags = {}): boolean {
  if (isSolid(map, x, y, flags)) return true;
  const e = eventAt(map, x, y, flags);
  if (!e) return false;
  if (e.type === 'item') return !flags[e.id] && !e.hidden; // los escondidos no tapan el paso
  return true;
}

/** Saltos (bordillos): solo se cruzan hacia abajo, y desde uno solo se puede seguir bajando. */
export const LEDGE = 'ledge';

/** ¿Se puede pasar de (fx,fy) a la casilla vecina (x,y)? Tiene en cuenta los saltos. */
export function canEnter(map: MapData, fx: number, fy: number, x: number, y: number, flags: Flags = {}): boolean {
  if (isBlocked(map, x, y, flags)) return false;
  const down = x === fx && y === fy + 1;
  if (tileAt(map, x, y) === LEDGE && !down) return false;
  if (tileAt(map, fx, fy) === LEDGE && !down) return false;
  // Las paredes de escalada se suben y se bajan en vertical.
  if ((tileAt(map, x, y) === 'climb' || tileAt(map, fx, fy) === 'climb') && x !== fx) return false;
  // Los puentes tienen barandilla: del puente no se salta al agua, ni se sube al puente nadando.
  if (isBridgeEdge(tileAt(map, fx, fy), tileAt(map, x, y))) return false;
  return true;
}

/** Puente: se cruza andando por encima del agua. */
export const BRIDGE = 'bridge';
const isBridgeEdge = (a: string, b: string) => (a === BRIDGE && b === 'water') || (a === 'water' && b === BRIDGE);

/**
 * Con quién se habla mirando en una dirección: la casilla de delante o, si es un mostrador,
 * lo que haya detrás (como la enfermera o el dependiente). Devuelve null si no hay nadie.
 */
export function reachEvent(map: MapData, x: number, y: number, dir: Dir, flags: Flags = {}, now = Date.now()): MapEvent | null {
  const [dx, dy] = DIRS[dir];
  for (let i = 1; i <= 3; i++) {
    const tx = x + dx * i, ty = y + dy * i;
    const e = eventAt(map, tx, ty, flags, now);
    if (e) return e;
    if (tileAt(map, tx, ty) !== 'counter') return null;
  }
  return null;
}

/** ¿Se puede hablar desde (x, y) con lo que hay en (tx, ty)? Al lado o al otro lado de un mostrador. */
export function canReach(map: MapData, x: number, y: number, tx: number, ty: number, flags: Flags = {}, now = Date.now()): boolean {
  const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
  if (dx && dy) return false;
  const dir = (dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up') as Dir;
  const e = reachEvent(map, x, y, dir, flags, now);
  if (!e) return false;
  const p = eventPos(e, now);
  return p.x === tx && p.y === ty;
}

export const DIRS: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function warpAt(map: MapData, x: number, y: number) {
  return map.warps?.find((w) => w.x === x && w.y === y);
}

/**
 * ¿Se ha quedado alguien aislado en (x, y)? (sin poder llegar a ninguna salida del mapa andando). Pasa si una
 * actualización cambia el mapa y la casilla guardada queda, por ejemplo, en una isla o tras un obstáculo.
 */
export function stranded(map: MapData, x: number, y: number, flags: Flags = {}): boolean {
  if (!map.warps?.length) return false;
  const exits = new Set(map.warps.map((w) => `${w.x},${w.y}`));
  const seen = new Set([`${x},${y}`]);
  const q: [number, number][] = [[x, y]];
  for (let i = 0; i < q.length; i++) {
    const [cx, cy] = q[i];
    if (exits.has(`${cx},${cy}`)) return false;
    for (const [dx, dy] of Object.values(DIRS)) {
      const nx = cx + dx, ny = cy + dy, k = `${nx},${ny}`;
      if (seen.has(k) || !canEnter(map, cx, cy, nx, ny, flags)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return true;
}

/** Dónde se encuentra cada especie: los encuentros son siempre aleatorios (sin legendarios ni pseudolegendarios). */
export function whereFound(species: string): string[] {
  return RULES.randomPool.includes(species) ? ['en cualquier hierba alta o cueva de Naipa, al azar'] : [];
}

export const speciesName = (id: string) => NAMES.species[id] ?? id;
export const moveName = (id: string) => NAMES.moves[id] ?? id;
export const itemName = (id: string) => {
  const d = ITEMS[id];
  if (d?.kind === 'tm' && d.move) return `MT${String(d.num ?? 0).padStart(2, '0')} ${moveName(d.move)}`;
  return d?.name ?? NAMES.items[id] ?? id;
};
export const typeName = (t: string) => NAMES.types[t] ?? t;
export const natureName = (n: string) => NAMES.natures[n] ?? n;
export const abilityName = (a: string) => NAMES.abilities[a] ?? a;
