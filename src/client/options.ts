// Opciones de este dispositivo (se guardan en el navegador o en la app, no en la partida).
export interface Options {
  textSpeed: 0 | 1 | 2 | 3;        // lento, normal, rápido, instantáneo
  gameSpeed: 1 | 2 | 3;            // avance rápido (tecla Q)
  animatedSprites: boolean;
  dayNight: boolean;
  hints: boolean;                  // indicar la eficacia de los movimientos en combate
  keys: { ok: string; back: string; menu: string; fast: string };
}

const KEY = 'mint.options';
export const DEFAULT_OPTIONS: Options = {
  textSpeed: 1, gameSpeed: 1, animatedSprites: true, dayNight: true, hints: true,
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

/** Milisegundos por letra al escribir un diálogo. */
export const TEXT_MS = [45, 25, 10, 0];
