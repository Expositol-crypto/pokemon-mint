import Phaser from 'phaser';
import { options } from '../options';

export type Btn = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'menu' | 'fast';

/**
 * Teclado y mando juntos. Teclas fijas: flechas y WASD para moverse, Espacio también acepta,
 * Esc y Retroceso también cancelan. Aceptar, Cancelar, Menú y Avance rápido se pueden cambiar en Opciones.
 * Mando: cruceta o stick, A acepta, B cancela, Start abre el menú, R avance rápido.
 */
export class Controls {
  private keys = new Map<string, Phaser.Input.Keyboard.Key>();
  private prevPad: Record<string, boolean> = {};
  private padNow: Record<string, boolean> = {};

  constructor(private scene: Phaser.Scene) {}

  private key(name: string) {
    let k = this.keys.get(name);
    if (!k) {
      k = this.scene.input.keyboard!.addKey(name, false);
      this.keys.set(name, k);
    }
    return k;
  }

  private bindings(b: Btn): string[] {
    switch (b) {
      case 'up': return ['UP', 'W'];
      case 'down': return ['DOWN', 'S'];
      case 'left': return ['LEFT', 'A'];
      case 'right': return ['RIGHT', 'D'];
      case 'ok': return [options.keys.ok, 'SPACE', ...(options.keys.menu === 'ENTER' ? [] : ['ENTER'])];
      case 'back': return [options.keys.back, 'ESC', 'BACKSPACE'];
      case 'menu': return [options.keys.menu, 'M'];
      case 'fast': return [options.keys.fast];
    }
  }

  /** Llamar una vez por fotograma antes de consultar. */
  poll() {
    this.prevPad = this.padNow;
    const pad = this.scene.input.gamepad?.pad1;
    const ax = pad?.leftStick.x ?? 0, ay = pad?.leftStick.y ?? 0;
    this.padNow = pad ? {
      up: pad.up || ay < -0.5, down: pad.down || ay > 0.5, left: pad.left || ax < -0.5, right: pad.right || ax > 0.5,
      ok: pad.A, back: pad.B, menu: !!pad.buttons[9]?.pressed, fast: pad.R1 > 0.5,
    } : {};
  }

  isDown(b: Btn): boolean {
    return this.bindings(b).some((k) => this.key(k).isDown) || !!this.padNow[b];
  }

  /** Se acaba de pulsar (una vez por pulsación). */
  pressed(b: Btn): boolean {
    let hit = false;
    for (const k of this.bindings(b)) if (Phaser.Input.Keyboard.JustDown(this.key(k))) hit = true;
    if (this.padNow[b] && !this.prevPad[b]) hit = true;
    return hit;
  }

  /** Dirección pulsada (con repetición al mantener, para listas). */
  private held: Partial<Record<Btn, number>> = {};
  repeat(b: Btn, time: number): boolean {
    if (!this.isDown(b)) { delete this.held[b]; return false; }
    const t = this.held[b];
    if (t === undefined) { this.held[b] = time + 300; return true; }
    if (time >= t) { this.held[b] = time + 90; return true; }
    return false;
  }
}
