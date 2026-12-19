// Opciones de este dispositivo (se guardan en el navegador o en la app, no en la partida).
export interface Options {
  textSpeed: 0 | 1 | 2 | 3;        // lento, normal, rápido, instantáneo
  gameSpeed: 1 | 2 | 3;            // avance rápido (tecla Q), solo fuera de los combates
  /** Velocidad de los combates (aparte del avance rápido): 0 lenta, 1 normal, 2 rápida. */
  battleSpeed: 0 | 1 | 2;
  /** Texto de combate: pasa solo (con tiempo para leerlo) o espera a que pulses Aceptar. */
  battleText: 'auto' | 'press';
  /** Animaciones de los ataques. */
  battleAnims: boolean;
  animatedSprites: boolean;
  dayNight: boolean;
  hints: boolean;                  // indicar la eficacia de los movimientos en combate
  keys: { ok: string; back: string; menu: string; fast: string };
  /** Distancia de la cámara: 0 lejos, 1 media, 2 normal, 3 cerca. */
  zoom: 0 | 1 | 2 | 3;
}

const KEY = 'mint.options';
export const DEFAULT_OPTIONS: Options = {
  textSpeed: 1, gameSpeed: 1, battleSpeed: 1, battleText: 'auto', battleAnims: true, animatedSprites: true, dayNight: true, hints: true, zoom: 2,
  keys: { ok: 'Z', back: 'X', menu: 'ENTER', fast: 'Q' },
};

export const options: Options = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...DEFAULT_OPTIONS, ...raw, keys: { ...DEFAULT_OPTIONS.keys, ...(raw.keys ?? {}) } };
  } catch { return { ...DEFAULT_OPTIONS }; }
})();

export function saveOptions() {
  localStorage.setItem(KEY, JSON.stringify(options));
}

/** Multiplicador de cada velocidad de combate y su nombre. */
export const BATTLE_SPEEDS = [0.65, 1, 1.8];
export const BATTLE_SPEED_NAMES = ['Lenta', 'Normal', 'Rápida'];

/** Milisegundos por letra al escribir un diálogo. */
export const TEXT_MS = [45, 25, 10, 0];
/** Zoom de la cámara para cada distancia (múltiplos que mantienen el pixel art nítido). */
export const ZOOMS = [0.5, 0.75, 1, 1.5];
export const ZOOM_NAMES = ['Lejos', 'Media', 'Normal', 'Cerca'];
