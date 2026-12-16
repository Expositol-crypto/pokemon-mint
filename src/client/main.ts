import Phaser from 'phaser';
import type { RoomMode, RoomSummary } from '../shared/protocol';
import { SERVER } from './config';
import { Net } from './net';
import { BattleScene } from './scenes/BattleScene';
import { WorldScene } from './scenes/WorldScene';
import { session } from './session';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LAST = 'mint.lastRoom';
const KEY = 'mint.playerId';
const KEY_RE = /^[A-Za-z0-9-]{20,64}$/;

/** Código de jugador secreto: identifica tus partidas en la nube. */
function playerId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
  return id;
}

function randomCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => abc[n % abc.length]).join('');
}

function showError(msg: string) {
  $('lobby').style.display = '';
  $('game').style.display = 'none';
  $('lobby-error').textContent = msg;
}

let game: Phaser.Game | null = null;

function start(code: string, mode: RoomMode) {
  const name = $<HTMLInputElement>('name').value.trim() || 'Entrenador';
  const starter = (document.querySelector('input[name=starter]:checked') as HTMLInputElement).value;
  localStorage.setItem('mint.name', name);
  const net = new Net(code, { playerId: playerId(), name, starter, mode });
  Object.assign(session, { net, code, mode, you: '' });

  const off = net.on((m) => {
    if (m.t === 'error') { net.close(); showError(m.message); off(); if (m.code === 'full') localStorage.removeItem(LAST); return; }
    if (m.t !== 'welcome') return;
    off();
    Object.assign(session, { you: m.you, mode: m.mode, players: m.players, paused: m.paused, battle: m.battle });
    localStorage.setItem(LAST, JSON.stringify({ code, mode: m.mode }));
    if (!SERVER) history.replaceState(null, '', m.mode === 'coop' ? `?sala=${code}` : location.pathname);
    $('lobby').style.display = 'none';
    $('game').style.display = 'block';
    game ??= new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      width: 480,
      height: 320,
      pixelArt: true,
      backgroundColor: '#10241e',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [WorldScene, BattleScene],
    });
  });
  net.connect();
}

$<HTMLInputElement>('name').value = localStorage.getItem('mint.name') ?? '';
const fromUrl = new URLSearchParams(location.search).get('sala');
if (fromUrl) $<HTMLInputElement>('code').value = fromUrl.toUpperCase();

$('solo').onclick = () => start(randomCode(), 'solo');
$('create').onclick = () => start(randomCode(), 'coop');
$('join').onclick = () => {
  const code = $<HTMLInputElement>('code').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return showError('Escribe el código que te ha pasado tu compañero.');
  start(code, 'coop');
};

// ---- Partidas en la nube ----
async function loadSaves() {
  const list = $('save-list');
  try {
    const r = await fetch(`${SERVER}/api/me/rooms`, { headers: { 'X-Player-Key': playerId() } });
    const { rooms } = (await r.json()) as { rooms: RoomSummary[] };
    list.innerHTML = '';
    if (!rooms?.length) { list.innerHTML = '<li class="muted">Aún no tienes partidas.</li>'; return; }
    for (const room of rooms) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      const when = new Date(room.lastPlayed).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
      label.textContent = `${room.mode === 'coop' ? 'Coop ' + room.code : 'Un jugador'} · ${room.players.join(' y ')} · ${when}`;
      const btn = document.createElement('button');
      btn.textContent = 'Continuar';
      btn.onclick = () => start(room.code, room.mode);
      li.append(label, btn);
      list.append(li);
    }
  } catch {
    list.innerHTML = '<li class="muted">No se ha podido conectar con el servidor.</li>';
  }
}

$<HTMLInputElement>('my-key').value = playerId();
$('copy-key').onclick = async () => {
  await navigator.clipboard.writeText(playerId()).catch(() => $<HTMLInputElement>('my-key').select());
  $('copy-key').textContent = '¡Copiado!';
};
$('use-key').onclick = () => {
  const k = $<HTMLInputElement>('other-key').value.trim();
  if (!KEY_RE.test(k)) return showError('Ese código de jugador no es válido.');
  localStorage.setItem(KEY, k);
  localStorage.removeItem(LAST);
  $<HTMLInputElement>('my-key').value = k;
  $<HTMLInputElement>('other-key').value = '';
  $('lobby-error').textContent = '';
  loadSaves();
};
loadSaves();
