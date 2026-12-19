// Traduce el registro del simulador (protocolo de Showdown) a frases en español.
// Los Pokémon entran en el simulador con su uid como mote: resolve() lo convierte en su especie.
import { moveName, speciesName, typeName as tn } from '../shared/content';

const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const STATS: Record<string, string> = {
  atk: 'el Ataque', def: 'la Defensa', spa: 'el Ataque Especial', spd: 'la Defensa Especial',
  spe: 'la Velocidad', accuracy: 'la Precisión', evasion: 'la Evasión',
};
const STATUS: Record<string, string> = {
  par: 'está paralizado', brn: 'se ha quemado', psn: 'ha sido envenenado', tox: 'ha sido gravemente envenenado',
  slp: 'se ha dormido', frz: 'se ha congelado',
};
const CURE: Record<string, string> = {
  par: 'ya no está paralizado', brn: 'ya no está quemado', psn: 'ya no está envenenado', tox: 'ya no está envenenado',
  slp: 'se ha despertado', frz: 'se ha descongelado',
};

/** Tiempo atmosférico: [al empezar, en cada turno]. */
const WEATHER: Record<string, [string, string]> = {
  raindance: ['¡Ha empezado a llover!', 'Sigue lloviendo.'],
  primordialsea: ['¡Ha empezado a diluviar!', 'Sigue diluviando.'],
  sunnyday: ['¡El sol pega fuerte!', 'El sol sigue pegando fuerte.'],
  desolateland: ['¡El sol abrasa!', 'El sol sigue abrasando.'],
  sandstorm: ['¡Se ha levantado una tormenta de arena!', 'La tormenta de arena sopla con fuerza.'],
  hail: ['¡Ha empezado a granizar!', 'Sigue granizando.'],
  snow: ['¡Ha empezado a nevar!', 'Sigue nevando.'],
  snowscape: ['¡Ha empezado a nevar!', 'Sigue nevando.'],
};

export interface Who { side: 0 | 1; slot: number; uid: string; name: string }

let resolver: (uid: string) => { species: string; nickname?: string } | undefined = () => undefined;
let foeLabel = 'salvaje';
/** El combate dice cómo se llama cada uid y si el rival es salvaje o de un entrenador. */
export function setResolver(fn: (uid: string) => { species: string; nickname?: string } | undefined, trainer: string | null) {
  resolver = fn;
  foeLabel = trainer ? `de ${trainer}` : 'salvaje';
}

/** "p2a: 3f9a..." -> { side: 1, slot: 0, name: "Patrat salvaje" } */
export function who(ident: string): Who {
  const m = ident.match(/^p([12])([ab])?: (.+)$/);
  if (!m) return { side: 0, slot: 0, uid: '', name: ident };
  const side = (Number(m[1]) - 1) as 0 | 1;
  const r = resolver(m[3]);
  const n = r?.nickname || speciesName(r?.species ?? toId(m[3]));
  return { side, slot: m[2] === 'b' ? 1 : m[2] === 'a' ? 0 : -1, uid: m[3], name: side === 1 ? `${n} ${foeLabel}` : n };
}

export function describe(line: string): string | null {
  const parts = line.split('|').slice(1);
  const [cmd, a, b] = parts;
  switch (cmd) {
    case 'switch': case 'drag': return who(a).side === 1 ? (foeLabel === 'salvaje' ? `¡Ha aparecido ${who(a).name}!` : `¡Sale ${who(a).name}!`) : `¡Adelante, ${who(a).name}!`;
    case 'move': return `¡${cap(who(a).name)} ha usado ${moveName(toId(b))}!`;
    case '-supereffective': return '¡Es súper eficaz!';
    case '-resisted': return 'No es muy eficaz...';
    case '-crit': return '¡Un golpe crítico!';
    case '-miss': return `¡${cap(who(a).name)} ha fallado!`;
    case '-fail': return '¡Pero ha fallado!';
    case '-immune': return `No afecta a ${who(a).name}...`;
    case 'faint': return `¡${cap(who(a).name)} se ha debilitado!`;
    case '-status': return `¡${cap(who(a).name)} ${STATUS[b] ?? 'ha cambiado de estado'}!`;
    case '-curestatus': return `¡${cap(who(a).name)} ${CURE[b] ?? 'se ha curado'}!`;
    case 'cant': return b === 'par' ? `¡${cap(who(a).name)} está paralizado y no se puede mover!` : b === 'slp' ? `${cap(who(a).name)} está dormido.` : b === 'frz' ? `${cap(who(a).name)} está congelado.` : `¡${cap(who(a).name)} no se puede mover!`;
    case '-unboost': return `¡Ha bajado ${STATS[b] ?? b} de ${who(a).name}!`;
    case '-boost': return `¡Ha subido ${STATS[b] ?? b} de ${who(a).name}!`;
    case 'win': return a === 'Jugadores' ? '¡Habéis ganado el combate!' : 'Vuestro equipo se ha debilitado...';
    case '-message': return a.replace(/\[\[|\]\]/g, '');
    case '-weather': {
      if (a === 'none') return 'El tiempo ha vuelto a la normalidad.';
      const up = parts.includes('[upkeep]');
      const w = WEATHER[toId(a)];
      return w ? w[up ? 1 : 0] : null;
    }
    default: return null;
  }
}

export const typeName = tn;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
