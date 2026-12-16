// En la web el servidor es el mismo sitio. La app de escritorio se compila con
// VITE_SERVER_URL apuntando al juego publicado, para usar las mismas partidas en la nube.
export const SERVER = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/$/, '');
export const IS_APP = SERVER !== '';

export function wsUrl(path: string): string {
  const base = SERVER || location.origin;
  return base.replace(/^http/, 'ws') + path;
}
