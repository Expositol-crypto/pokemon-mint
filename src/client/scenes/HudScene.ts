import Phaser from 'phaser';
import { uiCamera } from '../ui/kit';

/**
 * Capa de interfaz encima del mapa (diálogos, avisos, nombre del sitio). El mapa se ve a 640x480
 * sin ampliar y la interfaz a 1,25x, así que van en escenas distintas. El mapa (WorldScene) es
 * quien crea y borra lo que hay aquí.
 */
export class HudScene extends Phaser.Scene {
  constructor() { super({ key: 'hud', active: true }); }
  create() { uiCamera(this); }
}
