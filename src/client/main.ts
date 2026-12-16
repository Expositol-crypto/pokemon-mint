import Phaser from 'phaser';
import type { GameSettings, RoomSummary, ServerMsg } from '../shared/protocol';
import { SERVER } from './config';
import { Net } from './net';
import { BattleScene } from './scenes/BattleScene';
import { MenuScene } from './scenes/MenuScene';
import { WorldScene } from './scenes/WorldScene';
import { loadDex } from './dex';
import { session } from './session';
import { FONT_FAMILY, GH, GW } from './ui/kit';
import { HudScene } from './scenes/HudScene';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = 'mint.playerId';
const KEY_RE = /^[A-Za-z0-9-]{20,64}$/;

/** Código de jugador secreto: identifica tus partidas en la nube. */
function playerId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
  return id;
}
const myName = () => $<HTMLInputElement>('name').value.trim() || 'Entrenador';
const myStarter = () => (document.querySelector('input[name=starter]:checked') as HTMLInputElement).value;
/** Opciones para una partida nueva (si la partida ya existe, se conservan las suyas). */
function mySettings(): GameSettings {
  const nuzlocke = $<HTMLInputElement>('opt-nuzlocke').checked;
  return {
    nuzlocke,
    randomEncounters: true, // siempre: puede salir cualquier Pokémon salvaje
    difficulty: $<HTMLSelectElement>('opt-difficulty').value as GameSettings['difficulty'],
    soulLink: nuzlocke && $<HTMLInputElement>('opt-soullink').checked,
  };
}

async function api<T>(path: string, method: 'GET' | 'POST' = 'GET', extra: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`${SERVER}/api${path}`, {
    method,
    headers: { 'X-Player-Key': playerId(), 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ name: myName(), settings: mySettings(), ...extra }) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? 'Error de conexión');
  return data as T;
}

function showError(msg: string) {
  $('lobby').style.display = '';
  $('game').style.display = 'none';
  $('lobby-error').textContent = msg;
}

let game: Phaser.Game | null = null;

/** Entra en una partida (en solitario o la de una pareja). */
function enter(room: string) {
  localStorage.setItem('mint.name', myName());
  stopWaiting();
  const net = new Net(room, { playerId: playerId(), name: myName(), starter: myStarter() });
  Object.assign(session, { net, room, you: '' });

  net.on(keepSessionUpdated);
  void loadDex();
  const off = net.on((m) => {
    if (m.t === 'error') { net.close(); showError(m.message); off(); return; }
    if (m.t !== 'welcome') return;
    off();
    $('lobby').style.display = 'none';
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

// ---- Código de sala de 6 dígitos ----
let pollTimer = 0;
function stopWaiting() {
  clearInterval(pollTimer);
  $('waiting').hidden = true;
}

async function createCode(partnerHint?: string) {
  $('lobby-error').textContent = '';
  try {
    const { code } = await api<{ code: string }>('/lobby', 'POST');
    $('room-code').textContent = code;
    $('waiting-text').textContent = partnerHint
      ? `Esperando a ${partnerHint}... Al entrar seguiréis vuestra partida. El código caduca en 15 minutos.`
      : 'Esperando a que entre... El código caduca en 15 minutos.';
    $('waiting').hidden = false;
    clearInterval(pollTimer);
    pollTimer = window.setInterval(async () => {
      try {
        const s = await api<{ status: string; room?: string }>(`/lobby/${code}`);
        if (s.status === 'ready' && s.room) enter(s.room);
        else if (s.status === 'expired') { stopWaiting(); showError('El código ha caducado. Crea otro.'); }
      } catch { /* reintenta en el siguiente ciclo */ }
    }, 2000);
  } catch (e) {
    showError((e as Error).message);
  }
}

async function joinCode(code: string) {
  if (!/^[0-9]{6}$/.test(code)) return showError('El código de sala tiene 6 dígitos.');
  try {
    const { room } = await api<{ room: string }>(`/lobby/${code}/join`, 'POST');
    enter(room);
  } catch (e) {
    showError((e as Error).message);
  }
}

async function playSolo() {
  try {
    const { room } = await api<{ room: string }>('/solo', 'POST');
    enter(room);
  } catch (e) {
    showError((e as Error).message);
  }
}

// ---- Partidas en la nube ----
const fmt = (t: number) => new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });

async function loadSaves() {
  const list = $('save-list');
  try {
    const { rooms } = await api<{ rooms: RoomSummary[] }>('/me/rooms');
    list.innerHTML = '';
    if (!rooms?.length) { list.innerHTML = '<li class="muted">Aún no tienes partidas.</li>'; return; }
    for (const room of rooms) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      const who = room.mode === 'coop' ? `Con ${room.partner ?? 'tu compañero'}` : 'En solitario';
      label.textContent = `${who} · guardada ${fmt(room.savedAt)}`;
      const btn = document.createElement('button');
      if (room.mode === 'solo') {
        btn.textContent = 'Continuar';
        btn.onclick = () => enter(room.room);
      } else {
        btn.textContent = 'Nuevo código';
        btn.title = 'Crea un código y pásaselo a tu compañero para seguir vuestra partida';
        btn.onclick = () => createCode(room.partner ?? undefined);
      }
      li.append(label, btn);
      list.append(li);
    }
  } catch {
    list.innerHTML = '<li class="muted">No se ha podido conectar con el servidor.</li>';
  }
}

$<HTMLInputElement>('name').value = localStorage.getItem('mint.name') ?? '';
const fromUrl = new URLSearchParams(location.search).get('codigo');
if (fromUrl) $<HTMLInputElement>('code').value = fromUrl;

$('solo').onclick = () => playSolo();
$('create').onclick = () => createCode();
$('cancel-code').onclick = () => stopWaiting();
$('join').onclick = () => joinCode($<HTMLInputElement>('code').value.trim());

$<HTMLInputElement>('my-key').value = playerId();
$('copy-key').onclick = async () => {
  await navigator.clipboard.writeText(playerId()).catch(() => $<HTMLInputElement>('my-key').select());
  $('copy-key').textContent = '¡Copiado!';
};
$('use-key').onclick = () => {
  const k = $<HTMLInputElement>('other-key').value.trim();
  if (!KEY_RE.test(k)) return showError('Ese código de jugador no es válido.');
  localStorage.setItem(KEY, k);
  $<HTMLInputElement>('my-key').value = k;
  $<HTMLInputElement>('other-key').value = '';
  $('lobby-error').textContent = '';
  loadSaves();
};
/**
 * La versión 1 guardaba en este navegador el código de la última sala. Si existe, esa partida
 * se pasa al sistema actual en el servidor (nada se pierde) y después se olvida el código antiguo.
 */
async function importLegacy() {
  const raw = localStorage.getItem('mint.lastRoom');
  if (!raw) return;
  try {
    const { code } = JSON.parse(raw) as { code?: string };
    const res = await api<{ imported: boolean; partner?: string | null }>('/legacy/import', 'POST', { code });
    if (res.imported) {
      $('lobby-error').textContent = res.partner
        ? `Tu partida con ${res.partner} de la versión anterior se ha conservado.`
        : 'Tu partida de la versión anterior se ha conservado.';
    }
    localStorage.removeItem('mint.lastRoom');
  } catch { /* se reintenta la próxima vez */ }
}

importLegacy().finally(loadSaves);
