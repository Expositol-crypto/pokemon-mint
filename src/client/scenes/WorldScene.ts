import Phaser from 'phaser';
import { GAME, MAPS, isBlocked, tileAt, warpAt, type MapData, type MapEvent } from '../../shared/content';
import type { Dir, PlayerInfo, ServerMsg } from '../../shared/protocol';
import { options, saveOptions } from '../options';
import { mePlayer, session } from '../session';
import { DIR_ROW, T, characterKey, drawMap, loadWorldAssets, makeCharacterAnims } from '../textures';
import { Controls } from '../ui/controls';
import { C, Dialog, H, W, label } from '../ui/kit';

const DELTA: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

interface Avatar { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; x: number; y: number }

export class WorldScene extends Phaser.Scene {
  private map!: MapData;
  private avatars = new Map<string, Avatar>();
  private eventObjs = new Map<string, Phaser.GameObjects.GameObject>();
  private moving = false;
  private controls!: Controls;
  private hud!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;
  private night!: Phaser.GameObjects.Rectangle;
  private dialog!: Dialog;
  private off?: () => void;
  private busyUntil = 0;

  constructor() { super('world'); }

  preload() { loadWorldAssets(this); }

  create() {
    this.avatars.clear();
    this.eventObjs.clear();
    this.moving = false;
    const me = mePlayer();
    this.map = MAPS[me?.map ?? GAME.startMap] ?? MAPS[GAME.startMap];
    drawMap(this, this.map);
    this.drawEvents();
    this.controls = new Controls(this);
    this.dialog = new Dialog(this);
    this.tweens.timeScale = options.gameSpeed;
    this.time.timeScale = options.gameSpeed;

    const cam = this.cameras.main;
    const mw = this.map.rows[0].length * T, mh = this.map.rows.length * T;
    cam.setBounds(Math.min(0, (mw - W) / 2), Math.min(0, (mh - H) / 2), Math.max(mw, W), Math.max(mh, H));

    this.night = this.add.rectangle(0, 0, W, H, 0x000000, 0).setOrigin(0).setScrollFactor(0).setDepth(99990);
    this.hud = label(this, 4, 2, '', 10, '#fff', { backgroundColor: '#0008', padding: { x: 3, y: 2 } }).setScrollFactor(0).setDepth(100000);
    this.banner = label(this, W / 2, 160, '', 12, '#fff', { backgroundColor: '#000c', padding: { x: 8, y: 6 }, align: 'center' })
      .setOrigin(0.5).setDepth(100001).setVisible(false).setScrollFactor(0);
    label(this, W - 4, H - 2, 'Enter: menú · Z: hablar · Q: velocidad', 8, '#ffffffaa').setOrigin(1, 1).setScrollFactor(0).setDepth(100000);

    this.syncPlayers(session.players);
    this.updateDayNight();
    this.time.addEvent({ delay: 60000, loop: true, callback: () => this.updateDayNight() });
    this.showPlaceName();

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => { this.off?.(); this.dialog.close(); });
    this.events.on('resume', () => this.onResume());
    if (session.battle && !session.battle.ended) this.openBattle([]);
  }

  private onResume() {
    this.tweens.timeScale = options.gameSpeed;
    this.time.timeScale = options.gameSpeed;
    if (mePlayer()?.map !== this.map.id) { this.scene.restart(); return; }
    this.syncPlayers(session.players);
    this.refreshEvents();
    this.updateDayNight();
  }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'saved': this.updateHud(); this.toast('Partida guardada', C.accent); break;
      case 'players': this.syncPlayers(m.players); break;
      case 'world': this.refreshEvents(); break;
      case 'moved': {
        if (m.id === session.you) {
          if (m.map !== this.map.id) { this.scene.restart(); return; }
          const a = this.avatars.get(m.id);
          if (a) { a.x = m.x; a.y = m.y; a.sprite.setPosition(m.x * T + T / 2, (m.y + 1) * T); this.moving = false; }
          return;
        }
        const a = this.avatars.get(m.id);
        const p = session.players.find((x) => x.id === m.id);
        if (a && p && m.map === this.map.id && a.sprite.visible) this.walk(a, m.x, m.y, m.dir, 150);
        else this.syncPlayers(session.players);
        break;
      }
      case 'dialog':
        this.dialog.show(m.lines, () => {
          if (m.open) this.openMenu(m.open);
        });
        if (!m.lines.length && m.open) this.openMenu(m.open);
        break;
      case 'battleStart': {
        if (mePlayer()?.map !== this.map.id) { this.scene.restart(); return; }
        this.syncPlayers(session.players);
        const me = this.avatars.get(session.you);
        if (m.battle.kind === 'trainer' && me) {
          const mark = label(this, me.sprite.x, me.sprite.y - 34, '!', 16, '#ff4040', { fontStyle: 'bold' }).setOrigin(0.5).setDepth(100003);
          this.time.delayedCall(600, () => { mark.destroy(); this.openBattle(m.log); });
        } else this.openBattle(m.log);
        break;
      }
    }
  }

  private openBattle(log: string[]) {
    this.dialog.close();
    this.scene.pause();
    this.scene.launch('battle', { log });
  }

  private openMenu(screen?: 'shop' | 'pc') {
    this.scene.pause();
    this.scene.launch('menu', { screen });
  }

  // ---- personas, carteles y objetos del mapa ----
  private drawEvents() {
    for (const e of this.map.events ?? []) {
      const key = `${e.x},${e.y}`;
      if (e.type === 'npc' || e.type === 'trainer') {
        const tex = `bw.${e.sprite}`;
        makeCharacterAnims(this, tex);
        const s = this.add.sprite(e.x * T + T / 2, (e.y + 1) * T, tex, DIR_ROW[e.dir] * 4).setOrigin(0.5, 1).setDepth((e.y + 1) * T + 0.1);
        if (e.type === 'trainer') s.setTint(e.leader ? 0xb8f0c0 : 0xffd8b0);
        this.eventObjs.set(key, s);
      } else if (e.type === 'sign') {
        const g = this.add.graphics().setDepth((e.y + 1) * T);
        g.fillStyle(0x6b4a2b, 1); g.fillRect(e.x * T + 7, e.y * T + 8, 2, 8);
        g.fillStyle(0xc8a060, 1); g.fillRect(e.x * T + 2, e.y * T + 2, 12, 8);
        g.lineStyle(1, 0x6b4a2b, 1); g.strokeRect(e.x * T + 2, e.y * T + 2, 12, 8);
        this.eventObjs.set(key, g);
      } else if (e.type === 'item') {
        const g = this.add.graphics().setDepth((e.y + 1) * T);
        const cx = e.x * T + 8, cy = e.y * T + 9;
        g.fillStyle(0xffffff, 1); g.fillCircle(cx, cy, 5);
        g.fillStyle(0xe03030, 1); g.slice(cx, cy, 5, Math.PI, 0, false); g.fillPath();
        g.lineStyle(1, 0x202020, 1); g.strokeCircle(cx, cy, 5); g.lineBetween(cx - 5, cy, cx + 5, cy);
        this.eventObjs.set(key, g);
      }
    }
    this.refreshEvents();
  }

  private refreshEvents() {
    const flags = session.world.flags;
    for (const e of this.map.events ?? []) {
      if (e.type !== 'item') continue;
      (this.eventObjs.get(`${e.x},${e.y}`) as Phaser.GameObjects.Graphics | undefined)?.setVisible(!flags[e.id]);
    }
  }

  private eventAhead(): MapEvent | undefined {
    const me = this.avatars.get(session.you);
    const p = mePlayer();
    if (!me || !p) return;
    const [dx, dy] = DELTA[p.dir];
    return this.map.events?.find((e) => e.x === me.x + dx && e.y === me.y + dy);
  }

  // ---- jugadores ----
  private syncPlayers(players: PlayerInfo[]) {
    for (const p of players) {
      let a = this.avatars.get(p.id);
      if (!a) {
        const key = characterKey(p.color);
        makeCharacterAnims(this, key);
        const sprite = this.add.sprite(0, 0, key, DIR_ROW[p.dir] * 4).setOrigin(0.5, 1);
        const lbl = label(this, 0, 0, p.name, 8, '#fff', { backgroundColor: '#0006' }).setOrigin(0.5, 1).setDepth(99999);
        a = { sprite, label: lbl, x: p.x, y: p.y };
        this.avatars.set(p.id, a);
        if (p.id === session.you) this.cameras.main.startFollow(sprite, true, 1, 1, 0, 8);
      }
      const here = p.map === this.map.id;
      a.sprite.setVisible(here);
      a.label.setVisible(here);
      a.x = p.x; a.y = p.y;
      if (!this.tweens.isTweening(a.sprite)) {
        a.sprite.anims.stop();
        a.sprite.setPosition(p.x * T + T / 2, (p.y + 1) * T).setFrame(DIR_ROW[p.dir] * 4);
      }
      a.sprite.setAlpha(p.online ? 1 : 0.35);
      this.sortDepth(a, p.id === session.you);
      a.label.setText(p.online ? p.name : `${p.name} (desconectado)`);
    }
    this.updateHud();
  }

  private updateHud() {
    const partner = session.players.find((p) => p.id !== session.you);
    const mode = session.mode === 'coop' ? `Con ${partner?.name ?? 'tu compañero'}${partner?.online ? '' : ' (esperando)'}` : 'Un jugador';
    const saved = session.savedAt ? ` · guardado ${new Date(session.savedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : '';
    const speed = options.gameSpeed > 1 ? ` · ×${options.gameSpeed}` : '';
    const nz = session.world.settings.nuzlocke ? ' · Nuzlocke' : '';
    this.hud.setText(`${mode}${nz}${saved}${speed}`);
    const waiting = session.mode === 'coop' && session.paused;
    this.banner.setVisible(waiting).setText(partner?.name
      ? `Partida en pausa\nEsperando a ${partner.name}.\nPuedes moverte; los combates esperan.`
      : 'Esperando a tu compañero...');
  }

  private toast(text: string, color: string = C.text) {
    const t = label(this, W - 4, 18, text, 10, color, { backgroundColor: '#000a', padding: { x: 4, y: 2 } }).setOrigin(1, 0).setDepth(100002).setScrollFactor(0);
    this.tweens.add({ targets: t, alpha: 0, delay: 1500, duration: 600, onComplete: () => t.destroy() });
  }

  private showPlaceName() {
    const t = label(this, 8, 24, this.map.name, 12, '#fff', { backgroundColor: '#183a30', padding: { x: 8, y: 4 } }).setScrollFactor(0).setDepth(100002);
    this.tweens.add({ targets: t, alpha: 0, delay: 1800, duration: 500, onComplete: () => t.destroy() });
  }

  /** Día y noche según la hora real del dispositivo. */
  private updateDayNight() {
    const h = new Date().getHours();
    if (!options.dayNight || (h >= 7 && h < 19)) this.night.setFillStyle(0x000000, 0);
    else if (h >= 19 && h < 21) this.night.setFillStyle(0xff8030, 0.12);
    else if (h >= 5 && h < 7) this.night.setFillStyle(0x6080ff, 0.12);
    else this.night.setFillStyle(0x101850, 0.38);
  }

  private walk(a: Avatar, x: number, y: number, dir: Dir, ms: number, done?: () => void) {
    a.x = x; a.y = y;
    a.sprite.anims.play({ key: `${a.sprite.texture.key}.${dir}`, frameRate: 1000 / ms * 2 }, true);
    // Al bajar, se pinta delante de lo que hay en la casilla de destino desde el primer momento.
    this.sortDepth(a, a === this.avatars.get(session.you), Math.max(y, Math.round(a.sprite.y / T) - 1));
    this.tweens.add({
      targets: a.sprite, x: x * T + T / 2, y: (y + 1) * T, duration: ms,
      onComplete: () => {
        this.sortDepth(a, a === this.avatars.get(session.you));
        // Si no sigue andando enseguida, se queda quieto mirando hacia donde iba.
        this.time.delayedCall(40, () => { if (!this.tweens.isTweening(a.sprite)) a.sprite.anims.stop(); if (!a.sprite.anims.isPlaying) a.sprite.setFrame(DIR_ROW[dir] * 4); });
        done?.();
      },
    });
  }

  /** Profundidad según la fila: lo que está más abajo en pantalla se pinta delante (árboles, casas...). */
  private sortDepth(a: Avatar, mine: boolean, row = a.y) {
    a.sprite.setDepth((row + 1) * T + (mine ? 0.5 : 0.25));
  }

  update(time: number) {
    this.controls.poll();
    for (const a of this.avatars.values()) a.label.setPosition(a.sprite.x, a.sprite.y - 30);
    if (this.dialog.open) { this.dialog.update(this.controls); return; }
    if (this.controls.pressed('fast')) {
      options.gameSpeed = (options.gameSpeed % 3 + 1) as 1 | 2 | 3;
      saveOptions();
      this.tweens.timeScale = options.gameSpeed;
      this.time.timeScale = options.gameSpeed;
      this.toast(`Velocidad ×${options.gameSpeed}`);
      this.updateHud();
    }
    const me = this.avatars.get(session.you);
    if (!me || this.moving || time < this.busyUntil) return;
    if (this.controls.pressed('menu')) { this.openMenu(); return; }
    if (this.controls.pressed('ok')) {
      const e = this.eventAhead();
      if (e) { session.net.send({ t: 'interact', x: e.x, y: e.y }); this.busyUntil = time + 250; return; }
    }
    const c = this.controls;
    const dir: Dir | null = c.isDown('up') ? 'up' : c.isDown('down') ? 'down' : c.isDown('left') ? 'left' : c.isDown('right') ? 'right' : null;
    if (!dir) return;
    const [dx, dy] = DELTA[dir];
    const nx = me.x + dx, ny = me.y + dy;
    const p = mePlayer()!;
    const turned = p.dir !== dir;
    p.dir = dir;
    if (isBlocked(this.map, nx, ny, session.world.flags)) {
      if (!me.sprite.anims.isPlaying) me.sprite.setFrame(DIR_ROW[dir] * 4);
      // Chocar con una puerta es entrar (Centro, tienda, Caja).
      if (tileAt(this.map, nx, ny) === 'door' && !turned) { session.net.send({ t: 'interact', x: nx, y: ny }); this.busyUntil = time + 400; }
      else if (turned) session.net.send({ t: 'move', x: me.x, y: me.y, dir });
      return;
    }
    this.moving = true;
    p.x = nx; p.y = ny;
    session.net.send({ t: 'move', x: nx, y: ny, dir });
    const run = this.input.keyboard!.checkDown(this.input.keyboard!.addKey('SHIFT'));
    this.walk(me, nx, ny, dir, run ? 90 : 170, () => {
      this.moving = false;
      if (warpAt(this.map, nx, ny)) { this.moving = true; this.time.delayedCall(800, () => { this.moving = false; }); return; }
      if (tileAt(this.map, nx, ny) === this.map.encounterTile) session.net.send({ t: 'grass', x: nx, y: ny });
    });
  }
}
