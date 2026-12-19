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
  '|': 'fence', h: 'hedge', K: 'reef', Y: 'cliff', S: 'stairs',
};
// (reef: roca en el mar; se dibuja agua debajo y la roca encima, como un adorno)
const OUTDOOR_SOLID = ['tree', 'water', 'house', 'fence', 'hedge', 'reef', 'cliff'];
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
  const sea = !!r.sea;
  // En tierra, 40 de ancho (dos pantallas): campos amplios con bosque a los lados. En el mar, 30.
  const Wc = sea ? 30 : 40, MAXL = 600, UMIN = sea ? 4 : 5, UMAX = sea ? Wc - 6 : Wc - 7;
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
  const necks: Neck[] = [];
  const areas: Area[] = [];
  const rivers: { bu: number; r0: number; r1: number }[] = [];
  let u = sea ? ri(7, 15) : ri(UMIN + 3, UMAX - 3), v = 0;
  const neck = (len: number) => {
    necks.push({ v0: v, v1: v + len - 1, u });
    // En el mar, el paso es un canal de 2 entre arrecifes que van de lado a lado.
    if (sea) for (let vv = v; vv < v + len; vv++) for (let uu = 1; uu <= Wc - 2; uu++) set(uu, vv, 'K');
    box(u, v, u + 1, v + len - 1, sea ? '~' : ',');
    v += len;
  };

  // ---- tierra: campos abiertos y lo que los separa (versión 11; ver docs/rutas.md)
  // Como en los juegos: la ruta no es un pasillo entre árboles, sino una serie de campos anchos (de 25 a 35 casillas)
  // con el borde del bosque irregular, árboles sueltos, manchas de hierba alta, flores, estanques y caminos de tierra
  // que se separan y se vuelven a juntar. Entre un campo y otro hay algo que cruzar: un acantilado con su escalera,
  // una fila de bordillos, un seto, una valla, una hilera de rocas o un paso entre los árboles. Ahí, en el hueco, espera
  // el entrenador que no se puede esquivar.
  const lb: number[] = [], rb: number[] = [];
  const ttypes = r.trainerTypes ?? [];
  const rocky = cave || ttypes.some((t) => ['Rock', 'Ground', 'Fighting', 'Steel'].includes(t));
  const leafy = ttypes.some((t) => ['Bug', 'Grass', 'Poison'].includes(t));
  const tame = !rocky && !leafy;
  // Los acantilados miran siempre hacia abajo en pantalla: de lado a lado solo en las rutas de norte a sur.
  const canCliff = vertical && !cave;
  type Bar = 'trees' | 'hedge' | 'fence' | 'cliff' | 'climb' | 'ledge' | 'rocks';
  const barRows = (k: Bar) => (k === 'cliff' || k === 'climb' || k === 'trees' ? 2 : 1);
  // Largo de los tramos: las rutas cortas (de 3 tramos, que unen dos sitios cercanos) son más compactas; las largas
  // y difíciles, más largas. Así hay rutas de un paseo y rutas de verdad largas.
  const LF = (plan.length <= 3 ? 0.72 : plan.length >= 5 ? 1.1 : 1) * (r.tier === 1 ? 0.9 : r.tier === 3 ? 1.08 : 1);
  const L = (n: number, min = 3) => Math.max(min, Math.round(n * LF));
  /** Barrera que empieza el campo siguiente (la de un paso entre tramos que no es de árboles). */
  let lead: { kind: Bar; role: Role; tag: string; guard: boolean } | null = null;

  /**
   * Campo abierto de `len` filas, casi de lado a lado, con el borde del bosque irregular y las esquinas redondeadas.
   * `uIn` y `uOut` (por donde se entra y se sale) quedan siempre dentro. Si hay una barrera pendiente (`lead`),
   * ocupa las primeras filas del campo.
   */
  const field = (len: number, kind: RouteKind, uIn: number, uOut: number, inset = 0): Area => {
    const ld = lead;
    lead = null;
    const flat = ld ? barRows(ld.kind) + 1 : 0;
    const v0 = v, v1 = v + len - 1 + flat;
    const lo = 2 + inset, hi = Wc - 3 - inset;
    let L = ri(lo, lo + 4), R = ri(hi - 4, hi);
    let a0 = Wc, b1 = 0;
    for (let vv = v0; vv <= v1; vv++) {
      if (rnd() < 0.5) L = Math.max(lo, Math.min(lo + 5, L + (rnd() < 0.5 ? -1 : 1)));
      if (rnd() < 0.5) R = Math.max(hi - 5, Math.min(hi, R + (rnd() < 0.5 ? -1 : 1)));
      const e = Math.min(vv - v0 - flat, v1 - vv);
      const pull = vv - v0 < flat ? 0 : e === 0 ? ri(2, 4) : e === 1 ? ri(0, 2) : 0;
      let a = L + pull, b = R - pull;
      if (vv - v0 < 2 + flat) { a = Math.min(a, uIn - 1); b = Math.max(b, uIn + 2); }
      if (v1 - vv < 2) { a = Math.min(a, uOut - 1); b = Math.max(b, uOut + 2); }
      lb[vv] = a; rb[vv] = b;
      for (let uu = a; uu <= b; uu++) if (at(uu, vv) === 'T') set(uu, vv, '.');
      a0 = Math.min(a0, a); b1 = Math.max(b1, b);
    }
    v = v1 + 1;
    if (ld) gate(ld.kind, v0, uIn, ld.role, ld.tag, ld.guard);
    const area: Area = { kind, u0: a0, u1: b1, v0: v0 + flat, v1 };
    areas.push(area);
    return area;
  };
  /** Las filas de un campo entre dos barreras (para repartir lo que hay en cada trozo). */
  const part = (a: Area, v0: number, v1: number): Area => {
    const p: Area = { ...a, v0, v1 };
    areas.push(p);
    return p;
  };
  const drop = (a: Area) => { const i = areas.indexOf(a); if (i >= 0) areas.splice(i, 1); };
  /** Un hueco de 2 que quepa en las filas v0..v1 (lo más cerca posible de `want`). */
  const gapIn = (v0: number, v1: number, want: number) => {
    let lo = UMIN, hi = UMAX;
    for (let vv = v0; vv <= v1; vv++) { if (lb[vv] !== undefined) lo = Math.max(lo, lb[vv] + 1); if (rb[vv] !== undefined) hi = Math.min(hi, rb[vv] - 2); }
    return Math.max(lo, Math.min(hi, want));
  };

  // Caminos de tierra: de 2 de ancho; giran de golpe o en diagonal, y no pisan agua, setos ni escaleras.
  const ROADABLE = ['.', '"', 'F', 'T'];
  const pave = (uu: number, vv: number) => { if (ROADABLE.includes(at(uu, vv)) && !taken.has(K(uu, vv))) set(uu, vv, ','); };
  const road = (ua: number, va: number, ub: number, vb: number) => {
    let uu = ua;
    const turn = vb - va <= 1 ? va : ri(va, vb - 1);
    const diag = rnd() < 0.45;
    for (let vv = va; vv <= vb; vv++) {
      pave(uu, vv); pave(uu + 1, vv);
      if (vv >= turn && uu !== ub) {
        const s = Math.sign(ub - uu) * (diag && vv < vb ? 1 : Math.abs(ub - uu));
        for (let x = Math.min(uu, uu + s); x <= Math.max(uu, uu + s) + 1; x++) { pave(x, vv); if (vv < vb || va === vb) pave(x, vv + 1); }
        uu += s;
      }
    }
  };
  const roads = (pts: [number, number][]) => { for (let i = 0; i + 1 < pts.length; i++) road(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); };

  // Lo que se pone en los campos: manchas de hierba alta, flores, árboles sueltos, estanques.
  const OPEN = ['.', '"', 'F'];
  const blob = (cu: number, cv: number, ru: number, rv: number, ch: string, over = ['.'], rough = 0.3) => {
    if (ch === 'F' && cave) return;
    for (let vv = cv - rv; vv <= cv + rv; vv++) for (let uu = cu - ru; uu <= cu + ru; uu++) {
      const d = ((uu - cu) / (ru + 0.5)) ** 2 + ((vv - cv) / (rv + 0.5)) ** 2;
      if (d <= 1 - rnd() * rough && over.includes(at(uu, vv)) && !taken.has(K(uu, vv))) set(uu, vv, ch);
    }
  };
  /** ¿Cabe aquí algo sólido sin cerrar el paso? (alrededor, a `m` casillas, todo queda libre) */
  const roomFor = (u0: number, v0: number, w: number, h: number, m = 1) => {
    for (let vv = v0 - m; vv < v0 + h + m; vv++) for (let uu = u0 - m; uu < u0 + w + m; uu++) {
      if (!OPEN.includes(at(uu, vv)) || taken.has(K(uu, vv)) || watched.has(K(uu, vv))) return false;
    }
    return true;
  };
  const clumps = (a: Area, n: number, sizes: [number, number][] = [[2, 2], [2, 2], [2, 2], [1, 1], [2, 1], [1, 2], [3, 2], [2, 3]]) => {
    for (let k = 0, tries = 0; k < n && tries < n * 40; tries++) {
      const [w, h] = pick(sizes);
      const uu = ri(a.u0, a.u1 - w + 1), vv = ri(a.v0, a.v1 - h + 1);
      if (!roomFor(uu, vv, w, h)) continue;
      box(uu, vv, uu + w - 1, vv + h - 1, 'T');
      k++;
    }
  };
  /** Hierba alta (unas manchas cruzan el camino: hay que meterse) y flores en hileras. */
  const meadow = (a: Area, grass: number, flowers: number, cross = 0, big = false) => {
    for (let k = 0; k < grass; k++) {
      const ru = big ? ri(3, 6) : ri(2, 4), rv = big ? ri(1, 3) : ri(1, 2);
      blob(ri(a.u0 + 2, a.u1 - 2), ri(a.v0, a.v1), ru, rv, '"', k < cross ? ['.', ','] : ['.']);
    }
    if (cave) return;
    for (let k = 0; k < flowers; k++) {
      const fu = ri(a.u0 + 1, Math.max(a.u0 + 1, a.u1 - 5)), fv = ri(a.v0, a.v1), n = ri(2, 5), two = rnd() < 0.4;
      for (let i = 0; i < n; i++) for (let j = 0; j <= (two ? 1 : 0); j++) if (at(fu + i, fv + j) === '.' && !taken.has(K(fu + i, fv + j))) set(fu + i, fv + j, 'F');
    }
  };
  /** Estanque redondeado (sin islas sueltas), con flores en la orilla. */
  const pond = (a: Area, ru: number, rv: number, cu?: number, cv?: number) => {
    for (let tries = 0; tries < 30; tries++) {
      const pu = cu ?? ri(a.u0 + ru + 1, a.u1 - ru - 1), pv = cv ?? ri(a.v0 + rv + 1, a.v1 - rv - 1);
      if (!roomFor(pu - ru, pv - rv, 2 * ru + 1, 2 * rv + 1)) { if (cu !== undefined) return null; continue; }
      blob(pu, pv, ru, rv, '~', OPEN, 0);
      for (let vv = pv - rv - 1; vv <= pv + rv + 1; vv++) for (let uu = pu - ru - 1; uu <= pu + ru + 1; uu++) {
        if (at(uu, vv) === '.' && nextTo(uu, vv, ['~']) && rnd() < 0.3 && !cave) set(uu, vv, 'F');
      }
      return { u: pu, v: pv, ru, rv };
    }
    return null;
  };

  /**
   * Barrera de lado a lado en las filas vv.. (dentro de un campo): todo lo abierto pasa a ser seto, valla, rocas,
   * bordillo, acantilado o árboles, menos un hueco de 2 en la columna gu (en el acantilado, una escalera; en la pared
   * de escalada, roca para trepar). Al lado del hueco, alguien que lo vigila: no se puede pasar sin que te vea. En el
   * acantilado y el bordillo espera arriba, junto a la salida del hueco; en los demás, en la propia barrera.
   */
  const gate = (kind: Bar, vv: number, gu: number, role: Role, tg: string, guard = true, obstacle?: 'B' | 'R') => {
    const rowsN = barRows(kind);
    const left = rnd() < 0.5;
    const inline = kind === 'hedge' || kind === 'fence' || kind === 'rocks';
    const gv = kind === 'cliff' || kind === 'climb' || kind === 'ledge' ? vv + rowsN : kind === 'trees' ? vv + ri(0, rowsN - 1) : vv;
    const gu2 = left ? gu - 1 : gu + 2;
    // (en las cuevas, la pared de escalada va en la roca de la cueva)
    const mat = { trees: 'T', hedge: 'h', fence: '|', cliff: 'Y', climb: cave ? 'T' : 'Y', ledge: '_', rocks: 'H' }[kind];
    for (let k = 0; k < rowsN; k++) {
      const yy = vv + k;
      for (let uu = 1; uu <= Wc - 2; uu++) {
        if (uu === gu || uu === gu + 1) { set(uu, yy, kind === 'cliff' ? 'S' : kind === 'climb' ? 'C' : ','); continue; }
        if (guard && inline && uu === gu2 && yy === gv) { set(uu, yy, '.'); continue; }
        if (at(uu, yy) === 'T' || (kind !== 'trees' && !OPEN.includes(at(uu, yy)) && at(uu, yy) !== ',')) continue;
        set(uu, yy, mat);
        if (kind === 'rocks') { taken.add(K(uu, yy)); rocks.push({ u: uu, v: yy }); }
      }
    }
    // Las hileras de rocas tampoco: alguna roca suelta delante o detrás (lejos del paso).
    if (kind === 'rocks') {
      for (let uu = 2; uu <= Wc - 3; uu++) {
        if (uu >= gu - 3 && uu <= gu + 4 || rnd() > 0.22) continue;
        const yy = rnd() < 0.5 ? vv - 1 : vv + 1;
        if (at(uu, vv) === 'H' && OPEN.includes(at(uu, yy)) && !taken.has(K(uu, yy)) && !watched.has(K(uu, yy))) boulder(uu, yy);
      }
    }
    // Los cinturones de árboles no son rectos: el borde entra y sale (menos junto al paso).
    if (kind === 'trees') {
      for (const [y0, dy] of [[vv - 1, -1], [vv + rowsN, 1]]) {
        let d = ri(0, 1);
        for (let uu = 2; uu <= Wc - 3; uu++) {
          if (rnd() < 0.35) d = Math.max(0, Math.min(2, d + (rnd() < 0.5 ? -1 : 1)));
          if (uu >= gu - 3 && uu <= gu + 4) continue;
          for (let k = 0; k < d; k++) {
            const yy = y0 + dy * k;
            if (!OPEN.includes(at(uu, yy)) || taken.has(K(uu, yy)) || watched.has(K(uu, yy))) break;
            set(uu, yy, 'T');
          }
        }
      }
    }
    if (obstacle) box(gu, vv + 1, gu + 1, vv + 1, obstacle);
    if (guard) addPerson({ u: gu2, v: obstacle ? vv + 2 : gv, face: left ? 1 : -1, sight: 2, role, tag: tg, forced: true });
    return rowsN;
  };
  const barKinds = (): Bar[] => {
    const out: Bar[] = [];
    if (canCliff) out.push('cliff', 'cliff');
    if (!cave) out.push(tame ? 'fence' : 'hedge');
    if (rocky) out.push('rocks');
    return out.length ? out : ['trees'];
  };

  /** Paso entre dos tramos: un cinturón de árboles con un camino, o una barrera al principio del tramo siguiente. */
  const joint = (i: number) => {
    const g0 = gateAt[i];
    const role: Role = g0 ? 'paso' : roleAt[i];
    const tg = role === 'paso' ? `paso${i + 1}` : role;
    if (g0 === 'climb') { lead = { kind: 'climb', role, tag: tg, guard: false }; return; }
    if (!g0 && rnd() < (vertical ? 0.55 : 0.25)) { lead = { kind: pick(barKinds()), role, tag: tg, guard: true }; return; }
    const len = g0 ? 3 : ri(2, 3), v0 = v;
    box(1, v0, Wc - 2, v0 + len - 1, 'T');
    necks.push({ v0, v1: v0 + len - 1, u });
    v += len;
    gate('trees', v0, u, role, tg, true, g0 ? (g0 === 'bush' ? 'B' : 'R') : undefined);
    if (len === 3) box(u, v0 + 2, u + 1, v0 + 2, ',');
  };

  /**
   * Camino por el campo: dos campos separados por un acantilado con escalera (rutas de norte a sur), una valla, un
   * seto o una hilera de rocas, con quien vigila el hueco. En las rutas de este a oeste, a veces, una terraza: un
   * camino alto encima de un acantilado, al que se sube por una escalera y del que se baja de un salto.
   */
  const sendero = () => {
    const wantTerrace = !vertical && !cave && rnd() < 0.65;
    const nu = wantTerrace ? ri(UMIN + 8, UMAX) : rnd() < 0.7 ? across(u, 6) : clampU(u + ri(-4, 4));
    const lenA = L(ri(6, 8), 4), lenB = wantTerrace ? Math.max(9, L(ri(12, 15))) : L(ri(7, 9) + (r.tier === 3 ? 2 : 0), 4);
    const kinds = barKinds();
    const mid: Bar = canCliff && rnd() < (rocky ? 0.85 : 0.6) ? 'cliff' : pick<Bar>(vertical ? [...kinds.filter((k) => k !== 'cliff'), 'trees'] : kinds);
    const midRows = barRows(mid);
    const a = field(lenA + midRows + lenB, 'sendero', u, nu);
    const vb = a.v0 + lenA;
    const gu = gapIn(vb - 1, vb + midRows, ri(Math.min(u, nu), Math.max(u, nu)));
    drop(a);
    const A = part(a, a.v0, vb - 1), B = part(a, vb + midRows, a.v1);
    gate(mid, vb, gu, 'sendero', tag('sendero'));
    roads([[u, a.v0], [gu, vb - 1]]);
    const terrace = wantTerrace && upperTerrace(B, gu, nu);
    if (!terrace) roads([[gu, vb + midRows], [clampU(ri(B.u0 + 3, B.u1 - 4)), Math.floor((B.v0 + B.v1) / 2)], [nu, a.v1]]);
    else roads([[gu, vb + midRows], [nu, a.v1]]);
    meadow(A, ri(2, 3), ri(1, 3), 1);
    meadow(B, ri(2, 3), ri(1, 3), rnd() < 0.5 ? 1 : 0);
    clumps(A, ri(3, 6));
    clumps(B, ri(3, 6));
    u = nu;
  };
  /**
   * Terraza (rutas de este a oeste): un acantilado a lo largo del campo, con un camino alto por encima. Se sube por una
   * escalera y se baja de un salto por un bordillo; arriba hay algo que coger. Los huecos de entrada y salida quedan
   * abajo, así que no se puede saltar ningún combate.
   */
  const upperTerrace = (a: Area, gIn: number, gOut: number): boolean => {
    const tu = ri(6, 8);
    if (Math.min(gIn, gOut) < tu + 3 || a.v1 - a.v0 < 7) return false;
    for (let vv = a.v0; vv <= a.v1; vv++) {
      for (let uu = tu - 3; uu < tu; uu++) if (at(uu, vv) === 'T') set(uu, vv, '.');
      set(tu, vv, 'Y'); set(tu + 1, vv, 'Y');
      if (at(tu + 2, vv) === 'T') set(tu + 2, vv, '.');
    }
    const sv = ri(a.v0 + 1, a.v0 + 2);
    box(tu, sv, tu + 1, sv + 1, 'S');
    const lv = ri(a.v1 - 4, a.v1 - 3);
    for (let vv = lv; vv <= lv + 2; vv++) { set(tu, vv, '.'); set(tu + 1, vv, '_'); }
    const top: Area = { kind: 'sendero', u0: Math.max(2, tu - 4), u1: tu - 1, v0: a.v0, v1: a.v1 };
    areas.push(top);
    blob(tu - 2, ri(sv + 3, lv - 1), 1, ri(1, 2), '"');
    for (let k = ri(2, 4); k > 0; k--) { const fv = ri(a.v0, a.v1); if (at(tu - 1, fv) === '.') set(tu - 1, fv, 'F'); }
    return true;
  };

  /** Claro: un campo grande y redondo con algo en medio (estanque, arboleda, corro de rocas o jardín) y el camino rodeándolo por los dos lados. */
  const claro = () => {
    const len = L(ri(12, 15), 12);
    const nu = across(u, 5);
    const a = field(len, 'claro', u, nu);
    const mid = Math.floor((a.v0 + a.v1) / 2);
    const cu = Math.floor((Math.max(...range(a.v0, a.v1).map((vv) => lb[vv])) + Math.min(...range(a.v0, a.v1).map((vv) => rb[vv]))) / 2) + ri(-2, 2);
    const piece = cave ? pick(['pond', 'grove']) : pick(['pond', 'pond', 'grove', 'rocks', 'garden']);
    let ru = 0, rv = 0;
    if (piece === 'pond') {
      const p = pond(a, ri(3, 4), ri(2, 3), cu, mid);
      if (p) { ru = p.ru; rv = p.rv; }
    } else if (piece === 'grove') {
      ru = ri(1, 2); rv = 1;
      if (roomFor(cu - ru, mid - rv, 2 * ru + 2, 2 * rv + 2)) box(cu - ru, mid - rv, cu + ru + 1, mid + rv + 1, 'T'); else ru = 0;
      if (ru) rv = 2, ru += 1;
    } else if (piece === 'rocks' && roomFor(cu - 3, mid - 2, 7, 5)) {
      ru = 3; rv = 2;
      for (const [du, dv] of [[-3, 0], [3, 0], [-2, -2], [2, -2], [-2, 2], [2, 2], [0, -2], [0, 2], [-3, -1], [3, 1]]) if (rnd() < 0.85) boulder(cu + du, mid + dv);
      blob(cu, mid, 2, 1, 'F', ['.'], 0);
    } else if (piece === 'garden' && roomFor(cu - 3, mid - 2, 7, 5)) {
      ru = 3; rv = 2;
      for (let uu = cu - 3; uu <= cu + 3; uu++) { set(uu, mid - 2, 'h'); set(uu, mid + 2, 'h'); }
      for (let vv = mid - 2; vv <= mid + 2; vv++) { set(cu - 3, vv, 'h'); set(cu + 3, vv, 'h'); }
      box(cu - 2, mid - 1, cu + 2, mid + 1, 'F');
      set(cu, mid - 2, '.'); set(cu, mid + 2, '.');
      set(cu, mid, '.');
      berry(cu, mid);
    }
    // El camino se abre en dos alrededor de lo que hay en medio y se vuelve a juntar.
    if (ru) {
      const f0 = mid - rv - 2, f1 = mid + rv + 2;
      const wl = cu - ru - 3, wr = cu + ru + 2;
      roads([[u, a.v0], [cu, f0]]);
      for (const w of [wl, wr]) if (w > lb[mid] && w + 1 < rb[mid]) { road(Math.min(cu, w), f0, Math.max(cu, w), f0); road(w, f0, w, f1); road(Math.min(cu, w), f1, Math.max(cu, w), f1); }
      roads([[cu, f1], [nu, a.v1]]);
    } else roads([[u, a.v0], [cu, mid], [nu, a.v1]]);
    meadow(a, ri(2, 3), ri(3, 5), 0, true);
    clumps(a, ri(3, 5));
    // Un entrenador en el borde del claro, mirando hacia dentro (se puede rodear).
    if (rnd() < 0.75) {
      for (let tries = 0; tries < 30; tries++) {
        const left = rnd() < 0.5, tv = ri(a.v0 + 2, a.v1 - 2);
        const tu = left ? lb[tv] : rb[tv];
        if (!OPEN.includes(at(tu, tv)) || !free(tu, tv) || nextTo(tu, tv, [','])) continue;
        addPerson({ u: tu, v: tv, face: left ? 1 : -1, sight: 3, role: 'extra', tag: `${++nExtra}`, forced: false });
        break;
      }
    }
    u = nu;
  };

  /** Puente: un río ancho de lado a lado con la orilla de árboles; en el puente, 2 o 3 entrenadores lo cruzan con la vista. */
  const puente = () => {
    const bu = clampU(u + ri(-3, 3));
    const A = field(L(ri(4, 6)), 'sendero', u, bu);
    roads([[u, A.v0], [bu, A.v1]]);
    pave(bu + 2, A.v1); pave(bu + 2, A.v1 - 1);
    meadow(A, ri(1, 2), ri(1, 2));
    clumps(A, ri(1, 3));
    box(1, v, Wc - 2, v + 1, 'T');
    box(bu, v, bu + 2, v + 1, ',');
    const r0 = v + 2, blen = ri(7, 10) + (r.tier === 3 ? 1 : 0), r1 = r0 + blen - 1;
    box(1, r0, Wc - 2, r1, '~');
    box(bu, r0, bu + 2, r1, '=');
    box(1, r1 + 1, Wc - 2, r1 + 2, 'T');
    box(bu, r1 + 1, bu + 2, r1 + 2, ',');
    // Orillas irregulares: el agua se mete en la primera fila de árboles (la segunda sigue cerrada).
    for (let uu = 2; uu <= Wc - 3; uu++) {
      if (Math.abs(uu - (bu + 1)) <= 3) continue;
      if (rnd() < 0.4) set(uu, r0 - 1, '~');
      if (rnd() < 0.4) set(uu, r1 + 1, '~');
    }
    const k = blen >= 10 ? 3 : 2;
    const first = rnd() < 0.5;
    for (let i = 0; i < k; i++) {
      const tr = r0 + 1 + Math.floor(((i + 0.5) * (blen - 2)) / k);
      const left = (i % 2 === 0) === first;
      addPerson({ u: left ? bu : bu + 2, v: tr, face: left ? 1 : -1, sight: 2, role: 'puente', tag: tag('puente'), forced: true });
    }
    rivers.push({ bu, r0, r1 });
    v = r1 + 3;
    const nu = clampU(bu + ri(-6, 6));
    const B = field(L(ri(5, 7)), 'sendero', bu, nu);
    roads([[bu, B.v0], [nu, B.v1]]);
    pave(bu + 2, B.v0);
    meadow(B, ri(1, 2), ri(1, 2));
    clumps(B, ri(1, 3));
    u = nu;
  };

  /**
   * Pradera: un campo grande partido en franjas por filas de bordillos (en las rutas que suben al norte: a la vuelta
   * se bajan de un salto), setos, vallas o rocas. Cada fila tiene un hueco de 2, en zigzag, y alguien que lo vigila.
   * En las franjas, mucha hierba alta y flores.
   */
  const pradera = () => {
    const bars = r.tier === 1 ? 2 : r.tier === 2 ? ri(2, 3) : plan.length >= 4 ? 2 : 3;
    // Qué separa cada franja: bordillos al subir al norte; al bajar al sur, escalones de acantilado; si no, de todo un poco.
    const line: Bar = tame ? 'fence' : 'hedge';
    const pool: Bar[] = r.side === 'N' && !cave ? ['ledge'] : cave ? ['rocks', 'trees'] : r.side === 'S' ? ['cliff', 'cliff', line, ...(rocky ? ['rocks' as Bar] : [])] : [line, 'trees', ...(rocky ? ['rocks' as Bar] : [line])];
    const kinds: Bar[] = [];
    for (let k = 0; k < bars; k++) { const opts = pool.filter((x) => pool.length === 1 || x !== kinds[k - 1]); kinds.push(pick(opts.length ? opts : pool)); }
    const bands = Array.from({ length: bars + 1 }, () => L(ri(4, 6)));
    let gapLeft = u >= Wc / 2;
    const gaps = Array.from({ length: bars }, () => { const g = gapLeft ? ri(UMIN, UMIN + 5) : ri(UMAX - 5, UMAX); gapLeft = !gapLeft; return g; });
    const nu = gapLeft ? ri(UMIN, UMIN + 6) : ri(UMAX - 6, UMAX);
    const a = field(bands.reduce((s, x) => s + x, 0) + kinds.reduce((s, k) => s + barRows(k), 0), 'pradera', u, nu);
    drop(a);
    let vv = a.v0, from = u;
    const parts: Area[] = [];
    // Muchas praderas no tienen camino: se cruza por la hierba (como en los juegos).
    const paths = rnd() < 0.4;
    const roads = (pts: [number, number][]) => { if (paths) for (let i = 0; i + 1 < pts.length; i++) road(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); };
    for (let k = 0; k <= bars; k++) {
      const p = part(a, vv, vv + bands[k] - 1);
      parts.push(p);
      vv += bands[k];
      if (k < bars) {
        const rowsN = barRows(kinds[k]);
        const gu = gapIn(vv - 1, vv + rowsN, gaps[k]);
        roads([[from, p.v0], [gu, p.v1]]);
        gate(kinds[k], vv, gu, 'seto', tag('seto'));
        from = gu;
        vv += rowsN;
      } else roads([[from, p.v0], [nu, p.v1]]);
    }
    for (const p of parts) { meadow(p, ri(1, 2), ri(1, 3), 0, true); clumps(p, ri(0, 2), [[1, 1], [2, 2], [2, 1]]); }
    if (rnd() < 0.4) {
      const p = pick(parts);
      for (let tries = 0; tries < 20; tries++) {
        const left = rnd() < 0.5, tv = ri(p.v0 + 1, p.v1 - 1);
        const tu = left ? lb[tv] : rb[tv];
        if (!OPEN.includes(at(tu, tv)) || !free(tu, tv) || nextTo(tu, tv, [','])) continue;
        addPerson({ u: tu, v: tv, face: left ? 1 : -1, sight: 3, role: 'extra', tag: `${++nExtra}`, forced: false });
        break;
      }
    }
    u = nu;
  };

  /**
   * Canal: un lago de lado a lado que hay que cruzar nadando (con la medalla del surf). En medio, una hilera de rocas
   * con un paso de agua de 2; en una roca plana junto al paso pesca alguien que lo vigila. Islotes con objetos.
   */
  const canal = () => {
    const A = field(ri(4, 5), 'sendero', u, u);
    roads([[u, A.v0], [u, A.v1]]);
    meadow(A, 1, ri(1, 2));
    const len = ri(10, 13) + (r.tier === 3 ? 1 : 0);
    const w0 = v, w1 = v + len - 1;
    box(1, w0, Wc - 2, w1, '~');
    for (let uu = 2; uu <= Wc - 3; uu++) if (Math.abs(uu - u) > 2 && rnd() < 0.3 && OPEN.includes(at(uu, w0 - 1))) set(uu, w0 - 1, '~');
    const strips = len >= 12 ? 2 : 1;
    let cu = u;
    for (let s = 0; s < strips; s++) {
      const sv = w0 + Math.floor(((s + 1) * len) / (strips + 1)) - 1;
      cu = s === 0 ? across(u, 5) : across(cu, 5);
      // Una hilera de rocas de lado a lado con un paso de agua; en una roca plana junto al paso, alguien pescando.
      box(1, sv, Wc - 2, sv + 1, 'K');
      box(cu, sv, cu + 1, sv + 1, '~');
      const left = rnd() < 0.5, fu = left ? cu - 1 : cu + 2, fv = sv + ri(0, 1);
      set(fu, fv, '.');
      addPerson({ u: fu, v: fv, face: left ? 1 : -1, sight: 2, role: 'canal', tag: tag('pescador'), forced: true });
    }
    // Islotes con algo (se llega nadando).
    for (let n = ri(1, 2), tries = 0; n > 0 && tries < 40; tries++) {
      const iu = ri(3, Wc - 5), iv = ri(w0 + 1, w1 - 2);
      let ok = true;
      for (let vv = iv - 1; vv <= iv + 2 && ok; vv++) for (let uu = iu - 1; uu <= iu + 2; uu++) if (at(uu, vv) !== '~' || watched.has(K(uu, vv))) { ok = false; break; }
      if (!ok) continue;
      box(iu, iv, iu + 1, iv + 1, '.');
      item(iu, iv);
      if (rnd() < 0.5) berry(iu + 1, iv + 1);
      n--;
    }
    v = w1 + 1;
    const nu = clampU(cu + ri(-3, 3));
    const B = field(ri(4, 6), 'sendero', cu, nu);
    for (let uu = 2; uu <= Wc - 3; uu++) if (rnd() < 0.3 && OPEN.includes(at(uu, B.v0)) && Math.abs(uu - cu) > 2) set(uu, B.v0, '~');
    roads([[cu, B.v0], [nu, B.v1]]);
    meadow(B, 1, ri(1, 2));
    clumps(B, ri(1, 2));
    u = nu;
  };

  /**
   * Lago: un campo con un lago grande a un lado (playa con flores, un embarcadero con alguien pescando y un islote con
   * algo valioso: se llega nadando) y el camino por el otro. A la entrada, un seto o una valla con quien vigila el hueco.
   */
  const lago = () => {
    if (!lead) lead = { kind: cave ? 'rocks' : tame ? 'fence' : rocky ? 'rocks' : 'hedge', role: 'lago', tag: tag('lago'), guard: true };
    const right = u < Wc / 2;
    const nu = right ? ri(UMIN, UMIN + 6) : ri(UMAX - 6, UMAX);
    const a = field(L(ri(13, 16), 10), 'lago', u, nu);
    const ru = ri(6, 8), rv = Math.max(3, Math.floor((a.v1 - a.v0 - 4) / 2));
    const cv = Math.floor((a.v0 + a.v1) / 2), cu = right ? Wc - 3 - ru + ri(0, 2) : 2 + ru - ri(0, 2);
    for (let vv = cv - rv; vv <= cv + rv; vv++) for (let uu = cu - ru; uu <= cu + ru; uu++) {
      if (vv < a.v0 + 1 || vv > a.v1 - 2 || uu < 1 || uu > Wc - 2) continue;
      const d = ((uu - cu) / (ru + 0.5)) ** 2 + ((vv - cv) / (rv + 0.5)) ** 2;
      if (d <= 1 && (OPEN.includes(at(uu, vv)) || at(uu, vv) === 'T') && !taken.has(K(uu, vv)) && !watched.has(K(uu, vv))) set(uu, vv, '~');
    }
    roads([[u, a.v0], [right ? cu - ru - 4 : cu + ru + 3, cv], [nu, a.v1]]);
    // Playa: flores y hierba corta en la orilla.
    for (let vv = a.v0; vv <= a.v1; vv++) for (let uu = 1; uu <= Wc - 2; uu++) if (at(uu, vv) === '.' && nextTo(uu, vv, ['~']) && rnd() < 0.25 && !cave) set(uu, vv, 'F');
    // Embarcadero: desde la orilla hacia dentro del lago, con alguien al final.
    for (let tries = 0; tries < 30; tries++) {
      const pv = ri(cv - rv + 1, cv + rv - 1);
      let su = right ? cu - ru - 1 : cu + ru + 1;
      while (at(su, pv) === '~' && su > 1 && su < Wc - 2) su += right ? -1 : 1;
      if (!OPEN.includes(at(su, pv)) || !free(su, pv)) continue;
      const step = right ? 1 : -1, plen = ri(2, 3);
      let ok = true;
      for (let i = 1; i <= plen + 1; i++) if (at(su + step * i, pv) !== '~' || at(su + step * i, pv - 1) !== '~' || at(su + step * i, pv + 1) !== '~') ok = false;
      if (!ok) continue;
      for (let i = 1; i <= plen; i++) set(su + step * i, pv, '=');
      piers.push({ u: su + step * plen, v: pv, face: right ? 1 : -1 });
      break;
    }
    // Islote: 2 x 2 de tierra rodeado de agua.
    for (let tries = 0; tries < 60; tries++) {
      const iu = ri(cu - ru + 1, cu + ru - 2), iv = ri(cv - rv + 1, cv + rv - 2);
      let ok = true;
      for (let vv = iv - 1; vv <= iv + 2 && ok; vv++) for (let uu = iu - 1; uu <= iu + 2; uu++) if (at(uu, vv) !== '~') { ok = false; break; }
      if (!ok) continue;
      box(iu, iv, iu + 1, iv + 1, '.');
      islets.push({ u: iu, v: iv });
      if (rnd() < 0.5) berry(iu + 1, iv + 1);
      break;
    }
    const land: Area = { kind: 'lago', u0: right ? a.u0 : cu + ru + 1, u1: right ? cu - ru - 1 : a.u1, v0: a.v0, v1: a.v1 };
    meadow(land, ri(1, 2), ri(1, 2));
    clumps(land, ri(2, 4));
    u = nu;
  };

  /** Sendero de bosque (2 de ancho) que serpentea de (ua, va) a (ub, vb) abriéndose paso entre los árboles, sin salir del recuadro. */
  const trail = (ua: number, va: number, ub: number, vb: number, box0: { u0: number; u1: number; v0: number; v1: number }) => {
    const open2 = (x: number, y: number) => {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx >= box0.u0 && xx <= box0.u1 && yy >= box0.v0 && yy <= box0.v1 && at(xx, yy) === 'T') set(xx, yy, '.');
      }
    };
    let uu = ua, vv = va;
    for (let n = 0; (uu !== ub || vv !== vb) && n < 500; n++) {
      open2(uu, vv);
      const du = Math.sign(ub - uu), dv = Math.sign(vb - vv);
      const r0 = rnd();
      if (dv && (!du || r0 < 0.5)) vv += dv;
      else if (du && r0 < 0.85) uu += du;
      else { const w = uu + (rnd() < 0.5 ? -1 : 1); if (w >= box0.u0 && w < box0.u1) uu = w; }
    }
    open2(ub, vb);
  };
  /**
   * Bosque: árboles por todas partes y senderos que serpentean entre ellos, se separan y se vuelven a juntar, con
   * claros pequeños (alguno sin salida, con algo que coger) y hierba alta. A mitad, una fila de árboles con un paso
   * que vigila alguien (un Cazabichos, un Campista...).
   */
  const bosque = () => {
    if (lead) { const e = field(1, 'bosque', u, u); drop(e); }
    const nu = across(u, 5);
    const len = L(ri(19, 23), 13);
    const v0 = v, v1 = v + len - 1, lo = ri(3, 5), hi = Wc - 4 - ri(0, 2);
    for (let vv = v0; vv <= v1; vv++) { lb[vv] = lo; rb[vv] = hi; }
    v = v1 + 1;
    const vb = v0 + Math.floor(len * 0.55);
    const gu = clampU(ri(Math.max(UMIN, lo + 2), Math.min(UMAX, hi - 3)));
    const A = { kind: 'bosque' as RouteKind, u0: lo, u1: hi, v0, v1: vb - 1 }, B = { kind: 'bosque' as RouteKind, u0: lo, u1: hi, v0: vb + 2, v1 };
    areas.push(A, B);
    box(gu, vb, gu + 1, vb + 1, ',');
    // En cada mitad: el sendero principal, uno o dos que se separan y se vuelven a juntar, y claros.
    for (const [p, from, to] of [[A, u, gu], [B, gu, nu]] as [Area, number, number][]) {
      trail(from, p.v0, to, p.v1, p);
      for (let k = ri(1, 2); k > 0; k--) {
        const ua = ri(p.u0 + 1, p.u1 - 2), ub = ri(p.u0 + 1, p.u1 - 2);
        trail(clampU(from), p.v0 + ri(0, 2), ua, ri(p.v0 + 2, p.v1 - 2), p);
        trail(ua, ri(p.v0 + 2, p.v1 - 2), ub, p.v1 - ri(0, 2), p);
      }
      for (let k = ri(2, 3); k > 0; k--) {
        const cu = ri(p.u0 + 3, p.u1 - 3), cv = ri(p.v0 + 2, p.v1 - 2), ru = ri(2, 3), rv = Math.min(2, cv - p.v0, p.v1 - cv);
        blob(cu, cv, ru, rv, '.', ['T'], 0.2);
        trail(cu, cv, ri(p.u0 + 1, p.u1 - 2), rnd() < 0.5 ? p.v0 : p.v1, p);
      }
      meadow(p, ri(4, 6), 0, 0);
    }
    roads([[u, v0], [u, v0 + 1]]);
    gate('trees', vb, gu, 'bosque', tag('bosque'));
    u = nu;
  };

  /**
   * Casa de descanso, como en Sinnoh: un claro con una casita (dentro curan al equipo, y siempre hay alguien con algo
   * que contar o que pedir), un huerto vallado con árboles de bayas y flores. Sin combates.
   */
  const descanso = () => {
    const len = 15;
    const a = field(len, 'descanso', u, u);
    const v0 = a.v0, v1 = a.v1;
    const right = u < Wc / 2;
    roads([[u, v0], [u, v1]]);
    const pu0 = right ? u + 3 : u - 10, pv0 = v0 + 1;
    box(pu0, pv0, pu0 + 7, pv0 + 7, '.');
    plots.push({ u0: pu0, v0: pv0 });
    for (let vv = pv0; vv <= pv0 + 7; vv++) for (let uu = pu0; uu <= pu0 + 7; uu++) taken.add(K(uu, vv));
    // Huerto: valla de 7 x 5 con la entrada hacia el camino; dentro, una fila de árboles de bayas con paso alrededor.
    const gu0 = right ? u + 3 : u - 9, gv0 = v0 + 9;
    box(gu0 - 1, gv0 - 1, gu0 + 7, gv0 + 5, '.');
    for (let uu = gu0; uu <= gu0 + 6; uu++) { set(uu, gv0, '|'); set(uu, gv0 + 4, '|'); }
    for (let vv = gv0; vv <= gv0 + 4; vv++) { set(gu0, vv, '|'); set(gu0 + 6, vv, '|'); }
    box(gu0 + 1, gv0 + 1, gu0 + 5, gv0 + 3, '.');
    set(right ? gu0 : gu0 + 6, gv0 + 1, '.');
    const kinds = [pick(berries), pick(berries)];
    for (const [i, du] of [1, 3, 5].entries()) berry(gu0 + du, gv0 + 2, kinds[i % 2]);
    for (let vv = gv0 + 1; vv <= gv0 + 3; vv += 2) for (let uu = gu0 + 1; uu <= gu0 + 5; uu++) taken.add(K(uu, vv));
    for (let k = ri(2, 4); k > 0; k--) deco(ri(a.u0, a.u1), ri(v0, v1), 'f');
    // Al otro lado del camino, un estanque con flores (o una arboleda).
    const other: Area = { kind: 'descanso', u0: right ? a.u0 : u + 3, u1: right ? u - 2 : a.u1, v0, v1 };
    if (other.u1 - other.u0 >= 8 && !pond(other, ri(2, 3), ri(2, 3))) clumps(other, ri(2, 3));
    clumps(other, ri(1, 3));
    addThing(right ? u + 2 : u - 1, v0, { type: 'sign', text: `CASA DE DESCANSO\nPasa y descansa un rato. ¡Aquí cuidan de tus Pokémon!` });
  };
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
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
    if (i < inner) { if (sea) neck(ri(2, 3)); else joint(i); }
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

  // ---- los pasos entre tramos del mar: alguien nada junto al canal entre los arrecifes y lo vigila
  // (en tierra, quien vigila cada paso se pone al hacerlo: ver joint)
  if (sea) necks.slice(1, r.deadEnd ? undefined : -1).forEach((nk) => {
    const vv = nk.v0 + ri(0, nk.v1 - nk.v0), left = rnd() < 0.5, su = left ? nk.u - 1 : nk.u + 2;
    set(su, vv, '~');
    addPerson({ u: su, v: vv, face: left ? 1 : -1, sight: 2, role: 'mar', tag: tag('nadador'), forced: true });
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

  // ---- rincones: jardines de setos y corros de rocas (de 5 x 5, con una entrada) e islitas. Los primeros guardan
  // un objeto raro tras un obstáculo (un arbusto que cortar, una roca que romper o agua que cruzar nadando); los demás,
  // un objeto, a veces una baya y alguien dentro que lo guarda (combate opcional).
  const ROOMY: RouteKind[] = ['claro', 'pradera', 'sendero', 'lago', 'descanso', 'bosque'];
  const ring = (wall: 'h' | 'rocks', mouthCh: string): { u: number; v: number }[] | null => {
    const cand = areas.filter((a) => ROOMY.includes(a.kind) && a.v1 - a.v0 >= 5 && a.u1 - a.u0 >= 7);
    for (let tries = 0; tries < 150 && cand.length; tries++) {
      const a = pick(cand);
      const u0 = ri(a.u0, a.u1 - 4), v0 = ri(a.v0, a.v1 - 4);
      if (!roomFor(u0, v0, 5, 5)) continue;
      const side = ri(0, 3);
      const mu = side < 2 ? u0 + 2 : side === 2 ? u0 : u0 + 4, mv = side < 2 ? (side === 0 ? v0 : v0 + 4) : v0 + 2;
      for (let vv = v0; vv <= v0 + 4; vv++) for (let uu = u0; uu <= u0 + 4; uu++) {
        if (uu === mu && vv === mv) set(uu, vv, mouthCh);
        else if (vv > v0 && vv < v0 + 4 && uu > u0 && uu < u0 + 4) set(uu, vv, '.');
        else if (wall === 'h') set(uu, vv, 'h');
        else boulder(uu, vv);
      }
      taken.add(K(mu, mv));
      return [{ u: u0 + 2, v: v0 + 2 }, { u: u0 + 1, v: v0 + 1 }, { u: u0 + 3, v: v0 + 1 }, { u: u0 + 1, v: v0 + 3 }, { u: u0 + 3, v: v0 + 3 }];
    }
    return null;
  };
  for (const kind of r.pockets ?? []) {
    const rv = rivers[0];
    if (kind === 'water' && rv && !rivers.some((x) => (x as { used?: boolean }).used)) {
      // Una islita en el río, a la que se llega nadando desde la orilla de después del puente.
      (rv as { used?: boolean }).used = true;
      const right = rv.bu + 9 <= Wc - 3;
      set(right ? rv.bu + 3 : rv.bu - 1, rv.r1 + 1, '.');
      const iu = right ? ri(rv.bu + 6, Wc - 4) : ri(2, rv.bu - 5);
      const iv = ri(rv.r0 + 1, rv.r1 - 2);
      box(iu, iv, iu + 1, iv + 1, '.');
      addThing(iu, iv, { type: 'item', id: `item.${r.slug}.isla`, item: pick(rare), qty: 1 });
      continue;
    }
    if (kind === 'water') {
      // Un estanque con una islita en medio.
      const cand = areas.filter((a) => ROOMY.includes(a.kind) && a.v1 - a.v0 >= 6);
      let done = false;
      for (let tries = 0; tries < 20 && cand.length && !done; tries++) {
        const p = pond(pick(cand), 3, 2);
        if (!p) continue;
        set(p.u, p.v, '.');
        addThing(p.u, p.v, { type: 'item', id: `item.${r.slug}.escondido${++nPocket}`, item: pick(rare), qty: 1 });
        done = true;
      }
      if (!done) return 'no cabe el estanque del rincón';
      continue;
    }
    const inside = ring(kind === 'rock' || cave ? 'rocks' : 'h', kind === 'bush' ? 'B' : 'R');
    if (!inside) return 'no cabe un rincón';
    addThing(inside[0].u, inside[0].v, { type: 'item', id: `item.${r.slug}.escondido${++nPocket}`, item: pick(rare), qty: 1 });
  }
  // Rincones abiertos (más en las rutas largas). Como mucho uno de cada cuatro combates es opcional.
  const optionalOk = () => { const f = people.filter((p) => p.forced).length, o = people.length - f; return o + 1 <= (f + 1) / 3; };
  for (let n = plan.length >= 4 ? 2 : 1; n > 0; n--) {
    const inside = ring(rocky ? 'rocks' : 'h', '.');
    if (!inside) break;
    const [c0, ...corners] = inside;
    item(c0.u, c0.v, rnd() < 0.4 ? pick(treasure) : undefined);
    if (!cave && rnd() < 0.7) { const b = corners.splice(ri(0, corners.length - 1), 1)[0]; berry(b.u, b.v); }
    if (rnd() < 0.55 && optionalOk()) {
      const g = corners[ri(0, corners.length - 1)];
      addPerson({ u: g.u, v: g.v, face: g.u < c0.u ? 1 : -1, sight: 2, role: 'extra', tag: `${++nExtra}`, forced: false });
    }
  }

  // ---- objetos sueltos en claros y praderas, junto a los árboles (nunca donde mira un entrenador)
  const roomy = areas.filter((a) => ROOMY.includes(a.kind));
  const spot = (a: Area, chs: string[], tries = 40, loose = false): { u: number; v: number } | null => {
    for (let t = 0; t < tries; t++) {
      const uu = ri(a.u0, a.u1), vv = ri(a.v0, a.v1);
      if (!chs.includes(at(uu, vv)) || !free(uu, vv) || (!loose && !nextTo(uu, vv, ['T'])) || nextTo(uu, vv, [',', '=', '_', 'S', 'C', 'B', 'R'])) continue;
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
      if ((a.kind === 'pradera' || a.kind === 'sendero' || a.kind === 'bosque') && rnd() < 0.25) { const s = spot(a, ['.']); if (s) berry(s.u, s.v); }
      const nRocks = (a.kind === 'claro' ? ri(1, 2) : a.kind === 'pradera' || a.kind === 'descanso' || a.kind === 'sendero' ? ri(0, 1) : 0) + (rocky ? ri(1, 2) : 0);
      for (let k = 0; k < nRocks; k++) { const s = spot(a, ['.', 'F']); if (s) boulder(s.u, s.v); }
    }
  } else {
    // En las cuevas, rocas sueltas por las galerías.
    for (const a of areas) for (let k = ri(1, 3); k > 0; k--) { const s = spot(a, ['.']); if (s) boulder(s.u, s.v); }
  }
  // Gente de la ruta: quien pasea o descansa (con algo que contar) y lo que pone la historia (misiones, regalos).
  const roomyAll = areas.filter((a) => [...ROOMY, 'isla'].includes(a.kind));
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
    if (land === undefined || ['T', '_', 'Y', 'S', 'C', '~', '=', '|', 'h', 'H', 'K', 'B', 'R'].includes(land) || m.events.some((e) => e.x === x && e.y === y + 1 && !(e.type === 'item' && e.hidden))) g[y][x] = 'T';
  }

  // ---- comprobación: con todas las medallas y sin los bloqueos de historia (lo más fácil para esquivar)
  const blocking = new Set(m.events.filter((e) => !e.if && !(e.type === 'item' && e.hidden)).map((e) => `${e.x},${e.y}`));
  const solidAt = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || ['T', '|', 'h', 'H', 'K', 'Y'].includes(g[y][x]) || blocking.has(`${x},${y}`);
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
