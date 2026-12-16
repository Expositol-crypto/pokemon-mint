import type { BattleView, PlayerInfo, RoomMode } from '../shared/protocol';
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
};
