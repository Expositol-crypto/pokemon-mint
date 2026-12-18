import Phaser from 'phaser';
import type { ServerMsg } from '../shared/protocol';
import { SERVER } from './config';
import { Net } from './net';
import { BattleScene } from './scenes/BattleScene';
import { MenuScene } from './scenes/MenuScene';
import { WorldScene } from './scenes/WorldScene';
import { loadDex } from './dex';
import { session } from './session';
import { FONT_FAMILY, GH, GW } from './ui/kit';
import { HudScene } from './scenes/HudScene';
import { initTitle, myName } from './title';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = 'mint.playerId';
const KEY_RE = /^[A-Za-z0-9-]{20,64}$/;

/** Código de jugador secreto: identifica tus partidas en la nube. */
function playerId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
  return id;
}
/** El inicial ya no se elige aquí: lo da la Profesora en el juego. */
const myStarter = () => '';

async function api<T>(path: string, method: 'GET' | 'POST' = 'GET', extra: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`${SERVER}/api${path}`, {
    method,
    headers: { 'X-Player-Key': playerId(), 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ name: myName(), ...extra }) : undefined,
  });
  const data = await r.json().catch(() => ({ error: 'No se ha podido conectar con el servidor.' }));
  if (!r.ok) throw new Error(data.error ?? 'Error de conexión');
  return data as T;
}

function showError(msg: string) {
  $('game').style.display = 'none';
  title.showAgain(msg);
}

let game: Phaser.Game | null = null;

/** Entra en una partida (en solitario o la de una pareja). */
function enter(room: string) {
  const net = new Net(room, { playerId: playerId(), name: myName(), starter: myStarter() });
  Object.assign(session, { net, room, you: '' });

  net.on(keepSessionUpdated);
  void loadDex();
  const off = net.on((m) => {
    if (m.t === 'error') { net.close(); showError(m.message); off(); return; }
    if (m.t !== 'welcome') return;
    off();
    title.hide();
    $('game').style.display = 'block';
    // La letra de los juegos tiene que estar cargada antes de escribir nada en el canvas.
    void document.fonts.load(`24px ${FONT_FAMILY}`).catch(() => undefined).finally(startGame);
  });
  net.connect();
}

function startGame() {
    game ??= new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      width: GW,
      height: GH,
      pixelArt: true,
      roundPixels: true,
      backgroundColor: '#000000',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      input: { gamepad: true },
      loader: { crossOrigin: 'anonymous' },
      scene: [WorldScene, HudScene, BattleScene, MenuScene],
    });
    // Para las pruebas automáticas en el navegador (?debug): estado de la partida a la vista.
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { mint: { session, game } });
}

/** Mantiene al día el estado compartido entre escenas (equipo, Mochila, posiciones...). */
function keepSessionUpdated(m: ServerMsg) {
  switch (m.t) {
    case 'welcome':
      Object.assign(session, { you: m.you, mode: m.mode, players: m.players, paused: m.paused, battle: m.battle, savedAt: m.savedAt, me: m.me, world: m.world });
      break;
    case 'me': session.me = m.me; break;
    case 'world': session.world = m.world; break;
    case 'saved': session.savedAt = m.at; break;
    case 'players': session.players = m.players; session.paused = m.paused; break;
    case 'moved': {
      const p = session.players.find((x) => x.id === m.id);
      if (p) Object.assign(p, { map: m.map, x: m.x, y: m.y, dir: m.dir });
      break;
    }
    case 'battleStart':
      for (const p of session.players) if (p.id !== m.by) Object.assign(p, { map: m.at.map, x: m.at.x, y: m.at.y });
      session.battle = m.battle;
      break;
  }
}

/**
 * La versión 1 guardaba en este navegador el código de la última sala. Si existe, esa partida
 * se pasa al sistema actual en el servidor (nada se pierde) y después se olvida el código antiguo.
 */
async function importLegacy(): Promise<string | null> {
  const raw = localStorage.getItem('mint.lastRoom');
  if (!raw) return null;
  try {
    const { code } = JSON.parse(raw) as { code?: string };
    const res = await api<{ imported: boolean; partner?: string | null }>('/legacy/import', 'POST', { code });
    localStorage.removeItem('mint.lastRoom');
    if (res.imported) {
      return res.partner
        ? `Tu partida con ${res.partner} de la versión anterior se ha conservado.`
        : 'Tu partida de la versión anterior se ha conservado.';
    }
  } catch { /* se reintenta la próxima vez */ }
  return null;
}

// Versión de prueba (sin combates): una etiqueta fija para no confundirla con el juego de verdad.
void fetch(`${SERVER}/api/health`).then((r) => r.json()).then((h: { prueba?: string }) => {
  if (h.prueba !== 'sin-combates') return;
  const tag = document.createElement('div');
  tag.className = 'prueba-tag';
  tag.textContent = 'Prueba · sin combates';
  document.body.append(tag);
}).catch(() => undefined);

const title = initTitle({
  api,
  enter,
  playerId,
  setPlayerId: (k) => {
    if (!KEY_RE.test(k)) return false;
    localStorage.setItem(KEY, k);
    return true;
  },
  importLegacy,
});
