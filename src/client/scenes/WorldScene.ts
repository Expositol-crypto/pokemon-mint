import Phaser from 'phaser';
import { GAME, MAPS, isSolid, tileAt, type MapData } from '../../shared/content';
import type { Dir, PlayerInfo, ServerMsg } from '../../shared/protocol';
import { session } from '../session';
import { DIR_ROW, T, characterKey, drawMap, loadWorldAssets, makeCharacterAnims } from '../textures';
const DELTA: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

interface Avatar { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; x: number; y: number }

export class WorldScene extends Phaser.Scene {
  private map!: MapData;
  private avatars = new Map<string, Avatar>();
  private moving = false;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private hud!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;
  private off?: () => void;

  constructor() { super('world'); }

  preload() { loadWorldAssets(this); }

  create() {
    this.map = MAPS[GAME.startMap];
    drawMap(this, this.map);

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.keys = this.input.keyboard!.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;

    this.hud = this.add.text(4, 2, '', { fontFamily: 'monospace', fontSize: '10px', color: '#fff', backgroundColor: '#0008', padding: { x: 3, y: 2 }, resolution: 3 }).setDepth(100000);
    this.banner = this.add.text(240, 160, '', { fontFamily: 'monospace', fontSize: '12px', color: '#fff', backgroundColor: '#000c', padding: { x: 8, y: 6 }, align: 'center', resolution: 3 })
      .setOrigin(0.5).setDepth(100001).setVisible(false);

    this.syncPlayers(session.players);
    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.events.on('resume', () => this.syncPlayers(session.players));
    if (session.battle && !session.battle.ended) this.openBattle([]);
  }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'saved': session.savedAt = m.at; this.updateHud(); this.flashSaved(); break;
      case 'players': session.players = m.players; session.paused = m.paused; this.syncPlayers(m.players); break;
      case 'moved': {
        const p = session.players.find((x) => x.id === m.id);
        if (p) { p.x = m.x; p.y = m.y; p.dir = m.dir; }
        const a = this.avatars.get(m.id);
        if (a) this.walk(a, m.x, m.y, m.dir, 150);
        break;
      }
      case 'battleStart': {
        // Teletransporte: el compañero aparece junto a quien ha empezado el combate.
        for (const p of session.players) if (p.id !== m.by) { p.x = m.at.x; p.y = m.at.y; }
        this.syncPlayers(session.players);
        session.battle = m.battle;
        this.openBattle(m.log);
        break;
      }
    }
  }

  private openBattle(log: string[]) {
    this.scene.pause();
    this.scene.launch('battle', { log });
  }

  private syncPlayers(players: PlayerInfo[]) {
    for (const p of players) {
      let a = this.avatars.get(p.id);
      if (!a) {
        const key = characterKey(p.color);
        makeCharacterAnims(this, key);
        const sprite = this.add.sprite(0, 0, key, DIR_ROW[p.dir] * 4).setOrigin(0.5, 1);
        const label = this.add.text(0, 0, p.name, { fontFamily: 'monospace', fontSize: '8px', color: '#fff', backgroundColor: '#0006', resolution: 3 }).setOrigin(0.5, 1).setDepth(99999);
        a = { sprite, label, x: p.x, y: p.y };
        this.avatars.set(p.id, a);
      }
      a.x = p.x; a.y = p.y;
      a.sprite.anims.stop();
      a.sprite.setPosition(p.x * T + T / 2, (p.y + 1) * T).setFrame(DIR_ROW[p.dir] * 4).setAlpha(p.online ? 1 : 0.35);
      this.sortDepth(a, p.id === session.you);
      a.label.setText(p.online ? p.name : `${p.name} (desconectado)`);
    }
    this.updateHud();
  }

  private updateHud() {
    const partner = session.players.find((p) => p.id !== session.you);
    const mode = session.mode === 'coop' ? `Cooperativo con ${partner?.name ?? 'tu compañero'}` : 'Un jugador';
    const status = session.mode === 'coop' ? (partner?.online ? ' · conectado' : ' · esperando') : '';
    const saved = session.savedAt ? ` · guardado ${new Date(session.savedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : '';
    this.hud.setText(`${mode}${status}${saved}`);
    const waiting = session.mode === 'coop' && session.paused;
    this.banner.setVisible(waiting).setText(partner?.name
      ? `Partida en pausa\nEsperando a ${partner.name}.\nPuedes moverte; los combates esperan.`
      : 'Esperando a tu compañero...');
  }

  private flashSaved() {
    const t = this.add.text(476, 316, 'Partida guardada', { fontFamily: 'monospace', fontSize: '10px', color: '#5ee6a8', backgroundColor: '#000a', padding: { x: 4, y: 2 }, resolution: 3 })
      .setOrigin(1, 1).setDepth(100002);
    this.tweens.add({ targets: t, alpha: 0, delay: 1500, duration: 600, onComplete: () => t.destroy() });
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

  update() {
    for (const a of this.avatars.values()) a.label.setPosition(a.sprite.x, a.sprite.y - 30);
    const me = this.avatars.get(session.you);
    if (!me || this.moving) return;
    const c = this.cursors, k = this.keys;
    const dir: Dir | null = c.up.isDown || k.W.isDown ? 'up' : c.down.isDown || k.S.isDown ? 'down'
      : c.left.isDown || k.A.isDown ? 'left' : c.right.isDown || k.D.isDown ? 'right' : null;
    if (!dir) return;
    const [dx, dy] = DELTA[dir];
    const nx = me.x + dx, ny = me.y + dy;
    const p = session.players.find((x) => x.id === session.you)!;
    p.dir = dir;
    if (isSolid(this.map, nx, ny)) { if (!me.sprite.anims.isPlaying) me.sprite.setFrame(DIR_ROW[dir] * 4); return; }
    this.moving = true;
    p.x = nx; p.y = ny;
    session.net.send({ t: 'move', x: nx, y: ny, dir });
    const run = c.shift.isDown;
    this.walk(me, nx, ny, dir, run ? 90 : 170, () => {
      this.moving = false;
      if (tileAt(this.map, nx, ny) === this.map.encounterTile) session.net.send({ t: 'grass', x: nx, y: ny });
    });
  }
}
