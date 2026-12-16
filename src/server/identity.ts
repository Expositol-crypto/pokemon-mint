// Identidad sin registro: cada jugador tiene una clave secreta (su "código de jugador").
// - La clave nunca se envía a otros jugadores ni se guarda en las salas.
// - En las salas se usa un id público derivado de la clave.
// - La lista de partidas del jugador vive en un Durable Object cuyo nombre también se deriva de la clave.

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const KEY_RE = /^[A-Za-z0-9-]{20,64}$/;

/** Id público que ven los demás jugadores. */
export const publicId = async (key: string) => 'p_' + (await sha256Hex('public:' + key)).slice(0, 16);

/** Nombre del Durable Object con el índice de partidas del jugador. */
export const indexName = async (key: string) => 'idx:' + (await sha256Hex('index:' + key));
