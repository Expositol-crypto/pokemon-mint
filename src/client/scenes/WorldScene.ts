import Phaser from 'phaser';
import { GAME, MAPS, isSolid, tileAt, type MapData } from '../../shared/content';
import type { Dir, PlayerInfo, ServerMsg } from '../../shared/protocol';
import { session } from '../session';
import { DIR_FRAME, makeCharacter, makeTiles } from '../textures';

const T = 16;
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

  create() {
    this.map = MAPS[GAME.startMap];
    makeTiles(this);
    this.map.rows.forEach((row, y) => [...row].forEach((_, x) => {
      let tile = tileAt(this.map, x, y);
      // Las casas se dibujan con tejado en todas sus filas menos la última.
      if (tile === 'house' && ['house', 'door'].includes(tileAt(this.map, x, y + 1))) tile = 'roof';
      this.add.image(x * T, y * T, `tile.${tile}`).setOrigin(0);
    }));

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.keys = this.input.keyboard!.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;

    this.hud = this.add.text(4, 2, '', { fontFamily: 'monospace', fontSize: '10px', color: '#fff', backgroundColor: '#0008', padding: { x: 3, y: 2 }, resolution: 3 }).setDepth(10);
    this.banner = this.add.text(240, 160, '', { fontFamily: 'monospace', fontSize: '12px', color: '#fff', backgroundColor: '#000c', padding: { x: 8, y: 6 }, align: 'center', resolution: 3 })
      .setOrigin(0.5).setDepth(11).setVisible(false);

    this.syncPlayers(session.players);
    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.events.on('resume', () => this.syncPlayers(session.players));
    if (session.battle && !session.battle.ended) this.openBattle([]);
  }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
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
        makeCharacter(this, `char.${p.color}`, p.color);
        const sprite = this.add.sprite(p.x * T + 8, p.y * T + 8, `char.${p.color}`, DIR_FRAME[p.dir]).setDepth(p.id === session.you ? 5 : 4);
        const label = this.add.text(0, 0, p.name, { fontFamily: 'monospace', fontSize: '8px', color: '#fff', backgroundColor: '#0006', resolution: 3 }).setOrigin(0.5, 1).setDepth(6);
        a = { sprite, label, x: p.x, y: p.y };
        this.avatars.set(p.id, a);
      }
      a.x = p.x; a.y = p.y;
      a.sprite.setPosition(p.x * T + 8, p.y * T + 8).setFrame(DIR_FRAME[p.dir]).setAlpha(p.online ? 1 : 0.35);
      a.label.setText(p.online ? p.name : `${p.name} (desconectado)`);
    }
    this.updateHud();
  }

  private updateHud() {
    const partner = session.players.find((p) => p.id !== session.you);
    const mode = session.mode === 'coop' ? `Cooperativo · código ${session.code}` : 'Un jugador';
    const status = session.mode === 'coop' ? (partner ? (partner.online ? ` · ${partner.name} conectado` : ` · ${partner.name} desconectado`) : ' · esperando compañero') : '';
    this.hud.setText(`${mode}${status}`);
    const waiting = session.mode === 'coop' && session.paused;
    this.banner.setVisible(waiting).setText(partner
      ? `Partida en pausa\n${partner.name} se ha desconectado.\nPuedes moverte; los combates esperan.`
      : `Comparte el código ${session.code}\ncon tu compañero para empezar.`);
  }

  private walk(a: Avatar, x: number, y: number, dir: Dir, ms: number, done?: () => void) {
    a.x = x; a.y = y;
    a.sprite.setFrame(DIR_FRAME[dir]);
    this.tweens.add({ targets: a.sprite, x: x * T + 8, y: y * T + 8, duration: ms, onComplete: done });
  }

  update() {
    for (const a of this.avatars.values()) a.label.setPosition(a.sprite.x, a.sprite.y - 8);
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
    if (isSolid(this.map, nx, ny)) { me.sprite.setFrame(DIR_FRAME[dir]); return; }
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
