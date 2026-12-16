// Mensajes entre cliente y servidor (sala en un Durable Object).
// Si cambias el formato, sube PROTOCOL_VERSION: el servidor pide recargar a clientes viejos.
export const PROTOCOL_VERSION = 2;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type RoomMode = 'solo' | 'coop';

export interface PlayerInfo {
  id: string;
  name: string;
  starter: string;
  color: number;
  online: boolean;
  x: number;
  y: number;
  dir: Dir;
}

export interface MonView {
  slot: number;           // 0 o 1 dentro de su lado
  owner: string | null;   // id del jugador que lo controla (null = salvaje)
  species: string;        // id (snivy)
  num: number;            // número de Pokédex para el sprite
  level: number;
  hp: number;
  maxhp: number;
  status: string;
  fainted: boolean;
  moves: { id: string; pp: number; maxpp: number; target: string; type: string; disabled: boolean }[];
}

export interface BattleView {
  id: string;
  turn: number;
  allies: MonView[];
  foes: MonView[];
  waitingFor: number[];   // huecos aliados que aún no han elegido
  ended: boolean;
  winner: 'players' | 'wild' | 'fled' | null;
}

export interface RoomSummary { code: string; mode: RoomMode; players: string[]; lastPlayed: number }

export type ClientMsg =
  // playerId es la clave secreta del jugador ("código de jugador"); el servidor nunca la reenvía.
  | { t: 'hello'; v: number; playerId: string; name: string; starter: string; mode: RoomMode }
  | { t: 'move'; x: number; y: number; dir: Dir }
  | { t: 'grass'; x: number; y: number }
  | { t: 'choice'; slot: number; move: number; target?: number }
  | { t: 'run' }
  | { t: 'ping' };

export type ServerMsg =
  | { t: 'welcome'; you: string; mode: RoomMode; players: PlayerInfo[]; battle: BattleView | null; paused: boolean; contentVersion: number }
  | { t: 'players'; players: PlayerInfo[]; paused: boolean }
  | { t: 'moved'; id: string; x: number; y: number; dir: Dir }
  | { t: 'battleStart'; battle: BattleView; at: { x: number; y: number }; by: string; log: string[] }
  | { t: 'battle'; battle: BattleView; log: string[] }
  | { t: 'error'; code: 'full' | 'version' | 'bad'; message: string }
  | { t: 'pong' };
