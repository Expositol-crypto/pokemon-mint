// Mensajes entre cliente y servidor (sala en un Durable Object).
// Si cambias el formato, sube PROTOCOL_VERSION: el servidor pide recargar a clientes viejos.
export const PROTOCOL_VERSION = 8;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type RoomMode = 'solo' | 'coop';
export type Difficulty = 'normal' | 'dificil' | 'experta';

/** Opciones de la partida: se eligen al crearla y valen para los dos jugadores. */
export interface GameSettings {
  nuzlocke: boolean;
  /** Encuentros aleatorios (sin legendarios, singulares ni pseudolegendarios). */
  randomEncounters: boolean;
  difficulty: Difficulty;
  /** Nuzlocke cooperativo: los Pokémon capturados en la misma zona quedan unidos; si cae uno, cae el otro. */
  soulLink: boolean;
}
export const DEFAULT_SETTINGS: GameSettings = { nuzlocke: false, randomEncounters: false, difficulty: 'normal', soulLink: false };

/** Sala del cooperativo (antes de entrar a jugar), tal como la ve cada jugador. Solo nombres, nunca claves. */
export interface LobbyView {
  status: 'open' | 'expired';
  code?: string;
  you?: 'host' | 'guest';
  host?: { name: string; ready: boolean };
  guest?: { name: string; ready: boolean } | null;
  /** La pareja ya tenía partida: se sigue con sus opciones (no se elige el modo). */
  saved?: boolean;
  /** waiting: esperando a que estén los dos listos · choose: el anfitrión elige · start: ¡a jugar! (con `room`). */
  phase?: 'waiting' | 'choose' | 'start';
  room?: string;
  settings?: GameSettings;
}

export interface PlayerInfo {
  id: string;
  name: string;
  starter: string;
  color: number;
  online: boolean;
  map: string;
  x: number;
  y: number;
  dir: Dir;
}

export interface Stats { hp: number; atk: number; def: number; spa: number; spd: number; spe: number }

/** Un Pokémon del jugador (equipo, Caja o cementerio del Nuzlocke), tal como lo ve su dueño. */
export interface PokemonView {
  uid: string;
  /** MT de la Mochila que puede aprender ahora (ids de objeto). */
  tmOk?: string[];
  species: string;
  /** Mote (si tiene). */
  nickname?: string;
  num: number;
  level: number;
  exp: number;
  expLevel: number;       // experiencia al empezar este nivel
  expNext: number;        // experiencia para el siguiente (0 en el nivel 100)
  capped: boolean;        // tope de nivel alcanzado (no gana más experiencia)
  hp: number;
  maxhp: number;
  stats: Stats;
  ivs: Stats;
  evs: Stats;
  nature: string;
  ability: string;
  gender: 'M' | 'F' | 'N';
  shiny: boolean;
  status: string;
  moves: { id: string; pp: number; maxpp: number }[];
  dead: boolean;
  zone: string | null;    // dónde se capturó
  linked: string | null;  // uid del Pokémon unido (Soul Link)
  /** Movimientos que puede recordar (por nivel, hasta su nivel actual). */
  learnable: string[];
}

export interface PlayerState {
  team: PokemonView[];
  box: PokemonView[];
  graveyard: PokemonView[];
  bag: Record<string, number>;
  money: number;
  seen: string[];
  caught: string[];
  vial: { uses: number; max: number };
  expShare: boolean;
  visited: string[];
}

export interface WorldView {
  medals: number;
  levelCap: number;
  settings: GameSettings;
  flags: Record<string, boolean>;
}

export interface MonView {
  slot: number;           // posición en el equipo de su lado del combate
  active: number;         // hueco activo (0, 1) o -1 si está en el banquillo
  owner: string | null;   // id del jugador que lo controla (null = salvaje o entrenador rival)
  uid: string | null;
  species: string;        // id (snivy)
  nickname?: string;
  num: number;            // número de Pokédex para el sprite
  level: number;
  hp: number;
  maxhp: number;
  status: string;
  fainted: boolean;
  shiny: boolean;
  gender: string;
  types: string[];
  moves: { id: string; pp: number; maxpp: number; target: string; type: string; disabled: boolean; power?: number; category?: string }[];
}

export interface BattleView {
  id: string;
  kind: 'wild' | 'trainer';
  trainer: string | null;
  doubles: boolean;
  turn: number;
  allies: MonView[];
  foes: MonView[];
  /** Huecos activos aliados que aún no han elegido. */
  waitingFor: number[];
  /** Huecos que tienen que sacar a otro Pokémon (el suyo se ha debilitado). */
  mustSwitch: number[];
  ended: boolean;
  winner: 'players' | 'wild' | 'fled' | 'caught' | null;
  /** Jugadores que no pueden capturar aquí (Nuzlocke: ya tuvieron su encuentro en esta zona). */
  noCatch: string[];
}

/** Una partida en la lista del jugador. room es el id de la partida (una por pareja o una en solitario). */
export interface RoomSummary { room: string; mode: RoomMode; players: string[]; partner: string | null; lastPlayed: number; savedAt: number }

export type BattleAction =
  | { kind: 'move'; move: number; target?: number }
  | { kind: 'switch'; uid: string }
  | { kind: 'item'; item: string; uid: string }
  | { kind: 'ball'; item: string; target?: number };

export type ClientMsg =
  // playerId es la clave secreta del jugador ("código de jugador"); el servidor nunca la reenvía.
  | { t: 'hello'; v: number; playerId: string; name: string; starter: string }
  | { t: 'move'; x: number; y: number; dir: Dir }
  | { t: 'grass'; x: number; y: number }
  | { t: 'interact'; x: number; y: number }
  | { t: 'action'; slot: number; action: BattleAction }
  | { t: 'run' }
  | { t: 'useItem'; item: string; uid: string; move?: number; count?: number }
  | { t: 'nickname'; uid: string; name: string }
  | { t: 'learn'; uid: string; move: string; replace: number }
  | { t: 'order'; from: number; to: number }
  | { t: 'box'; uid: string }
  | { t: 'buy'; item: string; qty: number }
  | { t: 'vial' }
  | { t: 'travel'; map: string }
  /** Don Prodigio en (x, y): entrega `uid` y pide `species`. */
  | { t: 'trade'; x: number; y: number; uid: string; species: string }
  /** Recibir el primer Pokémon de la Profesora. Las reglas solo cuentan si la partida aún no las tiene. */
  | { t: 'starter'; x: number; y: number; choice: string; nuzlocke: boolean; soulLink: boolean }
  | { t: 'setting'; expShare: boolean }
  | { t: 'save' }
  | { t: 'ping' };

export type ServerMsg =
  | { t: 'welcome'; you: string; mode: RoomMode; players: PlayerInfo[]; battle: BattleView | null; paused: boolean; contentVersion: number; savedAt: number; me: PlayerState; world: WorldView }
  | { t: 'saved'; at: number; reason: 'auto' | 'battle' | 'manual' }
  | { t: 'players'; players: PlayerInfo[]; paused: boolean }
  | { t: 'moved'; id: string; map: string; x: number; y: number; dir: Dir }
  | { t: 'me'; me: PlayerState }
  | { t: 'world'; world: WorldView }
  /** Texto para mostrar en un cuadro de diálogo. open abre una pantalla después (tienda, Caja). */
  | { t: 'dialog'; lines: string[]; open?: 'shop' | 'pc' | 'trade' | 'starter' }
  | { t: 'battleStart'; battle: BattleView; at: { map: string; x: number; y: number }; by: string; log: string[] }
  | { t: 'battle'; battle: BattleView; log: string[] }
  | { t: 'error'; code: 'full' | 'version' | 'bad' | 'notmember'; message: string }
  | { t: 'pong' };
