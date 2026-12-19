// Animaciones de los ataques y de lo que pasa en combate (estados, subidas de características, curas, tiempo...).
// Todo se dibuja con formas y partículas hechas con código (sin gráficos de otros juegos): cada tipo tiene su
// efecto (llamas, burbujas, rayos, hojas, esquirlas de hielo, ondas psíquicas...) y cambia según la categoría:
// los físicos embisten y golpean, los especiales lanzan algo desde el atacante y los de estado brillan.
// Cada función devuelve cuánto dura (en ms, ya con la velocidad de combate) para esperar antes de seguir.
import Phaser from 'phaser';
import { TYPE_COLORS } from './dex';
import { FONT, H, W } from './ui/kit';

/** Un Pokémon en pantalla: su centro, su alto y de qué lado está (0 el tuyo, 1 el rival). */
export interface FxMon { x: number; y: number; h: number; side: 0 | 1; sprite?: Phaser.GameObjects.Sprite }
export interface FxMove { type: string; cat: 'Physical' | 'Special' | 'Status'; power: number; target: string }

const DEPTH = 8;
const SELF_TARGETS = new Set(['self', 'allySide', 'adjacentAllyOrSelf', 'allies', 'allyTeam', 'adjacentAlly']);

/** Texturas de las partículas (blancas, se tiñen con el color de cada tipo). Se hacen una vez. */
export function fxTextures(scene: Phaser.Scene) {
  if (scene.textures.exists('fx.dot')) return;
  const g = scene.add.graphics().setVisible(false);
  const make = (key: string, w: number, h: number, draw: () => void) => { g.clear(); draw(); g.generateTexture(key, w, h); };
  const V = (x: number, y: number) => new Phaser.Math.Vector2(x, y);
  make('fx.dot', 8, 8, () => { g.fillStyle(0xffffff, 1); g.fillCircle(4, 4, 4); });
  make('fx.glow', 48, 48, () => { for (let r = 24; r > 0; r -= 2) { g.fillStyle(0xffffff, 0.05 + ((24 - r) / 24) * 0.14); g.fillCircle(24, 24, r); } });
  make('fx.star', 24, 24, () => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints([V(12, 0), V(15, 9), V(24, 12), V(15, 15), V(12, 24), V(9, 15), V(0, 12), V(9, 9)], true);
  });
  make('fx.burst', 40, 40, () => {
    g.fillStyle(0xffffff, 1);
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 9 : 20; pts.push(V(20 + Math.cos(a) * r, 20 + Math.sin(a) * r)); }
    g.fillPoints(pts, true);
  });
  // Esfera de energía (Bola Sombra, Esfera Aural...): borde oscuro, cuerpo y brillo.
  make('fx.orb', 28, 28, () => {
    g.fillStyle(0x909090, 1); g.fillCircle(14, 14, 14);
    g.fillStyle(0xffffff, 1); g.fillCircle(14, 14, 11);
    g.fillStyle(0xe8e8e8, 1); g.fillCircle(15, 15, 7);
  });
  make('fx.ring', 64, 64, () => { g.lineStyle(4, 0xffffff, 1); g.strokeCircle(32, 32, 29); });
  make('fx.leaf', 14, 8, () => { g.fillStyle(0xffffff, 1); g.fillEllipse(7, 4, 14, 7); g.fillStyle(0xcccccc, 1); g.fillRect(1, 3.5, 12, 1); });
  make('fx.shard', 8, 18, () => { g.fillStyle(0xffffff, 1); g.fillPoints([V(4, 0), V(8, 9), V(4, 18), V(0, 9)], true); });
  // La llama ya va con sus colores (rojo por fuera, naranja y amarillo por dentro): no se tiñe.
  make('fx.flame', 14, 20, () => {
    g.fillStyle(0xd83818, 1); g.fillCircle(7, 13, 7); g.fillTriangle(0.5, 12, 13.5, 12, 7, 0);
    g.fillStyle(0xf88820, 1); g.fillCircle(7, 14, 5); g.fillTriangle(2.5, 13, 11.5, 13, 7, 4);
    g.fillStyle(0xf8e050, 1); g.fillCircle(7, 15, 2.6);
  });
  make('fx.bubble', 14, 14, () => {
    g.fillStyle(0xffffff, 0.35); g.fillCircle(7, 7, 6.5);
    g.lineStyle(1.5, 0xffffff, 1); g.strokeCircle(7, 7, 6);
    g.fillStyle(0xffffff, 1); g.fillCircle(4.5, 4.5, 1.8);
  });
  make('fx.rock', 18, 16, () => {
    g.fillStyle(0x7a6a52, 1); g.fillPoints([V(3, 2), V(12, 0), V(18, 6), V(15, 15), V(4, 16), V(0, 8)], true);
    g.fillStyle(0xa89878, 1); g.fillPoints([V(4, 3), V(11, 2), V(14, 6), V(8, 8), V(3, 8)], true);
  });
  make('fx.slash', 48, 6, () => { g.fillStyle(0xffffff, 1); g.fillPoints([V(0, 3), V(24, 0), V(48, 3), V(24, 6)], true); });
  make('fx.arrow', 14, 16, () => { g.fillStyle(0xffffff, 1); g.fillTriangle(7, 0, 0, 8, 14, 8); g.fillRect(4, 8, 6, 8); });
  make('fx.note', 12, 12, () => { g.fillStyle(0xffffff, 1); g.fillCircle(4, 9, 3); g.fillRect(6, 0, 2, 9); g.fillRect(6, 0, 5, 2); });
  g.destroy();
}

/** Ayudante con la escena y la velocidad: todas las duraciones se dividen entre la velocidad de combate. */
class Fx {
  constructor(readonly s: Phaser.Scene, readonly speed: number) {}
  ms(n: number) { return n / this.speed; }
  img(key: string, x: number, y: number, tint?: number, scale = 1, add = false) {
    const o = this.s.add.image(x, y, key).setDepth(DEPTH).setScale(scale);
    if (tint !== undefined) o.setTint(tint);
    if (add) o.setBlendMode(Phaser.BlendModes.ADD);
    return o;
  }
  tw(targets: unknown, props: Record<string, unknown>, duration: number, delay = 0, extra: Partial<Phaser.Types.Tweens.TweenBuilderConfig> = {}) {
    this.s.tweens.add({ targets, ...props, duration: this.ms(duration), delay: this.ms(delay), ...extra } as Phaser.Types.Tweens.TweenBuilderConfig);
  }
  later(ms: number, fn: () => void) { this.s.time.delayedCall(this.ms(ms), fn); }
  /** Se mueve hacia el objetivo y vuelve (golpe físico). */
  lunge(u: FxMon, t: FxMon, at = 0, dist = 30) {
    const sp = u.sprite; if (!sp?.active) return;
    const dx = Math.sign(t.x - u.x) * dist, dy = Math.sign(t.y - u.y) * dist * 0.5;
    const x0 = sp.x, y0 = sp.y;
    this.tw(sp, { x: x0 + dx, y: y0 + dy }, 110, at, { yoyo: true, ease: 'Quad.out', onComplete: () => sp.setPosition(x0, y0) });
  }
  /** El objetivo tiembla de lado a lado. */
  shake(t: FxMon, at = 0, times = 3, amp = 6) {
    const sp = t.sprite; if (!sp?.active) return;
    const x0 = sp.x;
    this.tw(sp, { x: x0 + amp }, 45, at, { yoyo: true, repeat: times, ease: 'Sine.inOut', onComplete: () => sp.setX(x0) });
  }
  /** Destello blanco del sprite al recibir el golpe. */
  blink(t: FxMon, at = 0, times = 2) {
    const sp = t.sprite; if (!sp?.active) return;
    for (let i = 0; i < times; i++) {
      this.later(at + i * 110, () => { if (sp.active) sp.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL); });
      this.later(at + i * 110 + 55, () => { if (sp.active) sp.clearTint(); });
    }
  }
  /** Estallido del impacto: estrella, anillo y chispas que salen. */
  hit(t: FxMon, color: number, at = 0, size = 1, dx = 0, dy = 0) {
    this.later(at, () => {
      const x = t.x + dx, y = t.y + dy;
      const b = this.img('fx.burst', x, y, color, 0.3 * size);
      this.tw(b, { scale: 2.2 * size, alpha: 0, angle: 40 }, 300, 0, { ease: 'Quad.out', onComplete: () => b.destroy() });
      const w = this.img('fx.burst', x, y, 0xffffff, 0.2 * size);
      this.tw(w, { scale: 1.3 * size, alpha: 0, angle: -30 }, 230, 0, { ease: 'Quad.out', onComplete: () => w.destroy() });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
        const d = this.img('fx.dot', x, y, color, 1.3);
        this.tw(d, { x: x + Math.cos(a) * 60 * size, y: y + Math.sin(a) * 60 * size, alpha: 0, scale: 0.3 }, 340, 0, { ease: 'Quad.out', onComplete: () => d.destroy() });
      }
    });
  }
  /** Partículas que salen del atacante y llegan al objetivo (en arco si `arc`). */
  projectile(u: FxMon, t: FxMon, key: string, tint: number | undefined, at = 0, o: { count?: number; gap?: number; travel?: number; arc?: number; spin?: boolean; scale?: number; spread?: number; add?: boolean } = {}) {
    const n = o.count ?? 1, gap = o.gap ?? 60, travel = o.travel ?? 320, arc = o.arc ?? 0, spread = o.spread ?? 10;
    for (let i = 0; i < n; i++) {
      this.later(at + i * gap, () => {
        const jx = (Math.random() - 0.5) * spread, jy = (Math.random() - 0.5) * spread;
        const p = this.img(key, u.x, u.y, tint, (o.scale ?? 1) * 1.4, o.add ?? false);
        const sx = u.x, sy = u.y, ex = t.x + jx, ey = t.y + jy;
        p.setRotation(Math.atan2(ey - sy, ex - sx));
        this.s.tweens.addCounter({
          from: 0, to: 1, duration: this.ms(travel),
          onUpdate: (tw) => {
            const k = tw.getValue() ?? 0;
            p.setPosition(sx + (ex - sx) * k, sy + (ey - sy) * k - Math.sin(k * Math.PI) * arc);
            if (o.spin) p.setAngle(k * 540);
          },
          onComplete: () => { this.tw(p, { alpha: 0, scale: (o.scale ?? 1) * 1.6 }, 120, 0, { onComplete: () => p.destroy() }); },
        });
      });
    }
    return at + (n - 1) * gap + travel;
  }
  /** Rayo recto del atacante al objetivo que crece, brilla y se apaga. */
  beam(u: FxMon, t: FxMon, color: number, at = 0, width = 14, hold = 260) {
    this.later(at, () => {
      const len = Phaser.Math.Distance.Between(u.x, u.y, t.x, t.y), ang = Math.atan2(t.y - u.y, t.x - u.x);
      const dark = Phaser.Display.Color.IntegerToColor(color);
      const edge = Phaser.Display.Color.GetColor(dark.red * 0.6, dark.green * 0.6, dark.blue * 0.6);
      const rim = this.s.add.rectangle(u.x, u.y, len, width + 6, edge, 1).setOrigin(0, 0.5).setRotation(ang).setDepth(DEPTH).setScale(0, 1);
      const outer = this.s.add.rectangle(u.x, u.y, len, width, color, 1).setOrigin(0, 0.5).setRotation(ang).setDepth(DEPTH).setScale(0, 1);
      const core = this.s.add.rectangle(u.x, u.y, len, width * 0.35, 0xffffff, 1).setOrigin(0, 0.5).setRotation(ang).setDepth(DEPTH).setScale(0, 1);
      const start = this.img('fx.glow', u.x, u.y, color, 1.2);
      const end = this.img('fx.burst', t.x, t.y, color, 0.1);
      this.tw([rim, outer, core], { scaleX: 1 }, 170, 0, { ease: 'Quad.out' });
      this.tw([rim, outer], { scaleY: 1.4 }, 90, 170, { yoyo: true, repeat: 1 });
      this.tw(end, { scale: 1.6, angle: 90 }, 200, 150, { yoyo: true, hold: this.ms(Math.max(0, hold - 150)) });
      this.tw([rim, outer, core, start, end], { alpha: 0, scaleY: 0.2 }, 160, 170 + hold, { onComplete: () => { rim.destroy(); outer.destroy(); core.destroy(); start.destroy(); end.destroy(); } });
    });
    return at + 170 + hold + 160;
  }
  /** Rayo eléctrico en zigzag que cae desde arriba sobre el objetivo. */
  bolt(t: FxMon, at = 0, color = 0xf8e048) {
    this.later(at, () => {
      const g = this.s.add.graphics().setDepth(DEPTH);
      const pts: Phaser.Math.Vector2[] = [];
      let x = t.x + (Math.random() - 0.5) * 30;
      for (let y = t.y - 170; y < t.y; y += 17) { pts.push(new Phaser.Math.Vector2(x, y)); x += (Math.random() - 0.5) * 26; }
      pts.push(new Phaser.Math.Vector2(t.x, t.y));
      g.lineStyle(9, 0xc89010, 0.9); g.strokePoints(pts);
      g.lineStyle(6, color, 1); g.strokePoints(pts);
      g.lineStyle(2, 0xffffff, 1); g.strokePoints(pts);
      this.tw(g, { alpha: 0 }, 70, 60, { yoyo: true, repeat: 1, onComplete: () => g.destroy() });
    });
    return at + 300;
  }
  /** Cosas que caen desde arriba sobre el objetivo (rocas, granizo, estrellas...). */
  rain(t: FxMon, key: string, tint: number | undefined, at = 0, count = 6, o: { scale?: number; spin?: boolean; gap?: number; add?: boolean } = {}) {
    const gap = o.gap ?? 70;
    for (let i = 0; i < count; i++) {
      this.later(at + i * gap, () => {
        const x = t.x + (Math.random() - 0.5) * 70, y = t.y + (Math.random() - 0.5) * 30;
        const p = this.img(key, x + 20, y - 150, tint, o.scale ?? 1, o.add ?? false);
        this.tw(p, { x, y, ...(o.spin ? { angle: 270 } : {}) }, 260, 0, { ease: 'Quad.in', onComplete: () => { this.tw(p, { alpha: 0, scale: (o.scale ?? 1) * 1.4 }, 140, 0, { onComplete: () => p.destroy() }); } });
      });
    }
    return at + (count - 1) * gap + 400;
  }
  /** Partículas que suben desde los pies (curas, mejoras, quemaduras...). */
  rise(t: FxMon, key: string, tint: number | undefined, at = 0, count = 8, o: { scale?: number; up?: boolean; gap?: number; add?: boolean } = {}) {
    const up = o.up ?? true, gap = o.gap ?? 55;
    for (let i = 0; i < count; i++) {
      this.later(at + i * gap, () => {
        const x = t.x + (Math.random() - 0.5) * 56;
        const y0 = up ? t.y + t.h * 0.4 : t.y - t.h * 0.5, y1 = up ? t.y - t.h * 0.6 : t.y + t.h * 0.4;
        const p = this.img(key, x, y0, tint, (o.scale ?? 1) * 1.3, o.add ?? false);
        if (key === 'fx.arrow' && !up) p.setFlipY(true);
        this.tw(p, { y: y1, alpha: { from: 1, to: 0 } }, 520, 0, { ease: 'Sine.out', onComplete: () => p.destroy() });
      });
    }
    return at + (count - 1) * gap + 520;
  }
  /** Anillos que se agrandan alrededor del objetivo (ondas psíquicas, sonido, aura...). */
  rings(t: FxMon, tint: number, at = 0, count = 3, o: { from?: number; to?: number; gap?: number } = {}) {
    const gap = o.gap ?? 130;
    for (let i = 0; i < count; i++) {
      this.later(at + i * gap, () => {
        const r = this.img('fx.ring', t.x, t.y, tint, o.from ?? 0.3, true);
        this.tw(r, { scale: o.to ?? 1.8, alpha: 0 }, 420, 0, { ease: 'Quad.out', onComplete: () => r.destroy() });
      });
    }
    return at + (count - 1) * gap + 420;
  }
  /** Partículas girando alrededor del objetivo, cada vez más cerca. */
  swirl(t: FxMon, key: string, tint: number, at = 0, count = 8, dur = 520) {
    for (let i = 0; i < count; i++) {
      this.later(at, () => {
        const p = this.img(key, t.x, t.y, tint, 0.9);
        const a0 = (i / count) * Math.PI * 2;
        this.s.tweens.addCounter({
          from: 0, to: 1, duration: this.ms(dur),
          onUpdate: (tw) => { const k = tw.getValue() ?? 0; const a = a0 + k * Math.PI * 3, r = 50 * (1 - k * 0.8); p.setPosition(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r * 0.6); },
          onComplete: () => p.destroy(),
        });
      });
    }
    return at + dur;
  }
  /** Zarpazos o tajos cruzados sobre el objetivo. */
  slashes(t: FxMon, tint: number, at = 0, count = 2) {
    for (let i = 0; i < count; i++) {
      this.later(at + i * 110, () => {
        const ang = i % 2 ? -35 : 35;
        const p = this.img('fx.slash', t.x + (i - (count - 1) / 2) * 12, t.y + (i % 2 ? 6 : -6), tint, 1, true).setAngle(ang).setScale(0, 1.4);
        this.tw(p, { scaleX: 1.6 }, 110, 0, { ease: 'Quad.out', onComplete: () => this.tw(p, { alpha: 0 }, 150, 0, { onComplete: () => p.destroy() }) });
      });
    }
    return at + (count - 1) * 110 + 260;
  }
  /** Estallido de partículas desde el objetivo hacia fuera (llamas, hojas, burbujas, esquirlas...). */
  scatter(t: FxMon, key: string, tint: number | undefined, at = 0, count = 10, dist = 60, o: { up?: number; scale?: number; spin?: boolean; add?: boolean } = {}) {
    this.later(at, () => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const p = this.img(key, t.x, t.y, tint, (o.scale ?? 1) * 1.4 * (0.7 + Math.random() * 0.5), o.add ?? false);
        this.tw(p, { x: t.x + Math.cos(a) * dist * 1.3, y: t.y + Math.sin(a) * dist * 0.7 - (o.up ?? 0), alpha: 0, ...(o.spin ? { angle: 360 } : {}) }, 420, 0, { ease: 'Quad.out', onComplete: () => p.destroy() });
      }
    });
    return at + 420;
  }
  /** Fondo teñido (sin tapar a los Pokémon): oscuro para Siniestro y Fantasma, rosa para Psíquico... */
  backdrop(color: number, alpha: number, at = 0, hold = 300) {
    this.later(at, () => {
      const r = this.s.add.rectangle(0, 0, W, H, color, alpha).setOrigin(0).setDepth(1).setAlpha(0);
      this.tw(r, { alpha: 1 }, 140, 0);
      this.tw(r, { alpha: 0 }, 200, 140 + hold, { onComplete: () => r.destroy() });
    });
    return at + 140 + hold + 200;
  }
  /** Destello de toda la pantalla. */
  flash(color: number, at = 0, alpha = 0.55, dur = 180) {
    this.later(at, () => {
      const r = this.s.add.rectangle(0, 0, W, H, color, alpha).setOrigin(0).setDepth(9);
      this.tw(r, { alpha: 0 }, dur, 0, { onComplete: () => r.destroy() });
    });
    return at + dur;
  }
  quake(at = 0, dur = 300, k = 0.008) { this.later(at, () => this.s.cameras.main.shake(this.ms(dur), k)); return at + dur; }
}


/** El golpe en sí (impacto, temblor y destello) con el color del tipo. Devuelve cuándo acaba. */
function strike(f: Fx, t: FxMon, color: number, at: number, big: boolean) {
  f.hit(t, color, at, big ? 1.3 : 1);
  f.shake(t, at, big ? 4 : 3, big ? 8 : 6);
  f.blink(t, at);
  if (big) f.quake(at, 260, 0.006);
  return at + 380;
}

/** Ataque de un Pokémon. `targets` vacío o un movimiento de apoyo: el efecto va sobre el propio Pokémon. */
export function playMove(scene: Phaser.Scene, mv: FxMove, user: FxMon, targets: FxMon[], speed: number): number {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  const c = TYPE_COLORS[mv.type] ?? 0xffffff;
  const big = mv.power >= 90;
  const selfMove = SELF_TARGETS.has(mv.target) || !targets.length;
  if (mv.cat === 'Status' || selfMove) {
    if (selfMove || mv.cat === 'Status' && !targets.length) {
      // Apoyo: aura del color del tipo y brillos que suben.
      const a = f.rings(user, c, 0, 2, { from: 1.4, to: 0.3 });
      const b = f.rise(user, 'fx.star', c, 120, 8, { scale: 0.6 });
      f.later(0, () => { const g = f.img('fx.glow', user.x, user.y, c, 2.2, true).setAlpha(0); f.tw(g, { alpha: 0.9 }, 200, 0, { yoyo: true, hold: f.ms(200), onComplete: () => g.destroy() }); });
      return Math.max(a, b) + 100;
    }
    // De estado contra el rival: polvo, ondas o chispas del color del tipo.
    let end = 0;
    for (const t of targets) {
      if (mv.type === 'Electric') { end = f.projectile(user, t, 'fx.star', c, 0, { count: 5, gap: 50, travel: 260, spin: true, scale: 0.6 }); f.scatter(t, 'fx.star', c, end - 40, 6, 36, { scale: 0.5 }); }
      else if (['Normal', 'Fairy', 'Psychic', 'Dark', 'Ghost'].includes(mv.type)) { end = f.rings(t, c, 0, 3); if (mv.type === 'Ghost' || mv.type === 'Dark') f.backdrop(0x100818, 0.55, 0, 400); if (mv.type === 'Normal') f.projectile(user, t, 'fx.note', c, 0, { count: 4, gap: 80, travel: 380, arc: 20, scale: 1.2 }); }
      else end = f.projectile(user, t, mv.type === 'Grass' || mv.type === 'Bug' ? 'fx.dot' : 'fx.bubble', c, 0, { count: 8, gap: 40, travel: 360, arc: 30, spread: 30, scale: 0.8 }) + 60;
      f.later(end - 80, () => f.shake(t, 0, 1, 3));
    }
    return end + 120;
  }
  const phys = mv.cat === 'Physical';
  let end = 0;
  targets.forEach((t, i) => {
    const at = i * 90;
    let hitAt = at;
    if (phys) {
      // Físico: embiste y golpea; el golpe lleva el efecto de su tipo.
      if (mv.type === 'Flying') { f.lunge(user, t, at, 44); hitAt = at + 110; f.slashes(t, 0xffffff, hitAt, 2); }
      else if (mv.type === 'Rock') { hitAt = f.rain(t, 'fx.rock', undefined, at, big ? 7 : 5, { spin: true, scale: 1.1 }) - 200; }
      else if (mv.type === 'Ground') { f.quake(at, 420, 0.01); f.rise(t, 'fx.dot', 0xb89060, at, 10, { scale: 1.4, add: false }); hitAt = at + 260; }
      else if (mv.type === 'Ghost') { if (user.sprite?.active) f.tw(user.sprite, { alpha: 0.2 }, 140, at, { yoyo: true, hold: f.ms(220) }); f.backdrop(0x100818, 0.55, at, 360); hitAt = at + 260; }
      else { f.lunge(user, t, at); hitAt = at + 110; }
      switch (mv.type) {
        case 'Fire': f.scatter(t, 'fx.flame', undefined, hitAt, 10, 50, { up: 20 }); break;
        case 'Water': f.scatter(t, 'fx.bubble', c, hitAt, 10, 56); break;
        case 'Electric': f.scatter(t, 'fx.star', 0xf8e048, hitAt, 8, 48, { scale: 0.7, spin: true }); f.bolt(t, hitAt); break;
        case 'Grass': f.scatter(t, 'fx.leaf', 0x58c040, hitAt, 10, 60, { spin: true, add: false }); break;
        case 'Ice': f.scatter(t, 'fx.shard', 0xb8f0ff, hitAt, 8, 52, { spin: true }); break;
        case 'Fighting': f.hit(t, c, hitAt + 120, 0.8, -14, -10); f.hit(t, c, hitAt + 240, 0.8, 12, 8); break;
        case 'Bug': f.slashes(t, c, hitAt, 2); break;
        case 'Dark': f.backdrop(0x080810, 0.6, at, 380); f.slashes(t, 0xb070ff, hitAt, 3); break;
        case 'Dragon': f.slashes(t, c, hitAt, 2); f.swirl(t, 'fx.dot', 0x9060ff, hitAt, 6, 380); break;
        case 'Steel': f.scatter(t, 'fx.star', 0xe0e8f8, hitAt, 6, 44, { scale: 0.8 }); f.flash(0xffffff, hitAt, 0.35); break;
        case 'Fairy': f.scatter(t, 'fx.star', 0xffb0d0, hitAt, 8, 50, { scale: 0.7, spin: true }); break;
        case 'Psychic': f.rings(t, c, hitAt, 2); break;
        case 'Poison': f.scatter(t, 'fx.bubble', 0xb050c0, hitAt, 8, 46, { up: 10 }); break;
        default: break;
      }
      end = Math.max(end, strike(f, t, c, hitAt, big), mv.type === 'Fighting' ? hitAt + 520 : 0);
      return;
    }
    // Especial: algo sale del atacante y llega al objetivo.
    switch (mv.type) {
      case 'Fire':
        hitAt = f.projectile(user, t, 'fx.flame', undefined, at, { count: big ? 10 : 6, gap: 40, travel: 300, scale: 1.1, spread: 18 });
        f.scatter(t, 'fx.flame', undefined, hitAt - 60, big ? 14 : 9, big ? 70 : 50, { up: 26 });
        if (big) f.backdrop(0xff6010, 0.25, at, 500);
        break;
      case 'Water':
        hitAt = big ? f.beam(user, t, 0x4890f0, at, 16, 300) - 200 : f.projectile(user, t, 'fx.bubble', c, at, { count: 9, gap: 35, travel: 300, spread: 22, arc: 14 });
        f.scatter(t, 'fx.bubble', 0x90c8ff, hitAt - 40, 10, 54);
        break;
      case 'Electric':
        f.flash(0xf8f0a0, at, 0.4);
        f.bolt(t, at + 40); if (big) { f.bolt(t, at + 160); f.bolt(t, at + 280); }
        hitAt = at + (big ? 330 : 120);
        f.scatter(t, 'fx.star', 0xf8e048, hitAt, 8, 50, { scale: 0.6, spin: true });
        break;
      case 'Grass':
        hitAt = big ? f.beam(user, t, 0x78e050, at + 200, 18, 300) - 200 : f.projectile(user, t, 'fx.leaf', 0x60c840, at, { count: 8, gap: 45, travel: 340, spin: true, arc: 30, spread: 24, add: false });
        if (big) f.rise(user, 'fx.star', 0xf8f080, at, 6, { scale: 0.6 });
        f.scatter(t, 'fx.leaf', 0x58c040, hitAt - 40, 8, 50, { spin: true, add: false });
        break;
      case 'Ice':
        hitAt = big ? f.beam(user, t, 0xa8f0ff, at, 14, 300) - 200 : f.projectile(user, t, 'fx.shard', 0xc8f4ff, at, { count: 7, gap: 45, travel: 300, spread: 16 });
        f.scatter(t, 'fx.shard', 0xe0f8ff, hitAt - 40, 10, 54, { spin: true });
        if (big) f.rain(t, 'fx.dot', 0xffffff, at + 100, 10, { gap: 40, scale: 0.7, add: true });
        break;
      case 'Psychic':
        f.backdrop(0xf060a0, 0.3, at, 520);
        hitAt = f.rings(t, c, at, big ? 5 : 3) - 300;
        if (t.sprite?.active) f.tw(t.sprite, { scaleX: t.sprite.scaleX * 1.12 }, 120, at + 100, { yoyo: true, repeat: 2 });
        break;
      case 'Ghost':
        f.backdrop(0x100818, 0.6, at, 520);
        hitAt = f.projectile(user, t, 'fx.orb', 0x6838a8, at + 120, { count: 1, travel: 420, scale: 1, arc: 10 });
        f.projectile(user, t, 'fx.glow', 0x9060e0, at + 120, { count: 1, travel: 420, scale: 1.2, arc: 10, add: true });
        f.scatter(t, 'fx.dot', 0xa070e0, hitAt - 40, 10, 50);
        break;
      case 'Dark':
        f.backdrop(0x080810, 0.6, at, 520);
        hitAt = f.rings(user, 0x6040a0, at, 3, { from: 0.4, to: 3.2 }) - 200;
        break;
      case 'Dragon':
        f.swirl(user, 'fx.dot', 0x9060ff, at, 8, 360);
        hitAt = f.beam(user, t, 0x7040f0, at + 320, 16, 260) - 200;
        f.scatter(t, 'fx.star', 0xc0a0ff, hitAt, 8, 50, { scale: 0.6 });
        break;
      case 'Fairy':
        f.swirl(t, 'fx.star', 0xffb0d0, at, 10, 560);
        hitAt = at + 420;
        f.rise(t, 'fx.star', 0xffe0f0, at + 200, 6, { scale: 0.5 });
        break;
      case 'Poison':
        hitAt = f.projectile(user, t, 'fx.bubble', 0xa040b0, at, { count: 8, gap: 45, travel: 380, arc: 50, spread: 24 });
        f.rise(t, 'fx.bubble', 0xc060d0, hitAt - 60, 6);
        break;
      case 'Ground':
        f.quake(at, 500, 0.012);
        f.rise(t, 'fx.rock', 0xffffff, at + 60, big ? 9 : 6, { add: false, gap: 45 });
        hitAt = at + 250;
        break;
      case 'Rock':
        hitAt = f.projectile(user, t, 'fx.rock', 0xffffff, at, { count: big ? 6 : 4, gap: 60, travel: 340, spin: true, arc: 40, add: false }) - 100;
        break;
      case 'Fighting':
        hitAt = f.projectile(user, t, 'fx.orb', 0x4880ff, at, { count: 1, travel: 380, scale: 0.9 });
        f.projectile(user, t, 'fx.glow', 0x80b0ff, at, { count: 1, travel: 380, scale: 1.1, add: true });
        f.scatter(t, 'fx.dot', 0x90c0ff, hitAt - 40, 10, 54);
        break;
      case 'Flying':
        f.slashes(t, 0xffffff, at + 80, 3);
        hitAt = f.projectile(user, t, 'fx.ring', 0xe0f0ff, at, { count: 3, gap: 90, travel: 300, scale: 0.5 }) - 80;
        break;
      case 'Bug':
        hitAt = f.rings(user, c, at, 3, { from: 0.4, to: 2.6 }) - 200;
        f.projectile(user, t, 'fx.dot', 0xc0e040, at, { count: 10, gap: 30, travel: 320, arc: 24, spread: 30, scale: 0.7 });
        break;
      case 'Steel':
        hitAt = f.beam(user, t, 0xd0d8f0, at, 12, 220) - 160;
        f.flash(0xffffff, hitAt, 0.4);
        break;
      default:
        hitAt = big ? f.beam(user, t, 0xf8c060, at + 150, 18, 320) - 200 : f.projectile(user, t, 'fx.orb', 0xfff0d0, at, { count: 1, travel: 340, scale: 0.7 });
        if (big) f.rise(user, 'fx.dot', 0xfff0c0, at, 8, { up: true });
        break;
    }
    end = Math.max(end, strike(f, t, c, hitAt, big));
  });
  return end + 80;
}

/** Sube (flechas rojizas hacia arriba) o baja (flechas azules hacia abajo) una característica. */
export function playBoost(scene: Phaser.Scene, t: FxMon, up: boolean, speed: number) {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  const color = up ? 0xf88040 : 0x4890f0;
  f.later(0, () => { const g = f.img('fx.glow', t.x, t.y, color, 2.2, true).setAlpha(0); f.tw(g, { alpha: 0.8 }, 180, 0, { yoyo: true, hold: f.ms(260), onComplete: () => g.destroy() }); });
  return f.rise(t, 'fx.arrow', color, 0, 9, { up, gap: 45 });
}

/** Al coger un estado: chispas (parálisis), llamas (quemadura), burbujas (veneno), «Z» (sueño) o hielo. */
export function playStatus(scene: Phaser.Scene, t: FxMon, status: string, speed: number) {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  switch (status) {
    case 'par': f.bolt(t, 0); f.scatter(t, 'fx.star', 0xf8e048, 60, 8, 44, { scale: 0.6, spin: true }); return f.rise(t, 'fx.star', 0xf8e048, 120, 5, { scale: 0.5 });
    case 'brn': f.shake(t, 0, 2, 4); return f.rise(t, 'fx.flame', undefined, 0, 10, { scale: 1 });
    case 'psn': case 'tox': return f.rise(t, 'fx.bubble', 0xb050c0, 0, 9);
    case 'frz': {
      const sp = t.sprite;
      if (sp?.active) { sp.setTint(0x90d0ff); f.later(600, () => sp.active && sp.clearTint()); }
      f.scatter(t, 'fx.shard', 0xe0f8ff, 0, 10, 40, { spin: true });
      return 640;
    }
    case 'slp': {
      for (let i = 0; i < 3; i++) {
        f.later(i * 180, () => {
          const z = scene.add.text(t.x + 10 + i * 10, t.y - 10, 'Z', { ...FONT, fontSize: `${18 + i * 4}px`, color: '#ffffff', stroke: '#304080', strokeThickness: 4 }).setDepth(DEPTH);
          f.tw(z, { x: z.x + 24, y: z.y - 40, alpha: 0 }, 600, 0, { onComplete: () => z.destroy() });
        });
      }
      return 960;
    }
    default: return 0;
  }
}

/** Curación: brillos verdes que suben y un halo. */
export function playHeal(scene: Phaser.Scene, t: FxMon, speed: number) {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  f.later(0, () => { const g = f.img('fx.glow', t.x, t.y, 0x60f080, 2, true).setAlpha(0); f.tw(g, { alpha: 0.8 }, 180, 0, { yoyo: true, hold: f.ms(220), onComplete: () => g.destroy() }); });
  return f.rise(t, 'fx.star', 0x90ffb0, 0, 8, { scale: 0.6 });
}

/** Golpe crítico: destello blanco de la pantalla. */
export function playCrit(scene: Phaser.Scene, speed: number) {
  const f = new Fx(scene, speed);
  return f.flash(0xffffff, 0, 0.6, 220);
}

/** Sale un Pokémon: la Poké Ball se abre con un destello y el Pokémon aparece creciendo. */
export function playSendOut(scene: Phaser.Scene, t: FxMon, speed: number) {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  const sp = t.sprite;
  f.later(0, () => {
    const w = f.img('fx.glow', t.x, t.y, 0xffffff, 0.4, true);
    f.tw(w, { scale: 2.6, alpha: 0 }, 320, 0, { onComplete: () => w.destroy() });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = f.img('fx.star', t.x, t.y, 0xfff0a0, 0.5, true);
      f.tw(s, { x: t.x + Math.cos(a) * 54, y: t.y + Math.sin(a) * 40, alpha: 0, angle: 180 }, 380, 0, { onComplete: () => s.destroy() });
    }
  });
  if (sp) {
    const sx = sp.scaleX, sy = sp.scaleY;
    sp.setScale(sx * 0.1, sy * 0.1).setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    f.tw(sp, { scaleX: sx, scaleY: sy }, 260, 40, { ease: 'Back.out', onComplete: () => sp.active && sp.clearTint() });
  }
  return 420;
}

/** El tiempo del combate: lluvia, sol, tormenta de arena o granizo/nieve. */
export function playWeather(scene: Phaser.Scene, weather: string, speed: number) {
  fxTextures(scene);
  const f = new Fx(scene, speed);
  const w = weather.toLowerCase();
  if (w.includes('rain')) {
    for (let i = 0; i < 40; i++) f.later(i * 18, () => {
      const x = Math.random() * (W + 120), d = scene.add.rectangle(x, -20, 2, 14, 0x90b8ff, 0.8).setDepth(DEPTH).setAngle(20);
      f.tw(d, { x: x - 90, y: H * 0.8 }, 420, 0, { onComplete: () => d.destroy() });
    });
    return 1150;
  }
  if (w.includes('sun')) return f.backdrop(0xffc040, 0.3, 0, 600);
  if (w.includes('sand')) {
    for (let i = 0; i < 36; i++) f.later(i * 20, () => {
      const y = Math.random() * H * 0.8, d = f.img('fx.dot', -10, y, 0xd0a860, 0.6 + Math.random() * 0.6);
      f.tw(d, { x: W + 20, y: y + 40 }, 480, 0, { onComplete: () => d.destroy() });
    });
    return 1200;
  }
  if (w.includes('hail') || w.includes('snow')) {
    for (let i = 0; i < 30; i++) f.later(i * 25, () => {
      const x = Math.random() * W, d = f.img('fx.dot', x, -10, 0xffffff, 0.5 + Math.random() * 0.6, true);
      f.tw(d, { x: x - 40, y: H * 0.8 }, 700, 0, { onComplete: () => d.destroy() });
    });
    return 1450;
  }
  return 0;
}
