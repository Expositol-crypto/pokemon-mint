import { SERVER } from './config';

/**
 * Instalar el juego desde la web (Edge o Chrome): queda como una app, con su icono y su propia
 * ventana, sin descargar el .exe y sin el aviso de Windows (SmartScreen) de las apps sin firmar.
 * Comparte las partidas con la web porque es la misma página.
 */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallPrompt | null = null;
let changed = () => {};

// La app de escritorio (SERVER apunta al servidor publicado) ya está instalada: no ofrece nada.
if (!SERVER) {
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    offer = ev as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    changed();
  });
}

/** El navegador deja instalar el juego ahora mismo. */
export const canInstall = () => offer != null;

/** Avisa cuando cambia `canInstall()`. */
export function onInstallChange(fn: () => void) {
  changed = fn;
}

/** Abre el aviso del navegador para instalar. Devuelve si se ha instalado. */
export async function install(): Promise<boolean> {
  const ev = offer;
  if (!ev) return false;
  // El aviso solo se puede abrir una vez: si se cancela, el navegador vuelve a ofrecerlo más tarde.
  offer = null;
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  return outcome === 'accepted';
}
