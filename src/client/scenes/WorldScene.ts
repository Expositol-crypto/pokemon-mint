import Phaser from 'phaser';
import {
  BERRY_TREES, BRIDGE, DIRS, FIELD, GAME, LEDGE, MAPS, berryFlag, canEnter, condOk, eventPos, fieldOpen, forcedStep, groundFrame, questStart, reachEvent, tileAt, warpAt,
  type MapData, type MapEvent,
} from '../../shared/content';
import { lootOf } from '../../shared/loot';
import type { Dir, PlayerInfo, ServerMsg } from '../../shared/protocol';
import { ZOOMS, options, saveOptions } from '../options';
import { mePlayer, session } from '../session';
import { DIR_ROW, S, TS, characterKey, drawFieldObstacles, drawGymSwitches, drawMap, loadWorldAssets, makeCharacterAnims } from '../textures';
import { Controls } from '../ui/controls';
import { C, Dialog, GH, GW, H, W, label, windowBox } from '../ui/kit';

/**
 * Milisegundos por casilla andando y corriendo: como en los juegos de GBA/DS, 16 fotogramas
 * andando y 8 corriendo a 60 por segundo (2 y 4 píxeles por fotograma, sin tirones).
 */
const WALK_MS = 16000 / 60, RUN_MS = 8000 / 60;
/** Un toque corto en otra dirección solo gira al personaje (como en los juegos). */
const TURN_MS = 110;
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

interface Avatar { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; x: number; y: number; color: number; surf: boolean }
/**
 * `hop`: 0 al subir al bordillo, 1 al bajar de él (el salto ocupa los dos pasos).
 * `slide`: resbalando por el hielo o llevado por una flecha (sin mover las piernas).
 */
interface Step { fromX: number; fromY: number; toX: number; toY: number; dir: Dir; t: number; ms: number; hop?: 0 | 1; slide?: boolean }

/** Posición en pantalla de los pies de alguien en la casilla (x, y). */
const px = (x: number) => x * TS + TS / 2;
const py = (y: number) => (y + 1) * TS;

/**
 * Pokémon que ya conocemos de esta partida. Cuando aparece uno nuevo sin mote (capturado, regalado o el
 * inicial), el juego pregunta si quieres ponerle uno, como en los juegos.
 */
const known = { room: '', uids: new Set<string>() };
function newMon(): string | null {
  const mons = [...(session.me?.team ?? []), ...(session.me?.box ?? [])];
  if (known.room !== session.room) {
    known.room = session.room;
    known.uids = new Set([...mons, ...(session.me?.graveyard ?? [])].map((m) => m.uid));
    return null;
  }
  for (const m of mons) {
    if (known.uids.has(m.uid)) continue;
    known.uids.add(m.uid);
    if (!m.nickname) return m.uid;
  }
  return null;
}

/** Cómo se comporta una persona que no pasea: lo que diga el mapa o, si no dice nada, una de cada tres se queda quieta. */
function idleOf(e: MapEvent, map: string): 'still' | 'look' {
  if (e.idle) return e.idle;
  let h = 7;
  for (const ch of `${map}:${e.x},${e.y}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 3 === 0 ? 'still' : 'look';
}

export class WorldScene extends Phaser.Scene {
  private map!: MapData;
  private avatars = new Map<string, Avatar>();
  private eventObjs = new Map<MapEvent, Phaser.GameObjects.GameObject>();
  /** Gente del pueblo: la que pasea (dónde estaba) y la que mira a su alrededor (cuándo vuelve a girarse). */
  private people = new Map<MapEvent, { x: number; y: number; nextLook: number }>();
  /** Bocadillos de quien encarga misiones: «!» (aún no la ha dado) o «…» (en curso). */
  private questMarks = new Map<MapEvent, Phaser.GameObjects.Container>();
  private quietUntil = 0;
  /** Arbustos y rocas que siguen en pie en esta visita al mapa. */
  private obstacles = new Map<string, Phaser.GameObjects.Sprite>();
  private controls!: Controls;
  private hud!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Container;
  private night!: Phaser.GameObjects.Rectangle;
  private dialog!: Dialog;
  /** Escena de interfaz (diálogos y avisos a 1,25x) y lo que esta escena ha puesto en ella. */
  private ui!: Phaser.Scene;
  private uiObjs: Phaser.GameObjects.GameObject[] = [];
  private off?: () => void;
  private busyUntil = 0;
  // movimiento por casillas del jugador local
  private step: Step | null = null;
  private parity = false;
  private locked = false;
  private heldDir: Dir | null = null;
  private heldSince = 0;
  private turnedOnPress = false;
  /** Gimnasios: barreras e interruptores (se redibujan al cambiar las marcas) y la oscuridad de la sala. */
  private gymLayer: Phaser.GameObjects.Graphics | null = null;
  private gymKey = '';
  private dark: Phaser.GameObjects.Container | null = null;

  constructor() { super('world'); }

  preload() { loadWorldAssets(this); }

  create() {
    this.avatars.clear();
    this.eventObjs.clear();
    this.people.clear();
    this.questMarks.clear();
    this.step = null;
    this.locked = false;
    this.heldDir = null;
    const me = mePlayer();
    this.map = MAPS[me?.map ?? GAME.startMap] ?? MAPS[GAME.startMap];
    this.cameras.main.setBackgroundColor(this.map.interior ? '#000000' : '#10241e');
    drawMap(this, this.map);
    this.obstacles = drawFieldObstacles(this, this.map);
    this.gymLayer = null;
    this.gymKey = '';
    this.dark = this.map.dark ? this.makeDark() : null;
    this.drawEvents();
    this.controls = new Controls(this);
    this.ui = this.scene.get('hud');
    this.scene.setVisible(true, 'hud');
    this.dialog = new Dialog(this.ui);
    this.tweens.timeScale = options.gameSpeed;
    this.time.timeScale = options.gameSpeed;

    const cam = this.cameras.main;
    this.applyZoom();
    // Al volver del menú (donde se puede cambiar la distancia de la cámara).
    this.events.on('resume', () => {
      this.applyZoom();
      // El entrenador que se acercó vuelve a su sitio (donde está de verdad para chocar y hablar con él).
      for (const [e, o] of this.eventObjs) if (e.type === 'trainer' && o instanceof Phaser.GameObjects.Sprite) o.setPosition(px(e.x), py(e.y)).setDepth(py(e.y) + 0.1);
    });
    cam.setRoundPixels(true);
    cam.fadeIn(220, 0, 0, 0);

    this.night = this.add.rectangle(GW / 2, GH / 2, GW * 2 + 4, GH * 2 + 4, 0x000000, 0).setScrollFactor(0).setDepth(99990);
    this.hud = this.keep(label(this.ui, 8, 6, '', 16, C.light, { backgroundColor: '#00000088', padding: { x: 6, y: 3 } }).setDepth(100000));
    this.banner = this.keep(this.ui.add.container(0, 0).setDepth(100001).setVisible(false));

    this.syncPlayers(session.players);
    this.updateDayNight();
    this.time.addEvent({ delay: 60000, loop: true, callback: () => this.updateDayNight() });
    if (!this.map.interior) this.showPlaceName();
    this.showHelpOnce();

    this.off = session.net.on((m) => this.onMsg(m));
    this.events.once('shutdown', () => {
      this.off?.();
      this.dialog.close();
      for (const o of this.uiObjs) o.destroy();
      this.uiObjs = [];
    });
    // El menú y el combate tapan el mapa: la capa de diálogos se oculta mientras.
    this.events.on('pause', () => this.scene.setVisible(false, 'hud'));
    this.events.on('resume', () => { this.scene.setVisible(true, 'hud'); this.onResume(); });
    if (session.battle && !session.battle.ended) this.openBattle([]);
  }

  /** Algo de la interfaz que se borra al cambiar de mapa. */
  private keep<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.uiObjs.push(o);
    return o;
  }

  private onResume() {
    this.tweens.timeScale = options.gameSpeed;
    this.time.timeScale = options.gameSpeed;
    if (mePlayer()?.map !== this.map.id) { this.scene.restart(); return; }
    this.step = null;
    this.syncPlayers(session.players);
    this.refreshEvents();
    this.updateDayNight();
  }

  private onMsg(m: ServerMsg) {
    // Tras un mensaje del servidor se espera un momento antes de preguntar por motes: suele llegar el diálogo.
    if (m.t === 'me' || m.t === 'world' || m.t === 'saved' || m.t === 'dialog') this.quietUntil = this.game.loop.time + 700;
    switch (m.t) {
      case 'saved': this.updateHud(); this.toast(m.reason === 'manual' ? 'Partida guardada' : 'Autoguardado'); break;
      case 'players': this.syncPlayers(m.players); break;
      case 'world': this.refreshEvents(); break;
      case 'moved': {
        if (m.id === session.you) {
          if (m.map !== this.map.id) { this.changeMap(); return; }
          // Corrección del servidor (o una baldosa que teletransporta, o un agujero): se coloca donde dice.
          const a = this.avatars.get(m.id);
          this.step = null;
          this.locked = false;
          if (a) {
            const far = Math.abs(a.x - m.x) + Math.abs(a.y - m.y) > 1;
            a.x = m.x; a.y = m.y; a.sprite.setPosition(px(m.x), py(m.y)); this.idle(a, m.dir);
            this.sortDepth(a, true);
            if (far) this.cameras.main.flash(260, 255, 255, 255);
          }
          return;
        }
        const a = this.avatars.get(m.id);
        const p = session.players.find((x) => x.id === m.id);
        if (a && p && m.map === this.map.id && a.sprite.visible) this.walkRemote(a, m.x, m.y, m.dir);
        else this.syncPlayers(session.players);
        break;
      }
      case 'dialog':
        this.dialog.show(m.lines, () => { if (m.open) this.openMenu(m.open, m.shop); });
        if (!m.lines.length && m.open) this.openMenu(m.open, m.shop);
        this.refreshEvents();
        break;
      case 'battleStart': {
        if (mePlayer()?.map !== this.map.id) { this.scene.restart(); return; }
        this.step = null;
        this.syncPlayers(session.players);
        const me = this.avatars.get(session.you);
        if (m.battle.kind === 'trainer' && me) {
          // Como en los juegos: «!» sobre el entrenador, que se acerca hasta ti antes del combate.
          const t = [...this.eventObjs.keys()].find((e) => e.type === 'trainer' && e.name === m.battle.trainer && condOk(e.if, session.world.flags));
          const s = t ? this.eventObjs.get(t) as Phaser.GameObjects.Sprite : null;
          const anchor = s ?? me.sprite;
          const mark = this.add.container(anchor.x, anchor.y - 70).setDepth(100003);
          mark.add(windowBox(this, -14, -16, 28, 34));
          mark.add(label(this, 0, 1, '!', 24, C.bad).setOrigin(0.5));
          let steps = 0;
          let tx = 0, ty = 0;
          if (t && s && t.type === 'trainer') {
            const [dx, dy] = DIRS[t.dir];
            const dist = Math.abs(me.x - t.x) + Math.abs(me.y - t.y);
            if ((dx && me.y === t.y && Math.sign(me.x - t.x) === dx) || (dy && me.x === t.x && Math.sign(me.y - t.y) === dy)) {
              steps = Math.max(0, dist - 1);
              tx = px(t.x + dx * steps); ty = py(t.y + dy * steps);
            }
          }
          this.time.delayedCall(650, () => {
            mark.destroy();
            if (!steps || !s || !t || t.type !== 'trainer') { this.openBattle(m.log); return; }
            s.anims.play(`${s.texture.key}.${t.dir}`, true);
            this.tweens.add({
              targets: s, x: tx, y: ty, duration: 230 * steps,
              onUpdate: () => s.setDepth(s.y + 0.1),
              onComplete: () => { s.anims.stop(); s.setFrame(DIR_ROW[t.dir] * 4); this.openBattle(m.log); },
            });
          });
        } else this.openBattle(m.log);
        break;
      }
    }
  }

  /** Al cruzar una puerta o un camino: fundido a negro y se carga el otro mapa. */
  private changeMap() {
    this.locked = true;
    this.cameras.main.fadeOut(160, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.restart());
  }

  /** Distancia de la cámara (opción del jugador): zoom y límites para no ver fuera del mapa. */
  private applyZoom() {
    const cam = this.cameras.main;
    const zoom = ZOOMS[options.zoom] ?? 1;
    cam.setZoom(zoom);
    const mw = this.map.rows[0].length * TS, mh = this.map.rows.length * TS;
    const vw = GW / zoom, vh = GH / zoom;
    cam.setBounds(Math.min(0, (mw - vw) / 2), Math.min(0, (mh - vh) / 2), Math.max(mw, vw), Math.max(mh, vh));
  }

  private openBattle(log: string[]) {
    this.dialog.close();
    this.step = null;
    this.scene.pause();
    this.scene.launch('battle', { log });
  }

  private openMenu(screen?: 'shop' | 'pc' | 'trade' | 'starter', shop?: string) {
    const at = screen === 'trade' || screen === 'starter' ? this.eventAhead() : null;
    this.scene.pause();
    const pos = at ? eventPos(at) : null;
    this.scene.launch('menu', { screen, at: pos ? { x: pos.x, y: pos.y } : undefined, shop });
  }

  // ---- personas, carteles y objetos del mapa ----
  private drawEvents() {
    for (const e of this.map.events ?? []) {
      const sprite = 'sprite' in e ? e.sprite : undefined;
      if (sprite) {
        const tex = `bw.${sprite}`;
        makeCharacterAnims(this, tex);
        const dir = ('dir' in e && e.dir) || 'down';
        const at = eventPos(e);
        const s = this.add.sprite(px(at.x), py(at.y), tex, DIR_ROW[at.dir ?? dir] * 4).setOrigin(0.5, 1).setScale(S).setDepth(py(at.y) + 0.1);
        this.eventObjs.set(e, s);
        // Quien está en el agua (los nadadores de las rutas del mar) va nadando: solo se le ve de cintura para arriba,
        // con una onda alrededor.
        if (tileAt(this.map, at.x, at.y) === 'water') {
          s.setCrop(0, 0, s.frame.width, s.frame.height - 13).setY(s.y + 7 * S);
          const ripple = this.add.graphics().setDepth(py(at.y) + 0.15);
          ripple.lineStyle(S, 0xf0f8ff, 0.9); ripple.strokeEllipse(px(at.x), py(at.y) - 3 * S, 18 * S, 6 * S);
          ripple.lineStyle(S, 0x9fd0f0, 0.7); ripple.strokeEllipse(px(at.x), py(at.y) - 3 * S, 24 * S, 9 * S);
          this.tweens.add({ targets: ripple, alpha: 0.4, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.inOut' });
        }
        if (e.type === 'npc' || e.type === 'gift' || e.type === 'quest' || e.type === 'questStep') this.people.set(e, { x: at.x, y: at.y, nextLook: 0 });
        // Quien encarga una misión lleva un bocadillo encima: «!» si aún no te la ha dado, «?» mientras está en curso.
        if (e.type === 'quest') {
          const mark = this.add.container(px(at.x), py(at.y) - TS * 1.2).setDepth(py(at.y) + 0.2).setScale(S);
          const bang = this.add.graphics();
          bang.fillStyle(0x3a2a00, 1); bang.fillRoundedRect(-6, -17, 12, 16, 3);
          bang.fillStyle(0xffe070, 1); bang.fillRoundedRect(-5, -16, 10, 14, 3);
          bang.fillStyle(0x3a2a00, 1); bang.fillRect(-1, -14, 2, 7); bang.fillRect(-1, -5, 2, 2);
          const dots = this.add.graphics();
          dots.fillStyle(0x30384a, 1); dots.fillRoundedRect(-7, -13, 14, 10, 3);
          dots.fillStyle(0xf0f4ff, 1); dots.fillRoundedRect(-6, -12, 12, 8, 3);
          dots.fillStyle(0x30384a, 1); for (const dx of [-4, -1, 2]) dots.fillRect(dx, -9, 2, 2);
          mark.add([bang, dots]);
          this.tweens.add({ targets: mark, y: mark.y - 4, yoyo: true, repeat: -1, duration: 500, ease: 'Sine.inOut' });
          this.questMarks.set(e, mark);
        }
      } else if (e.type === 'sign') {
        const g = this.add.graphics().setDepth(py(e.y)).setScale(S).setPosition(e.x * TS, e.y * TS);
        g.fillStyle(0x6b4a2b, 1); g.fillRect(7, 8, 2, 8);
        g.fillStyle(0xc8a060, 1); g.fillRect(2, 2, 12, 8);
        g.lineStyle(1, 0x6b4a2b, 1); g.strokeRect(2, 2, 12, 8);
        if (this.map.interior) g.setVisible(false); // en casa son cuadros de la pared
        this.eventObjs.set(e, g);
      } else if (e.type === 'item' && e.hidden) {
        // Objeto escondido: un destello de vez en cuando delata dónde está.
        const g = this.add.graphics().setDepth(py(e.y) + 1).setPosition(px(e.x), py(e.y) - TS / 2).setAlpha(0);
        g.fillStyle(0xffffff, 1);
        g.fillRect(-1, -7, 2, 14); g.fillRect(-7, -1, 14, 2);
        g.fillStyle(0xfff6a0, 1); g.fillRect(-2, -2, 4, 4);
        this.tweens.add({ targets: g, alpha: 1, scale: { from: 0.4, to: 1.1 }, yoyo: true, duration: 260, repeat: -1, repeatDelay: 2600 + Math.random() * 2400, ease: 'Sine.out' });
        this.eventObjs.set(e, g);
      } else if (e.type === 'item') {
        // La Ball del suelo: la de su tipo si es una Poké Ball, dorada si es una MT, menta si es de una misión.
        const s = this.add.image(e.x * TS, e.y * TS, 'bw.item-balls', groundFrame(lootOf(e, session.world.lootSeed).item)).setOrigin(0, 0).setScale(S).setDepth(py(e.y));
        this.eventObjs.set(e, s);
      } else if (e.type === 'berry') {
        // Árbol de bayas (16 x 32): con bayas o sin ellas (refreshEvents cambia el fotograma). Se mece un poco.
        const k = Math.max(0, BERRY_TREES.indexOf(e.berry));
        const s = this.add.sprite(px(e.x), py(e.y), 'bw.berrytrees', k * 8 + 4).setOrigin(0.5, 1).setScale(S).setDepth(py(e.y) + 0.1);
        s.setData('berryRow', k * 8);
        this.eventObjs.set(e, s);
      } else if (e.type === 'legend') {
        // Un resplandor dorado que late: algo enorme espera ahí.
        const g = this.add.graphics().setDepth(py(e.y)).setPosition(px(e.x), py(e.y) - TS / 2);
        g.fillStyle(0xfff0a0, 0.35); g.fillCircle(0, 0, 26);
        g.fillStyle(0xffe060, 0.7); g.fillCircle(0, 0, 15);
        g.fillStyle(0xffffff, 1); g.fillCircle(0, 0, 7);
        this.tweens.add({ targets: g, scale: 1.25, alpha: 0.75, yoyo: true, repeat: -1, duration: 900, ease: 'Sine.inOut' });
        this.eventObjs.set(e, g);
      }
    }
    this.refreshEvents();
  }

  /** Quién está y quién no según la historia (condiciones), objetos recogidos y legendarios capturados. */
  private refreshEvents() {
    const flags = session.world.flags;
    for (const [e, o] of this.eventObjs) {
      let on = condOk(e.if, flags);
      if ((e.type === 'item' || e.type === 'legend') && flags[e.id]) on = false;
      if (e.type === 'berry') (o as Phaser.GameObjects.Sprite).setFrame((o.getData('berryRow') as number) + (flags[berryFlag(e.id)] ? 0 : 4));
      if (e.type === 'sign' && this.map.interior) on = false;
      (o as Phaser.GameObjects.Sprite).setVisible(on);
      const mark = this.questMarks.get(e);
      if (mark && e.type === 'quest') {
        const started = !!flags[questStart(e.id)];
        mark.setVisible(on && !flags[e.id]);
        (mark.list[0] as Phaser.GameObjects.Graphics).setVisible(!started);
        (mark.list[1] as Phaser.GameObjects.Graphics).setVisible(started);
      }
    }
    // Barreras e interruptores del gimnasio: solo se redibujan si ha cambiado alguna de sus marcas.
    const key = JSON.stringify(flags);
    if (this.map.theme === 'gym' && key !== this.gymKey) {
      this.gymKey = key;
      this.gymLayer?.destroy();
      this.gymLayer = drawGymSwitches(this, this.map, flags);
    }
  }

  /**
   * Sala a oscuras: todo negro salvo un círculo de luz alrededor del jugador (lo sigue al andar).
   * Un degradado en una textura pequeña y cuatro rectángulos negros alrededor que tapan el resto.
   */
  private makeDark(): Phaser.GameObjects.Container {
    const R = TS * 3.5, size = Math.ceil(R * 2);
    if (!this.textures.exists('dark-hole')) {
      const tex = this.textures.createCanvas('dark-hole', size, size)!;
      const ctx = tex.getContext();
      const grad = ctx.createRadialGradient(size / 2, size / 2, R * 0.45, size / 2, size / 2, R);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.7, 'rgba(0,0,0,0.55)');
      grad.addColorStop(1, 'rgba(0,0,0,0.97)');
      ctx.fillStyle = 'rgba(0,0,0,0.97)';
      ctx.fillRect(0, 0, size, size);
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      tex.refresh();
    }
    const c = this.add.container(0, 0).setDepth(99980);
    const big = 6000;
    c.add(this.add.image(0, 0, 'dark-hole'));
    c.add(this.add.rectangle(0, -size / 2 - big / 2, big * 2, big, 0x000000, 0.97));
    c.add(this.add.rectangle(0, size / 2 + big / 2, big * 2, big, 0x000000, 0.97));
    c.add(this.add.rectangle(-size / 2 - big / 2, 0, big, size, 0x000000, 0.97));
    c.add(this.add.rectangle(size / 2 + big / 2, 0, big, size, 0x000000, 0.97));
    return c;
  }

  private eventAhead(): MapEvent | null {
    const me = this.avatars.get(session.you);
    const p = mePlayer();
    if (!me || !p) return null;
    return reachEvent(this.map, me.x, me.y, p.dir, session.world.flags);
  }

  // ---- jugadores ----
  private syncPlayers(players: PlayerInfo[]) {
    for (const p of players) {
      let a = this.avatars.get(p.id);
      if (!a) {
        const key = characterKey(p.color);
        makeCharacterAnims(this, key);
        makeCharacterAnims(this, characterKey(p.color, true));
        const sprite = this.add.sprite(0, 0, key, DIR_ROW[p.dir] * 4).setOrigin(0.5, 1).setScale(S);
        const lbl = label(this, 0, 0, p.name, 14, C.light, { backgroundColor: '#00000088', padding: { x: 4, y: 1 } }).setOrigin(0.5, 1).setDepth(99999);
        a = { sprite, label: lbl, x: p.x, y: p.y, color: p.color, surf: false };
        this.avatars.set(p.id, a);
        if (p.id === session.you) this.cameras.main.startFollow(sprite, true, 1, 1, 0, TS / 2);
      }
      const here = p.map === this.map.id;
      const mine = p.id === session.you;
      a.sprite.setVisible(here);
      // Los nombres solo hacen falta en cooperativo, sobre el compañero.
      a.label.setVisible(here && !mine && session.mode === 'coop');
      if (mine && this.step) continue;
      a.x = p.x; a.y = p.y;
      if (!this.tweens.isTweening(a.sprite)) {
        a.sprite.setPosition(px(p.x), py(p.y));
        this.idle(a, p.dir);
      }
      a.sprite.setAlpha(p.online ? 1 : 0.35);
      if (here) this.updateSurf(a, p.dir);
      this.sortDepth(a, mine);
      a.label.setText(p.online ? p.name : `${p.name} (desconectado)`);
    }
    this.updateHud();
  }

  /** Sobre el agua, el personaje va montado en su Pokémon (surf). */
  private updateSurf(a: Avatar, dir: Dir) {
    const surf = tileAt(this.map, a.x, a.y) === 'water';
    if (surf === a.surf) return;
    a.surf = surf;
    a.sprite.setTexture(characterKey(a.color, surf), DIR_ROW[dir] * 4);
  }

  /** Al cruzar un arbusto o una roca (con su medalla) se corta o se rompe, con su animación. */
  private clearObstacle(x: number, y: number) {
    const o = this.obstacles.get(`${x},${y}`);
    if (!o) return;
    this.obstacles.delete(`${x},${y}`);
    let f = 0;
    this.time.addEvent({ delay: 70, repeat: 3, callback: () => { f++; if (f < 4) o.setFrame(f * 4); else o.destroy(); } });
  }

  private idle(a: Avatar, dir: Dir) {
    a.sprite.anims.stop();
    a.sprite.setFrame(DIR_ROW[dir] * 4);
  }

  private updateHud() {
    const partner = session.players.find((p) => p.id !== session.you);
    const speed = options.gameSpeed > 1 ? `Avance ×${options.gameSpeed}` : '';
    const coop = session.mode === 'coop' ? `Con ${partner?.name ?? 'tu compañero'}${partner?.online ? '' : ' (esperando)'}` : '';
    const text = [coop, speed].filter(Boolean).join('  ·  ');
    this.hud.setText(text).setVisible(!!text);
    const waiting = session.mode === 'coop' && session.paused;
    this.banner.removeAll(true).setVisible(waiting);
    if (waiting) {
      this.banner.add(windowBox(this.ui, 56, 120, W - 112, 104));
      this.banner.add(label(this.ui, W / 2, 172, partner?.name
        ? `Partida en pausa: esperando a ${partner.name}.\nPuedes moverte; los combates esperan.`
        : 'Esperando a tu compañero...', 20, C.text, { align: 'center' }).setOrigin(0.5));
    }
  }

  private toast(text: string) {
    const c = this.keep(this.ui.add.container(0, 0).setDepth(100002));
    const t = label(this.ui, W - 20, 18, text, 18, C.text).setOrigin(1, 0);
    c.add(windowBox(this.ui, W - t.width - 40, 6, t.width + 34, 40));
    c.add(t);
    this.ui.tweens.add({ targets: c, alpha: 0, delay: 1600, duration: 500, onComplete: () => c.destroy() });
  }

  /** Cartel con el nombre del sitio al llegar (como en los juegos). */
  private showPlaceName() {
    const c = this.keep(this.ui.add.container(0, -60).setDepth(100002));
    const t = label(this.ui, 24, 14, this.map.name, 22, C.text);
    c.add(windowBox(this.ui, 6, 4, Math.max(180, t.width + 40), 46));
    c.add(t);
    this.ui.tweens.add({ targets: c, y: 0, duration: 250, ease: 'Quad.out' });
    this.ui.tweens.add({ targets: c, y: -60, delay: 2200, duration: 250, ease: 'Quad.in', onComplete: () => c.destroy() });
  }

  private static helpShown = false;
  private showHelpOnce() {
    if (WorldScene.helpShown) return;
    WorldScene.helpShown = true;
    const c = this.keep(this.ui.add.container(0, 0).setDepth(100002));
    const keys = options.keys;
    const t = label(this.ui, W / 2, H - 30, `${keys.ok}: hablar  ·  ${keys.back} (mantener): correr  ·  ${keys.menu === 'ENTER' ? 'Enter' : keys.menu}: menú`, 16, C.light).setOrigin(0.5);
    c.add(this.ui.add.rectangle(W / 2, H - 30, t.width + 24, 30, 0x000000, 0.6));
    c.add(t);
    this.ui.tweens.add({ targets: c, alpha: 0, delay: 7000, duration: 800, onComplete: () => c.destroy() });
  }

  /** Día y noche según la hora real del dispositivo (dentro de las casas, no). */
  private updateDayNight() {
    const h = new Date().getHours();
    if (this.map.interior || !options.dayNight || (h >= 7 && h < 19)) this.night.setFillStyle(0x000000, 0);
    else if (h >= 19 && h < 21) this.night.setFillStyle(0xff8030, 0.12);
    else if (h >= 5 && h < 7) this.night.setFillStyle(0x6080ff, 0.12);
    else this.night.setFillStyle(0x101850, 0.38);
  }

  /** El compañero anda con una animación normal (llega su posición por la red). */
  private walkRemote(a: Avatar, x: number, y: number, dir: Dir) {
    a.x = x; a.y = y;
    this.clearObstacle(x, y);
    this.updateSurf(a, dir);
    const far = Math.abs(a.sprite.x - px(x)) + Math.abs(a.sprite.y - py(y)) > TS * 1.5;
    this.tweens.killTweensOf(a.sprite);
    if (far) { a.sprite.setPosition(px(x), py(y)); this.idle(a, dir); this.sortDepth(a, false); return; }
    if (a.sprite.x === px(x) && a.sprite.y === py(y)) { this.idle(a, dir); return; }
    a.sprite.anims.play({ key: `${a.sprite.texture.key}.${dir}`, frameRate: 8 }, true);
    this.sortDepth(a, false, Math.max(y, Math.round(a.sprite.y / TS) - 1));
    this.tweens.add({
      targets: a.sprite, x: px(x), y: py(y), duration: WALK_MS,
      onComplete: () => {
        this.sortDepth(a, false);
        this.time.delayedCall(60, () => { if (!this.tweens.isTweening(a.sprite)) this.idle(a, dir); });
      },
    });
  }

  /** Profundidad según la fila: lo que está más abajo en pantalla se pinta delante (árboles, casas...). */
  private sortDepth(a: Avatar, mine: boolean, row = a.y) {
    a.sprite.setDepth(py(row) + (mine ? 0.5 : 0.25));
  }

  // ---- movimiento por casillas ----
  private dirDown(): Dir | null {
    const c = this.controls;
    // La última dirección pulsada manda si hay dos a la vez.
    if (this.heldDir && c.isDown(this.heldDir)) return this.heldDir;
    return c.isDown('up') ? 'up' : c.isDown('down') ? 'down' : c.isDown('left') ? 'left' : c.isDown('right') ? 'right' : null;
  }

  private running() {
    return this.controls.isDown('back') || this.input.keyboard!.checkDown(this.input.keyboard!.addKey('SHIFT', false));
  }

  private face(dir: Dir) {
    const p = mePlayer()!;
    const me = this.avatars.get(session.you)!;
    if (p.dir !== dir) {
      p.dir = dir;
      session.net.send({ t: 'move', x: me.x, y: me.y, dir });
    }
    me.sprite.setFrame(DIR_ROW[dir] * 4);
  }

  /** Empieza a andar una casilla. `carry`: tiempo sobrante del paso anterior (para no dar tirones). */
  private tryStep(dir: Dir, time: number, carry = 0, slide = false): boolean {
    const me = this.avatars.get(session.you)!;
    const p = mePlayer()!;
    const [dx, dy] = DIRS[dir];
    const nx = me.x + dx, ny = me.y + dy;
    if (!canEnter(this.map, me.x, me.y, nx, ny, session.world.flags)) {
      this.face(dir);
      // Andar contra una pared: pasos en el sitio, como en los juegos.
      me.sprite.setFrame(DIR_ROW[dir] * 4 + (Math.floor(time / 220) % 2 ? 1 : 3));
      return false;
    }
    p.dir = dir; p.x = nx; p.y = ny;
    session.net.send({ t: 'move', x: nx, y: ny, dir });
    this.clearObstacle(nx, ny);
    this.parity = !this.parity;
    const onLedge = tileAt(this.map, me.x, me.y) === LEDGE, toLedge = tileAt(this.map, nx, ny) === LEDGE;
    const hop = toLedge ? 0 : onLedge ? 1 : undefined;
    const ms = hop !== undefined ? WALK_MS * 0.75 : slide ? RUN_MS : this.running() ? RUN_MS : WALK_MS;
    this.step = { fromX: me.x, fromY: me.y, toX: nx, toY: ny, dir, t: carry / ms, ms, hop, slide };
    me.x = nx; me.y = ny;
    if (tileAt(this.map, nx, ny) === 'water') this.updateSurf(me, dir);
    // Al bajar, se pinta delante de lo que hay en la casilla de destino desde el primer momento.
    this.sortDepth(me, true, Math.max(ny, ny - dy));
    return true;
  }

  private advanceStep(delta: number, time: number) {
    const me = this.avatars.get(session.you)!;
    const s = this.step!;
    s.t += (delta * options.gameSpeed) / s.ms;
    const t = Math.min(1, s.t);
    // Salto de bordillo: un arco sobre los dos pasos.
    const lift = s.hop !== undefined ? Math.sin(((s.hop + t) / 2) * Math.PI) * TS * 0.6 : 0;
    // Posiciones enteras: con la cámara siguiendo al personaje, así no tiembla ningún píxel.
    me.sprite.setPosition(Math.round(px(s.fromX + (s.toX - s.fromX) * t)), Math.round(py(s.fromY + (s.toY - s.fromY) * t) - lift));
    me.sprite.setFrame(DIR_ROW[s.dir] * 4 + (!s.slide && t < 0.55 ? (this.parity ? 1 : 3) : 0));
    if (s.t < 1) return;
    const carry = (s.t - 1) * s.ms;
    this.step = null;
    this.sortDepth(me, true);
    const { toX: x, toY: y } = s;
    this.updateSurf(me, s.dir);
    if (warpAt(this.map, x, y)) {
      // El servidor manda al otro mapa; mientras, quieto (con un seguro por si no contesta).
      this.locked = true;
      this.time.delayedCall(1500, () => { this.locked = false; });
      return;
    }
    if (tileAt(this.map, x, y) === LEDGE) { if (this.tryStep('down', time, carry)) return; }
    if (tileAt(this.map, x, y) === this.map.encounterTile) session.net.send({ t: 'grass', x, y });
    // Hielo (se sigue resbalando) y flechas (empujan): el suelo manda, aunque haya un diálogo abierto.
    const forced = forcedStep(this.map, x, y, s.dir, session.world.flags);
    if (forced && this.tryStep(forced, time, carry, true)) return;
    const dir = this.dirDown();
    if (dir && !this.dialog.open && this.tryStep(dir, time, carry)) return;
    me.sprite.setFrame(DIR_ROW[mePlayer()!.dir] * 4);
  }

  private interactAhead(time: number) {
    const e = this.eventAhead();
    if (!e) { this.fieldHint(); return; }
    const p = mePlayer()!;
    // La persona se gira hacia ti al hablarle.
    const obj = this.eventObjs.get(e);
    if (obj instanceof Phaser.GameObjects.Sprite && e.type !== 'heal' && e.type !== 'shop' && e.type !== 'berry') obj.setFrame(DIR_ROW[OPPOSITE[p.dir]] * 4);
    const st = this.people.get(e);
    if (st) st.nextLook = time + 6000;
    const at = eventPos(e);
    session.net.send({ t: 'interact', x: at.x, y: at.y });
    this.busyUntil = time + 300;
  }

  /** Delante de un arbusto, una roca, agua o una pared: qué hace falta para pasar. */
  private fieldHint() {
    const me = this.avatars.get(session.you);
    const p = mePlayer();
    if (!me || !p) return;
    const [dx, dy] = DIRS[p.dir];
    const tile = tileAt(this.map, me.x + dx, me.y + dy);
    const f = FIELD[tile];
    if (!f || tileAt(this.map, me.x, me.y) === tile) return;
    if (tileAt(this.map, me.x, me.y) === BRIDGE) { this.dialog.show(['La barandilla del puente no deja saltar al agua.']); return; }
    if (fieldOpen(tile, session.world.flags)) this.dialog.show([`Con la ${f.name} puedes ${f.verb}. ¡Camina hacia delante!`]);
    else this.dialog.show([`Parece que aquí se podría ${f.verb}...`, `Hace falta la ${f.name}, que se consigue con la medalla ${f.medal}.`]);
  }

  /**
   * Las personas que pasean dan su paso; las que miran a su alrededor se giran de vez en cuando (no si hablas
   * con ellas), y las demás se quedan quietas en su sitio, como en los juegos.
   */
  private updatePeople(time: number) {
    for (const [e, st] of this.people) {
      const s = this.eventObjs.get(e) as Phaser.GameObjects.Sprite | undefined;
      if (!s?.visible) continue;
      const tex = s.texture.key;
      if (e.walk) {
        const at = eventPos(e);
        if (at.x === st.x && at.y === st.y) continue;
        const dir = at.dir ?? 'down';
        st.x = at.x; st.y = at.y;
        s.anims.play(`${tex}.${dir}`, true);
        this.tweens.add({
          targets: s, x: px(at.x), y: py(at.y), duration: 320,
          onUpdate: () => s.setDepth(s.y + 0.1),
          onComplete: () => { s.anims.stop(); s.setFrame(DIR_ROW[dir] * 4); },
        });
        continue;
      }
      if (this.dialog.open || time < st.nextLook) continue;
      if (idleOf(e, this.map.id) === 'still') {
        // Quieta: después de hablar contigo vuelve a mirar a donde miraba.
        if (st.nextLook > 0) s.setFrame(DIR_ROW[('dir' in e && e.dir) || 'down'] * 4);
        st.nextLook = Infinity;
        continue;
      }
      const first = st.nextLook === 0;
      st.nextLook = time + 2500 + Math.random() * 4500;
      if (first) continue;
      const home = ('dir' in e && e.dir) || 'down';
      const dirs = ['down', 'left', 'right', 'up'] as const;
      const dir = Math.random() < 0.5 ? home : dirs[Math.floor(Math.random() * 4)];
      s.setFrame(DIR_ROW[dir] * 4);
    }
  }

  update(time: number, delta: number) {
    this.controls.poll();
    this.updatePeople(time);
    for (const a of this.avatars.values()) a.label.setPosition(a.sprite.x, a.sprite.y - 66);
    if (this.dialog.open) {
      this.dialog.update(this.controls);
      if (this.step) this.advanceStep(delta, time);
      return;
    }
    if (this.controls.pressed('fast')) {
      options.gameSpeed = (options.gameSpeed % 3 + 1) as 1 | 2 | 3;
      saveOptions();
      this.tweens.timeScale = options.gameSpeed;
      this.time.timeScale = options.gameSpeed;
      this.toast(`Velocidad ×${options.gameSpeed}`);
      this.updateHud();
    }
    const me = this.avatars.get(session.you);
    if (!me || !mePlayer()) return;
    if (this.dark) this.dark.setPosition(me.sprite.x, me.sprite.y - TS / 2);
    if (this.step) { this.advanceStep(delta, time); return; }
    if (this.locked) return;
    // Parado sobre una flecha, o en el hielo mirando hacia un sitio libre (al volver de un combate o al girarse): sigue.
    const forced = forcedStep(this.map, me.x, me.y, mePlayer()!.dir, session.world.flags);
    if (forced) { this.tryStep(forced, time, 0, true); return; }
    if (time < this.busyUntil) return;
    const fresh = time > this.quietUntil ? newMon() : null;
    if (fresh) { this.scene.pause(); this.scene.launch('menu', { screen: 'nick', uid: fresh }); return; }
    if (this.controls.pressed('menu')) { this.openMenu(); return; }
    if (this.controls.pressed('ok')) { this.interactAhead(time); return; }

    const dir = this.dirDown();
    if (!dir) {
      if (this.heldDir) me.sprite.setFrame(DIR_ROW[mePlayer()!.dir] * 4);
      this.heldDir = null;
      return;
    }
    if (dir !== this.heldDir) {
      // Nueva pulsación: si mira hacia otro lado, primero solo se gira.
      this.heldDir = dir;
      this.heldSince = time;
      this.turnedOnPress = mePlayer()!.dir !== dir;
      if (this.turnedOnPress) { this.face(dir); return; }
    }
    if (this.turnedOnPress && time - this.heldSince < TURN_MS) return;
    this.tryStep(dir, time);
  }
}
