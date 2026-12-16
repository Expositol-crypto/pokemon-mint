// Traduce el registro del simulador (protocolo de Showdown) a frases en español.
import { ES, moveName, speciesName } from '../shared/content';

const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const STATS: Record<string, string> = {
  atk: 'el Ataque', def: 'la Defensa', spa: 'el Ataque Especial', spd: 'la Defensa Especial',
  spe: 'la Velocidad', accuracy: 'la Precisión', evasion: 'la Evasión',
};
const STATUS: Record<string, string> = {
  par: 'está paralizado', brn: 'se ha quemado', psn: 'ha sido envenenado', tox: 'ha sido gravemente envenenado',
  slp: 'se ha dormido', frz: 'se ha congelado',
};

export interface Who { side: 0 | 1; slot: number; name: string }

/** "p2a: Patrat" -> { side: 1, slot: 0, name: "el Patrat salvaje" } */
export function who(ident: string): Who {
  const m = ident.match(/^p([12])([ab]): (.+)$/);
  if (!m) return { side: 0, slot: 0, name: ident };
  const side = (Number(m[1]) - 1) as 0 | 1;
  const n = speciesName(toId(m[3]));
  return { side, slot: m[2] === 'a' ? 0 : 1, name: side === 1 ? `${n} salvaje` : n };
}

export function describe(line: string): string | null {
  const parts = line.split('|').slice(1);
  const [cmd, a, b] = parts;
  switch (cmd) {
    case 'switch': return who(a).side === 1 ? `¡Ha aparecido ${who(a).name}!` : `¡Adelante, ${who(a).name}!`;
    case 'move': return `¡${cap(who(a).name)} usó ${moveName(toId(b))}!`;
    case '-supereffective': return '¡Es súper eficaz!';
    case '-resisted': return 'No es muy eficaz...';
    case '-crit': return '¡Un golpe crítico!';
    case '-miss': return `¡${cap(who(a).name)} ha fallado!`;
    case '-fail': return '¡Pero ha fallado!';
    case '-immune': return `No afecta a ${who(a).name}...`;
    case 'faint': return `¡${cap(who(a).name)} se ha debilitado!`;
    case '-status': return `¡${cap(who(a).name)} ${STATUS[b] ?? 'ha cambiado de estado'}!`;
    case 'cant': return b === 'par' ? `¡${cap(who(a).name)} está paralizado y no se puede mover!` : `¡${cap(who(a).name)} no se puede mover!`;
    case '-unboost': return `¡Ha bajado ${STATS[b] ?? b} de ${who(a).name}!`;
    case '-boost': return `¡Ha subido ${STATS[b] ?? b} de ${who(a).name}!`;
    case 'win': return a === 'Jugadores' ? '¡Habéis ganado el combate!' : 'Vuestro equipo se ha debilitado...';
    case '-message': return a;
    case '-activate': case '-ability': case '-item': case '-start': case '-end':
      return null;
    default: return null;
  }
}

export function typeName(t: string) { return ES.types[t] ?? t; }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
