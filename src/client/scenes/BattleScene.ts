import Phaser from 'phaser';
import { moveName, speciesName } from '../../shared/content';
import type { BattleView, MonView, ServerMsg } from '../../shared/protocol';
import { describe, typeName, who } from '../battleLog';
import { loadBattleSprite, showBattleSprite } from '../battleSprites';
import { session } from '../session';

const FONT = { fontFamily: 'monospace', resolution: 3 } as const;

interface MonUi { sprite: Phaser.GameObjects.Sprite; bar: Phaser.GameObjects.Rectangle; hpText: Phaser.GameObjects.Text; box: Phaser.GameObjects.Container; mon: MonView }

const ALLY_POS = [{ x: 75, y: 230 }, { x: 190, y: 237 }];
const FOE_POS = [{ x: 305, y: 152 }, { x: 405, y: 146 }];

export class BattleScene extends Phaser.Scene {
  private ui: MonUi[][] = [[], []];
  private logText!: Phaser.GameObjects.Text;
  private menu!: Phaser.GameObjects.Container;
  private queue: string[] = [];
  private playing = false;
  private latest!: BattleView;
  private off?: () => void;
  private chosen = new Set<number>(); // huecos que ya he elegido este turno

  constructor() { super('battle'); }

  init(data: { log: string[] }) {
    this.queue = [...(data.log ?? [])];
    this.latest = session.battle!;
    this.ui = [[], []];
    this.chosen.clear();
  }

  preload() {
    // Fondo y bases de combate estilo Negro/Blanco (kit Essentials BW, créditos en CREDITOS.md).
    for (const k of ['battle-bg-field', 'battle-base-foe-field', 'battle-base-ally-field']) this.load.image(`bw.${k}`, `assets/bw/${k}.png`);
  }

  create() {
    this.add.image(0, -12, 'bw.battle-bg-field').setOrigin(0).setScale(480 / 512);
    this.add.image(355, 150, 'bw.battle-base-foe-field').setScale(1.7);
    this.add.image(130, 250, 'bw.battle-base-ally-field').setScale(0.95);
    const g = this.add.graphics();
    g.fillStyle(0x203040, 1); g.fillRect(0, 240, 480, 80);
    g.lineStyle(2, 0x5ee6a8, 1); g.strokeRect(4, 244, 472, 72);

    const b = session.battle!;
    b.foes.forEach((m, i) => this.ui[1].push(this.makeMon(m, 1, i)));
    b.allies.forEach((m, i) => this.ui[0].push(this.makeMon(m, 0, i)));

    this.logText = this.add.text(12, 250, '', { ...FONT, fontSize: '11px', color: '#fff', wordWrap: { width: 230 } });
    this.menu = this.add.container(0, 0);

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.pump();
  }

  private makeMon(mon: MonView, side: 0 | 1, i: number): MonUi {
    const pos = side === 1 ? FOE_POS[i] : ALLY_POS[i];
    // Sprites animados estilo Negro/Blanco: se cargan en segundo plano y aparecen al llegar.
    const key = `bs.${side === 1 ? 'front' : 'back'}.${mon.num}`;
    const sprite = this.add.sprite(pos.x, pos.y, '__DEFAULT').setOrigin(0.5, 1).setScale(side === 1 ? 1.5 : 1.6).setVisible(false);
    void loadBattleSprite(this, key, mon.num, side === 0).then((ok) => { if (ok) showBattleSprite(sprite, key); });
    const bx = side === 1 ? 8 + i * 118 : 244 + i * 118, by = side === 1 ? 8 : 190;
    const box = this.add.container(bx, by);
    box.add(this.add.rectangle(0, 0, 112, 40, 0xf8f8e8).setOrigin(0).setStrokeStyle(2, 0x404040));
    const owner = mon.owner ? session.players.find((p) => p.id === mon.owner)?.name : null;
    box.add(this.add.text(5, 3, `${speciesName(mon.species)}  Nv.${mon.level}`, { ...FONT, fontSize: '10px', color: '#202020' }));
    if (owner && session.mode === 'coop') box.add(this.add.text(5, 28, owner, { ...FONT, fontSize: '8px', color: '#606060' }));
    box.add(this.add.rectangle(5, 17, 102, 6, 0x404040).setOrigin(0));
    const bar = this.add.rectangle(6, 18, 100, 4, 0x48d048).setOrigin(0);
    const hpText = this.add.text(107, 26, '', { ...FONT, fontSize: '8px', color: '#202020' }).setOrigin(1, 0);
    box.add([bar, hpText]);
    const ui = { sprite, bar, hpText, box, mon };
    this.setHp(ui, mon.hp, mon.maxhp, false);
    if (mon.fainted) sprite.setAlpha(0);
    return ui;
  }

  private setHp(ui: MonUi, hp: number, max: number, animate = true) {
    const ratio = Math.max(0, hp) / max;
    const color = ratio > 0.5 ? 0x48d048 : ratio > 0.2 ? 0xf8c030 : 0xe04040;
    ui.bar.setFillStyle(color);
    if (animate) this.tweens.add({ targets: ui.bar, width: 100 * ratio, duration: 300 });
    else ui.bar.width = 100 * ratio;
    ui.hpText.setText(`${Math.max(0, hp)}/${max}`);
  }

  private onMsg(m: ServerMsg) {
    if (m.t !== 'battle' || m.battle.id !== this.latest.id) return;
    this.latest = m.battle;
    session.battle = m.battle;
    if (m.log.length) this.chosen.clear();
    this.queue.push(...m.log);
    this.pump();
  }

  /** Reproduce las líneas del registro una a una y después muestra el menú. */
  private pump() {
    if (this.playing) return;
    const line = this.queue.shift();
    if (line === undefined) return this.showMenu();
    this.playing = true;
    const parts = line.split('|').slice(1);
    let wait = 0;
    if (parts[0] === '-damage' || parts[0] === '-heal') {
      const w = who(parts[1]);
      const [hp, max] = (parts[2].split(' ')[0] ?? '0').split('/').map(Number);
      const ui = this.ui[w.side][w.slot];
      if (ui) {
        this.setHp(ui, hp, max || ui.mon.maxhp);
        if (parts[0] === '-damage') this.tweens.add({ targets: ui.sprite, alpha: 0.3, yoyo: true, repeat: 1, duration: 70 });
      }
      wait = 350;
    } else if (parts[0] === 'faint') {
      const w = who(parts[1]);
      const ui = this.ui[w.side][w.slot];
      if (ui) this.tweens.add({ targets: ui.sprite, y: ui.sprite.y + 30, alpha: 0, duration: 400 });
    }
    const text = describe(line);
    if (text) { this.logText.setText(text); wait = 900; }
    this.time.delayedCall(wait, () => { this.playing = false; this.pump(); });
  }

  private clearMenu() { this.menu.removeAll(true); }

  private button(x: number, y: number, w: number, label: string, onClick: () => void, sub?: string) {
    const bg = this.add.rectangle(x, y, w, sub ? 30 : 22, 0x2f6b58).setOrigin(0).setStrokeStyle(1, 0x5ee6a8).setInteractive({ useHandCursor: true });
    const t = this.add.text(x + 5, y + 3, label, { ...FONT, fontSize: '10px', color: '#fff' });
    const items: Phaser.GameObjects.GameObject[] = [bg, t];
    if (sub) items.push(this.add.text(x + 5, y + 16, sub, { ...FONT, fontSize: '8px', color: '#bfe' }));
    bg.on('pointerover', () => bg.setFillStyle(0x3f8b70)).on('pointerout', () => bg.setFillStyle(0x2f6b58)).on('pointerdown', onClick);
    this.menu.add(items);
  }

  private showMenu() {
    this.clearMenu();
    const b = this.latest;
    if (b.ended) {
      const msg = b.winner === 'players' ? '¡Victoria! Haz clic para volver.' : b.winner === 'fled' ? 'Habéis escapado. Haz clic para volver.' : 'Habéis perdido. Haz clic para volver.';
      this.logText.setText(msg);
      this.button(330, 280, 140, 'Volver al mapa', () => this.close());
      this.input.keyboard!.once('keydown', () => this.close());
      return;
    }
    const mine = b.waitingFor.filter((s) => b.allies[s].owner === session.you && !this.chosen.has(s));
    if (!mine.length) {
      this.logText.setText(session.paused ? 'Partida en pausa: tu compañero se ha desconectado.' : 'Esperando a tu compañero...');
      return;
    }
    const slot = mine[0];
    const mon = b.allies[slot];
    this.logText.setText(`¿Qué hará ${speciesName(mon.species)}?`);
    mon.moves.forEach((mv, i) => {
      const x = 250 + (i % 2) * 112, y = 248 + Math.floor(i / 2) * 34;
      this.button(x, y, 108, `${moveName(mv.id)}`, () => this.pickMove(slot, i), `${typeName(mv.type)} · PP ${mv.pp}/${mv.maxpp}`);
    });
    this.button(12, 290, 60, 'Huir', () => { session.net.send({ t: 'run' }); this.clearMenu(); });
  }

  private pickMove(slot: number, move: number) {
    const b = this.latest;
    const mv = b.allies[slot].moves[move];
    const aliveFoes = b.foes.filter((f) => !f.fainted);
    const single = ['normal', 'any', 'adjacentFoe'].includes(mv.target);
    if (single && aliveFoes.length > 1) {
      this.clearMenu();
      this.logText.setText(`¿A quién atacará con ${moveName(mv.id)}?`);
      aliveFoes.forEach((f, i) => this.button(250 + i * 112, 260, 108, speciesName(f.species), () => this.send(slot, move, f.slot)));
      this.button(12, 290, 60, 'Atrás', () => this.showMenu());
      return;
    }
    this.send(slot, move, aliveFoes[0]?.slot ?? 0);
  }

  private send(slot: number, move: number, target: number) {
    this.chosen.add(slot);
    session.net.send({ t: 'choice', slot, move, target });
    this.showMenu();
  }

  private close() {
    session.battle = null;
    this.scene.stop();
    this.scene.resume('world');
  }
}
