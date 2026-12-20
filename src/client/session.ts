import type { BattleView, PlayerInfo, PlayerState, RoomMode, WorldView } from '../shared/protocol';
import { DEFAULT_SETTINGS } from '../shared/protocol';
import type { Net } from './net';

/** Estado compartido entre escenas. */
export const session = {
  net: null as unknown as Net,
  room: '',
  you: '',
  mode: 'solo' as RoomMode,
  players: [] as PlayerInfo[],
  paused: false,
  battle: null as BattleView | null,
  savedAt: 0,
  me: null as unknown as PlayerState,
  world: { medals: 0, levelCap: 15, settings: DEFAULT_SETTINGS, flags: {}, lootSeed: null } as WorldView,
};

export const mePlayer = () => session.players.find((p) => p.id === session.you);
