import Phaser from 'phaser';
import { decompressFrames, parseGIF } from 'gifuct-js';

// Sprites de combate animados estilo 5.ª generación (Negro/Blanco) para todas las generaciones,
// servidos por el repositorio público de PokéAPI. Los de la 6.ª generación en adelante son
// fan-made (Smogon Sprite Project y el pack "Animated Pokémon Sprites"): créditos en CREDITOS.md.
const REPO = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const ANIMATED = `${REPO}/other/showdown`;
const MAX_SHEET = 4096; // ancho máximo de la hoja de fotogramas (límite seguro de texturas)

const pending = new Map<string, Promise<boolean>>();

/**
 * Carga el sprite de combate de un Pokémon como textura de Phaser con su animación `key`.
 * Si no hay sprite animado (algunos Pokémon de 9.ª gen.), usa la imagen fija.
 */
export function loadBattleSprite(scene: Phaser.Scene, key: string, num: number, back: boolean, shiny = false): Promise<boolean> {
  if (scene.textures.exists(key)) return Promise.resolve(true);
  let p = pending.get(key);
  if (!p) {
    const dir = `${back ? 'back/' : ''}${shiny ? 'shiny/' : ''}`;
    p = loadGif(scene, key, `${ANIMATED}/${dir}${num}.gif`)
      .catch(() => loadStatic(scene, key, `${REPO}/${dir}${num}.png`))
      .catch(() => false)
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

async function loadGif(scene: Phaser.Scene, key: string, url: string): Promise<boolean> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  const gif = parseGIF(await r.arrayBuffer());
  const frames = decompressFrames(gif, true);
  if (!frames.length) throw new Error('GIF vacío');
  const W = gif.lsd.width, H = gif.lsd.height;
  const cols = Math.max(1, Math.floor(MAX_SHEET / W));
  const sheet = document.createElement('canvas');
  sheet.width = Math.min(frames.length, cols) * W;
  sheet.height = Math.ceil(frames.length / cols) * H;
  const out = sheet.getContext('2d')!;

  // Composición fotograma a fotograma respetando el modo de borrado del GIF.
  const comp = document.createElement('canvas');
  comp.width = W; comp.height = H;
  const g = comp.getContext('2d')!;
  const patch = document.createElement('canvas');
  const pg = patch.getContext('2d')!;
  let restore: ImageData | null = null;

  frames.forEach((f, i) => {
    const { left, top, width, height } = f.dims;
    if (f.disposalType === 3) restore = g.getImageData(0, 0, W, H);
    patch.width = width; patch.height = height;
    pg.putImageData(new ImageData(new Uint8ClampedArray(f.patch), width, height), 0, 0);
    g.drawImage(patch, left, top);
    out.drawImage(comp, (i % cols) * W, Math.floor(i / cols) * H);
    if (f.disposalType === 2) g.clearRect(left, top, width, height);
    else if (f.disposalType === 3 && restore) { g.putImageData(restore, 0, 0); restore = null; }
  });

  if (scene.textures.exists(key)) return true;
  const tex = scene.textures.addCanvas(key, sheet)!;
  frames.forEach((_, i) => tex.add(i, 0, (i % cols) * W, Math.floor(i / cols) * H, W, H));
  if (!scene.anims.exists(key)) {
    scene.anims.create({
      key,
      frames: frames.map((f, i) => ({ key, frame: i, duration: f.delay > 0 ? f.delay : 100 })),
      repeat: -1,
    });
  }
  return true;
}

function loadStatic(scene: Phaser.Scene, key: string, url: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      if (!scene.textures.exists(key)) scene.textures.addImage(key, im);
      resolve(true);
    };
    im.onerror = () => reject(new Error('sin sprite'));
    im.src = url;
  });
}

/** Pone en `sprite` el sprite cargado y arranca su animación (si la tiene). */
export function showBattleSprite(sprite: Phaser.GameObjects.Sprite, key: string, animate = true) {
  if (!sprite.scene || !sprite.scene.textures.exists(key)) return;
  sprite.setTexture(key, sprite.scene.anims.exists(key) ? 0 : undefined).setVisible(true);
  if (animate && sprite.scene.anims.exists(key)) sprite.play(key);
}

/** Clave de textura del sprite de combate de un Pokémon. */
export const spriteKey = (num: number, back: boolean, shiny = false) => `bs.${back ? 'back' : 'front'}${shiny ? '.shiny' : ''}.${num}`;
