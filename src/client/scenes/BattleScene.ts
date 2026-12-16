import Phaser from 'phaser';
import { ITEMS, itemName, moveName, speciesName } from '../../shared/content';
import type { BattleAction, BattleView, MonView, ServerMsg } from '../../shared/protocol';
import { describe, setResolver, typeName, who } from '../battleLog';
import { loadBattleSprite, showBattleSprite, spriteKey } from '../battleSprites';
import { effectiveness } from '../dex';
import { options } from '../options';
import { session } from '../session';
import { Controls } from '../ui/controls';
import { C, FONT, ListMenu, label, type ListItem } from '../ui/kit';
import { describeItem } from './MenuScene';

interface MonUi { sprite: Phaser.GameObjects.Sprite; bar: Phaser.GameObjects.Rectangle; hpText: Phaser.GameObjects.Text; box: Phaser.GameObjects.Container; uid: string; maxhp: number }

const POS = {
  doubles: { ally: [{ x: 75, y: 230 }, { x: 190, y: 237 }], foe: [{ x: 305, y: 152 }, { x: 405, y: 146 }] },
  singles: { ally: [{ x: 120, y: 236 }], foe: [{ x: 355, y: 150 }] },
};
const STATUS_ES: Record<string, string> = { psn: 'ENV', tox: 'ENV', par: 'PAR', slp: 'DOR', brn: 'QUE', frz: 'CON' };

type Mode = { kind: 'idle' } | { kind: 'list'; list: ListMenu };

export class BattleScene extends Phaser.Scene {
  private ui: (MonUi | null)[][] = [[], []];
  private logText!: Phaser.GameObjects.Text;
  private menu!: Phaser.GameObjects.Container;
  private queue: string[] = [];
  private playing = false;
  private latest!: BattleView;
  private off?: () => void;
  private chosen = new Set<number>(); // huecos que ya he elegido este turno
  private controls!: Controls;
  private mode: Mode = { kind: 'idle' };
  private speed = 1;

  constructor() { super('battle'); }

  init(data: { log: string[] }) {
    this.queue = [...(data.log ?? [])];
    this.latest = session.battle!;
    this.ui = [[], []];
    this.chosen.clear();
    this.playing = false;
    this.mode = { kind: 'idle' };
  }

  preload() {
    // Fondo y bases de combate estilo Negro/Blanco (kit Essentials BW, créditos en CREDITOS.md).
    for (const k of ['battle-bg-field', 'battle-base-foe-field', 'battle-base-ally-field']) this.load.image(`bw.${k}`, `assets/bw/${k}.png`);
  }

  create() {
    this.controls = new Controls(this);
    this.speed = options.gameSpeed;
    this.add.image(0, -12, 'bw.battle-bg-field').setOrigin(0).setScale(480 / 512);
    this.add.image(355, 150, 'bw.battle-base-foe-field').setScale(1.7);
    this.add.image(this.latest.doubles ? 130 : 120, 250, 'bw.battle-base-ally-field').setScale(0.95);
    const g = this.add.graphics().setDepth(10);
    g.fillStyle(0x182b38, 1); g.fillRect(0, 240, 480, 80);
    g.lineStyle(2, C.border, 1); g.strokeRect(4, 244, 472, 72);

    setResolver((uid) => [...this.latest.allies, ...this.latest.foes].find((m) => m.uid === uid)?.species, this.latest.trainer);
    const b = this.latest;
    for (const m of b.foes) if (m.active >= 0) this.ui[1][m.active] = this.makeMon(m, 1, m.active);
    for (const m of b.allies) if (m.active >= 0) this.ui[0][m.active] = this.makeMon(m, 0, m.active);

    this.logText = this.add.text(12, 250, '', { ...FONT, fontSize: '11px', color: '#fff', wordWrap: { width: 228 } }).setDepth(11);
    this.menu = this.add.container(0, 0).setDepth(12);
    if (b.trainer) this.logText.setText(`¡${b.trainer} quiere luchar!`);

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => this.off?.());
    this.pump();
  }

  private pos(side: 0 | 1, slot: number) {
    const p = this.latest.doubles ? POS.doubles : POS.singles;
    return (side === 1 ? p.foe : p.ally)[slot] ?? (side === 1 ? p.foe : p.ally)[0];
  }

  private makeMon(mon: MonView, side: 0 | 1, slot: number, hp = mon.hp): MonUi {
    const pos = this.pos(side, slot);
    // Sprites animados estilo Negro/Blanco: se cargan en segundo plano y aparecen al llegar.
    const key = spriteKey(mon.num, side === 0, mon.shiny);
    const sprite = this.add.sprite(pos.x, pos.y, '__DEFAULT').setOrigin(0.5, 1).setScale(side === 1 ? 1.5 : 1.6).setVisible(false);
    void loadBattleSprite(this, key, mon.num, side === 0, mon.shiny).then((ok) => { if (ok) showBattleSprite(sprite, key, options.animatedSprites); });
    const bx = side === 1 ? 8 + slot * 118 : 244 + slot * 118, by = side === 1 ? 8 : 190;
    const box = this.add.container(bx, by).setDepth(5);
    box.add(this.add.rectangle(0, 0, 112, 40, 0xf8f8e8).setOrigin(0).setStrokeStyle(2, 0x404040));
    const owner = mon.owner ? session.players.find((p) => p.id === mon.owner)?.name : null;
    const g = mon.gender === 'M' ? '♂' : mon.gender === 'F' ? '♀' : '';
    box.add(this.add.text(5, 3, `${speciesName(mon.species)}${g}${mon.shiny ? '★' : ''}`, { ...FONT, fontSize: '10px', color: '#202020' }));
    box.add(this.add.text(107, 3, `Nv.${mon.level}`, { ...FONT, fontSize: '9px', color: '#202020' }).setOrigin(1, 0));
    if (owner && session.mode === 'coop') box.add(this.add.text(5, 28, owner, { ...FONT, fontSize: '8px', color: '#606060' }));
    if (mon.status) box.add(this.add.text(70, 28, STATUS_ES[mon.status] ?? '', { ...FONT, fontSize: '8px', color: '#c04040' }));
    box.add(this.add.rectangle(5, 17, 102, 6, 0x404040).setOrigin(0));
    const bar = this.add.rectangle(6, 18, 100, 4, 0x48d048).setOrigin(0);
    const hpText = this.add.text(107, 26, '', { ...FONT, fontSize: '8px', color: '#202020' }).setOrigin(1, 0);
    box.add([bar, hpText]);
    const ui = { sprite, bar, hpText, box, uid: mon.uid ?? '', maxhp: mon.maxhp };
    this.setHp(ui, hp, mon.maxhp, false);
    if (hp <= 0) { sprite.setAlpha(0); box.setVisible(false); }
    return ui;
  }

  private setHp(ui: MonUi, hp: number, max: number, animate = true) {
    const ratio = Math.max(0, hp) / max;
    const color = ratio > 0.5 ? 0x48d048 : ratio > 0.2 ? 0xf8c030 : 0xe04040;
    ui.bar.setFillStyle(color);
    if (animate) this.tweens.add({ targets: ui.bar, width: 100 * ratio, duration: 300 / this.speed });
    else ui.bar.width = 100 * ratio;
    ui.hpText.setText(`${Math.max(0, hp)}/${max}`);
  }

  private onMsg(m: ServerMsg) {
    if (m.t === 'dialog') {
      // Un error al elegir (sin objetos, no se puede huir...): se puede volver a elegir.
      this.chosen.clear();
      this.logText.setText(m.lines.join(' '));
      if (!this.playing && !this.queue.length) this.time.delayedCall(1200, () => this.showMenu());
      return;
    }
    if (m.t !== 'battle' || m.battle.id !== this.latest.id) return;
    this.latest = m.battle;
    session.battle = m.battle;
    if (m.log.length) this.chosen.clear();
    this.queue.push(...m.log);
    if (!m.log.length && !this.playing) this.showMenu();
    else this.pump();
  }

  /** Reproduce las líneas del registro una a una y después muestra el menú. */
  private pump() {
    if (this.playing) return;
    const line = this.queue.shift();
    if (line === undefined) return this.showMenu();
    this.clearMenu();
    this.playing = true;
    const parts = line.split('|').slice(1);
    let wait = 0;
    if (parts[0] === 'switch' || parts[0] === 'drag') {
      const w = who(parts[1]);
      const mon = [...this.latest.allies, ...this.latest.foes].find((x) => x.uid === w.uid);
      const old = this.ui[w.side][w.slot];
      if (old) { old.sprite.destroy(); old.box.destroy(); }
      const [hp] = (parts[3] ?? '').split(' ')[0].split('/').map(Number);
      if (mon && w.slot >= 0) this.ui[w.side][w.slot] = this.makeMon(mon, w.side, w.slot, Number.isFinite(hp) ? hp : mon.hp);
      wait = 300;
    } else if (parts[0] === '-damage' || parts[0] === '-heal' || parts[0] === '-sethp') {
      const w = who(parts[1]);
      const [hp, max] = (parts[2]?.split(' ')[0] ?? '0').split('/').map(Number);
      const ui = w.slot >= 0 ? this.ui[w.side][w.slot] : null;
      if (ui) {
        this.setHp(ui, hp, max || ui.maxhp);
        if (parts[0] === '-damage') this.tweens.add({ targets: ui.sprite, alpha: 0.3, yoyo: true, repeat: 1, duration: 70 / this.speed });
      }
      wait = 350;
    } else if (parts[0] === 'faint') {
      const w = who(parts[1]);
      const ui = this.ui[w.side][w.slot];
      if (ui) {
        this.tweens.add({ targets: ui.sprite, y: ui.sprite.y + 30, alpha: 0, duration: 400 / this.speed });
        this.time.delayedCall(450 / this.speed, () => ui.box.setVisible(false));
      }
    } else if (parts[0] === '-message' && /¡Ya está! ¡.+ atrapado!/.test(parts[1] ?? '')) {
      // Captura: el Pokémon salvaje desaparece en la Poké Ball.
      for (const ui of this.ui[1]) if (ui && !this.latest.foes.some((f) => f.uid === ui.uid)) { this.tweens.add({ targets: ui.sprite, scale: 0, alpha: 0, duration: 300 }); ui.box.setVisible(false); }
    }
    const text = describe(line);
    if (text) { this.logText.setText(text); wait = text === '...' ? 450 : 1000; }
    // Mantener Aceptar acelera los mensajes.
    const fast = this.controls.isDown('ok') ? 3 : 1;
    this.time.delayedCall(wait / this.speed / fast, () => { this.playing = false; this.pump(); });
  }

  private clearMenu() {
    if (this.mode.kind === 'list') this.mode.list.destroy();
    this.mode = { kind: 'idle' };
    this.menu.removeAll(true);
  }

  private setList(items: ListItem[], pick: (i: number) => void, back?: () => void, move?: (i: number) => void, rows = 4) {
    this.clearMenu();
    const list = new ListMenu(this, { x: 250, y: 248, w: 222, rows, rowH: 17 }, items, { pick, back, move });
    this.menu.add(list.container);
    this.mode = { kind: 'list', list };
    move?.(0);
  }

  update(time: number) {
    this.controls.poll();
    if (this.mode.kind === 'list' && !this.playing) this.mode.list.update(this.controls, time);
  }

  /** Huecos en los que me toca elegir. */
  private mySlots(): { slot: number; forced: boolean }[] {
    const b = this.latest;
    const active = (slot: number) => b.allies.find((m) => m.active === slot);
    const myBench = b.allies.some((m) => m.active < 0 && !m.fainted && m.owner === session.you);
    const forced = b.mustSwitch.filter((s) => {
      const owner = active(s)?.owner;
      if (owner === session.you) return myBench || !b.allies.some((m) => m.active < 0 && !m.fainted);
      return myBench && !b.allies.some((m) => m.active < 0 && !m.fainted && m.owner === owner);
    }).map((slot) => ({ slot, forced: true }));
    if (b.mustSwitch.length) return forced.filter((x) => !this.chosen.has(x.slot));
    return b.waitingFor.filter((s) => active(s)?.owner === session.you && !this.chosen.has(s)).map((slot) => ({ slot, forced: false }));
  }

  private showMenu() {
    if (this.playing) return;
    const b = this.latest;
    if (b.ended) {
      const msg = b.winner === 'players' ? '¡Victoria!' : b.winner === 'caught' ? '¡Captura completada!' : b.winner === 'fled' ? 'Habéis escapado sin problemas.' : 'Habéis perdido el combate.';
      this.logText.setText(msg);
      this.setList([{ label: 'Volver al mapa' }], () => this.close(), () => this.close());
      return;
    }
    const mine = this.mySlots();
    if (!mine.length) {
      this.clearMenu();
      this.logText.setText(session.paused ? 'Partida en pausa: tu compañero se ha desconectado.' : 'Esperando a tu compañero...');
      return;
    }
    const { slot, forced } = mine[0];
    if (forced) return this.partyMenu(slot, true);
    const mon = b.allies.find((m) => m.active === slot)!;
    this.logText.setText(`¿Qué hará ${speciesName(mon.species)}?`);
    const canRun = b.kind === 'wild';
    this.setList([
      { label: 'Luchar' }, { label: 'Mochila' }, { label: 'Pokémon' }, { label: 'Huir', disabled: !canRun },
    ], (i) => {
      if (i === 0) this.fightMenu(slot);
      if (i === 1) this.bagMenu(slot);
      if (i === 2) this.partyMenu(slot, false);
      if (i === 3) {
        if (!canRun) { this.logText.setText('¡No puedes huir de un combate contra un entrenador!'); return; }
        session.net.send({ t: 'run' }); this.clearMenu();
      }
    });
  }

  private fightMenu(slot: number) {
    const b = this.latest;
    const mon = b.allies.find((m) => m.active === slot)!;
    const foes = b.foes.filter((f) => f.active >= 0 && !f.fainted);
    const hint = (type: string) => {
      if (!options.hints || !foes.length) return '';
      const e = Math.max(...foes.map((f) => effectiveness(type, f.types)));
      return e === 0 ? 'No afecta' : e >= 2 ? 'Súper eficaz' : e < 1 ? 'Poco eficaz' : 'Eficaz';
    };
    this.setList(mon.moves.map((mv) => ({ label: moveName(mv.id), right: `${mv.pp}/${mv.maxpp}`, disabled: mv.pp <= 0 || mv.disabled })),
      (i) => {
        const mv = mon.moves[i];
        if (mv.pp <= 0 || mv.disabled) return;
        const single = ['normal', 'any', 'adjacentFoe'].includes(mv.target);
        if (b.doubles && single && foes.length > 1) {
          this.logText.setText(`¿A quién atacará con ${moveName(mv.id)}?`);
          this.setList([...foes.map((f) => ({ label: speciesName(f.species), right: options.hints ? hint(mv.type).replace('Eficaz', '') : '' })), { label: 'Atrás' }],
            (j) => (j < foes.length ? this.send(slot, { kind: 'move', move: i, target: foes[j].active }) : this.fightMenu(slot)), () => this.fightMenu(slot), undefined, 3);
          return;
        }
        this.send(slot, { kind: 'move', move: i, target: foes[0]?.active ?? 0 });
      },
      () => this.showMenu(),
      (i) => {
        const mv = mon.moves[i];
        if (mv) this.logText.setText(`${moveName(mv.id)}\n${typeName(mv.type)} · PP ${mv.pp}/${mv.maxpp}${hint(mv.type) ? `\n${hint(mv.type)}` : ''}`);
      });
  }

  private bagMenu(slot: number) {
    const b = this.latest;
    const bag = session.me.bag;
    const ids = Object.keys(bag).filter((id) => {
      const k = ITEMS[id]?.kind;
      return bag[id] > 0 && (k === 'heal' || k === 'status' || k === 'revive' || k === 'pp' || (k === 'ball' && b.kind === 'wild'));
    }).sort((a, c) => (ITEMS[a].kind === 'ball' ? -1 : 0) - (ITEMS[c].kind === 'ball' ? -1 : 0));
    if (!ids.length) { this.logText.setText('No tienes objetos que usar en combate.'); return; }
    this.setList([...ids.map((id) => ({ label: itemName(id), right: `×${bag[id]}` })), { label: 'Atrás' }], (i) => {
      const id = ids[i];
      if (!id) return this.showMenu();
      if (ITEMS[id].kind === 'ball') {
        if (b.noCatch.includes(session.you)) { this.logText.setText('Nuzlocke: ya tuviste tu encuentro en esta zona.'); return; }
        const foes = b.foes.filter((f) => f.active >= 0 && !f.fainted);
        if (foes.length > 1) {
          this.logText.setText('¿A cuál?');
          this.setList([...foes.map((f) => ({ label: speciesName(f.species) })), { label: 'Atrás' }],
            (j) => (j < foes.length ? this.send(slot, { kind: 'ball', item: id, target: foes[j].active }) : this.bagMenu(slot)), () => this.bagMenu(slot), undefined, 3);
          return;
        }
        return this.send(slot, { kind: 'ball', item: id, target: foes[0]?.active ?? 0 });
      }
      const mons = b.allies.filter((m) => m.owner === session.you);
      this.logText.setText(`¿En quién usar ${itemName(id)}?`);
      this.setList([...mons.map((m) => ({ label: speciesName(m.species), right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}` })), { label: 'Atrás' }],
        (j) => (j < mons.length ? this.send(slot, { kind: 'item', item: id, uid: mons[j].uid! }) : this.bagMenu(slot)), () => this.bagMenu(slot), undefined, 4);
    }, () => this.showMenu(), (i) => { const id = ids[i]; if (id) this.logText.setText(describeItem(id)); });
  }

  private partyMenu(slot: number, forced: boolean) {
    const b = this.latest;
    const anyMine = b.allies.some((m) => m.owner === session.you && m.active < 0 && !m.fainted);
    const mons = b.allies.filter((m) => (anyMine ? m.owner === session.you : true) && m.active < 0);
    this.logText.setText(forced ? '¿Qué Pokémon vas a sacar?' : '¿Cambiar a qué Pokémon?');
    this.setList([...mons.map((m) => ({ label: `${speciesName(m.species)} Nv.${m.level}`, right: m.fainted ? 'Deb.' : `${m.hp}/${m.maxhp}`, disabled: m.fainted })), ...(forced ? [] : [{ label: 'Atrás' }])],
      (j) => {
        const m = mons[j];
        if (!m) return this.showMenu();
        if (m.fainted) return;
        this.send(slot, { kind: 'switch', uid: m.uid! });
      }, forced ? undefined : () => this.showMenu());
  }

  private send(slot: number, action: BattleAction) {
    this.chosen.add(slot);
    session.net.send({ t: 'action', slot, action });
    this.clearMenu();
    this.logText.setText('...');
    this.time.delayedCall(30, () => this.showMenu());
  }

  private close() {
    session.battle = null;
    this.scene.stop();
    this.scene.resume('world');
  }
}
