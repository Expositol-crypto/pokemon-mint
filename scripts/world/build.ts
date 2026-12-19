// Genera la región de Naipa: ciudades, rutas, cuevas, Centros, gimnasios, la Liga y sus encuentros.
// Los mapas hechos a mano (Pueblo Barajas, Ruta 1 y sus casas) no se tocan. El resultado son archivos
// JSON normales en content/maps y content/encounters, más el índice src/shared/maps.gen.ts.
// Es determinista (misma semilla, mismos mapas): se puede volver a ejecutar tras cambiar algo aquí.
// Uso: npx tsx scripts/world/build.ts (con --rutas, además, un resumen de cada ruta; ver docs/rutas.md)
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Dex } from '@pkmn/sim';
import names from '../../content/data/names.json';
import progression from '../../content/progression.json';
import itemsData from '../../content/items.json';
import { STORY, type CityStory, type RouteKind } from './story';
import { GYM_LAYOUTS, GYM_SOLID, GYM_TILES } from './gyms';
import { BUILDINGS, TB, TOWNS, TOWN_LEGEND, TOWN_SOLID, barrio } from './towns';
import { district } from './districts';

type Dir = 'up' | 'down' | 'left' | 'right';
type Side = 'N' | 'S' | 'E' | 'W';
interface Ev { [k: string]: unknown; type: string; x: number; y: number }
interface Warp { x: number; y: number; to: string; tx: number; ty: number }
interface MapOut {
  id: string; name: string; tileSize: 16; legend: Record<string, string>; solid: string[]; encounterTile: string; encounters: string;
  encounterRate?: number; image?: string; interior?: boolean; theme?: 'cave' | 'gym'; palette?: string; dark?: boolean; season?: string; area?: string; spawn: { x: number; y: number }[];
  objects?: { sprite: string; x: number; y: number }[]; warps: Warp[]; events: Ev[]; flyPoint?: { x: number; y: number };
  healPoint?: { x: number; y: number }; rows: string[];
}

const CAPS = progression.levelCaps;
const OUTDOOR_LEGEND = {
  '.': 'grass', ',': 'path', '"': 'tallgrass', T: 'tree', '~': 'water', F: 'flowers', _: 'ledge', H: 'house', D: 'door', B: 'bush', R: 'rock', C: 'climb', '=': 'bridge',
  '|': 'fence', h: 'hedge', K: 'reef',
};
// (reef: roca en el mar; se dibuja agua debajo y la roca encima, como un adorno)
const OUTDOOR_SOLID = ['tree', 'water', 'house', 'fence', 'hedge', 'reef'];
const GENERATED: string[] = [];
const maps: MapOut[] = [];
const encounters: { id: string; name: string; count: number; levels: [number, number]; slots: { species: string; weight: number }[] }[] = [];

// ------------------------------------------------------------------ azar con semilla
let seed = 20261216;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

// ------------------------------------------------------------------ equipos
const ES_SPECIES = names.species as Record<string, string>;
const ES_MOVES = names.moves as Record<string, string>;
const BANNED = new Set(['dratini', 'larvitar', 'bagon', 'beldum', 'gible', 'deino', 'goomy', 'jangmoo', 'dreepy', 'frigibax']);
function lineBase(id: string): string {
  let sp = Dex.species.get(id);
  while (sp.prevo) sp = Dex.species.get(sp.prevo);
  return sp.id;
}
const POOL = Dex.species.all().filter((s) => s.num >= 1 && s.num <= 1025 && !s.forme && ES_SPECIES[s.id] && !s.tags.length
  && !['Restricted Legendary', 'Sub-Legendary', 'Mythical'].some((t) => (s.tags as string[]).includes(t)));
const stageOf = (id: string) => { let n = 1, sp = Dex.species.get(id); while (sp.prevo) { n++; sp = Dex.species.get(sp.prevo); } return n; };
/** ¿Tiene sentido este Pokémon a este nivel? (ni demasiado evolucionado ni sin evolucionar). */
function fits(id: string, level: number, allowPseudo: boolean): boolean {
  const sp = Dex.species.get(id);
  if (!allowPseudo && BANNED.has(lineBase(id))) return false;
  const bst = Object.values(sp.baseStats).reduce((a, b) => a + b, 0);
  if (sp.prevo) {
    const need = sp.evoLevel ?? (stageOf(id) === 3 ? 40 : 28);
    if (level < need) return false;
  }
  for (const e of sp.evos) {
    const ev = Dex.species.get(e);
    if (!ev.exists || ev.num > 1025) continue;
    const at = ev.evoLevel ?? (stageOf(ev.id) === 3 ? 40 : 30);
    if (level >= at + 6) return false;
  }
  if (level < 20 && bst > 430) return false;
  if (level < 35 && bst > 500) return false;
  return true;
}
function speciesFor(types: string[], level: number, n: number, allowPseudo = false, avoid: string[] = []): string[] {
  const cands = POOL.filter((s) => (types.length === 0 || s.types.some((t) => types.includes(t))) && fits(s.id, level, allowPseudo) && !avoid.includes(s.id));
  const out: string[] = [];
  const bases = new Set<string>();
  for (let tries = 0; out.length < n && tries < 400; tries++) {
    const s = pick(cands.length ? cands : POOL);
    if (bases.has(lineBase(s.id))) continue;
    bases.add(lineBase(s.id));
    out.push(s.id);
  }
  return out;
}
function learnset(id: string): Record<string, string[]> {
  const sp = Dex.species.get(id);
  return Dex.data.Learnsets[sp.id]?.learnset ?? (sp.changesFrom ? Dex.data.Learnsets[Dex.toID(sp.changesFrom)]?.learnset : undefined) ?? {};
}
/** Movimientos con cabeza: los dos mejores con STAB, el mejor de otro tipo y uno de apoyo. */
function smartMoves(id: string, level: number, tms: boolean): string[] {
  const sp = Dex.species.get(id);
  const ls = learnset(id);
  const ok: string[] = [];
  for (const [move, how] of Object.entries(ls)) {
    const m = Dex.moves.get(move);
    if (!m.exists || m.isNonstandard || !ES_MOVES[m.id] || m.isZ || m.isMax) continue;
    const byLevel = how.some((h) => { const r = h.match(/^\dL(\d+)$/); return r && Number(r[1]) <= level; });
    const byTm = tms && how.some((h) => /^\dM/.test(h));
    if (byLevel || byTm) ok.push(m.id);
  }
  const score = (mv: string) => {
    const m = Dex.moves.get(mv);
    if (m.category === 'Status') return 0;
    const bad = ['selfdestruct', 'explosion', 'focuspunch', 'hyperbeam', 'gigaimpact', 'solarbeam', 'skyattack', 'futuresight', 'lastresort', 'dreameater', 'belch', 'steelbeam', 'mindblown'];
    if (bad.includes(m.id) || m.flags.charge || m.flags.recharge) return 1;
    const acc = m.accuracy === true ? 100 : m.accuracy;
    return (m.basePower || 60) * (sp.types.includes(m.type) ? 1.5 : 1) * acc / 100 * (m.multihit ? 2 : 1);
  };
  const dmg = ok.filter((m) => score(m) > 1).sort((a, b) => score(b) - score(a));
  const out: string[] = [];
  const stab = dmg.filter((m) => sp.types.includes(Dex.moves.get(m).type));
  for (const m of stab) { if (out.length >= 2) break; if (!out.some((o) => Dex.moves.get(o).type === Dex.moves.get(m).type && out.length === 1 && stab.length > 2)) out.push(m); }
  for (const m of dmg) { if (out.length >= 3) break; if (!out.includes(m) && !out.some((o) => Dex.moves.get(o).type === Dex.moves.get(m).type)) out.push(m); }
  const support = ['protect', 'swordsdance', 'nastyplot', 'calmmind', 'dragondance', 'bulkup', 'willowisp', 'thunderwave', 'toxic', 'recover', 'roost', 'quiverdance', 'shellsmash', 'tailwind', 'trickroom', 'leechseed', 'spore', 'sleeppowder', 'stealthrock'];
  const sup = support.find((m) => ok.includes(m));
  if (sup && out.length < 4) out.push(sup);
  for (const m of dmg) { if (out.length >= 4) break; if (!out.includes(m)) out.push(m); }
  if (!out.length) {
    const lv = Object.entries(ls).filter(([, h]) => h.some((x) => /^\dL/.test(x))).map(([m]) => m).filter((m) => ES_MOVES[m] && Dex.moves.get(m).exists);
    return lv.slice(-4);
  }
  return out.slice(0, 4);
}
type Mon = { species: string; level: number; moves?: string[] };
function team(types: string[], levels: number[], opts: { smart?: boolean; tms?: boolean; pseudo?: boolean; fixed?: string[] } = {}): Mon[] {
  const lvl = Math.max(...levels);
  const sp = opts.fixed ?? speciesFor(types, lvl, levels.length, opts.pseudo);
  return levels.map((level, i) => {
    const s = sp[i % sp.length];
    return opts.smart ? { species: s, level, moves: smartMoves(s, level, !!opts.tms) } : { species: s, level };
  });
}

// ------------------------------------------------------------------ mapas: utilidades
const grid = (w: number, h: number, ch = 'T') => Array.from({ length: h }, () => Array.from({ length: w }, () => ch));
const rows = (g: string[][]) => g.map((r) => r.join(''));
function rect(g: string[][], x0: number, y0: number, x1: number, y1: number, ch: string) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y]?.[x] !== undefined) g[y][x] = ch;
}
const OPP: Record<Side, Side> = { N: 'S', S: 'N', E: 'W', W: 'E' };

// ------------------------------------------------------------------ interiores
const CENTER_ROWS = JSON.parse(readFileSync('content/maps/centro-barajas.json', 'utf8')).rows as string[];
const HOUSE_ROWS = JSON.parse(readFileSync('content/maps/casa-barajas-2.json', 'utf8')).rows as string[];
const GYM_ROWS = [
  '####################', '####################', '####################', '####################',
  '#####..........#####', '#####...........####', '#####...........####', '#####...........####',
  '#####...........####', '#####...........####', '#####..#....#..#####', '#####..#....#..#####',
  '#########...########', '####################', '####################',
];
const LAB_ROWS = [
  '########################', '########################', '########################',
  '###############.########', '#######...#####.....####', '#.......#.#####.....####',
  '#.......#.#####......###', '##.......##.##..#..#####', '#..........#....###.####',
  '#................#..####', '#...................####', '#...................####',
  '#######.################', '########################', '########################',
];
// Laboratorio: se ajustan las casillas que se ven sólidas en la imagen del kit.
LAB_ROWS.splice(0, LAB_ROWS.length,
  '########################', '########################', '########################',
  '########################', '#######...#####....#####', '#####....#.#####.....###',
  '#####....##.####.....###', '#####.....#.####..#..###', '#####.........#.###.####',
  '#####............#..####', '#####...............####', '#####...............####',
  '#######.################', '########################', '########################');

function interior(id: string, name: string, image: string, base: string[], area: string, door: { x: number; y: number }[], back: { to: string; tx: number; ty: number }, events: Ev[], extra: Partial<MapOut> = {}): MapOut {
  const m: MapOut = {
    id, name, tileSize: 16, image, interior: true, area, legend: { '#': 'wall', '.': 'floor', C: 'counter' }, solid: ['wall', 'counter'],
    encounterTile: 'none', encounters: '', spawn: [{ x: door[0].x, y: door[0].y - 1 }, { x: door[door.length - 1].x, y: door[0].y - 1 }],
    warps: door.map((d) => ({ x: d.x, y: d.y, ...back })), events, rows: [...base], ...extra,
  };
  maps.push(m);
  return m;
}

// ------------------------------------------------------------------ ciudades
interface Town { id: string; slug: string; name: string; map: MapOut; exits: Partial<Record<Side, { x: number; y: number }[]>> }
const inward = (side: Side, p: { x: number; y: number }) =>
  side === 'N' ? { x: p.x, y: p.y + 1 } : side === 'S' ? { x: p.x, y: p.y - 1 } : side === 'W' ? { x: p.x + 1, y: p.y } : { x: p.x - 1, y: p.y };

function placeObject(g: string[][], m: MapOut, sprite: string, x: number, y: number) {
  const { w, h, door } = BUILDINGS[sprite];
  rect(g, x, y, x + w - 1, y + h - 1, 'H');
  // Las dos filas de arriba son tejado: se puede pasar por detrás (el tejado tapa al personaje).
  rect(g, x, y, x + w - 1, y + 1, '.');
  for (const d of door) g[y + h - 1][x + d] = 'D';
  m.objects!.push({ sprite, x, y });
  return { x: x + door[0], y: y + h - 1 };
}

/** Lo que dice cada dependiente al hablarle (la tienda se abre después). */
const SHOP_TEXT: Record<string, string> = {
  balls: '¡Ah, eres tú! Desde que me ganaste ya no acaparo nada: ahora vendo las Poké Balls que tenía guardadas.\nCon cada medalla que consigas sacaré Balls nuevas del almacén. ¡Vuelve a menudo!',
  herbolario: 'En mi herbolario hay bayas y hierbas medicinales.\nCuantas más medallas tengas, más variedades te podré traer del campo.',
  mt: 'Aquí se graban las Máquinas Técnicas en papel especial.\nCada medalla que consigas me autoriza a vender MT más potentes.',
  puerto: 'Lo que llega en barco, lo vendo yo: piedras evolutivas y objetos raros de otras regiones.\nCon más medallas, me dejan descargar más cajas en la aduana.',
  boutique: 'Mentas para cambiar el carácter de tus Pokémon y chapas para entrenarlos.\nLos mejores productos los reservo para Entrenadores con muchas medallas.',
  voltio: 'Objetos para que los lleven tus Pokémon: Restos, Cintas, Bandas...\nCon cada medalla nueva, más catálogo. ¡Lo dijo Nerea en su directo!',
  torneo: 'Material de entrenamiento para los torneos: vitaminas, objetos de combate y más.\nLo mejor solo se vende a quien ya tiene muchas medallas.',
};

/** El mostrador de una tienda dentro de una casa: el dependiente vende, y un cartel dice qué hay. */
function shopEvents(shop: string, name: string, clerk = 'npc-dependiente'): Ev[] {
  // Antes de la primera tanda de género, la tienda está cerrada (el dependiente lo dice); después, vende.
  const opens = (itemsData.shops as unknown as Record<string, { tiers: [number, string[]][] }>)[shop]?.tiers[0]?.[0] ?? 0;
  const when = opens ? { if: { flag: `medal.${opens}` } } : {};
  return [
    ...(opens ? [{ type: 'npc', x: 9, y: 4, dir: 'down', sprite: clerk, name, if: { not: `medal.${opens}` },
      text: SHOP_CLOSED[shop] ?? `Aún no tenemos género. Vuelve cuando tengas ${opens} ${opens === 1 ? 'medalla' : 'medallas'}.` }] : []),
    { type: 'shop', shop, x: 9, y: 4, dir: 'down', sprite: clerk, name, text: SHOP_TEXT[shop] ?? '¡Hola! ¿En qué puedo ayudarte?', ...when },
    { type: 'sign', x: 6, y: 2, text: `${name.toUpperCase()}\nLo que se vende aquí cambia con las medallas que tienes.` },
  ];
}

/** Lo que dice el dependiente mientras la tienda está cerrada. */
const SHOP_CLOSED: Record<string, string> = {
  balls: 'Este bazar es de Tomás, el Líder del Gimnasio. Dice que lo abrirá el día que alguien le gane...\nY que entonces venderá las Poké Balls que tiene guardadas.',
};

/** Casas de vecinos para que ningún pueblo se quede con una o dos casas iguales: [sprite, nombre, frase]. */
const NEIGHBOURS: [string, string, string][] = [
  ['npc-senora', 'Vecina', 'Mi casa tiene dos pisos, pero el de arriba está lleno de cajas de cartas. ¡No cabe ni un sobre más!'],
  ['npc-abuelo', 'Abuelo', 'Cuando yo era joven, las cartas se cambiaban en el patio del colegio. Nadie las vendía a precio de oro.'],
  ['npc-nino', 'Niño', '¡De mayor quiero ser Líder de Gimnasio! O vendedor de helados. Todavía no lo tengo claro.'],
  ['npc-joven', 'Joven', 'Las tiendas de las ciudades traen género nuevo cada vez que alguien consigue una medalla. ¡Dicen que es por la demanda!'],
  ['npc-chica', 'Chica', 'Si un Pokémon lleva un objeto, aparece un cuadradito dorado junto a su icono en el equipo.'],
  ['npc-montanero', 'Montañero', 'Una Cuerda Huida te saca de cualquier cueva o ruta y te deja en el último Centro Pokémon. ¡Llevo siempre dos!'],
  ['npc-chico', 'Chico', 'Los Repelentes alejan a los Pokémon salvajes más débiles que el primero de tu equipo. Para viajar tranquilo, genial.'],
  ['npc-senora', 'Señora', 'En las tiendas también compran lo que te sobra. Una Pepita vale una fortuna, ¡no la tires!'],
  ['npc-abuela', 'Abuela', 'Mi nieto dice que el Huevo Suerte hace que los Pokémon aprendan más rápido. ¡Como los niños con la merienda!'],
  ['npc-nino', 'Niño', 'Por cada diez Poké Balls que compras te regalan una Honor Ball. ¡Es blanca y brilla mucho!'],
  ['npc-abuelo', 'Abuelo', 'Las Ocaso Ball funcionan de maravilla de noche y dentro de las cuevas. A mi edad, todo funciona mejor de noche.'],
  ['npc-joven', 'Joven', 'Las bayas que se equipan se comen solas en combate cuando hacen falta. Después hay que ponerle otra.'],
];

/** Pueblos que crecen con un barrio nuevo (los demás ya son grandes o no tienen un lado libre). */
const TOWNS_WITH_BARRIO = new Set(['ciudad-sobre', 'pueblo-brillo', 'ciudad-folio', 'puerto-mazo', 'ciudad-calcomania', 'altos-de-sello', 'ciudad-voltio',
  'ciudad-torneo', 'villa-arcilla', 'cienaga-toner', 'ciudad-escarcha', 'ciudad-gradua', 'ciudad-ilustre']);

/** Elige los edificios del pueblo: la variedad depende del pueblo, para que no haya dos iguales. */
function townBuildings(st: CityStory, index: number) {
  const POOL = ['bld-house-blue', 'bld-house-dark', 'bld-house-teal', 'bld-apartment', 'bld-house-orange', 'house-small', 'bld-house-dark2'];
  // Casas que se parecen mucho (las dos de tejado azul, las dos oscuras): como mucho una de cada en un pueblo.
  const family = (sp: string) => ({ 'house-small': 'blue', 'bld-house-blue': 'blue', 'bld-house-dark2': 'bld-house-dark' } as Record<string, string>)[sp] ?? sp;
  const used = new Set<string>();
  let turn = index * 5;
  // En la calle caben, como mucho, un edificio ancho (a la derecha) y casas de 5 casillas; el de 8 de ancho,
  // solo si el pueblo tiene 3 edificios.
  const want = Math.max(st.houses.length, st.tallgrass ? 3 : 4);
  // (en la mitad de los pueblos, ninguno ancho: así no se repite siempre la misma casa grande)
  let wide = index % 2 === 1 || st.houses.some((h) => h.sprite && BUILDINGS[h.sprite].w > 5);
  const pick = () => {
    for (let k = 0; k < POOL.length; k++) {
      const sp = POOL[(turn + k) % POOL.length];
      const w = BUILDINGS[sp].w;
      if (used.has(family(sp)) || (w > 5 && (wide || (w > 6 && want > 3)))) continue;
      turn += k + 1;
      if (w > 5) wide = true;
      return sp;
    }
    // Si ya salieron todas las familias, una casa de 5 casillas que aún no esté en el pueblo.
    return POOL.find((sp) => BUILDINGS[sp].w === 5 && !used.has(`=${sp}`)) ?? 'house-small';
  };
  const list: { sprite: string; house: CityStory['houses'][number]; extra: boolean }[] = [];
  for (const h of st.houses) if (h.sprite) { used.add(family(h.sprite)); used.add(`=${h.sprite}`); }
  for (const h of st.houses) {
    const sprite = h.sprite ?? (h.lab ? 'bld-apartment' : pick());
    used.add(family(sprite)); used.add(`=${sprite}`);
    list.push({ sprite, house: h, extra: false });
  }
  // Casas de vecinos hasta llenar la calle (en los pueblos con hierba alta, una menos para que quepa).
  for (let k = 0; list.length < want; k++) {
    const n = NEIGHBOURS[(index * 2 + k) % NEIGHBOURS.length];
    const sprite = pick();
    used.add(family(sprite)); used.add(`=${sprite}`);
    list.push({ sprite, extra: true, house: { events: [{ type: 'npc', x: 9, y: 6, dir: 'down', sprite: n[0], name: n[1], text: n[2] }] } });
  }
  // Los anchos primero a la derecha (caben 12 casillas), los demás a la izquierda (11).
  return list;
}

/** La hierba alta de un pueblo usa los niveles de la ruta por la que se llega a él. */
function townEncounters(slug: string): string {
  const incoming = STORY.routes.find((r) => r.to === slug);
  return incoming ? `enc.${incoming.slug}` : 'enc.ruta-1';
}

/**
 * Ciudad con plano propio (scripts/world/towns.ts): el plano pone calles, edificios y adornos; aquí se añaden los
 * interiores (Centro, gimnasio y casas), las puertas, el cartel y la gente.
 */
function buildTown(st: CityStory, index: number): Town {
  const slug = st.slug, id = `map.${slug}`;
  const bp = TOWNS[slug];
  const plan = townBuildings(st, index);
  const b = new TB(bp.w, bp.h);
  bp.draw(b, { gymSprite: null, houses: plan.map((p) => p.house.sprite), tallgrass: !!st.tallgrass });
  if (b.lots.length !== plan.length) throw new Error(`${slug}: el plano tiene ${b.lots.length} casas y el pueblo necesita ${plan.length}`);
  b.lots.forEach((l, i) => {
    const want = plan[i].house.sprite;
    if (want && want !== l.sprite) throw new Error(`${slug}: la casa ${i + 1} tiene que ser ${want} (el plano pone ${l.sprite})`);
  });
  // Barrio nuevo (desde la versión 9): una calle más con casas en un lado del pueblo sin salida. Sus vecinos son los
  // de `barrio` en la historia (con misiones) o, si faltan, vecinos con algo que contar.
  const bside = st.league || !TOWNS_WITH_BARRIO.has(slug) ? null : !st.exits.includes('N') ? 'N' : !st.exits.includes('S') ? 'S' : null;
  let barrioBerry: { x: number; y: number } | null = null;
  if (bside) {
    const want = Math.max(4, st.barrio?.length ?? 0);
    const got = barrio(b, bside, want, 1000 + index * 37);
    if (got.sprites.length < (st.barrio?.length ?? 0)) throw new Error(`${slug}: en el barrio caben ${got.sprites.length} casas y la historia pone ${st.barrio!.length}`);
    got.sprites.forEach((sprite, i) => {
      const n = NEIGHBOURS[(index * 3 + i + 5) % NEIGHBOURS.length];
      plan.push({ sprite, extra: !st.barrio?.[i], house: st.barrio?.[i] ?? { events: [{ type: 'npc', x: 9, y: 6, dir: 'down', sprite: n[0], name: n[1], text: n[2] }] } });
    });
    barrioBerry = got.berry;
  }
  // Distritos nuevos de las ciudades grandes (desde la versión 10; ver scripts/world/districts.ts). Sus edificios con
  // puerta son los de la historia (`distritos[].houses`, por su sprite) o, si faltan, vecinos y oficinas de ambiente.
  const districtExtra: { berries: { x: number; y: number }[]; hidden: { x: number; y: number }[]; events: Ev[] } = { berries: [], hidden: [], events: [] };
  (st.distritos ?? []).forEach((d, k) => {
    const got = district(b, { ...d.cfg, seed: 3001 + index * 53 + k * 17 });
    // Al crecer por el oeste se corre todo el plano: lo que se guardó antes de crecer se corre también.
    if (d.cfg.side === 'W') {
      const sh = (p: { x: number }) => { p.x += d.cfg.width; };
      if (barrioBerry) sh(barrioBerry);
      districtExtra.berries.forEach(sh); districtExtra.hidden.forEach(sh); districtExtra.events.forEach(sh);
    }
    // Nadie se planta en una puerta ni delante de ella (ni pasea por ahí): taparía la entrada.
    const doorCells = new Set<string>();
    for (const p of [b.center, ...(b.gym ? [b.gym] : []), ...b.lots.flatMap((l) => (l.doors.length ? l.doors : [l.door]))]) {
      doorCells.add(`${p.x},${p.y}`); doorCells.add(`${p.x},${p.y + 1}`);
    }
    const pathOf = (p: { x: number; y: number; walk?: string }) => {
      const cells = [`${p.x},${p.y}`];
      let x = p.x, y = p.y;
      for (const ch of p.walk ?? '') {
        const dd = ({ U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] } as Record<string, [number, number]>)[ch];
        if (!dd) continue;
        x += dd[0]; y += dd[1]; cells.push(`${x},${y}`);
      }
      return cells;
    };
    const specs = [...(d.houses ?? [])];
    got.lots.forEach((sprite, i) => {
      let j = specs.findIndex((h) => h.sprite === sprite);
      if (j < 0 && !BIG_BUILDINGS[sprite]) j = specs.findIndex((h) => !h.sprite);
      const spec = j >= 0 ? specs.splice(j, 1)[0] : null;
      const n = NEIGHBOURS[(index * 5 + k * 3 + i + 2) % NEIGHBOURS.length];
      const big = BIG_BUILDINGS[sprite];
      plan.push({
        sprite, extra: !spec,
        house: spec ? { ...spec, lab: spec.lab ?? !!big, sprite: undefined }
          : big ? { name: big[0], lab: true, events: [{ type: 'npc', x: 12, y: 9, dir: 'down', sprite: big[1], name: big[2], text: big[3] }] }
            : { events: [{ type: 'npc', x: 9, y: 6, dir: 'down', sprite: n[0], name: n[1], text: n[2] }] },
      });
    });
    if (specs.length) throw new Error(`${slug}: en el distrito «${d.cfg.name}» no caben ${specs.map((h) => h.name ?? h.sprite).join(', ')}`);
    districtExtra.berries.push(...got.berries);
    districtExtra.hidden.push(...got.hidden);
    districtExtra.events.push({ type: 'sign', x: got.sign.x, y: got.sign.y, text: `${d.cfg.name.toUpperCase()}\n${d.motto}` });
    const folk = d.folk?.length ? d.folk : AMBIENT;
    got.people.forEach((p, i) => {
      if (!b.walkable(p.x, p.y) || pathOf(p).some((c) => doorCells.has(c))) return;
      const f = folk[i % folk.length];
      districtExtra.events.push({ type: 'npc', x: p.x, y: p.y, dir: p.dir, sprite: f[0], name: f[1], text: f[2].replace('{pueblo}', st.name), ...(p.walk ? { walk: p.walk } : { idle: 'look' }) });
    });
  });
  const m: MapOut = {
    id, name: st.name, tileSize: 16, legend: { ...TOWN_LEGEND }, solid: [...TOWN_SOLID], encounterTile: 'tallgrass', encounters: st.enc ?? townEncounters(slug),
    encounterRate: 0.09, area: id, spawn: [b.fly, { x: b.fly.x + 1, y: b.fly.y }], objects: b.objects, warps: [], events: [], flyPoint: b.fly, rows: [],
    ...(b.season ? { season: b.season } : {}),
  };
  const centerDoor = b.center, gymDoor = b.gym;
  m.healPoint = { x: centerDoor.x, y: centerDoor.y + 1 };
  // Interiores: Centro, gimnasio y casas.
  const cid = `map.centro-${slug}`;
  m.warps.push({ ...centerDoor, to: cid, tx: 6, ty: 16 });
  interior(cid, 'Centro Pokémon', 'int-centro', CENTER_ROWS, id, [5, 6, 7].map((x) => ({ x, y: 17 })), { to: id, tx: centerDoor.x, ty: centerDoor.y + 1 }, [
    { type: 'heal', x: 6, y: 8, dir: 'down', sprite: 'npc-enfermera', text: '¡Hola! ¡Bienvenido al Centro Pokémon!\nVamos a curar a tus Pokémon y a rellenar el Pokévial...' },
    { type: 'pc', x: 4, y: 10, text: 'Has encendido el PC.\nSe ha conectado al sistema de almacenamiento de Pokémon.' },
    { type: 'shop', x: 10, y: 14, dir: 'left', sprite: 'npc-dependiente', text: '¡Hola! ¿En qué puedo ayudarte?' },
    ...st.centerNpcs.map((n, i) => ({ type: 'npc', x: [2, 3][i] ?? 2, y: [12, 15][i] ?? 12, dir: 'right', ...n })),
  ], { healPoint: { x: 6, y: 11 } });
  if (st.gym && gymDoor) {
    const gid = `map.gimnasio-${slug}`;
    const inside = buildGym(st, gid, id, { x: gymDoor.x, y: gymDoor.y + 1 }, index);
    m.warps.push({ ...gymDoor, to: gid, tx: inside.x, ty: inside.y });
    if (st.gymLock) m.events.push({ ...st.gymLock, x: gymDoor.x, y: gymDoor.y + 1 } as Ev);
  }
  plan.forEach(({ house: h }, i) => {
    const hid = `map.casa-${slug}-${i + 1}`;
    const d = b.lots[i].door;
    for (const dd of b.lots[i].doors.length ? b.lots[i].doors : [d]) m.warps.push({ ...dd, to: hid, tx: 3, ty: 9 });
    const events = h.shop ? [...h.events, ...shopEvents(h.shop, h.name ?? 'Tienda', h.clerk)] : h.events;
    if (h.lab) {
      interior(hid, h.name ?? st.name, 'int-lab', LAB_ROWS, id, [{ x: 7, y: 12 }], { to: id, tx: d.x, ty: d.y + 1 }, events, {});
      for (const w of m.warps.filter((w) => w.to === hid)) { w.tx = 7; w.ty = 11; }
    } else interior(hid, h.name ?? st.name, 'int-casa', HOUSE_ROWS, id, [{ x: 3, y: 10 }, { x: 4, y: 10 }], { to: id, tx: d.x, ty: d.y + 1 }, events);
  });
  m.events.push({ type: 'sign', x: b.sign.x, y: b.sign.y, text: `${st.name.toUpperCase()}\n${st.motto}` });
  if (barrioBerry) m.events.push({ type: 'berry', id: `berry.${slug}.1`, ...barrioBerry, berry: ['oranberry', 'pechaberry', 'sitrusberry', 'leppaberry', 'lumberry'][Math.min(4, Math.floor(index / 3))], qty: 2 });
  districtExtra.berries.forEach((p, i) => m.events.push({ type: 'berry', id: `berry.${slug}.${i + 2}`, ...p, berry: ['cheriberry', 'chestoberry', 'rawstberry', 'aspearberry', 'persimberry', 'sitrusberry', 'lumberry'][(index + i) % 7], qty: 2 }));
  districtExtra.hidden.forEach((p, i) => m.events.push({ type: 'item', id: `item.${slug}.distrito${i + 1}`, ...p, item: ['ultraball', 'hyperpotion', 'revive', 'rarecandy', 'ether', 'maxrepel', 'nugget', 'stardust'][(index * 3 + i) % 8], qty: 1, hidden: true }));
  m.events.push(...districtExtra.events);
  // La gente de la historia que se turna en una casilla va a los sitios de historia del plano (por orden de
  // casilla); el resto, a los sitios con sentido (fuente, bancos, puestos...), y dos paseantes de ambiente.
  const storyAt = new Map<string, number>();
  for (const e of st.npcs) {
    if (!e.if) continue;
    const k = `${e.x},${e.y}`;
    if (!storyAt.has(k)) storyAt.set(k, storyAt.size);
    const s = b.story[storyAt.get(k)!];
    if (!s) throw new Error(`${slug}: faltan sitios de historia en el plano (${storyAt.size})`);
    m.events.push({ ...e, x: s.x, y: s.y, dir: s.dir } as Ev);
  }
  const free = b.spots.map(() => true);
  const place = (e: Ev, walker: boolean) => {
    const order = b.spots.map((_, i) => i).sort((i, j) => (walker ? Number(!b.spots[i].walk) - Number(!b.spots[j].walk) : Number(!!b.spots[i].walk) - Number(!!b.spots[j].walk)) || i - j);
    const i = order.find((k) => free[k]);
    if (i === undefined) throw new Error(`${slug}: faltan sitios para la gente en el plano`);
    free[i] = false;
    const s = b.spots[i];
    m.events.push({ ...e, x: s.x, y: s.y, dir: s.dir, ...(s.walk ? { walk: s.walk } : {}), ...(s.idle ? { idle: s.idle } : {}) } as Ev);
  };
  for (const e of st.npcs) if (!e.if) place(e, false);
  for (let k = 0; k < 2; k++) {
    const a = AMBIENT[(index * 2 + k) % AMBIENT.length];
    place({ type: 'npc', x: 0, y: 0, dir: 'down', sprite: a[0], name: a[1], text: a[2].replace('{pueblo}', st.name) } as Ev, true);
  }
  m.rows = b.rows();
  maps.push(m);
  return { id, slug, name: st.name, map: m, exits: b.exits };
}

/** Carteles de consejo a mitad de ruta (como los «Consejos del Entrenador» de los juegos). */
const TIPS = [
  'Si un Entrenador te ve, vendrá a por ti. En los pasos estrechos y en los puentes no hay forma de esquivarlo: ¡prepárate antes!',
  'Los bordillos se bajan de un salto, pero no se pueden subir. ¡Úsalos de atajo!',
  'En la hierba alta salen Pokémon salvajes. Si no quieres combatir, busca otro camino.',
  'Algunos objetos están escondidos. Si ves un destello en el suelo, ¡mira hacia allí y pulsa Z!',
  'Las parejas de Entrenadores luchan en combate doble. Lleva al menos dos Pokémon en forma.',
  'Un Pokémon debilitado no gana experiencia. ¡Cámbialo antes de que caiga!',
  'Los tipos importan: el Agua apaga el Fuego, el Fuego quema la Planta y la Planta absorbe el Agua.',
  'Con el Pokévial curas a tu equipo en cualquier parte. Se rellena en cada Centro Pokémon.',
  'Los Pokémon de una ruta suben de nivel cuanto más lejos estás de casa.',
  'Si un movimiento no afecta al rival, prueba con otro tipo de ataque.',
];

/** Gente de las rutas (una por ruta, en un claro, una pradera o junto al lago): [sprite, nombre, frase]. */
const ROUTE_FOLK: [string, string, string][] = [
  ['npc-montanero', 'Excursionista', 'Llevo toda la mañana recorriendo la {ruta}. ¡Hay rincones que solo se ven saliéndose del camino!'],
  ['npc-joven', 'Observadora', 'Estoy apuntando qué Pokémon salen en la hierba alta. Cada ruta tiene los suyos... ¡y algunos solo de noche!'],
  ['npc-abuela', 'Abuela', 'Vengo a coger bayas a los árboles de por aquí. Cada día vuelven a dar fruto, ¿lo sabías?'],
  ['npc-chico', 'Chico', '¿Has visto una Ball dorada por el suelo? ¡Dentro siempre hay una MT!'],
  ['npc-senora', 'Paseante', 'Me encanta pasear por la {ruta}. Eso sí, los entrenadores de los pasos estrechos no te dejan pasar sin luchar.'],
  ['npc-nino', 'Niño', '¡He encontrado una Super Ball en la hierba! Las Balls del suelo se ven del color de lo que llevan dentro.'],
  ['npc-abuelo', 'Abuelo', 'Si ves a alguien con un bocadillo «!» encima, háblale: seguro que necesita ayuda con algo.'],
  ['npc-chica', 'Chica', 'Los islotes de los lagos siempre guardan algo. ¡Lástima que yo no sepa nadar!'],
  ['npc-montanero', 'Montañero', 'Las rocas grandes de las rutas no se pueden romper. Las pequeñas y agrietadas, con el Mazo, sí.'],
  ['npc-joven', 'Campista', 'Esta noche acampamos aquí. Con las bayas de los árboles hacemos una merienda estupenda.'],
];
/** Lo que dice quien pesca al final de un embarcadero. */
const PIER_LINES = [
  'Shhh... Que se espantan.\nCon la Montura de surf podrías llegar al islote del lago. Dicen que hay algo valioso.',
  'Hoy no pica nada. Ayer saqué una bota vieja... y una Poké Ball dentro de la bota.',
  'Desde aquí se ve el islote. Alguien dejó allí una Ball y nadie ha ido a por ella.',
  'Pescar es como coleccionar cartas: mucha paciencia y, de vez en cuando, una sorpresa brillante.',
];
/** Lo que cuenta quien descansa en una casa de descanso (si la historia no pone a otra persona). */
const REST_LINES = [
  'Hago la {ruta} entera cada semana. Aquí paro siempre: la señora cura a mis Pokémon y me da un té.',
  'En el huerto de fuera crecen bayas. Puedes coger las que haya: mañana volverán a salir.',
  'Los entrenadores de esta ruta son durillos. Descansa bien antes de seguir.',
  'Una vez me quedé dormido en ese sillón y me desperté al día siguiente. ¡Qué bien se está aquí!',
];

/** Edificios grandes de los distritos sin historia: [nombre, sprite de quien está dentro, su nombre, lo que dice]. */
const BIG_BUILDINGS: Record<string, [string, string, string, string]> = {
  'bld-tower': ['Torre de oficinas', 'npc-ejecutivo', 'Oficinista', 'Trabajo en la planta 14. Desde mi ventana se ve toda la ciudad... y el atasco de cada mañana.'],
  'bld-museum': ['Museo', 'npc-abuelo', 'Guía del museo', 'Bienvenido al museo. La entrada es gratis: el arte de Naipa es de todos.'],
  'bld-hotel': ['Hotel', 'npc-dependiente', 'Recepcionista', 'Bienvenido al hotel. Lo siento, no quedan habitaciones: los entrenadores lo han llenado todo.'],
  'bld-dome': ['Banco de Naipa', 'npc-guardia', 'Guardia del banco', 'Esto es un banco. Aquí guardamos el dinero... y alguna carta muy, muy cara.'],
  'bld-flat': ['Bloque de pisos', 'npc-senora', 'Portera', 'Soy la portera. En este bloque viven doce familias y veinte Pokémon. Y un Snorlax en el ático.'],
};

/** Gente de ambiente de los pueblos: [sprite, nombre, frase]. */
const AMBIENT: [string, string, string][] = [
  ['npc-senora', 'Señora', 'Paseo todas las tardes por {pueblo}. ¡Así me entero de todo lo que pasa!'],
  ['npc-chico', 'Chico', 'El Pokévial cura a tu equipo en cualquier parte. Se rellena en cada Centro Pokémon.'],
  ['npc-abuelo', 'Abuelo', 'Los Caramelos Raros no se acaban, pero tus Pokémon no pasan del tope que marcan tus medallas.'],
  ['npc-joven', 'Joven', 'Los gimnasios de Naipa son de combates dobles. Piensa bien qué pareja sacas primero.'],
  ['npc-chica', 'Chica', 'Las MT no se gastan: enséñaselas a todos los Pokémon que quieras.'],
  ['npc-nino', 'Niño', '¡Corre, corre! Si te mira un Entrenador en la ruta, ya no te deja escapar.'],
  ['npc-montanero', 'Montañero', 'Cada ruta tiene sus propios Pokémon. Si no encuentras uno, prueba en la hierba de otra.'],
  ['npc-senora', 'Señora', 'Con el Repartir Experiencia de la Mochila, todo tu equipo gana experiencia a la vez.'],
  ['npc-joven', 'Joven', 'Desde el menú de Pokémon puedes hacer que recuerden movimientos que olvidaron.'],
  ['npc-abuelo', 'Abuelo', 'El Sindicato Holo anda revolviendo cartas por toda la región. Yo no me fío ni un pelo.'],
  ['npc-chica', 'Chica', 'Los objetos que brillan en el suelo de las rutas son para quien los recoja.'],
  ['npc-chico', 'Chico', 'Si juegas en Nuzlocke, el Pokémon que se debilita ya no vuelve. ¡Ve con cuidado!'],
  ['npc-nino', 'Niño', 'Mi Pokémon siempre se echa la siesta a esta hora. ¡Yo también quiero!'],
  ['npc-montanero', 'Montañero', 'Por detrás de algunas casas se puede pasar. ¡Hay rincones escondidos!'],
];

/**
 * Gimnasio: el plano de scripts/world/gyms.ts con su líder, su ayudante, sus entrenadores, el guía de la entrada
 * y las estatuas (que dicen quién ha ganado al líder). Devuelve dónde aparece el jugador al entrar.
 */
function buildGym(st: CityStory, gid: string, town: string, out: { x: number; y: number }, index: number): { x: number; y: number } {
  const gym = st.gym!;
  const L = GYM_LAYOUTS[st.slug];
  if (!L) throw new Error(`${st.slug}: falta el plano del gimnasio en scripts/world/gyms.ts`);
  const n = gym.medal; // 1..14
  const cap = CAPS[n - 1];
  const lead = cap - 1;
  const size = Math.min(6, 2 + Math.ceil(n / 2.5));
  const levels = Array.from({ length: size }, (_, i) => lead - (size - 1 - i) % 3);
  const types = [gym.type];
  const leaderTeam = team(types, levels, { smart: true, tms: n >= 4, pseudo: n >= 12 });
  const trainerLvl = cap - 4;
  // Plano: las marcas (líder, entrenadores, estatuas...) se cambian por el suelo que tienen debajo.
  const legend: Record<string, string> = { ...GYM_TILES, ...(L.legend ?? {}) };
  const W = L.rows[0].length;
  let leader = { x: 0, y: 0 }, helper = { x: 0, y: 0 }, guide = { x: 0, y: 0 };
  const trainers: { x: number; y: number }[] = [];
  const objects: { sprite: string; x: number; y: number }[] = [];
  const exits: { x: number; y: number }[] = [];
  const statues: { x: number; y: number }[] = [];
  const rowsOut = L.rows.map((r, y) => {
    if (r.length !== W) throw new Error(`${st.slug}: la fila ${y} del gimnasio mide ${r.length} (deberían ser ${W})`);
    return [...r].map((ch, x) => {
      if (ch === '@') { leader = { x, y }; return 'S'; }
      if (ch === 'K') { helper = { x, y }; return 'S'; }
      if (ch === 'G') { guide = { x, y }; return '.'; }
      if (ch >= '1' && ch <= '9') { const k = Number(ch) - 1; trainers[k] = { x, y }; return L.trainers[k]?.under ?? '.'; }
      if (ch === 'O') { objects.push({ sprite: 'deco-statue', x, y }); statues.push({ x, y: y + 1 }); return 'H'; }
      if (ch === 'P') { objects.push({ sprite: 'deco-pot', x, y }); return 'H'; }
      if (ch === 'E') exits.push({ x, y });
      if (!legend[ch]) throw new Error(`${st.slug}: no sé qué es «${ch}» en el plano del gimnasio`);
      return ch;
    }).join('');
  });
  if (trainers.length !== L.trainers.length || trainers.some((t) => !t)) throw new Error(`${st.slug}: entrenadores del plano y de la lista no coinciden`);
  const used = new Set(rowsOut.join(''));
  const spawnY = exits[0].y - 1;
  const spawn = { x: exits[Math.floor(exits.length / 2)].x, y: spawnY };
  const warps: Warp[] = exits.map((e) => ({ x: e.x, y: e.y, to: town, tx: out.x, ty: out.y }));
  for (const [x1, y1, x2, y2] of L.pads ?? []) warps.push({ x: x1, y: y1, to: gid, tx: x2, ty: y2 }, { x: x2, y: y2, to: gid, tx: x1, ty: y1 });
  // Agujeros: devuelven a la entrada.
  rowsOut.forEach((r, y) => [...r].forEach((ch, x) => { if (legend[ch] === 'pit') warps.push({ x, y, to: gid, tx: spawn.x, ty: spawn.y }); }));
  const crewName = (k: number) => {
    const [cls, , g] = L.crew[k % L.crew.length];
    const pool = g === 'f' ? GIRLS : BOYS;
    return `${cls} ${pool[(n * 3 + k * 5) % pool.length]}`;
  };
  const events: Ev[] = [
    {
      type: 'trainer', id: `trainer.gym${n}.lider`, x: leader.x, y: leader.y, dir: L.leaderDir ?? 'down', sight: 0, sprite: gym.sprite, name: `Scalper ${gym.leader}`,
      leader: true, medal: n - 1, doubles: true, intro: gym.intro, defeat: gym.defeat, reward: 600 + n * 400,
      prizes: [{ item: `tm.${gym.tm}`, qty: 1 }, { item: n % 3 === 0 ? 'goldbottlecap' : 'bottlecap', qty: n % 3 === 0 ? 1 : 2 }],
      team: leaderTeam,
    },
    { type: 'npc', x: helper.x, y: helper.y, dir: L.leaderDir ?? 'down', sprite: 'npc-ejecutivo', name: `Ayudante de ${gym.leader}`, if: { not: `trainer.gym${n}.lider` },
      text: `Combatimos juntos: ${gym.leader} y yo contra ti. ¡Los combates de gimnasio son dobles!` },
    { type: 'npc', x: helper.x, y: helper.y, dir: L.leaderDir ?? 'down', sprite: 'npc-ejecutivo', name: `Ayudante de ${gym.leader}`, if: { flag: `trainer.gym${n}.lider` },
      text: gym.after },
    ...trainers.map((p, k): Ev => {
      const t = L.trainers[k];
      const [intro, defeat] = L.quotes[k % L.quotes.length];
      const last = k === trainers.length - 1;
      const lv = trainerLvl - 1 + Math.min(k, 2);
      return {
        type: 'trainer', id: `trainer.gym${n}.${'abcde'[k]}`, x: p.x, y: p.y, dir: t.dir, sight: t.sight, sprite: L.crew[k % L.crew.length][1], name: crewName(k),
        intro, defeat, reward: 200 + n * 120 + k * 30, ...(t.sets ? { sets: t.sets } : {}),
        team: team(types, n >= 6 && last ? [lv, lv, lv + 1] : [lv, lv + 1]),
      };
    }),
    { type: 'npc', x: guide.x, y: guide.y, dir: 'down', sprite: 'npc-chico', name: 'Guía del gimnasio', idle: 'still', text: L.guide, if: { not: `trainer.gym${n}.lider` } },
    { type: 'npc', x: guide.x, y: guide.y, dir: 'down', sprite: 'npc-chico', name: 'Guía del gimnasio', idle: 'still', if: { flag: `trainer.gym${n}.lider` },
      text: `¡Lo has conseguido! Has ganado a ${gym.leader}.\nTu nombre ya está en las estatuas de la entrada.` },
    ...statues.flatMap((p): Ev[] => [
      { type: 'sign', x: p.x, y: p.y, text: `GIMNASIO DE ${st.name.toUpperCase()}\nLíder: Scalper ${gym.leader} · Tipo ${gym.typeEs}.`, if: { not: `trainer.gym${n}.lider` } },
      { type: 'sign', x: p.x, y: p.y, text: `GIMNASIO DE ${st.name.toUpperCase()}\nLíder: Scalper ${gym.leader} · Tipo ${gym.typeEs}.\nHan ganado al líder: ¡TÚ!`, if: { flag: `trainer.gym${n}.lider` } },
    ]),
  ];
  const m: MapOut = {
    id: gid, name: `Gimnasio de ${st.name}`, tileSize: 16, interior: true, theme: 'gym', palette: L.palette, ...(L.dark ? { dark: true } : {}), area: town,
    legend: Object.fromEntries(Object.entries(legend).filter(([ch]) => used.has(ch))), solid: [...GYM_SOLID],
    encounterTile: 'none', encounters: '', spawn: [spawn, { x: spawn.x + 1, y: spawn.y }], objects, warps, events, rows: rowsOut,
  };
  maps.push(m);
  void index;
  return spawn;
}

// ------------------------------------------------------------------ rutas
// Diseño (ver docs/rutas.md): cada ruta es una serie de tramos unidos por pasos estrechos de 2 casillas. En cada
// paso espera un entrenador que lo vigila de lado a lado, y cada tramo tiene sus propios combates que no se pueden
// esquivar (el que vigila el sendero, los del puente, los de los setos de la pradera, los pescadores del canal).
// Los combates opcionales guardan objetos al fondo de los desvíos y en los claros. Al terminar, se comprueba con
// una búsqueda por todo el mapa que cada combate obligatorio de verdad lo es; si no, se repite con otra semilla.
interface RouteDef {
  slug: string; name: string; from: Town | null; side: Side; to: Town | null; fromName: string; toName: string;
  plan: RouteKind[]; tier: 1 | 2 | 3; boss?: boolean; level: number;
  gates?: ('bush' | 'water' | 'rock' | 'climb')[]; pockets?: ('bush' | 'water' | 'rock')[];
  theme?: 'cave'; trainerTypes?: string[]; events?: Ev[]; flavor?: string;
  /** Eventos de historia en la entrada (bloqueos con condición, rival...): en el paso de entrada. */
  story?: Ev[];
  /** Bloqueos en el otro extremo (atajos que se abren más adelante): en el paso de salida. */
  storyEnd?: Ev[];
  /** Gente de la ruta que pone la historia (misiones, regalos...): en un claro, una pradera o junto al lago. */
  folk?: Omit<Ev, 'x' | 'y'>[];
  /** Quien está al final del embarcadero del lago (si no, un pescador). */
  pier?: Omit<Ev, 'x' | 'y'>;
  /** Gente de la casa de descanso (además de la señora que cura). */
  rest?: Ev[];
  /** Ruta por el mar (se recorre nadando: hace falta la medalla del surf). */
  sea?: boolean;
  /** Ruta sin salida: acaba en una isla (con lo que ponga `end`: un legendario, un cartel...). */
  deadEnd?: boolean;
  end?: Ev[];
}
// Clases de entrenador como en los juegos: cada una con su aspecto, sus tipos de Pokémon y su manera de hablar.
interface TClass { name: string; sprites: string[]; types: string[]; quotes: [string, string][]; boys?: boolean; girls?: boolean }
const CLASSES: TClass[] = [
  { name: 'Joven', sprites: ['npc-t2', 'npc-chico', 'npc-nino'], types: ['Normal', 'Bug', 'Flying'], boys: true,
    quotes: [['¡Eh, tú! ¡Nuestras miradas se han cruzado! ¡Combate!', '¡Jo! ¡Y eso que llevaba toda la mañana entrenando!'], ['¡Mis Pokémon son los más chulos del barrio!', 'Vale, los tuyos son más chulos...']] },
  { name: 'Chica', sprites: ['npc-t1', 'npc-joven', 'npc-t6'], types: ['Normal', 'Fairy', 'Grass', 'Bug'], girls: true,
    quotes: [['¿A que mis Pokémon son monísimos? ¡Y además pelean!', '¡Qué pena! Pero sigo pensando que son monísimos.'], ['¡Te estaba esperando! Bueno... esperaba a cualquiera.', 'Tendré que esperar a otro.']] },
  { name: 'Montañero', sprites: ['npc-montanero', 'npc-t5'], types: ['Rock', 'Ground', 'Fighting', 'Steel'], boys: true,
    quotes: [['¡Las montañas me han hecho fuerte! ¡Y a mis Pokémon también!', '¡Me has dejado más plano que un valle!'], ['¡Uf, qué subida! Un combate para descansar.', 'Pues no he descansado nada...']] },
  { name: 'Ciclista', sprites: ['npc-t3'], types: ['Flying', 'Electric', 'Normal', 'Steel'],
    quotes: [['¡A toda velocidad! ¡No me pararás!', 'Pinchazo... ¡y derrota!'], ['¿Una carrera? ¡No, mejor un combate!', 'Tendré que pedalear más.']] },
  { name: 'Dama', sprites: ['npc-t4', 'npc-senora'], types: ['Grass', 'Fairy', 'Psychic', 'Normal'], girls: true,
    quotes: [['Qué día tan bonito para un combate elegante, ¿no crees?', 'Oh, qué falta de elegancia por mi parte.'], ['Mi sombrilla y yo te damos la bienvenida.', 'Qué descortés es perder...']] },
  { name: 'Karateka', sprites: ['npc-t7'], types: ['Fighting'], boys: true,
    quotes: [['¡Hu-ah! ¡Mis puños y mis Pokémon son uno!', '¡Uf! Me falta disciplina.'], ['¡Cien flexiones al día! ¡Y ahora, un combate!', 'Mañana haré doscientas.']] },
  { name: 'Explorador', sprites: ['npc-t8'], types: ['Grass', 'Bug', 'Water', 'Ground'],
    quotes: [['¡Conozco cada rincón de esta ruta! ¡Y cada Pokémon!', 'Hoy he descubierto que eres muy fuerte.'], ['¡Shhh! Estaba observando Pokémon... ¡Ahora te observo a ti!', 'Lo apuntaré en mi cuaderno.']] },
  { name: 'Científica', sprites: ['npc-t9'], types: ['Electric', 'Steel', 'Psychic', 'Poison'], girls: true,
    quotes: [['Mis cálculos dicen que voy a ganar. ¿Comprobamos?', 'Debo revisar mis cálculos...'], ['¡Datos! ¡Necesito datos de combate!', 'Datos interesantes. Muy interesantes.']] },
  { name: 'Científico', sprites: ['npc-t10'], types: ['Electric', 'Steel', 'Psychic', 'Poison'], boys: true,
    quotes: [['¿Sabías que las cartas holográficas conducen la electricidad? ¡Es broma! ¡Combate!', 'Hipótesis refutada.'], ['Estoy probando un nuevo método de entrenamiento.', 'El método necesita mejoras.']] },
  { name: 'Pescador', sprites: ['npc-abuelo', 'npc-montanero'], types: ['Water'], boys: true,
    quotes: [['¡Ha picado algo! ¡Ah, no, eres tú! ¡Combate!', 'Hoy no pican ni los combates.'], ['¡Shhh! Vas a espantar a los peces... ¡Ahora me toca luchar!', 'Me vuelvo a la caña.']] },
  { name: 'Coleccionista', sprites: ['npc-t10', 'npc-chico'], types: ['Normal', 'Psychic', 'Ghost', 'Dark'],
    quotes: [['¿Coleccionas cartas? ¡Yo tengo hasta las de primera edición!', 'Al menos mis cartas siguen intactas.'], ['¡Te cambio una carta rara por un combate!', 'Me quedo con la carta, gracias.']] },
  { name: 'Esquiadora', sprites: ['npc-t1', 'npc-joven'], types: ['Ice', 'Water'], girls: true,
    quotes: [['¡Brrr! ¡Un combate para entrar en calor!', '¡Me he quedado helada!'], ['¡La nieve es mi elemento!', 'Me derrito de vergüenza...']] },
  { name: 'Dragonero', sprites: ['npc-t7', 'npc-t8'], types: ['Dragon', 'Flying'], boys: true,
    quotes: [['Los dragones solo respetan a los fuertes. ¡Demuéstralo!', 'Ya veo... Mis dragones te respetan.'], ['¡Siente el rugido de mis dragones!', 'Rugían un poco bajito, ¿no?']] },
  { name: 'Médium', sprites: ['npc-senora', 'npc-t9'], types: ['Ghost', 'Psychic', 'Dark'], girls: true,
    quotes: [['Los espíritus me dijeron que vendrías...', 'Los espíritus no dijeron que perdería.'], ['Uuuh... ¿Notas ese frío?', 'Ya no noto nada...']] },
  { name: 'Cazabichos', sprites: ['npc-nino', 'npc-chico', 'npc-t2'], types: ['Bug', 'Grass'], boys: true,
    quotes: [['¡Mi red y yo te estábamos esperando entre los árboles!', '¡Se me ha escapado el combate por la red!'], ['¡Shhh! Hay un Pokémon bicho rarísimo por aquí... ¡Bah, mejor un combate!', 'Volveré a buscar bichos.']] },
  { name: 'Campista', sprites: ['npc-t1', 'npc-joven', 'npc-t8'], types: ['Normal', 'Grass', 'Fire', 'Ground'],
    quotes: [['¡Esta noche acampo aquí! Pero antes, ¡un combate!', 'Me voy a dormir pronto...'], ['¡Huele a malvaviscos! Y a victoria. ¡La mía!', 'Pues sí olía a victoria... a la tuya.']] },
  { name: 'Nadador', sprites: ['npc-t2', 'npc-t7'], types: ['Water'], boys: true,
    quotes: [['¡Glup! ¡Te he visto pasar nadando! ¡Combate en el agua!', '¡Me he quedado sin aire!'], ['¡Cien largos al día! ¡Y ahora, un combate!', 'Mejor vuelvo a la orilla...']] },
  { name: 'Nadadora', sprites: ['npc-t1', 'npc-t6'], types: ['Water', 'Ice'], girls: true,
    quotes: [['¡El mar es mío! ¿Te atreves con un combate entre olas?', '¡Qué revolcón me has dado!'], ['¡Nado más rápido que un Lumineon! ¡A ver tú!', 'Me han dejado atrás...']] },
];
const BOYS = ['Lucas', 'Mario', 'Álex', 'Óscar', 'Rubén', 'Diego', 'Adrián', 'Gael', 'Samuel', 'Iván', 'Hugo', 'Pablo'];
const GIRLS = ['Paula', 'Irene', 'Nerea', 'Elena', 'Clara', 'Julia', 'Celia', 'Nora', 'Vera', 'Luna', 'Sara', 'Lucía'];
/** Entrenadores Guays: esperan al final de las rutas largas, con el equipo más fuerte de la ruta. */
const BOSSES: TClass[] = [
  { name: 'Entrenador Guay', sprites: ['npc-t7'], types: [], boys: true,
    quotes: [['Llevo años entrenando en esta ruta. Si quieres pasar, tendrás que superarme.', 'Increíble... Hacía mucho que nadie me ganaba.'],
      ['Soy lo último que te separa del final del camino. ¡Demuestra lo que vales!', 'Te has ganado el paso. Y mi respeto.']] },
  { name: 'Entrenadora Guay', sprites: ['npc-t6'], types: [], girls: true,
    quotes: [['¿Has llegado hasta aquí? Entonces sabes luchar. ¡Veamos cuánto!', 'Pocas veces he visto a alguien tan fuerte. Nos volveremos a ver.'],
      ['Nadie cruza esta ruta sin pasar por mí. ¡Prepárate!', 'Vaya... Me has ganado limpiamente. Adelante.']] },
];
/** Clases que encajan en cualquier ruta (con los tipos de la ruta) cuando las del tipo no bastan. */
const GENERIC = ['Joven', 'Chica', 'Dama', 'Ciclista', 'Explorador', 'Coleccionista', 'Montañero'];
/** Clases que pegan con cada sitio (se eligen antes, si encajan con la ruta). */
const PREFER: Record<string, string[]> = {
  sendero: ['Montañero', 'Explorador', 'Ciclista', 'Joven', 'Chica', 'Dama', 'Campista'],
  bosque: ['Cazabichos', 'Explorador', 'Campista', 'Médium'],
  lago: ['Campista', 'Chica', 'Dama', 'Joven', 'Explorador'],
  puente: ['Joven', 'Chica', 'Ciclista', 'Karateka', 'Coleccionista'],
  seto: ['Explorador', 'Chica', 'Joven', 'Dama', 'Montañero'],
};
type Role = 'paso' | 'sendero' | 'puente' | 'seto' | 'canal' | 'pareja' | 'jefe' | 'extra' | 'historia' | 'lago' | 'bosque' | 'mar' | 'isla';
interface BuiltRoute {
  id: string; map: MapOut;
  entry: { x: number; y: number }[]; entryIn: { x: number; y: number }[];
  exit: { x: number; y: number }[]; exitIn: { x: number; y: number }[];
}
/** Lo que se cuenta de cada ruta al generarla (y en el informe de rutas). */
const ROUTE_STATS: { slug: string; plan: string; tier: number; steps: number; forced: number; optional: number; size: string }[] = [];
/** Semilla propia de cada ruta (sale de su nombre): cambiar una ruta no cambia las demás. */
const routeSeed = (slug: string, attempt: number) => {
  let h = 17;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) % 2147483629;
  return ((h + attempt * 104729) % 2147483646) + 1;
};

/**
 * Construye una ruta. Si la comprobación final falla (un combate que debía ser obligatorio se puede esquivar, o
 * algo queda fuera de alcance), se vuelve a intentar con otra semilla. La semilla global no cambia.
 */
function buildRoute(r: RouteDef): BuiltRoute {
  const outer = seed;
  try {
    const why: string[] = [];
    for (let attempt = 0; attempt < 80; attempt++) {
      seed = routeSeed(r.slug, attempt);
      const out = layoutRoute(r);
      if (typeof out === 'string') { why.push(out); continue; }
      out.commit();
      return out.built;
    }
    throw new Error(`${r.slug}: no sale ninguna ruta válida (${[...new Set(why)].slice(0, 5).join('; ')})`);
  } finally {
    seed = outer;
  }
}

function layoutRoute(r: RouteDef): string | { built: BuiltRoute; commit: () => void } {
  const vertical = r.side === 'N' || r.side === 'S';
  const cave = r.theme === 'cave';
  // (u, v) = (de lado a lado, distancia desde la entrada). Se dibuja en una rejilla larga y luego se recorta.
  const Wc = 30, MAXL = 400, UMIN = 4, UMAX = Wc - 6;
  const sea = !!r.sea;
  // En el mar, el fondo es agua y los bordes, rocas (arrecife); en tierra, árboles.
  const c = grid(Wc, MAXL, sea ? '~' : 'T');
  if (sea) for (const row of c) { row[0] = 'K'; row[Wc - 1] = 'K'; }
  const inside = (uu: number, vv: number) => uu >= 1 && uu <= Wc - 2 && vv >= 0 && vv < MAXL;
  const set = (uu: number, vv: number, ch: string) => { if (inside(uu, vv)) c[vv][uu] = ch; };
  const at = (uu: number, vv: number) => (inside(uu, vv) ? c[vv][uu] : 'T');
  const box = (u0: number, v0: number, u1: number, v1: number, ch: string) => {
    for (let vv = v0; vv <= v1; vv++) for (let uu = u0; uu <= u1; uu++) set(uu, vv, ch);
  };
  /** Abre (hierba corta) solo lo que era árbol: no pisa caminos, agua ni hierba alta. */
  const clear = (u0: number, v0: number, u1: number, v1: number) => {
    for (let vv = v0; vv <= v1; vv++) for (let uu = u0; uu <= u1; uu++) if (at(uu, vv) === 'T') set(uu, vv, '.');
  };
  /** Adornos sobre suelo libre: hierba alta ('g'), flores ('f') y árboles de 2x2 ('t'). */
  const deco = (uu: number, vv: number, ch: 'g' | 'f' | 't') => {
    if (!inside(uu, vv)) return;
    if (ch === 'g' && c[vv][uu] === '.') c[vv][uu] = '"';
    else if (ch === 'f' && c[vv][uu] === '.' && !cave) c[vv][uu] = 'F';
    else if (ch === 't' && inside(uu + 1, vv + 1) && [c[vv][uu], c[vv][uu + 1], c[vv + 1][uu], c[vv + 1][uu + 1]].every((x) => x === '.' || x === '"')) box(uu, vv, uu + 1, vv + 1, 'T');
  };
  /** Mancha de hierba alta de forma irregular (unión de dos rectángulos) dentro de una zona. */
  const patch = (u0: number, v0: number, u1: number, v1: number) => {
    const pw = ri(3, 5), pl = ri(1, 2);
    const pu = ri(u0, Math.max(u0, u1 - pw + 1)), pv = ri(v0, Math.max(v0, v1 - pl + 1));
    for (let vv = pv; vv < pv + pl && vv <= v1; vv++) for (let uu = pu; uu < pu + pw && uu <= u1; uu++) deco(uu, vv, 'g');
    const qu = pu + ri(-2, 2), qv = pv + ri(-1, 1);
    for (let vv = Math.max(v0, qv); vv <= Math.min(v1, qv + ri(0, 1)); vv++) for (let uu = Math.max(u0, qu); uu <= Math.min(u1, qu + ri(1, 3)); uu++) deco(uu, vv, 'g');
  };
  const clampU = (x: number) => Math.max(UMIN, Math.min(UMAX, x));
  /** Una columna al otro lado de la ruta, para que el camino serpentee. */
  const across = (from: number, min: number) => (from < Wc / 2 ? ri(Math.min(from + min, UMAX), UMAX) : ri(UMIN, Math.max(UMIN, from - min)));

  // Lo que se pone encima del mapa, en coordenadas (u, v): personas y cosas.
  type Person = { u: number; v: number; face: 1 | -1; sight: number; role: Role; tag: string; forced: boolean; ev?: Ev; inTrees?: boolean };
  const people: Person[] = [];
  const things: { u: number; v: number; ev: Ev }[] = [];
  const watched = new Set<string>();
  const taken = new Set<string>();
  const K = (uu: number, vv: number) => `${uu},${vv}`;
  const addPerson = (p: Person) => {
    people.push(p);
    taken.add(K(p.u, p.v));
    if (at(p.u, p.v) === 'T') { set(p.u, p.v, '.'); p.inTrees = true; }
    for (let i = 1; i <= p.sight; i++) watched.add(K(p.u + p.face * i, p.v));
  };
  const addThing = (uu: number, vv: number, ev: Omit<Ev, 'x' | 'y'>) => {
    things.push({ u: uu, v: vv, ev: { ...ev, x: 0, y: 0 } as Ev });
    taken.add(K(uu, vv));
    if (at(uu, vv) === 'T') set(uu, vv, '.');
  };
  const free = (uu: number, vv: number) => inside(uu, vv) && !taken.has(K(uu, vv)) && !watched.has(K(uu, vv));
  const nextTo = (uu: number, vv: number, chs: string[]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([du, dv]) => chs.includes(at(uu + du, vv + dv)));

  const lvl = r.level;
  // Lo que hay por el suelo: curas y, como en los juegos, Poké Balls de todo tipo (de 2 en 2 o de 3 en 3: 'id*n').
  const goodies = lvl < 30
    ? ['potion', 'superpotion', 'pokeball*5', 'greatball*2', 'nestball*2', 'netball*2', 'premierball*2', 'quickball', 'antidote', 'paralyzeheal', 'repel*2', 'ether']
    : lvl < 60
      ? ['superpotion', 'hyperpotion', 'greatball*3', 'ultraball*2', 'quickball*2', 'duskball*2', 'timerball*2', 'repeatball*2', 'healball*3', 'netball*3', 'revive', 'elixir', 'fullheal', 'superrepel*2']
      : ['hyperpotion', 'fullrestore', 'maxpotion', 'ultraball*3', 'quickball*3', 'timerball*3', 'duskball*3', 'maxrevive', 'elixir', 'maxrepel*2'];
  // Lo escondido, como en los juegos: además de curas, objetos de valor para vender en las tiendas.
  const treasure = lvl < 30 ? ['tinymushroom', 'pearl', 'stardust', 'nugget'] : lvl < 60 ? ['bigmushroom', 'bigpearl', 'starpiece', 'nugget', 'rarebone'] : ['balmmushroom', 'pearlstring', 'cometshard', 'bignugget', 'starpiece'];
  const rare = ['goldbottlecap', 'bottlecap', 'maxrevive', 'ultraball', 'firestone', 'waterstone', 'thunderstone', 'leafstone', 'moonstone', 'sunstone', 'shinystone', 'duskstone', 'dawnstone', 'icestone', 'linkingcord'];
  let nItem = 0, nExtra = 0, nPocket = 0, nSand = 0;
  /** Islotes del mar que guardan la MT de la ruta (o algo raro). */
  const seaIslets: { u: number; v: number }[] = [];
  const count: Record<string, number> = {};
  const tag = (role: string) => `${role}${(count[role] = (count[role] ?? 0) + 1)}`;
  const item = (uu: number, vv: number, what = pick(goodies)) => {
    const [id, n] = what.split('*');
    addThing(uu, vv, { type: 'item', id: `item.${r.slug}.${++nItem}`, item: id, qty: Number(n ?? 1) });
  };
  // Árboles de bayas: las de cada parte del juego (dan fruto cada día).
  const berries = lvl < 30 ? ['oranberry', 'pechaberry', 'cheriberry', 'chestoberry', 'rawstberry', 'aspearberry', 'persimberry']
    : lvl < 60 ? ['sitrusberry', 'oranberry', 'leppaberry', 'lumberry', 'persimberry', 'occaberry', 'passhoberry']
      : ['sitrusberry', 'lumberry', 'leppaberry', 'liechiberry', 'salacberry', 'petayaberry', 'yacheberry'];
  let nBerry = 0;
  const berry = (uu: number, vv: number, kind = pick(berries)) => addThing(uu, vv, { type: 'berry', id: `berry.${r.slug}.${++nBerry}`, berry: kind, qty: ri(2, 3) });
  // Rocas grandes de adorno (no se rompen): una casilla sólida con su dibujo encima.
  const rocks: { u: number; v: number }[] = [];
  const boulder = (uu: number, vv: number) => { set(uu, vv, 'H'); taken.add(K(uu, vv)); rocks.push({ u: uu, v: vv }); };
  // Casas de descanso: parcelas de 8 x 8 (la casa se pone al girar el mapa, para que quede derecha).
  const plots: { u0: number; v0: number }[] = [];
  // Islotes de los lagos y finales de los embarcaderos (para el objeto del islote y quien pesca).
  const islets: { u: number; v: number }[] = [];
  const piers: { u: number; v: number; face: 1 | -1 }[] = [];

  // ---- qué pasa en cada paso entre tramos (se decide antes de construir: los pasos con obstáculo son más largos)
  const plan = r.plan;
  const inner = plan.length - 1;
  const gates = r.gates ?? [];
  const landGates = gates.filter((x) => x !== 'water');
  if (gates.includes('water') !== plan.includes('canal')) throw new Error(`${r.slug}: una ruta con agua que cruzar necesita un canal (y al revés)`);
  if (landGates.includes('climb') && !vertical) throw new Error(`${r.slug}: las paredes de escalada solo van en rutas de norte a sur`);
  const gateAt: (string | undefined)[] = Array(inner).fill(undefined);
  landGates.forEach((gate, k) => {
    const i = Math.floor(((k + 0.5) * inner) / landGates.length);
    if (gateAt[i]) throw new Error(`${r.slug}: no caben todos los obstáculos (${landGates.join(', ')})`);
    gateAt[i] = gate;
  });
  const roleAt: Role[] = Array(inner).fill('paso');
  if (r.boss) for (let i = inner - 1; i >= 0; i--) if (!gateAt[i]) { roleAt[i] = 'jefe'; break; }
  const plain = roleAt.map((x, i) => (x === 'paso' && !gateAt[i] ? i : -1)).filter((i) => i >= 0);
  if (r.tier >= 2 && inner >= 2 && plain.length && rnd() < 0.5) roleAt[pick(plain)] = 'pareja';

  // ---- el recorrido
  type Neck = { v0: number; v1: number; u: number };
  type Area = { kind: RouteKind; u0: number; u1: number; v0: number; v1: number };
  type Off = { side: -1 | 1; ov: number; mouthU: number; endU: number };
  const necks: Neck[] = [];
  const areas: Area[] = [];
  const offs: Off[] = [];
  const rivers: { bu: number; r0: number; r1: number }[] = [];
  let u = ri(7, 15), v = 0;
  const neck = (len: number) => {
    necks.push({ v0: v, v1: v + len - 1, u });
    // En el mar, el paso es un canal de 2 entre arrecifes que van de lado a lado.
    if (sea) for (let vv = v; vv < v + len; vv++) for (let uu = 1; uu <= Wc - 2; uu++) set(uu, vv, 'K');
    box(u, v, u + 1, v + len - 1, sea ? '~' : ',');
    v += len;
  };

  /** Desvío sin salida desde la columna `edge` (borde de una zona) hacia `side`, entre las filas lo y hi. */
  const offshoot = (edge: number, side: -1 | 1, lo: number, hi: number, avoid: number[], small = false): boolean => {
    const len = small ? ri(2, 3) : ri(3, 5);
    const near = edge + side, far = edge + side * len, e1 = far + side, e2 = far + side * 2;
    if (Math.min(near, e2) < 2 || Math.max(near, e2) > Wc - 3) return false;
    const rowsOk: number[] = [];
    for (let ov = lo + 1; ov + 2 <= hi; ov++) if (!avoid.some((a) => a >= ov - 1 && a <= ov + 2)) rowsOk.push(ov);
    if (!rowsOk.length) return false;
    const ov = pick(rowsOk);
    for (let vv = ov - 1; vv <= ov + 2; vv++) for (let uu = Math.min(near, e2); uu <= Math.max(near, e2); uu++) if (at(uu, vv) !== 'T') return false;
    box(Math.min(near, far), ov, Math.max(near, far), ov + 1, '.');
    box(Math.min(e1, e2), ov - 1, Math.max(e1, e2), ov + 2, '.');
    if (rnd() < 0.5) box(Math.min(e1, e2), ov + 2, Math.max(e1, e2), ov + 2, '"');
    offs.push({ side, ov, mouthU: near, endU: e2 });
    return true;
  };

  /**
   * Sendero: camino de 4 de ancho con hierba alta de lado a lado y un entrenador en la fila de árboles que lo mira
   * entero (vista 4). A veces, un carril paralelo con un bordillo que solo se baja: atajo para la vuelta.
   */
  const sendero = () => {
    const run = ri(6, 9) + (r.tier === 3 ? 1 : 0);
    const rv0 = v, rv1 = v + run - 1;
    box(u - 1, rv0, u + 2, rv1, '.');
    box(u, rv0, u + 1, rv1, ',');
    areas.push({ kind: 'sendero', u0: u - 1, u1: u + 2, v0: rv0, v1: rv1 });
    // El carril solo vale de atajo de vuelta si el bordillo se baja hacia la entrada: en las rutas que van al sur
    // se podría usar para esquivar el combate a la ida, así que ahí no hay carril (ni en las cuevas).
    let lane: -1 | 0 | 1 = 0;
    if (!cave && r.side !== 'S' && run >= 7 && rnd() < 0.8) {
      if (vertical) {
        const L = u - 4 >= 2, R = u + 5 <= Wc - 3;
        if (L || R) lane = L && (!R || rnd() < 0.5) ? -1 : 1;
      } else if (u - 5 >= 2) lane = -1;
    }
    const tside: -1 | 1 = lane ? (lane > 0 ? -1 : 1) : rnd() < 0.5 ? -1 : 1;
    const tv = ri(rv0 + 2, rv1 - 2);
    const g0 = ri(rv0 + 1, rv1 - 2);
    box(u - 1, g0, u + 2, Math.min(rv1 - 1, g0 + ri(0, 2)), '"');
    if (lane && vertical) {
      const l0 = lane < 0 ? u - 4 : u + 4;
      box(l0, rv0, l0 + 1, rv1, '.');
      clear(Math.min(l0, u - 1), rv0, Math.max(l0 + 1, u + 2), rv0);
      clear(Math.min(l0, u - 1), rv1, Math.max(l0 + 1, u + 2), rv1);
      const vL = ri(rv0 + 2, rv1 - 2);
      set(l0, vL, '_'); set(l0 + 1, vL, '_');
      if (rnd() < 0.6) deco(l0 + ri(0, 1), ri(rv0 + 1, rv1 - 1), 'f');
      areas.push({ kind: 'sendero', u0: l0, u1: l0 + 1, v0: rv0, v1: rv1 });
    } else if (lane) {
      // Rutas de este a oeste: un prado más alto al norte. Se entra por el final del tramo y se baja de un salto.
      box(u - 5, rv0 + 1, u - 3, rv1, '.');
      set(u - 2, rv1, '.');
      for (let vv = rv0 + 1; vv < rv1; vv++) set(u - 2, vv, '_');
      deco(ri(u - 5, u - 3), ri(rv0 + 1, rv1 - 1), 'f');
      if (rnd() < 0.6) patch(u - 5, rv0 + 1, u - 3, rv1 - 1);
      areas.push({ kind: 'sendero', u0: u - 5, u1: u - 3, v0: rv0 + 1, v1: rv1 });
    }
    addPerson({ u: tside < 0 ? u - 2 : u + 3, v: tv, face: tside < 0 ? 1 : -1, sight: 4, role: 'sendero', tag: tag('sendero'), forced: true });
    // Desvío con un objeto, nunca por el lado del carril.
    if (rnd() < 0.8) {
      const sides: (-1 | 1)[] = lane ? [tside] : rnd() < 0.5 ? [-1, 1] : [1, -1];
      for (const s of sides) if (offshoot(s < 0 ? u - 1 : u + 2, s, rv0, rv1, [tv])) break;
    }
    v = rv1 + 1;
    // Curva: el camino cruza al otro lado (en S).
    if (rnd() < 0.75) {
      const nu = across(u, 4);
      const lo = Math.min(u, nu) - 1, hi = Math.max(u, nu) + 2;
      box(lo, v, hi, v + 3, '.');
      box(u, v, u + 1, v + 2, ',');
      box(Math.min(u, nu), v + 1, Math.max(u, nu) + 1, v + 2, ',');
      box(nu, v + 1, nu + 1, v + 3, ',');
      if (rnd() < 0.6) deco(ri(lo, hi), v + (rnd() < 0.5 ? 0 : 3), 'f');
      areas.push({ kind: 'sendero', u0: lo, u1: hi, v0: v, v1: v + 3 });
      v += 4;
      u = nu;
    }
  };

  /** Claro: zona abierta para respirar, con flores, hierba, un desvío y quizá un entrenador que se puede esquivar. */
  const claro = () => {
    const len = ri(6, 9);
    const nu = across(u, 3);
    const lo = Math.min(u, nu), hi = Math.max(u, nu) + 1;
    const c0 = Math.max(2, lo - ri(2, 4)), c1 = Math.min(Wc - 3, hi + ri(2, 4));
    const v0 = v, v1 = v + len - 1;
    box(c0, v0, c1, v1, '.');
    const mid = v0 + Math.floor(len / 2) - 1;
    box(u, v0, u + 1, mid, ',');
    box(lo, mid, hi, mid + 1, ',');
    box(nu, mid, nu + 1, v1, ',');
    for (let k = ri(2, 3); k > 0; k--) patch(c0, v0, c1, v1);
    for (let k = ri(2, 4); k > 0; k--) deco(ri(c0, c1), ri(v0, v1), 'f');
    if (len >= 7 && rnd() < 0.7) deco(ri(c0 + 1, c1 - 2), ri(v0 + 1, v1 - 2), 't');
    areas.push({ kind: 'claro', u0: c0, u1: c1, v0, v1 });
    const sides: (-1 | 1)[] = rnd() < 0.5 ? [-1, 1] : [1, -1];
    for (const s of sides) if (offshoot(s < 0 ? c0 : c1, s, v0, v1, [])) break;
    // Un entrenador en el borde del claro, mirando hacia dentro (se puede rodear).
    if (rnd() < 0.75) {
      for (let tries = 0; tries < 20; tries++) {
        const left = rnd() < 0.5;
        const tu = left ? c0 : c1, tv = ri(v0 + 1, v1 - 1);
        if (!['.', '"', 'F'].includes(at(tu, tv)) || !free(tu, tv) || nextTo(tu, tv, [',']) || at(tu - (left ? 1 : -1), tv) !== 'T') continue;
        addPerson({ u: tu, v: tv, face: left ? 1 : -1, sight: 3, role: 'extra', tag: `${++nExtra}`, forced: false });
        break;
      }
    }
    v += len;
    u = nu;
  };

  /** Puente sobre un río de lado a lado (con árboles en las orillas): 2 o 3 entrenadores lo cruzan con la vista. */
  const puente = () => {
    const bu = u - ri(0, 1);
    box(bu, v, bu + 2, v + 1, ',');
    const r0 = v + 2, blen = ri(7, 10) + (r.tier === 3 ? 1 : 0), r1 = r0 + blen - 1;
    box(1, r0, Wc - 2, r1, '~');
    box(bu, r0, bu + 2, r1, '=');
    const k = blen >= 10 ? 3 : 2;
    const first = rnd() < 0.5;
    for (let i = 0; i < k; i++) {
      const tr = r0 + 1 + Math.floor(((i + 0.5) * (blen - 2)) / k);
      const left = (i % 2 === 0) === first;
      addPerson({ u: left ? bu : bu + 2, v: tr, face: left ? 1 : -1, sight: 2, role: 'puente', tag: tag('puente'), forced: true });
    }
    rivers.push({ bu, r0, r1 });
    box(bu, r1 + 1, bu + 2, r1 + 2, ',');
    v = r1 + 3;
    u = clampU(bu + ri(0, 1));
  };

  /**
   * Pradera: franjas de hierba con una fila de hierba alta de lado a lado, separadas por setos de árboles. Cada seto
   * tiene un hueco de 2 en un extremo (alternando, en zigzag) y un entrenador al lado que lo vigila.
   */
  const pradera = () => {
    // Más setos cuanto más difícil (pero sin alargar de más las rutas que ya tienen muchos tramos).
    const hedges = r.tier === 1 ? 2 : r.tier === 2 ? ri(2, 3) : plan.length >= 4 ? 2 : 3;
    // Anchura variable: unas praderas son más anchas (más zigzag) que otras.
    const f0 = Math.min(u, ri(2, 6)), f1 = Math.max(u + 1, Wc - 3 - ri(0, 4));
    let gapLeft = u >= Wc / 2;
    const bands: Area[] = [];
    for (let k = 0; k <= hedges; k++) {
      const bl = ri(3, 4), vb = v, ve = v + bl - 1;
      box(f0, vb, f1, ve, '.');
      const gr = ri(vb + 1, ve - 1);
      box(f0, gr, f1, gr, '"');
      patch(f0, vb, f1, ve);
      if (rnd() < 0.5) patch(f0, vb, f1, ve);
      for (let n = ri(1, 3); n > 0; n--) deco(ri(f0, f1), ri(vb, ve), 'f');
      const band: Area = { kind: 'pradera', u0: f0, u1: f1, v0: vb, v1: ve };
      areas.push(band);
      bands.push(band);
      v = ve + 1;
      if (k < hedges) {
        const gu = gapLeft ? f0 + ri(0, 2) : f1 - 1 - ri(0, 2);
        box(gu, v, gu + 1, v + 1, '.');
        addPerson({ u: gapLeft ? gu + 2 : gu - 1, v, face: gapLeft ? -1 : 1, sight: 2, role: 'seto', tag: tag('seto'), forced: true });
        v += 2;
        gapLeft = !gapLeft;
      }
    }
    // A veces, alguien más en la pradera (se puede rodear).
    if (rnd() < 0.4) {
      const b = pick(bands);
      for (let tries = 0; tries < 20; tries++) {
        const left = rnd() < 0.5;
        const tu = left ? f0 : f1, tv = ri(b.v0 + 1, b.v1 - 1);
        if (!['.', '"', 'F'].includes(at(tu, tv)) || !free(tu, tv) || nextTo(tu, tv, [','])) continue;
        addPerson({ u: tu, v: tv, face: left ? 1 : -1, sight: 3, role: 'extra', tag: `${++nExtra}`, forced: false });
        break;
      }
    }
    // Se sale por el lado contrario al último hueco: hay que cruzar la última franja.
    const lo = Math.max(UMIN, f0), hi = Math.min(UMAX, f1 - 1);
    u = gapLeft ? ri(lo, lo + 3) : ri(hi - 3, hi);
  };

  /** Canal: agua entre árboles que se cruza nadando, con pescadores en la orilla que la miran de lado a lado. */
  const canal = () => {
    const cu = u - ri(0, 1);
    box(cu, v, cu + 2, v, '.');
    const len = ri(9, 12) + (r.tier === 3 ? 1 : 0);
    const w0 = v + 1, w1 = w0 + len - 1;
    const parts: { v0: number; v1: number; cu: number }[] = [];
    let cu2 = cu;
    if (len >= 11 && rnd() < 0.6) {
      const b = ri(w0 + 4, w1 - 6);
      cu2 = Math.max(UMIN - 1, Math.min(UMAX, cu + (cu < Wc / 2 ? 1 : -1) * ri(3, 6)));
      box(cu, w0, cu + 2, b - 1, '~');
      box(Math.min(cu, cu2), b, Math.max(cu, cu2) + 2, b + 2, '~');
      box(cu2, b + 3, cu2 + 2, w1, '~');
      parts.push({ v0: w0, v1: b - 1, cu }, { v0: b + 3, v1: w1, cu: cu2 });
    } else {
      box(cu, w0, cu + 2, w1, '~');
      parts.push({ v0: w0, v1: w1, cu });
    }
    for (const p of parts) {
      const fv = ri(p.v0 + 1, p.v1 - 1);
      const left = rnd() < 0.5;
      addPerson({ u: left ? p.cu - 1 : p.cu + 3, v: fv, face: left ? 1 : -1, sight: 3, role: 'canal', tag: tag('pescador'), forced: true });
      // Un objeto en un entrante de la orilla de enfrente (se coge desde el agua).
      if (rnd() < 0.6) {
        const rowsOk = [];
        for (let vv = p.v0; vv <= p.v1; vv++) if (Math.abs(vv - fv) >= 2) rowsOk.push(vv);
        if (rowsOk.length) item(left ? p.cu + 3 : p.cu - 1, pick(rowsOk));
      }
    }
    box(cu2, w1 + 1, cu2 + 2, w1 + 1, '.');
    v = w1 + 2;
    u = clampU(cu2 + ri(0, 1));
  };

  /**
   * Lago: el camino bordea un lago con un seto en la orilla. Un entrenador entre los árboles de enfrente vigila el paseo (no se
   * puede esquivar: el seto no deja llegar al agua hasta después de él). Más adelante, un hueco para echarse a nadar (con
   * la medalla del surf) hasta un islote con algo valioso, y un embarcadero con alguien pescando al final.
   */
  const lago = () => {
    const len = ri(11, 14) + (r.tier === 3 ? 1 : 0);
    const v0 = v, v1 = v + len - 1;
    const right = u < Wc / 2;
    const p0 = u - 1, p1 = u + 2;
    box(p0, v0, p1, v1, '.');
    box(u, v0, u + 1, v1, ',');
    const fu = right ? p1 + 1 : p0 - 1;
    const l0 = right ? fu + 1 : 2, l1 = right ? Wc - 3 : fu - 1;
    for (let vv = v0 + 1; vv <= v1 - 1; vv++) {
      const edge = vv === v0 + 1 || vv === v1 - 1 ? ri(1, 3) : rnd() < 0.35 ? 1 : 0;
      for (let uu = l0; uu <= l1; uu++) if (!(right ? uu > l1 - edge : uu < l0 + edge)) set(uu, vv, '~');
      set(fu, vv, 'h');
    }
    for (let k = ri(1, 3); k > 0; k--) deco(ri(p0, p1), ri(v0, v1), 'f');
    areas.push({ kind: 'lago', u0: p0, u1: p1, v0, v1 });
    const tv = ri(v0 + 2, v0 + Math.floor(len / 2) - 1);
    addPerson({ u: right ? p0 - 1 : p1 + 1, v: tv, face: right ? 1 : -1, sight: 4, role: 'lago', tag: tag('lago'), forced: true });
    const bv = ri(tv + 3, v1 - 3);
    set(fu, bv, '.'); set(fu, bv + 1, '.');
    const rowsOk: number[] = [];
    for (let vv = v0 + 2; vv <= v1 - 2; vv++) if (vv < bv - 1 || vv > bv + 2) rowsOk.push(vv);
    if (rowsOk.length) {
      const pv = pick(rowsOk), plen = ri(2, 3);
      for (let i = 0; i <= plen; i++) set(fu + (right ? i : -i), pv, '=');
      piers.push({ u: fu + (right ? plen : -plen), v: pv, face: right ? 1 : -1 });
    }
    // Islote: un trozo de tierra de 2 x 2 rodeado de agua por todas partes.
    for (let tries = 0; tries < 40; tries++) {
      const iu = ri(Math.min(l0, l1), Math.max(l0, l1) - 1), iv = ri(v0 + 2, v1 - 3);
      let ok = true;
      for (let vv = iv - 1; vv <= iv + 2 && ok; vv++) for (let uu = iu - 1; uu <= iu + 2; uu++) if (at(uu, vv) !== '~') { ok = false; break; }
      if (!ok) continue;
      box(iu, iv, iu + 1, iv + 1, '.');
      islets.push({ u: iu, v: iv });
      if (rnd() < 0.5) berry(iu + 1, iv + 1);
      break;
    }
    v = v1 + 1;
  };

  /**
   * Bosque: un camino estrecho entre los árboles que gira varias veces, con hierba alta en el propio camino (no se
   * puede esquivar) y claros escondidos a los lados. En un recodo acecha alguien (un Cazabichos, un Campista...).
   */
  const bosque = () => {
    const turns = ri(2, 3);
    const who = ri(0, turns - 1);
    for (let k = 0; k < turns; k++) {
      const run = ri(4, 6);
      const rv0 = v, rv1 = v + run - 1;
      box(u, rv0, u + 1, rv1, ',');
      const g0 = ri(rv0, rv1 - 2);
      box(u, g0, u + 1, Math.min(rv1, g0 + ri(1, 3)), '"');
      areas.push({ kind: 'bosque', u0: u, u1: u + 1, v0: rv0, v1: rv1 });
      let tv = -1;
      if (k === who) {
        const sd = rnd() < 0.5 ? -1 : 1;
        tv = ri(rv0 + 1, rv1 - 1);
        addPerson({ u: sd < 0 ? u - 1 : u + 2, v: tv, face: sd < 0 ? 1 : -1, sight: 2, role: 'bosque', tag: tag('bosque'), forced: true });
      }
      if (rnd() < 0.75) {
        const sides: (-1 | 1)[] = rnd() < 0.5 ? [-1, 1] : [1, -1];
        for (const sd of sides) if (offshoot(sd < 0 ? u : u + 1, sd, rv0, rv1, tv >= 0 ? [tv] : [], true)) break;
      }
      v = rv1 + 1;
      if (k < turns - 1) {
        const nu = across(u, 3);
        box(Math.min(u, nu), v, Math.max(u, nu) + 1, v + 1, ',');
        v += 2;
        u = nu;
      }
    }
    box(u, v, u + 1, v + 1, ',');
    v += 2;
  };

  /**
   * Casa de descanso, como en Sinnoh: un claro con una casita (dentro curan al equipo, y siempre hay alguien con algo
   * que contar o que pedir), un huerto vallado con árboles de bayas y flores. Sin combates.
   */
  const descanso = () => {
    const len = 14;
    const v0 = v, v1 = v + len - 1;
    const right = u < Wc / 2;
    const c0 = right ? Math.max(2, u - 2) : 2, c1 = right ? Wc - 3 : Math.min(Wc - 3, u + 3);
    box(c0, v0, c1, v1, '.');
    box(u, v0, u + 1, v1, ',');
    areas.push({ kind: 'descanso', u0: c0, u1: c1, v0, v1 });
    const pu0 = right ? u + 3 : u - 10, pv0 = v0 + 1;
    plots.push({ u0: pu0, v0: pv0 });
    for (let vv = pv0; vv <= pv0 + 7; vv++) for (let uu = pu0; uu <= pu0 + 7; uu++) taken.add(K(uu, vv));
    // Huerto: valla de 7 x 5 con la entrada hacia el camino; dentro, una fila de árboles de bayas con paso alrededor.
    const gu0 = right ? u + 3 : u - 9, gv0 = v0 + 9;
    for (let uu = gu0; uu <= gu0 + 6; uu++) { set(uu, gv0, '|'); set(uu, gv0 + 4, '|'); }
    for (let vv = gv0; vv <= gv0 + 4; vv++) { set(gu0, vv, '|'); set(gu0 + 6, vv, '|'); }
    box(gu0 + 1, gv0 + 1, gu0 + 5, gv0 + 3, '.');
    set(right ? gu0 : gu0 + 6, gv0 + 1, '.');
    const kinds = [pick(berries), pick(berries)];
    for (const [i, du] of [1, 3, 5].entries()) berry(gu0 + du, gv0 + 2, kinds[i % 2]);
    for (let vv = gv0 + 1; vv <= gv0 + 3; vv += 2) for (let uu = gu0 + 1; uu <= gu0 + 5; uu++) taken.add(K(uu, vv));
    for (let k = ri(2, 4); k > 0; k--) deco(ri(c0, c1), ri(v0, v1), 'f');
    addThing(right ? u + 2 : u - 1, v0, { type: 'sign', text: `CASA DE DESCANSO\nPasa y descansa un rato. ¡Aquí cuidan de tus Pokémon!` });
    v = v1 + 1;
  };

  /** Islote de arena con hierba en medio (en el mar). Devuelve false si no cabe. */
  const islet = (u0: number, v0: number, w: number, h: number) => {
    for (let vv = v0 - 1; vv <= v0 + h; vv++) for (let uu = u0 - 1; uu <= u0 + w; uu++) if (at(uu, vv) !== '~' || taken.has(K(uu, vv)) || watched.has(K(uu, vv))) return false;
    box(u0, v0, u0 + w - 1, v0 + h - 1, ',');
    if (w >= 4 && h >= 3) box(u0 + 1, v0 + 1, u0 + w - 2, v0 + h - 2, '.');
    return true;
  };
  let gapLeft = rnd() < 0.5;
  /** Un trozo de mar abierto: islotes (objetos, perlas escondidas, bayas), rocas sueltas y, a veces, alguien nadando. */
  const openSea = (v0: number, v1: number) => {
    for (let n = ri(1, 3), tries = 0; n > 0 && tries < 40; tries++) {
      const w = ri(3, 6), h = ri(2, 3), iu = ri(2, Wc - 3 - w), iv = ri(v0 + 1, Math.max(v0 + 1, v1 - h));
      if (iv + h - 1 > v1 || !islet(iu, iv, w, h)) continue;
      n--;
      const where = { u: iu + ri(0, w - 1), v: iv + ri(0, h - 1) };
      if (rnd() < 0.3) seaIslets.push(where);
      else if (rnd() < 0.5) item(where.u, where.v);
      else addThing(where.u, where.v, { type: 'item', id: `item.${r.slug}.arena${++nSand}`, item: pick(['pearl', 'pearl', 'bigpearl', 'stardust', 'heartscale', 'shoalsalt', 'shoalshell'].filter((x) => itemsData.items[x as keyof typeof itemsData.items])), qty: 1, hidden: true });
      if (w * h >= 9 && rnd() < 0.6) { const bu = iu + ri(1, w - 2), bv = iv + ri(1, h - 2); if (at(bu, bv) === '.' && free(bu, bv)) berry(bu, bv); }
      // A veces alguien nada cerca del islote y lo vigila (combate opcional: guarda lo que hay en él).
      if (rnd() < 0.35) {
        const left = iu > Wc / 2, su = left ? iu - 3 : iu + w + 2, sv = iv + ri(0, h - 1);
        if (su >= 1 && su <= Wc - 2 && at(su, sv) === '~' && free(su, sv)) addPerson({ u: su, v: sv, face: left ? 1 : -1, sight: 2, role: 'mar', tag: tag('nadador'), forced: false });
      }
    }
    for (let k = ri(2, 4); k > 0; k--) {
      const ru = ri(2, Wc - 3), rv = ri(v0, v1);
      if (at(ru, rv) === '~' && free(ru, rv) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([du, dv]) => at(ru + du, rv + dv) === '~')) { set(ru, rv, 'K'); taken.add(K(ru, rv)); }
    }
  };
  /**
   * Mar abierto: dos trozos de mar con islotes, separados por un arrecife de lado a lado con un hueco de 2. Al lado
   * del hueco nada alguien que lo vigila: no se puede esquivar. Los huecos van en zigzag, como en las praderas, y el
   * arrecife no es recto del todo (rocas que sobresalen).
   */
  const mar = () => {
    const lenA = ri(5, 7), lenB = ri(5, 7);
    const v0 = v;
    areas.push({ kind: 'mar', u0: 1, u1: Wc - 2, v0, v1: v0 + lenA + 1 + lenB });
    openSea(v0, v0 + lenA - 2);
    const rv = v0 + lenA;
    const gu = gapLeft ? ri(3, 8) : ri(Wc - 10, Wc - 5);
    for (let uu = 1; uu <= Wc - 2; uu++) { set(uu, rv, 'K'); set(uu, rv + 1, 'K'); }
    // Rocas que sobresalen del arrecife (lejos del hueco).
    for (let uu = 2; uu <= Wc - 4; uu += 2) {
      if (Math.abs(uu - gu) < 4 || rnd() > 0.35) continue;
      const vv = rnd() < 0.5 ? rv - 1 : rv + 2;
      if ([uu, uu + 1].every((x) => at(x, vv) === '~' && free(x, vv))) { set(uu, vv, 'K'); set(uu + 1, vv, 'K'); taken.add(K(uu, vv)); taken.add(K(uu + 1, vv)); }
    }
    box(gu, rv, gu + 1, rv + 1, '~');
    const su = gapLeft ? gu + 2 : gu - 1;
    set(su, rv, '~');
    // A veces vigilan el hueco dos (combate doble, como las parejas de las rutas de tierra).
    addPerson({ u: su, v: rv, face: gapLeft ? -1 : 1, sight: 2, role: rnd() < 0.3 ? 'pareja' : 'mar', tag: tag('nadador'), forced: true });
    gapLeft = !gapLeft;
    openSea(rv + 3, rv + 1 + lenB);
    v = rv + 2 + lenB;
    u = clampU(ri(UMIN, UMAX));
  };
  /**
   * Isla grande en medio del mar: playa alrededor y césped dentro, con una casa de descanso (curan al equipo), un
   * huerto de bayas y gente. Se puede rodear nadando. En una ruta sin salida es el final: ahí espera lo que ponga
   * la historia (un legendario...).
   */
  const isla = (last = false) => {
    if (!last) {
      // Isla que hay que cruzar a pie: de lado a lado (no se puede rodear nadando), con playa arriba y abajo y bosque a
      // los lados. En medio, una hilera de árboles con un hueco que vigila alguien de la isla. Arriba, la casa de
      // descanso (curan al equipo) y el huerto de bayas; abajo, flores, árboles y algún objeto.
      const len = 21, v0 = v, v1 = v + len - 1;
      box(1, v0 + 1, Wc - 2, v1 - 1, ',');
      box(2, v0 + 2, Wc - 3, v1 - 2, '.');
      for (let vv = v0 + 2; vv <= v1 - 2; vv++) {
        set(1, vv, 'T'); set(Wc - 2, vv, 'T');
        if (rnd() < 0.5) set(2, vv, 'T');
        if (rnd() < 0.5) set(Wc - 3, vv, 'T');
      }
      const vm = v0 + 11;
      for (let uu = 2; uu <= Wc - 3; uu++) { set(uu, vm, 'T'); set(uu, vm + 1, 'T'); }
      const gu = ri(UMIN + 2, UMAX - 2);
      box(gu, vm, gu + 1, vm + 1, ',');
      const left = rnd() < 0.5;
      addPerson({ u: left ? gu - 1 : gu + 2, v: vm, face: left ? 1 : -1, sight: 2, role: 'isla', tag: tag('isla'), forced: true });
      areas.push({ kind: 'isla', u0: 4, u1: Wc - 5, v0: v0 + 2, v1: vm - 1 });
      areas.push({ kind: 'isla', u0: 4, u1: Wc - 5, v0: vm + 2, v1: v1 - 2 });
      const right = rnd() < 0.5;
      const pu0 = right ? Wc - 12 : 4;
      plots.push({ u0: pu0, v0: v0 + 3 });
      for (let vv = v0 + 3; vv <= v0 + 10; vv++) for (let uu = pu0; uu <= pu0 + 7; uu++) taken.add(K(uu, vv));
      const bu0 = right ? 5 : Wc - 10;
      for (const du of [0, 2, 4]) berry(bu0 + du, v0 + 5);
      for (let k = ri(4, 7); k > 0; k--) deco(ri(4, Wc - 5), ri(v0 + 2, v1 - 2), 'f');
      for (let k = ri(2, 3); k > 0; k--) { const tu = ri(4, Wc - 6), tv = ri(vm + 3, v1 - 4); if (!taken.has(K(tu, tv)) && !taken.has(K(tu + 1, tv + 1)) && !watched.has(K(tu, tv))) deco(tu, tv, 't'); }
      v = v1 + 1;
      return;
    }
    const len = 16;
    const v0 = v, v1 = v + len - 1;
    const i0 = 4, i1 = Wc - 5;
    box(i0, v0 + 1, i1, v1 - 1, ',');
    box(i0 + 1, v0 + 2, i1 - 1, v1 - 2, '.');
    areas.push({ kind: 'isla', u0: i0 + 1, u1: i1 - 1, v0: v0 + 2, v1: v1 - 2 });
    // Final de una ruta sin salida: lo que ponga la historia, en el centro de la isla, con flores alrededor.
    const cu = Math.floor(Wc / 2) - 1, cv = v0 + Math.floor(len / 2);
    for (let k = 10; k > 0; k--) deco(ri(i0 + 1, i1 - 1), ri(v0 + 2, v1 - 2), 'f');
    box(cu - 1, cv - 1, cu + 2, cv + 1, '.');
    (r.end ?? []).forEach((e, i) => addThing(cu + i * 2, cv - (i ? 0 : 0), e));
    v = v1 + 1;
  };

  const SECTIONS: Record<RouteKind, () => void> = { sendero, claro, puente, pradera, canal, lago, bosque, descanso, mar, isla: () => isla(false) };
  neck(3);
  plan.forEach((kind, i) => {
    if (r.deadEnd && i === plan.length - 1) { isla(true); return; }
    SECTIONS[kind]();
    if (i < inner) neck(sea ? ri(2, 3) : gateAt[i] && gateAt[i] !== 'climb' ? 4 : ri(3, 4));
  });
  if (!r.deadEnd) neck(3);
  else box(1, v, Wc - 2, v, 'K');
  if (r.deadEnd) v++;
  const Lc = v;
  // En el mar, la primera y la última fila son arrecife salvo la entrada y la salida (agua).
  if (sea) {
    for (let uu = 1; uu <= Wc - 2; uu++) if (uu !== necks[0].u && uu !== necks[0].u + 1) set(uu, 0, 'K');
    if (!r.deadEnd) { const nl0 = necks[necks.length - 1]; for (let uu = 1; uu <= Wc - 2; uu++) if (uu !== nl0.u && uu !== nl0.u + 1) set(uu, Lc - 1, 'K'); }
  }
  const n0 = necks[0], nl = necks[necks.length - 1];

  // ---- los pasos entre tramos: obstáculos y quien los vigila
  necks.slice(1, r.deadEnd ? undefined : -1).forEach((nk, i) => {
    if (sea) {
      // En el mar, alguien nada junto al canal entre los arrecifes y lo vigila.
      const vv = nk.v0 + ri(0, nk.v1 - nk.v0), left = rnd() < 0.5, su = left ? nk.u - 1 : nk.u + 2;
      set(su, vv, '~');
      addPerson({ u: su, v: vv, face: left ? 1 : -1, sight: 2, role: 'mar', tag: tag('nadador'), forced: true });
      return;
    }
    const gate = gateAt[i];
    if (gate === 'climb') { box(nk.u, nk.v0, nk.u + 1, nk.v1, 'C'); return; }
    if (gate) box(nk.u, nk.v0 + 1, nk.u + 1, nk.v0 + 1, gate === 'bush' ? 'B' : 'R');
    const vv = gate ? nk.v0 + 2 : nk.v0 + ri(1, nk.v1 - nk.v0 - 1);
    const left = rnd() < 0.5;
    const role = gate ? 'paso' : roleAt[i];
    addPerson({ u: left ? nk.u - 1 : nk.u + 2, v: vv, face: left ? 1 : -1, sight: 2, role, tag: role === 'paso' ? `paso${i + 1}` : role, forced: true });
  });

  // ---- historia: en el paso de entrada (bloqueos y combates) y en el de salida (atajos que se abren más tarde)
  for (const e of r.story ?? []) {
    const { at: where, ...rest } = e as Ev & { at?: string };
    if (where === 'side') {
      // Al lado del camino de entrada, mirándolo de lado a lado: el combate de historia no se puede esquivar.
      addPerson({ u: n0.u - 1, v: 1, face: 1, sight: (rest.sight as number) ?? 2, role: 'historia', tag: '', forced: true, ev: rest as Ev });
    } else addThing(where === 'block1' ? n0.u + 1 : n0.u, 2, rest);
  }
  for (const e of r.storyEnd ?? []) {
    const { at: where, ...rest } = e as Ev & { at?: string };
    addThing(where === 'block1' ? nl.u + 1 : nl.u, Lc - 3, rest);
  }
  // Cartel en la entrada (en el mar no hay dónde clavarlo).
  if (!sea) addThing(n0.u + 2, 1, { type: 'sign', text: `${r.name.toUpperCase()}\n${r.flavor ?? `${r.fromName} · ${r.toName}`}\nDificultad: ${'★'.repeat(r.tier)}${'☆'.repeat(3 - r.tier)}` });

  // ---- desvíos: los primeros guardan un objeto raro tras un obstáculo; los demás, un objeto (a veces vigilado)
  const pocketKinds = [...(r.pockets ?? [])];
  for (const o of offs) {
    const kind = pocketKinds.shift();
    if (kind) {
      const ch = kind === 'bush' ? 'B' : kind === 'rock' ? 'R' : '~';
      set(o.mouthU, o.ov, ch);
      set(o.mouthU, o.ov + 1, ch);
      addThing(o.endU, o.ov, { type: 'item', id: `item.${r.slug}.escondido${++nPocket}`, item: pick(rare), qty: 1 });
    } else if (rnd() < 0.55) {
      addPerson({ u: o.endU, v: o.ov, face: o.side < 0 ? 1 : -1, sight: 3, role: 'extra', tag: `${++nExtra}`, forced: false });
      item(o.endU, o.ov - 1);
    } else item(o.endU, o.ov);
  }
  // Rincones que no han cabido en un desvío. Agua: una islita en el río, a la que se llega nadando desde un
  // embarcadero en la orilla de después del puente. Arbusto o roca: un hueco en el borde de la pradera.
  for (const kind of pocketKinds) {
    const rv = rivers[0];
    if (kind === 'water' && rv && !rivers.some((x) => (x as { used?: boolean }).used)) {
      (rv as { used?: boolean }).used = true;
      const right = rv.bu + 9 <= Wc - 3;
      set(right ? rv.bu + 3 : rv.bu - 1, rv.r1 + 1, '.');
      const iu = right ? ri(rv.bu + 6, Wc - 4) : ri(2, rv.bu - 5);
      const iv = ri(rv.r0 + 1, rv.r1 - 2);
      box(iu, iv, iu + 1, iv + 1, '.');
      addThing(iu, iv, { type: 'item', id: `item.${r.slug}.isla`, item: pick(rare), qty: 1 });
      continue;
    }
    const bands = areas.filter((a) => a.kind === 'pradera' && a.v1 - a.v0 >= 2);
    for (let tries = 0; tries < 30 && bands.length; tries++) {
      const b = pick(bands);
      const left = rnd() < 0.5;
      const nu = left ? b.u0 - 1 : b.u1 + 1, ou = left ? b.u0 : b.u1, nv = ri(b.v0 + 1, b.v1 - 1);
      if (!free(ou, nv) || !free(nu, nv) || at(nu, nv) !== 'T' || !['.', '"', 'F'].includes(at(ou, nv)) || nextTo(ou, nv, [','])) continue;
      set(ou, nv, kind === 'bush' ? 'B' : kind === 'rock' ? 'R' : '~');
      taken.add(K(ou, nv));
      addThing(nu, nv, { type: 'item', id: `item.${r.slug}.escondido${++nPocket}`, item: pick(rare), qty: 1 });
      break;
    }
  }

  // ---- objetos sueltos en claros y praderas, junto a los árboles (nunca donde mira un entrenador)
  const roomy = areas.filter((a) => ['claro', 'pradera', 'lago', 'descanso'].includes(a.kind));
  const spot = (a: Area, chs: string[], tries = 40, loose = false): { u: number; v: number } | null => {
    for (let t = 0; t < tries; t++) {
      const uu = ri(a.u0, a.u1), vv = ri(a.v0, a.v1);
      if (!chs.includes(at(uu, vv)) || !free(uu, vv) || (!loose && !nextTo(uu, vv, ['T'])) || nextTo(uu, vv, [',', '=', '_'])) continue;
      return { u: uu, v: vv };
    }
    return null;
  };
  let visible = things.filter((t) => t.ev.type === 'item').length;
  for (let tries = 0; visible < Math.max(3, plan.length + 1) && tries < 80 && roomy.length; tries++) {
    const s = spot(pick(roomy), ['.']);
    if (!s) continue;
    item(s.u, s.v);
    visible++;
  }
  // En las rutas largas, una excursionista amable cura al equipo (como las casas de descanso de los juegos).
  if (plan.length >= 4 && !cave && roomy.length && !plan.includes('descanso')) {
    const mid = [...roomy].sort((a, b) => Math.abs((a.v0 + a.v1) / 2 - Lc / 2) - Math.abs((b.v0 + b.v1) / 2 - Lc / 2));
    for (const a of mid) {
      const s = spot(a, ['.', 'F']);
      if (!s) continue;
      addThing(s.u, s.v, { type: 'heal', dir: 'down', sprite: 'npc-senora', text: '¡Hola! Se os ve cansados del viaje.\nDejad que cuide de vuestros Pokémon un ratito...' });
      break;
    }
  }
  // Cartel con un consejo, a la entrada de un claro.
  const tipArea = areas.find((a) => a.kind === 'claro');
  if (tipArea && plan.length >= 3) {
    const pathU = [...Array(Wc).keys()].find((uu) => at(uu, tipArea.v0) === ',');
    for (const uu of pathU !== undefined ? [pathU - 1, pathU + 2] : []) {
      if (!['.', '"', 'F'].includes(at(uu, tipArea.v0)) || !free(uu, tipArea.v0)) continue;
      set(uu, tipArea.v0, '.');
      addThing(uu, tipArea.v0, { type: 'sign', text: `CONSEJO DEL ENTRENADOR\n${TIPS[[...r.slug].reduce((h, ch) => h * 31 + ch.charCodeAt(0), r.level) % TIPS.length]}` });
      break;
    }
  }
  // Objetos escondidos: no se ven ni tapan el paso, pero un destello los delata de vez en cuando.
  const hiddenWant = plan.length >= 4 ? 2 : 1;
  const nooks = areas.filter((a) => a.kind !== 'puente' && a.kind !== 'canal');
  for (let tries = 0, hid = 0; hid < hiddenWant && tries < 200 && nooks.length; tries++) {
    const a = pick(nooks);
    const uu = ri(a.u0, a.u1), vv = ri(a.v0, a.v1);
    if (!['.', 'F'].includes(at(uu, vv)) || !free(uu, vv) || !nextTo(uu, vv, ['T'])) continue;
    const [what, n] = pick(rnd() < 0.3 ? rare : [...goodies, ...treasure]).split('*');
    addThing(uu, vv, { type: 'item', id: `item.${r.slug}.oculto${++hid}`, item: what, qty: Number(n ?? 1), hidden: true });
  }

  // ---- lo que da vida a la ruta: la MT, bayas, rocas y gente
  // La MT de la ruta (la elige main() según el nivel): en el islote del lago o, si no hay, en el primer rincón tras
  // un obstáculo o al fondo de un desvío. Los demás islotes guardan algo raro.
  islets.push(...seaIslets);
  islets.forEach((isl, i) => addThing(isl.u, isl.v, { type: 'item', id: `item.${r.slug}.islote${i + 1}`, item: i ? pick(rare) : 'tm:auto', qty: 1 }));
  if (!islets.length && !cave) {
    const cand = things.filter((t) => t.ev.type === 'item' && !t.ev.hidden).sort((a, b) =>
      Number(!String(a.ev.id).includes('escondido')) - Number(!String(b.ev.id).includes('escondido')) || b.v - a.v);
    if (cand[0]) { cand[0].ev.item = 'tm:auto'; cand[0].ev.qty = 1; }
  }
  if (!cave) {
    for (const a of areas) {
      if (a.kind === 'claro' && rnd() < 0.6) { const s = spot(a, ['.']); if (s) berry(s.u, s.v); }
      if (a.kind === 'pradera' && rnd() < 0.25) { const s = spot(a, ['.']); if (s) berry(s.u, s.v); }
      const nRocks = a.kind === 'claro' ? ri(1, 2) : a.kind === 'pradera' || a.kind === 'descanso' ? ri(0, 1) : 0;
      for (let k = 0; k < nRocks; k++) { const s = spot(a, ['.', 'F']); if (s) boulder(s.u, s.v); }
    }
    for (const o of offs) if (!things.some((t) => t.u === o.endU && Math.abs(t.v - o.ov) <= 1) && rnd() < 0.7) berry(o.endU, o.ov + 1);
  }
  // Gente de la ruta: quien pasea o descansa (con algo que contar) y lo que pone la historia (misiones, regalos).
  const roomyAll = areas.filter((a) => ['claro', 'pradera', 'descanso', 'lago', 'isla'].includes(a.kind));
  const folk = [...(r.folk ?? [])];
  if (!cave && roomyAll.length) {
    const f = ROUTE_FOLK[[...r.slug].reduce((h, ch) => h * 31 + ch.charCodeAt(0), 7) % ROUTE_FOLK.length];
    folk.push({ type: 'npc', dir: 'down', sprite: f[0], name: f[1], text: f[2].replace('{ruta}', r.name) });
  }
  for (const e of folk) {
    let placed = false;
    for (let tries = 0; tries < 60 && !placed; tries++) {
      // Primero junto a un árbol, en una zona amplia; si no, en cualquier sitio libre (en las islas no hay árboles).
      const a = pick(roomyAll.length && tries < 40 ? roomyAll : areas);
      const s = spot(a, ['.', 'F'], 40, tries >= 20);
      if (!s) continue;
      set(s.u, s.v, '.');
      addThing(s.u, s.v, { dir: 'down', ...e });
      placed = true;
    }
    // Lo de la historia y las misiones tiene que estar sí o sí (la gente de ambiente, si no cabe, no pasa nada).
    if (!placed && (r.folk ?? []).includes(e)) return `no hay sitio para ${(e.id as string) ?? e.type}`;
  }
  piers.forEach((pr, i) => {
    const f = (i === 0 && r.pier) || { type: 'npc', sprite: 'npc-abuelo', name: 'Pescador', text: pick(PIER_LINES) };
    addThing(pr.u, pr.v, { ...f, dir: vertical ? (pr.face > 0 ? 'right' : 'left') : (pr.face > 0 ? 'down' : 'up') });
  });
  if (r.pier && !piers.length) return 'falta el muelle para quien pesca';

  // ---- de (u, v) al mapa
  const W = vertical ? Wc : Lc, H = vertical ? Lc : Wc;
  const toXY = (uu: number, vv: number) => {
    if (r.side === 'N') return { x: uu, y: Lc - 1 - vv };
    if (r.side === 'S') return { x: uu, y: vv };
    if (r.side === 'E') return { x: vv, y: uu };
    return { x: Lc - 1 - vv, y: uu };
  };
  const sideDir = (face: 1 | -1): Dir => (vertical ? (face > 0 ? 'right' : 'left') : (face > 0 ? 'down' : 'up'));
  const g = grid(W, H);
  for (let vv = 0; vv < Lc; vv++) for (let uu = 0; uu < Wc; uu++) { const p = toXY(uu, vv); g[p.y][p.x] = c[vv][uu]; }
  const objects: { sprite: string; x: number; y: number }[] = rocks.map((k) => ({ sprite: 'deco-boulder', ...toXY(k.u, k.v) }));
  // Arrecifes: rocas en el mar (de 2 x 2 donde caben; si no, sueltas). En el borde del mapa no se dibujan: es el límite.
  {
    const used = new Set<string>();
    const isK = (x: number, y: number) => x > 0 && y > 0 && x < W - 1 && y < H - 1 && g[y][x] === 'K' && !used.has(`${x},${y}`);
    let alt = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!isK(x, y)) continue;
      if (isK(x + 1, y) && isK(x, y + 1) && isK(x + 1, y + 1) && rnd() < 0.85) {
        objects.push({ sprite: alt++ % 3 === 2 ? 'deco-searock2' : 'deco-searock', x, y });
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) used.add(`${x + dx},${y + dy}`);
      } else { objects.push({ sprite: 'deco-searock-s', x, y }); used.add(`${x},${y}`); }
    }
  }
  // Casas de descanso: la parcela girada es un cuadrado de 8 x 8; la casa va arriba y su puerta da a la parcela.
  const restDoors: { x: number; y: number }[] = [];
  for (const pl of plots) {
    const a = toXY(pl.u0, pl.v0), b = toXY(pl.u0 + 7, pl.v0 + 7);
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
    const sprite = rnd() < 0.5 ? 'bld-house-small2' : 'house-small';
    const { w, h, door } = BUILDINGS[sprite];
    const hx = x0 + ri(1, 8 - w - 1), hy = y0 + 7 - h;
    for (let yy = hy; yy < hy + h; yy++) for (let xx = hx; xx < hx + w; xx++) g[yy][xx] = yy < hy + 2 ? '.' : 'H';
    g[hy + h - 1][hx + door[0]] = 'D';
    objects.push({ sprite, x: hx, y: hy });
    restDoors.push({ x: hx + door[0], y: hy + h - 1 });
  }

  const id = `map.${r.slug}`;
  const encId = `enc.${r.slug}`;
  const m: MapOut = {
    id, name: r.name, tileSize: 16, legend: { ...OUTDOOR_LEGEND }, solid: [...OUTDOOR_SOLID], encounterTile: sea ? 'water' : 'tallgrass', encounters: encId,
    encounterRate: cave ? 0.07 : 0.09, area: id, spawn: [], warps: [], events: [], rows: [], ...(r.theme ? { theme: r.theme } : {}),
  };
  if (objects.length) m.objects = objects;

  // ---- entrenadores: una clase que encaje con la ruta, y un equipo de su estilo
  const trainerTypes = r.trainerTypes ?? [];
  const stage = lvl < 25 ? 0 : lvl < 50 ? 1 : lvl < 75 ? 2 : 3;
  const usedClasses: string[] = [], usedNames: string[] = [];
  const chooseClass = (role: Role): TClass => {
    if (role === 'canal') return CLASSES.find((k) => k.name === 'Pescador')!;
    if (role === 'mar') return pick(CLASSES.filter((k) => k.name === 'Nadador' || k.name === 'Nadadora'));
    if (role === 'isla') return pick(CLASSES.filter((k) => k.name === 'Pescador' || k.name === 'Campista'));
    if (role === 'jefe') return pick(BOSSES);
    const all = CLASSES.filter((k) => !['Pescador', 'Nadador', 'Nadadora'].includes(k.name));
    const fit = all.filter((k) => k.types.some((t) => trainerTypes.includes(t)));
    const base = fit.length >= 4 ? fit : [...fit, ...all.filter((k) => GENERIC.includes(k.name) && !fit.includes(k))];
    const fresh = base.filter((k) => !usedClasses.includes(k.name));
    const pool = fresh.length ? fresh : base.filter((k) => k.name !== usedClasses[usedClasses.length - 1]);
    const pref = pool.filter((k) => PREFER[role]?.includes(k.name));
    return pick(pref.length && rnd() < 0.6 ? pref : pool);
  };
  const nameFor = (k: TClass) => {
    const list = k.girls ? GIRLS : k.boys ? BOYS : rnd() < 0.5 ? BOYS : GIRLS;
    const left = list.filter((n) => !usedNames.includes(n));
    const n = pick(left.length ? left : list);
    usedNames.push(n);
    return n;
  };
  const levelsFor = (size: number, top: number) => Array.from({ length: size }, (_, i) => Math.max(2, top - (size - 1 - i) - (i < size - 1 ? ri(0, 1) : 0)));
  const mkTrainer = (p: Person, x: number, y: number): Ev => {
    const dir = sideDir(p.face);
    if (p.ev) return { ...p.ev, x, y, dir } as Ev;
    const late = p.v > Lc / 2;
    const tid = `trainer.${r.slug}.${p.tag}`;
    if (p.role === 'pareja') {
      const a = pick(GIRLS), b = pick(GIRLS.filter((n) => n !== a));
      const n = Math.min(6, 2 + 2 * Math.min(1, stage) + (r.tier === 3 ? 2 : 0));
      const tw = sea ? pick([['Water', 'Ice'], ['Water', 'Flying'], ['Water', 'Electric']]) : pick([['Normal', 'Fairy'], ['Bug', 'Grass'], ['Water', 'Ice'], ['Fire', 'Electric'], ['Psychic', 'Fairy']]);
      return {
        type: 'trainer', id: tid, x, y, dir, sight: p.sight, sprite: sea ? pick(['npc-t1', 'npc-t6']) : pick(['npc-chica', 'npc-t1', 'npc-t8']),
        name: `${sea ? 'Nadadoras' : 'Gemelas'} ${a} y ${b}`, intro: pick(['¡Somos dos y luchamos juntas! ¡Combate doble!', '¡Una, dos... y a por ti! ¡Combate doble!']),
        defeat: pick(['¡Ni juntas hemos podido!', '¡Nos has ganado a las dos a la vez!']), reward: 44 * lvl + 120,
        team: team(tw, Array.from({ length: n }, () => Math.max(2, lvl - ri(1, 3))), { smart: lvl >= 30, tms: lvl >= 55 }), doubles: true, casual: true,
      };
    }
    const k = chooseClass(p.role);
    usedClasses.push(k.name);
    const [intro, defeat] = pick(k.quotes);
    const boss = p.role === 'jefe';
    // Equipos: de 1-3 Pokémon al principio del juego a 3-6 al final; más en las rutas difíciles y en la segunda mitad.
    const size = Math.max(boss ? 3 : 1, Math.min(6, [1, 2, 2, 3][stage] + (r.tier - 2) + (late ? 1 : 0) + (rnd() < 0.4 ? 1 : 0) + (boss ? 2 : 0)));
    const top = boss ? lvl : lvl - 2 + (late ? 1 : 0);
    const own = k.types.filter((t) => trainerTypes.includes(t));
    const types = boss ? trainerTypes.slice(0, 3) : own.length ? own : trainerTypes.length && GENERIC.includes(k.name) ? trainerTypes : k.types;
    const reward = boss ? 80 * lvl + 300 : p.role === 'paso' ? 44 * lvl + 120 : (late ? 44 : 40) * lvl + 100;
    return {
      type: 'trainer', id: tid, x, y, dir, sight: p.sight, sprite: pick(k.sprites), name: `${k.name} ${nameFor(k)}`, intro, defeat, reward,
      team: team(types.length ? types : k.types, levelsFor(size, top), { smart: boss || lvl >= 30, tms: lvl >= (boss ? 40 : 55) }),
    };
  };
  // Quien espera entre los árboles tiene un hueco delante (en pantalla, debajo): si no, el árbol de abajo lo tapa.
  for (const p of people) {
    const q = toXY(p.u, p.v);
    if (p.inTrees && q.y + 1 <= H - 2 && g[q.y + 1][q.x] === 'T') g[q.y + 1][q.x] = '.';
  }
  const forced: Ev[] = [];
  for (const p of people) {
    const q = toXY(p.u, p.v);
    const e = mkTrainer(p, q.x, q.y);
    m.events.push(e);
    if (p.forced) forced.push(e);
  }
  for (const t of things) { const q = toXY(t.u, t.v); m.events.push({ ...t.ev, x: q.x, y: q.y }); }
  for (const e of r.events ?? []) m.events.push(e);

  // Entrada (v = 0) y salida (v = Lc - 1).
  const entry = [toXY(n0.u, 0), toXY(n0.u + 1, 0)];
  const exit = r.deadEnd ? [] : [toXY(nl.u, Lc - 1), toXY(nl.u + 1, Lc - 1)];
  const entryIn = [toXY(n0.u, 1), toXY(n0.u + 1, 1)];
  const exitIn = r.deadEnd ? [] : [toXY(nl.u, Lc - 2), toXY(nl.u + 1, Lc - 2)];
  m.spawn = entryIn;

  // Un salto que cae encima de alguien o de algo no sirve: ese trozo de bordillo pasa a ser un árbol.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] !== '_') continue;
    const land = g[y + 1]?.[x];
    if (land === undefined || land === 'T' || land === '_' || m.events.some((e) => e.x === x && e.y === y + 1 && !(e.type === 'item' && e.hidden))) g[y][x] = 'T';
  }

  // ---- comprobación: con todas las medallas y sin los bloqueos de historia (lo más fácil para esquivar)
  const blocking = new Set(m.events.filter((e) => !e.if && !(e.type === 'item' && e.hidden)).map((e) => `${e.x},${e.y}`));
  const solidAt = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || ['T', '|', 'h', 'H', 'K'].includes(g[y][x]) || blocking.has(`${x},${y}`);
  const step = (fx: number, fy: number, x: number, y: number) => {
    if (solidAt(x, y) || solidAt(fx, fy)) return false;
    const a = g[fy][fx], b = g[y][x];
    const down = x === fx && y === fy + 1;
    if ((a === '_' || b === '_') && !down) return false;
    if ((a === 'C' || b === 'C') && x !== fx) return false;
    if ((a === '=' && b === '~') || (a === '~' && b === '=')) return false;
    return true;
  };
  const DXY = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const reach = (starts: { x: number; y: number }[], banned: Set<string>, rev = false) => {
    const seen = new Set<string>();
    const q: [number, number][] = [];
    for (const s of starts) { const k = `${s.x},${s.y}`; if (!banned.has(k) && !seen.has(k)) { seen.add(k); q.push([s.x, s.y]); } }
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      for (const [dx, dy] of DXY) {
        const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
        if (seen.has(k) || banned.has(k) || !(rev ? step(nx, ny, x, y) : step(x, y, nx, ny))) continue;
        seen.add(k);
        q.push([nx, ny]);
      }
    }
    return seen;
  };
  const sightOf = (e: Ev) => {
    const out = new Set<string>();
    const [dx, dy] = e.dir === 'up' ? [0, -1] : e.dir === 'down' ? [0, 1] : e.dir === 'left' ? [-1, 0] : [1, 0];
    for (let i = 1; i <= (e.sight as number); i++) {
      const x = e.x + dx * i, y = e.y + dy * i;
      if (solidAt(x, y)) break;
      out.add(`${x},${y}`);
    }
    return out;
  };
  // Meta: la salida o, en una ruta sin salida, llegar a hablar con lo que hay al final.
  const goal = new Set(r.deadEnd
    ? m.events.filter((e) => (r.end ?? []).some((x) => x.type === e.type && (x.id ?? x.text) === (e.id ?? e.text))).flatMap((e) => DXY.map(([dx, dy]) => `${e.x + dx},${e.y + dy}`))
    : exit.map((p) => `${p.x},${p.y}`));
  const everywhere = reach(entryIn, new Set());
  if (![...goal].some((k) => everywhere.has(k))) return 'no se llega a la salida';
  // Ningún sitio sin vuelta atrás (los bordillos solo se bajan).
  const back = reach(entryIn, new Set(), true);
  if ([...everywhere].some((k) => !back.has(k))) return 'hay un bordillo sin vuelta atrás';
  for (const e of forced) {
    const seen = sightOf(e);
    if (seen.size < (e.sight as number)) return `${e.id} tiene la vista tapada`;
    const way = reach(entryIn, seen);
    if ([...goal].some((k) => way.has(k))) return `${e.id} se puede esquivar`;
  }
  for (const e of m.events) {
    if (e.if) continue;
    if (!DXY.some(([dx, dy]) => everywhere.has(`${e.x + dx},${e.y + dy}`))) return `${(e.id as string) ?? e.type} queda fuera de alcance`;
  }
  // Como mucho uno de cada cuatro combates se puede esquivar (los opcionales guardan objetos).
  const nTrainers = m.events.filter((e) => e.type === 'trainer').length;
  if (forced.length < 0.75 * nTrainers) return 'demasiados combates opcionales';
  // Pasos mínimos de la entrada a la salida (para el informe).
  const dist = new Map<string, number>([[`${entryIn[0].x},${entryIn[0].y}`, 0]]);
  const q: [number, number][] = [[entryIn[0].x, entryIn[0].y]];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of DXY) {
      const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
      if (dist.has(k) || !step(x, y, nx, ny)) continue;
      dist.set(k, dist.get(`${x},${y}`)! + 1);
      q.push([nx, ny]);
    }
  }
  const steps = Math.min(...[...goal].map((k) => dist.get(k) ?? Infinity));

  m.rows = rows(g);
  const built: BuiltRoute = { id, map: m, entry, entryIn, exit, exitIn };
  const lo = Math.max(2, r.level - 5), hi = Math.max(lo + 1, r.level - 1);
  return {
    built,
    commit: () => {
      // Con una ciudad a cada lado se enlaza aquí; si al otro lado hay otra ruta, se enlaza después (linkRoutes).
      if (r.from) {
        const from = r.from.exits[r.side]!;
        entry.forEach((p, i) => m.warps.push({ ...p, to: r.from!.id, tx: inward(r.side, from[i]).x, ty: inward(r.side, from[i]).y }));
        from.forEach((p, i) => r.from!.map.warps.push({ ...p, to: id, tx: entryIn[i].x, ty: entryIn[i].y }));
      }
      if (r.to) {
        const arrive = r.to.exits[OPP[r.side]]!.map((p) => inward(OPP[r.side], p));
        exit.forEach((p, i) => m.warps.push({ ...p, to: r.to!.id, tx: arrive[i].x, ty: arrive[i].y }));
        r.to.exits[OPP[r.side]]!.forEach((p, i) => r.to!.map.warps.push({ ...p, to: id, tx: exitIn[i].x, ty: exitIn[i].y }));
      }
      encounters.push({ id: encId, name: `Encuentros de ${r.name}`, count: 2, levels: [lo, hi], slots: [{ species: 'rattata', weight: 1 }] });
      maps.push(m);
      restDoors.forEach((d, i) => {
        const hid = `map.descanso-${r.slug}${i ? `-${i + 1}` : ''}`;
        m.warps.push({ ...d, to: hid, tx: 3, ty: 9 });
        interior(hid, `Casa de descanso (${r.name})`, 'int-casa', HOUSE_ROWS, id, [{ x: 3, y: 10 }, { x: 4, y: 10 }], { to: id, tx: d.x, ty: d.y + 1 }, [
          { type: 'heal', x: 9, y: 6, dir: 'down', sprite: 'npc-senora', name: 'Señora de la casa', text: '¡Bienvenido a la casa de descanso! Se nota que vienes de lejos.\nDeja que tus Pokémon se echen una siesta aquí un ratito...' },
          ...(r.rest ?? [{ type: 'npc', x: 3, y: 5, dir: 'right', sprite: 'npc-montanero', name: 'Excursionista', text: pick(REST_LINES).replace('{ruta}', r.name) }]),
        ]);
      });
      const trainers = m.events.filter((e) => e.type === 'trainer');
      ROUTE_STATS.push({ slug: r.slug, plan: plan.join(' > '), tier: r.tier, steps, forced: forced.length, optional: trainers.length - forced.length, size: `${W}x${H}` });
    },
  };
}
/** Enlaza el final de una ruta con el principio de la siguiente (rutas seguidas sin ciudad en medio). */
function linkRoutes(a: BuiltRoute, b: BuiltRoute) {
  a.exit.forEach((p, i) => a.map.warps.push({ ...p, to: b.id, tx: b.entryIn[i].x, ty: b.entryIn[i].y }));
  // La entrada va primero, como en las rutas que salen de una ciudad.
  b.map.warps.unshift(...b.entry.map((p, i) => ({ ...p, to: a.id, tx: a.exitIn[i].x, ty: a.exitIn[i].y })));
}

/**
 * Une el final de una ruta con la salida del este de Pueblo Barajas (mapa hecho a mano): abre el camino en el
 * borde y apunta las puertas a la ruta. Se puede repetir: deja siempre el mismo resultado.
 */
function linkBarajas(route: BuiltRoute) {
  const file = 'content/maps/pueblo-barajas.json';
  const town = JSON.parse(readFileSync(file, 'utf8')) as MapOut;
  const ys = [9, 10], edge = town.rows[0].length - 1;
  town.rows = town.rows.map((row, y) => (ys.includes(y) ? row.slice(0, 15) + ','.repeat(edge - 14) : row));
  town.warps = town.warps.filter((w) => w.to !== route.id);
  ys.forEach((y, i) => {
    town.warps.push({ x: edge, y, to: route.id, tx: route.exitIn[i].x, ty: route.exitIn[i].y });
    route.map.warps.push({ ...route.exit[i], to: 'map.pueblo-barajas', tx: edge - 1, ty: y });
  });
  writeFileSync(file, JSON.stringify(town, null, 1) + '\n');
  // La abuela traduce el grabado del arqueólogo (la historia manda volver a casa tras la medalla 10).
  const shopFile = 'content/maps/casa-barajas-1.json';
  const shop = JSON.parse(readFileSync(shopFile, 'utf8')) as MapOut;
  if (!shop.events.some((e) => e.id === 'gift.abuela.calco')) {
    const i = shop.events.findIndex((e) => e.name === 'Abuela Remedios' && (e.if as { flag?: string })?.flag === 'medal.1');
    shop.events.splice(i, 0, {
      type: 'gift', id: 'gift.abuela.calco', x: 5, y: 7, dir: 'down', sprite: 'npc-abuela', name: 'Abuela Remedios', sets: 'story.calco',
      if: { flag: 'medal.10', not: 'trainer.liga.lacre' }, item: 'luckyegg', qty: 1,
      text: '¡Cariño, qué alegría verte! ¿Un grabado de las ruinas de Villa Arcilla? A ver, a ver...\nEs escritura antigua. Dice: «Dieciocho cartas, un solo corazón. Arceus acude a quien las gana, nunca a quien las compra».\n¡Lacre no podrá mandar sobre Arceus con dinero! Cuéntaselo al arqueólogo. Y toma, esto es para ti.',
      after: 'Un Pokémon que lleve el Huevo Suerte gana más experiencia.\nY ve con cuidado, que Lacre no se rinde fácilmente.',
    } as unknown as Ev);
    writeFileSync(shopFile, JSON.stringify(shop, null, 1) + '\n');
  }
}

/**
 * Pueblo Barajas (hecho a mano): el Centro pasa a ser el de tejado rojo y una de las casas, otra distinta.
 * Mueve las puertas y los pasos de vuelta de los interiores. Se puede ejecutar varias veces.
 */
function reskinBarajas() {
  const file = 'content/maps/pueblo-barajas.json';
  const town = JSON.parse(readFileSync(file, 'utf8')) as MapOut;
  const g = town.rows.map((r) => r.split(''));
  const swap = (from: { x: number; y: number }, sprite: string, at: { x: number; y: number }, inside: string) => {
    const i = town.objects!.findIndex((o) => o.x === from.x && o.y === from.y && o.sprite === 'house-small');
    if (i < 0) return;
    const old = BUILDINGS['house-small'];
    for (let y = from.y; y < from.y + old.h; y++) for (let x = from.x; x < from.x + old.w; x++) if (g[y][x] === 'H' || g[y][x] === 'D') g[y][x] = '.';
    town.objects!.splice(i, 1);
    const door = placeObject(g, town, sprite, at.x, at.y);
    const oldDoor = town.warps.find((w) => w.to === inside)!;
    const back = { x: oldDoor.x, y: oldDoor.y + 1 };
    oldDoor.x = door.x; oldDoor.y = door.y;
    const room = `content/maps/${inside.replace('map.', '')}.json`;
    const int = JSON.parse(readFileSync(room, 'utf8')) as MapOut;
    for (const w of int.warps) if (w.tx === back.x && w.ty === back.y) { w.tx = door.x; w.ty = door.y + 1; }
    writeFileSync(room, JSON.stringify(int, null, 1) + '\n');
    if (town.healPoint && town.healPoint.x === back.x && town.healPoint.y === back.y) town.healPoint = { x: door.x, y: door.y + 1 };
  };
  swap({ x: 2, y: 1 }, 'bld-center', { x: 1, y: 2 }, 'map.centro-barajas');
  swap({ x: 6, y: 9 }, 'bld-house-teal', { x: 6, y: 10 }, 'map.casa-barajas-1');
  town.rows = g.map((r) => r.join(''));
  writeFileSync(file, JSON.stringify(town, null, 1) + '\n');
}

// ------------------------------------------------------------------ la Liga (sede de la Grading Company)
function buildLeague(meseta: Town, door: { x: number; y: number }) {
  const rooms = STORY.league;
  rooms.forEach((boss, i) => {
    const id = `map.liga-${i + 1}`;
    const prev = i === 0 ? meseta.id : `map.liga-${i}`;
    const back = i === 0 ? { to: prev, tx: door.x, ty: door.y + 1 } : { to: prev, tx: 10, ty: 5 };
    const events: Ev[] = [
      {
        type: 'trainer', id: boss.id, x: 15, y: 5, dir: 'left', sight: 10, sprite: boss.sprite, name: boss.name, doubles: true,
        intro: boss.intro, defeat: boss.defeat, reward: 10000 + i * 2000,
        team: team(boss.types, [100, 100, 100, 100, 100, 100], { smart: true, tms: true, pseudo: true, fixed: boss.species }),
      },
      { type: 'sign', x: 9, y: 3, text: boss.sign },
      ...(boss.extra ?? []),
    ];
    const m = interior(id, boss.room, 'int-gym', GYM_ROWS, meseta.id, [9, 10, 11].map((x) => ({ x, y: 12 })), back, events);
    if (i < rooms.length - 1) m.warps.push({ x: 10, y: 4, to: `map.liga-${i + 2}`, tx: 10, ty: 11 });
  });
}

// ------------------------------------------------------------------ todo junto
function main() {
  // Se borran los mapas generados antes (los hechos a mano se quedan).
  const hand = new Set(['pueblo-barajas.json', 'ruta-1.json', 'centro-barajas.json', 'casa-barajas-1.json', 'casa-barajas-2.json']);
  for (const f of readdirSync('content/maps')) if (!hand.has(f)) unlinkSync(`content/maps/${f}`);
  for (const f of readdirSync('content/encounters')) if (!['ruta-1.json', 'ruta-prueba.json'].includes(f)) unlinkSync(`content/encounters/${f}`);

  const towns = STORY.cities.map((c, i) => buildTown(c, i));
  const T = Object.fromEntries(towns.map((t) => [t.slug, t]));
  const ruta1 = JSON.parse(readFileSync('content/maps/ruta-1.json', 'utf8'));
  // Ruta 1 -> Ciudad Sobre (la salida norte de la Ruta 1 ya está en su archivo).
  T['ciudad-sobre'].exits.S!.forEach((p, i) => T['ciudad-sobre'].map.warps.push({ ...p, to: 'map.ruta-1', tx: 14 + i, ty: 1 }));
  // Y la Ruta 1 (hecha a mano) llega a la entrada sur de la ciudad, esté donde esté en su plano.
  const sobreIn = T['ciudad-sobre'].exits.S!.map((p) => inward('S', p));
  ruta1.warps.filter((w: Warp) => w.to === 'map.ciudad-sobre').forEach((w: Warp, i: number) => { w.tx = sobreIn[i].x; w.ty = sobreIn[i].y; });
  writeFileSync('content/maps/ruta-1.json', JSON.stringify(ruta1, null, 1) + '\n');
  const R: Record<string, BuiltRoute> = {};
  const nameOf = (slug: string) => (slug === 'pueblo-barajas' ? 'Pueblo Barajas' : T[slug]?.name ?? STORY.routes.find((x) => x.slug === slug)!.name);
  for (const r of STORY.routes) {
    R[r.slug] = buildRoute({ ...r, from: T[r.from] ?? null, to: T[r.to] ?? null, fromName: nameOf(r.from), toName: r.deadEnd ? r.flavor ?? '' : nameOf(r.to) } as RouteDef);
  }
  // Estaciones por zona, como en los juegos: las rutas que llevan a una ciudad con estación la comparten
  // (primavera junto a Brillo e Ilustre, otoño en los altos de Sello y alrededor de Arcilla, nieve cerca de
  // Escarcha). Solo cambia el dibujo del suelo, los árboles y la hierba alta: el plano y los entrenadores, igual.
  const ROUTE_SEASON: Record<string, 'winter' | 'autumn' | 'spring'> = {
    'ruta-2': 'spring', 'ruta-3': 'spring', 'ruta-20': 'spring',
    'ruta-6': 'autumn', 'ruta-7': 'autumn', 'ruta-11': 'autumn', 'ruta-17': 'autumn', 'ruta-22': 'autumn',
    'ruta-13': 'winter', 'ruta-18': 'winter', 'ruta-19': 'winter',
  };
  for (const [slug, season] of Object.entries(ROUTE_SEASON)) R[slug].map.season = season;
  // Rutas seguidas: cada una que empieza en otra ruta se enlaza con ella.
  for (const r of STORY.routes) {
    if (T[r.from]) continue;
    const prev = STORY.routes.find((x) => x.slug === r.from);
    if (!prev || prev.to !== r.slug) throw new Error(`${r.slug} empieza en ${r.from}, pero esa ruta no lleva a ${r.slug}`);
    linkRoutes(R[r.from], R[r.slug]);
  }
  for (const r of STORY.routes) if (!r.deadEnd && !T[r.to] && !R[r.to] && r.to !== 'pueblo-barajas') throw new Error(`${r.slug} lleva a ${r.to}, que no existe`);
  // Pueblo Barajas está hecho a mano: su salida del este (hacia el Paso Arcilla) se ajusta aquí.
  for (const r of STORY.routes.filter((x) => x.to === 'pueblo-barajas')) linkBarajas(R[r.slug]);
  reskinBarajas();
  const meseta = T['meseta-baraja'];
  const leagueDoor = meseta.map.objects!.find((o) => o.sprite === 'obj-gym')!;
  const door = { x: leagueDoor.x + 3, y: leagueDoor.y + 8 };
  meseta.map.warps.push({ ...door, to: 'map.liga-1', tx: 10, ty: 11 });
  if (STORY.leagueLock) meseta.map.events.push({ ...STORY.leagueLock, x: door.x, y: door.y + 1 } as Ev);
  buildLeague(meseta, door);

  // Ajustes de historia sobre los mapas generados.
  for (const fix of STORY.patches) {
    const m = maps.find((x) => x.id === fix.map);
    if (!m) throw new Error(`No existe ${fix.map}`);
    fix.apply(m as never);
  }

  // Cada objeto de valor sale escondido al menos una vez, en una ruta de su nivel (sustituye una cura).
  const VALUABLES: [string, number][] = [['tinymushroom', 0], ['pearl', 0], ['stardust', 0], ['nugget', 0], ['bigmushroom', 30], ['bigpearl', 30], ['starpiece', 30], ['rarebone', 30], ['balmmushroom', 60], ['pearlstring', 60], ['cometshard', 60], ['bignugget', 60]];
  const CURES = new Set(['potion', 'superpotion', 'hyperpotion', 'fullrestore', 'antidote', 'ether', 'elixir', 'revive', 'maxrevive', 'greatball', 'ultraball']);
  const routeLevel = (m: MapOut) => (encounters.find((e) => e.id === m.encounters)?.levels[1] ?? 0) + 1;
  // MT del suelo (en una Ball dorada): una por ruta, de menos a más potente según el nivel de la ruta. Son MT que no
  // se venden en ninguna tienda ni se regalan en otro sitio.
  const ROUTE_TMS = ['firefang', 'thunderfang', 'icefang', 'bulldoze', 'snarl', 'seedbomb', 'airslash', 'aquatail', 'gigadrain', 'psychicfangs',
    'hex', 'crunch', 'zenheadbutt', 'scald', 'bugbuzz', 'drainpunch', 'icywind', 'rockslide', 'flipturn', 'powergem', 'wildcharge',
    'dazzlinggleam', 'heatwave', 'acrobatics', 'dragonclaw', 'liquidation', 'moonblast'];
  const tmSpots = maps.flatMap((m) => m.events.filter((e) => e.item === 'tm:auto').map((e) => ({ e, lvl: routeLevel(m) }))).sort((a, b) => a.lvl - b.lvl);
  tmSpots.forEach(({ e }, i) => {
    const n = tmSpots.length, L = ROUTE_TMS.length;
    const k = n <= L ? Math.round((i * (L - 1)) / Math.max(1, n - 1)) : i;
    e.item = k < L ? `tm.${ROUTE_TMS[k]}` : 'ultraball';
  });
  for (const { e } of tmSpots) if (!itemsData.items[e.item as keyof typeof itemsData.items]) throw new Error(`MT del suelo que no existe: ${e.item}`);
  const placed = new Set(maps.flatMap((m) => m.events.filter((e) => e.type === 'item').map((e) => e.item as string)));
  for (const [item, from] of VALUABLES) {
    if (placed.has(item)) continue;
    const hiddenCures = (ok: (lvl: number) => boolean) => maps.filter((m) => /^map\.ruta-/.test(m.id) && ok(routeLevel(m)))
      .sort((a, b) => routeLevel(a) - routeLevel(b))
      .flatMap((m) => m.events.filter((e) => e.type === 'item' && e.hidden && CURES.has(e.item as string)));
    const spot = hiddenCures((l) => l >= from && l < from + 30)[0] ?? hiddenCures((l) => l >= from)[0];
    if (!spot) throw new Error(`No hay sitio para esconder ${item}`);
    spot.item = item;
    placed.add(item);
  }

  for (const m of maps) { writeFileSync(`content/maps/${m.id.slice(4)}.json`, JSON.stringify(m, null, 1) + '\n'); GENERATED.push(m.id.slice(4)); }
  for (const e of encounters) writeFileSync(`content/encounters/${e.id.slice(4)}.json`, JSON.stringify(e, null, 1) + '\n');

  // Índice de mapas y encuentros (importaciones estáticas para el cliente y el servidor).
  const allMaps = readdirSync('content/maps').filter((f) => f.endsWith('.json')).sort();
  const allEnc = readdirSync('content/encounters').filter((f) => f.endsWith('.json')).sort();
  const v = (f: string) => 'm_' + f.replace(/\.json$/, '').replace(/[^a-z0-9]/g, '_');
  const w = (f: string) => 'e_' + f.replace(/\.json$/, '').replace(/[^a-z0-9]/g, '_');
  const ts = [
    '// Generado por scripts/world/build.ts: no editar a mano.',
    ...allMaps.map((f) => `import ${v(f)} from '../../content/maps/${f}';`),
    ...allEnc.map((f) => `import ${w(f)} from '../../content/encounters/${f}';`),
    `export const MAP_FILES: unknown[] = [${allMaps.map(v).join(', ')}];`,
    `export const ENCOUNTER_FILES: unknown[] = [${allEnc.map(w).join(', ')}];`,
    '',
  ].join('\n');
  writeFileSync('src/shared/maps.gen.ts', ts);
  writeFileSync('content/region.json', JSON.stringify(STORY.region, null, 1) + '\n');
  console.log(`✓ ${maps.length} mapas generados, ${encounters.length} tablas de encuentros, ${allMaps.length} mapas en total.`);
  // Resumen de las rutas: tramos, dificultad, pasos de la entrada a la salida y combates (obligatorios / opcionales).
  if (process.argv.includes('--rutas')) {
    for (const s of ROUTE_STATS) console.log(`  ${s.slug.padEnd(15)} ${String(s.tier)} ${String(s.steps).padStart(4)} pasos  ${String(s.forced).padStart(2)} obligatorios ${String(s.optional).padStart(2)} opcionales  ${s.size.padEnd(6)} ${s.plan}`);
    const out = join(tmpdir(), 'route-stats.json');
    writeFileSync(out, JSON.stringify(ROUTE_STATS, null, 1));
    console.log(`  (tabla completa en ${out})`);
  }
}
main();
