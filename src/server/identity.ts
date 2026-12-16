// Identidad sin registro: cada jugador tiene una clave secreta (su "código de jugador").
// - La clave nunca se envía a otros jugadores ni se guarda en las salas.
// - En las salas se usa un id público derivado de la clave.
// - La lista de partidas del jugador vive en un Durable Object cuyo nombre también se deriva de la clave.

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const KEY_RE = /^[A-Za-z0-9-]{20,64}$/;
export const ROOM_RE = /^(solo|pair)-[0-9a-f]{24}$/;
export const CODE_RE = /^[0-9]{6}$/;

/** Id público que ven los demás jugadores. */
export const publicId = async (key: string) => 'p_' + (await sha256Hex('public:' + key)).slice(0, 16);

/** Nombre del Durable Object con el índice de partidas del jugador. */
export const indexName = async (key: string) => 'idx:' + (await sha256Hex('index:' + key));

/** Partida de un jugador en solitario: una por jugador. */
export const soloRoom = async (pub: string) => 'solo-' + (await sha256Hex('solo:' + pub)).slice(0, 24);

/** Partida cooperativa: una por pareja, sea quien sea quien cree el código. */
export async function pairRoom(a: string, b: string): Promise<string> {
  const [x, y] = [a, b].sort();
  return 'pair-' + (await sha256Hex(`pair:${x}|${y}`)).slice(0, 24);
}

/** Código de sala de 6 dígitos. */
export function randomCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(6, '0');
}
