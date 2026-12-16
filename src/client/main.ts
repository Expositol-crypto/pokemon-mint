import Phaser from 'phaser';
import type { RoomMode } from '../shared/protocol';
import { Net } from './net';
import { BattleScene } from './scenes/BattleScene';
import { WorldScene } from './scenes/WorldScene';
import { session } from './session';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LAST = 'mint.lastRoom';

function playerId(): string {
  let id = localStorage.getItem('mint.playerId');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('mint.playerId', id); }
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
  Object.assign(session, { net, code, mode, you: playerId() });

  const off = net.on((m) => {
    if (m.t === 'error') { net.close(); showError(m.message); off(); if (m.code === 'full') localStorage.removeItem(LAST); return; }
    if (m.t !== 'welcome') return;
    off();
    Object.assign(session, { you: m.you, mode: m.mode, players: m.players, paused: m.paused, battle: m.battle });
    localStorage.setItem(LAST, JSON.stringify({ code, mode: m.mode }));
    history.replaceState(null, '', m.mode === 'coop' ? `?sala=${code}` : location.pathname);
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

// Continuar la última partida de este navegador.
const last = localStorage.getItem(LAST);
if (last) {
  const { code, mode } = JSON.parse(last);
  const btn = document.createElement('button');
  btn.textContent = `Continuar partida (${mode === 'coop' ? 'coop ' + code : 'un jugador'})`;
  btn.onclick = () => start(code, mode);
  $('lobby').querySelector('.buttons')!.before(btn);
}
