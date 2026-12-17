// Genera la región de Naipa: ciudades, rutas, cuevas, Centros, gimnasios, la Liga y sus encuentros.
// Los mapas hechos a mano (Pueblo Barajas, Ruta 1 y sus casas) no se tocan. El resultado son archivos
// JSON normales en content/maps y content/encounters, más el índice src/shared/maps.gen.ts.
// Es determinista (misma semilla, mismos mapas): se puede volver a ejecutar tras cambiar algo aquí.
// Uso: npx tsx scripts/world/build.ts
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { Dex } from '@pkmn/sim';
import names from '../../content/data/names.json';
import progression from '../../content/progression.json';
import itemsData from '../../content/items.json';
import { STORY, type CityStory } from './story';

type Dir = 'up' | 'down' | 'left' | 'right';
type Side = 'N' | 'S' | 'E' | 'W';
interface Ev { [k: string]: unknown; type: string; x: number; y: number }
interface Warp { x: number; y: number; to: string; tx: number; ty: number }
interface MapOut {
  id: string; name: string; tileSize: 16; legend: Record<string, string>; solid: string[]; encounterTile: string; encounters: string;
  encounterRate?: number; image?: string; interior?: boolean; theme?: 'cave'; area?: string; spawn: { x: number; y: number }[];
  objects?: { sprite: string; x: number; y: number }[]; warps: Warp[]; events: Ev[]; flyPoint?: { x: number; y: number };
  healPoint?: { x: number; y: number }; rows: string[];
}

const CAPS = progression.levelCaps;
const OUTDOOR_LEGEND = { '.': 'grass', ',': 'path', '"': 'tallgrass', T: 'tree', '~': 'water', F: 'flowers', _: 'ledge', H: 'house', D: 'door', B: 'bush', R: 'rock', C: 'climb' };
const OUTDOOR_SOLID = ['tree', 'water', 'house'];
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
const TW = 32, TH = 26;
/** Las dos casillas de cada salida de una ciudad (en el borde). */
function townExit(side: Side) {
  if (side === 'N') return [{ x: 15, y: 0 }, { x: 16, y: 0 }];
  if (side === 'S') return [{ x: 15, y: TH - 1 }, { x: 16, y: TH - 1 }];
  if (side === 'W') return [{ x: 0, y: 12 }, { x: 0, y: 13 }];
  return [{ x: TW - 1, y: 12 }, { x: TW - 1, y: 13 }];
}
const inward = (side: Side, p: { x: number; y: number }) =>
  side === 'N' ? { x: p.x, y: p.y + 1 } : side === 'S' ? { x: p.x, y: p.y - 1 } : side === 'W' ? { x: p.x + 1, y: p.y } : { x: p.x - 1, y: p.y };

/**
 * Edificios de los pueblos (public/assets/bw): casillas que ocupan y puerta(s), contadas desde la izquierda.
 * Casas pequeñas, grandes, de dos y tres pisos; dos tiendas; gimnasios grandes; el Centro de tejado rojo.
 * Tiene que coincidir con OBJECT_SPRITES de src/shared/content.ts.
 */
export const BUILDINGS: Record<string, { w: number; h: number; door: number[] }> = {
  'obj-center': { w: 7, h: 9, door: [3] },
  'obj-gym': { w: 7, h: 9, door: [3] },
  'bld-center': { w: 7, h: 5, door: [3] },
  'bld-gym-a': { w: 9, h: 9, door: [4] },
  'bld-gym-b': { w: 9, h: 10, door: [4] },
  'house-small': { w: 5, h: 6, door: [1] },
  'bld-house-blue': { w: 5, h: 7, door: [2] },
  'bld-house-orange': { w: 8, h: 8, door: [4] },
  'bld-apartment': { w: 5, h: 9, door: [1] },
  'bld-house-teal': { w: 6, h: 5, door: [2] },
  'bld-house-dark': { w: 5, h: 8, door: [2] },
  'bld-house-dark2': { w: 5, h: 8, door: [2] },
  'bld-shop-flower': { w: 5, h: 7, door: [2] },
  'bld-shop-cafe': { w: 5, h: 9, door: [4] },
};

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

function buildTown(st: CityStory, index: number): Town {
  const slug = st.slug, id = `map.${slug}`;
  const g = grid(TW, TH);
  rect(g, 2, 2, TW - 3, TH - 3, '.');
  const m: MapOut = {
    id, name: st.name, tileSize: 16, legend: { ...OUTDOOR_LEGEND }, solid: [...OUTDOOR_SOLID], encounterTile: 'tallgrass', encounters: st.enc ?? townEncounters(slug),
    encounterRate: 0.09, area: id, spawn: [{ x: 15, y: 14 }, { x: 16, y: 14 }], objects: [], warps: [], events: [], flyPoint: { x: 15, y: 14 }, rows: [],
  };
  // Caminos: cruz central y calles de las puertas.
  rect(g, 15, 2, 16, TH - 3, ',');
  rect(g, 3, 12, TW - 4, 13, ',');
  const flip = index % 2 === 1; // ciudades alternas, con el Centro y el gimnasio cambiados de lado
  // Arriba: el Centro Pokémon (tejado rojo) y el gimnasio, grande e imponente. Abajo, la calle de las casas.
  const gymSprite = st.gym ? (index % 2 ? 'bld-gym-b' : 'bld-gym-a') : st.league ? 'obj-gym' : null;
  const gw = gymSprite ? BUILDINGS[gymSprite].w : 7;
  const cx = flip ? 21 : 4, gx = flip ? 12 - gw : 20;
  const centerDoor = placeObject(g, m, 'bld-center', cx, 12 - BUILDINGS['bld-center'].h);
  const gymDoor = gymSprite ? placeObject(g, m, gymSprite, gx, 12 - BUILDINGS[gymSprite].h) : null;
  if (!gymDoor) {
    // Sin gimnasio: un parque con estanque.
    const px = flip ? 4 : 21;
    rect(g, px + 1, 4, px + 5, 8, '~'); rect(g, px, 9, px + 6, 10, 'F');
  }
  // Árboles a los lados del Centro (como en los juegos clásicos) y un parterre detrás.
  if (flip) rect(g, 28, 7, 29, 10, 'T'); else rect(g, 2, 7, 3, 10, 'T');
  rect(g, cx + 1, 3, cx + 5, 3, 'F');
  // La calle de las casas: edificios de distintos tamaños, con la puerta a la calle de abajo (fila 23).
  const STREET = 23;
  const plan = townBuildings(st, index);
  // El más ancho va primero a la derecha (caben 12 casillas); el resto, alternando (a la izquierda caben 11).
  let left = 2, right = 18;
  const houseDoors: { x: number; y: number }[] = [];
  const order = plan.map((_, i) => i).sort((i, j) => BUILDINGS[plan[j].sprite].w - BUILDINGS[plan[i].sprite].w || i - j);
  for (const i of order) {
    const b = plan[i];
    const { w } = BUILDINGS[b.sprite];
    const fitsL = left + w - 1 <= 12, fitsR = right + w - 1 <= TW - 3;
    if (!fitsL && !fitsR) throw new Error(`${st.slug}: no caben los edificios de la calle`);
    const goRight = fitsR && (!fitsL || right - 18 <= left - 2);
    const x = goRight ? right : left;
    if (goRight) right += w + 1; else left += w + 1;
    houseDoors[i] = placeObject(g, m, b.sprite, x, STREET - BUILDINGS[b.sprite].h);
  }
  // Decoración: flores, hierba alta y algún árbol suelto (sin tapar caminos ni puertas).
  for (let k = 0; k < 10; k++) {
    const x = ri(3, TW - 5), y = ri(3, TH - 5);
    if (g[y][x] === '.' && g[y][x + 1] === '.') { g[y][x] = 'F'; }
  }
  // La hierba alta, en el hueco que dejan las casas a la derecha.
  if (st.tallgrass && right <= TW - 4) rect(g, right, 15, TW - 3, 21, '"');
  // Arboledas entre los edificios y la calle de abajo.
  rect(g, 12, 3, 13, 4, 'T'); rect(g, 18, 3, 19, 4, 'T');
  rect(g, 2, STREET, TW - 3, STREET, ',');
  if (!st.tallgrass && right <= TW - 4) rect(g, right, 15, TW - 3, 16, 'T');
  m.healPoint = { x: centerDoor.x, y: centerDoor.y + 1 };
  // Salidas.
  const exits: Town['exits'] = {};
  for (const side of st.exits) {
    const cells = townExit(side);
    exits[side] = cells;
    for (const c of cells) {
      // Camino desde la salida hasta la cruz central.
      if (side === 'N' || side === 'S') { const y0 = side === 'N' ? 0 : 13, y1 = side === 'N' ? 12 : TH - 1; rect(g, c.x, y0, c.x, y1, ','); }
      else { const x0 = side === 'W' ? 0 : 16, x1 = side === 'W' ? 15 : TW - 1; rect(g, x0, c.y, x1, c.y, ','); }
    }
  }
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
    m.warps.push({ ...gymDoor, to: gid, tx: 10, ty: 11 });
    if (st.gymLock) m.events.push({ ...st.gymLock, x: gymDoor.x, y: gymDoor.y + 1 } as Ev);
    buildGym(st, gid, id, { x: gymDoor.x, y: gymDoor.y + 1 }, index);
  }
  plan.forEach(({ house: h, sprite }, i) => {
    const hid = `map.casa-${slug}-${i + 1}`;
    const d = houseDoors[i];
    m.warps.push({ ...d, to: hid, tx: 3, ty: 9 });
    const lab = h.lab;
    const events = h.shop ? [...h.events, ...shopEvents(h.shop, h.name ?? 'Tienda', h.clerk)] : h.events;
    if (lab) interior(hid, h.name ?? st.name, 'int-lab', LAB_ROWS, id, [{ x: 7, y: 12 }], { to: id, tx: d.x, ty: d.y + 1 }, events, {});
    else interior(hid, h.name ?? st.name, 'int-casa', HOUSE_ROWS, id, [{ x: 3, y: 10 }, { x: 4, y: 10 }], { to: id, tx: d.x, ty: d.y + 1 }, events);
    if (lab) { const w = m.warps[m.warps.length - 1]; w.tx = 7; w.ty = 11; }
    void sprite;
  });
  // Cartel y gente del pueblo.
  m.events.push({ type: 'sign', x: 14, y: 15, text: `${st.name.toUpperCase()}\n${st.motto}` });
  // La gente del pueblo, en sitios con sentido: junto a las puertas, al lado del cartel, mirando las
  // flores, delante de las casas... y alguno paseando. Los que dependen de la historia (con `if`) se quedan
  // donde dice la historia, porque a veces se turnan en la misma casilla.
  const roof = (x: number, y: number) => m.objects!.some((o) => x >= o.x && x < o.x + BUILDINGS[o.sprite].w && y >= o.y && y < o.y + BUILDINGS[o.sprite].h);
  const taken = (x: number, y: number) => m.events.some((e) => e.x === x && e.y === y) || m.warps.some((w) => w.x === x && w.y === y) || roof(x, y);
  const floor = (x: number, y: number) => ['.', ',', 'F'].includes(g[y]?.[x] ?? 'T');
  // idle: 'still' no se mueve (charlando, leyendo...); 'look' mira a un lado y a otro; walk: pasea.
  const slots: { x: number; y: number; dir: Dir; walk?: string; idle?: 'still' | 'look' }[] = [
    { x: centerDoor.x + 2, y: centerDoor.y + 1, dir: flip ? 'right' : 'left', idle: 'still' }, // charlando junto al Centro
    { x: 13, y: 15, dir: 'right', idle: 'still' },                                 // leyendo el cartel del pueblo
    { x: 13, y: 18, dir: 'left', idle: 'look' },                                   // junto a la calle de las casas
    { x: 19, y: 15, dir: 'down', walk: 'RRR...LLL...' },                          // paseando junto a la plaza
    ...(gymDoor ? [{ x: gymDoor.x - 2, y: gymDoor.y + 1, dir: (flip ? 'left' : 'right') as Dir, idle: 'look' as const }] : []), // esperando en el gimnasio
    // (nadie se queda quieto en la calle de abajo: es estrecha y taparía las puertas)
    { x: 17, y: 20, dir: 'right', idle: 'look' }, { x: 14, y: 21, dir: 'down', idle: 'still' },
    { x: 18, y: 18, dir: 'down', walk: 'DD..UU....' },
    { x: 22, y: 17, dir: 'right', walk: 'RRRR....LLLL....' },                     // dando una vuelta por el césped
    { x: 4, y: 16, dir: 'right', walk: 'RRR..D..LLL..U..' },
    { x: 24, y: 3, dir: 'left', walk: 'LLL...RRR...' },
    { x: 5, y: 3, dir: 'down', idle: 'look' },
  ];
  const walkOk = (s: { x: number; y: number; walk?: string }) => {
    let x = s.x, y = s.y;
    for (const c of s.walk ?? '') {
      x += c === 'R' ? 1 : c === 'L' ? -1 : 0; y += c === 'D' ? 1 : c === 'U' ? -1 : 0;
      if (!floor(x, y) || taken(x, y) || g[y][x] === ',') return false;
    }
    return true;
  };
  const free = slots.map(() => true);
  const place = (e: Ev, walker: boolean) => {
    // Los paseantes de ambiente buscan primero un hueco para pasear; los de la historia, el siguiente libre.
    const order = slots.map((_, i) => i).sort((i, j) => (walker ? Number(!slots[i].walk) - Number(!slots[j].walk) : 0) || i - j);
    for (const i of order) {
      const s = slots[i];
      if (!free[i] || !floor(s.x, s.y) || taken(s.x, s.y) || (s.walk && !walkOk(s))) continue;
      free[i] = false;
      m.events.push({ ...e, x: s.x, y: s.y, dir: s.dir, ...(s.walk ? { walk: s.walk } : {}), ...(s.idle ? { idle: s.idle } : {}) } as Ev);
      return;
    }
    if (!walker) m.events.push(e as Ev);
  };
  for (const e of st.npcs) {
    if (e.if) m.events.push(e as Ev);
    else place(e, false);
  }
  // Gente de ambiente: paseantes que dan consejos (como en los juegos), dos por pueblo.
  for (let k = 0; k < 2; k++) {
    const a = AMBIENT[(index * 2 + k) % AMBIENT.length];
    place({ type: 'npc', x: 0, y: 0, dir: 'down', sprite: a[0], name: a[1], text: a[2].replace('{pueblo}', st.name) } as Ev, true);
  }
  m.rows = rows(g);
  maps.push(m);
  return { id, slug, name: st.name, map: m, exits };
}

/** Carteles de consejo a mitad de ruta (como los «Consejos del Entrenador» de los juegos). */
const TIPS = [
  'Si un Entrenador te ve, vendrá a por ti. ¡Camina por donde no te mire si no quieres luchar!',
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

function buildGym(st: CityStory, gid: string, town: string, out: { x: number; y: number }, index: number) {
  const gym = st.gym!;
  const n = gym.medal; // 1..14
  const cap = CAPS[n - 1];
  const lead = cap - 1;
  const size = Math.min(6, 2 + Math.ceil(n / 2.5));
  const levels = Array.from({ length: size }, (_, i) => lead - (size - 1 - i) % 3);
  const types = [gym.type];
  const leaderTeam = team(types, levels, { smart: true, tms: n >= 4, pseudo: n >= 12 });
  const trainerLvl = cap - 4;
  const events: Ev[] = [
    {
      type: 'trainer', id: `trainer.gym${n}.lider`, x: 10, y: 5, dir: 'down', sight: 0, sprite: gym.sprite, name: `Scalper ${gym.leader}`,
      leader: true, medal: n - 1, doubles: true, intro: gym.intro, defeat: gym.defeat, reward: 600 + n * 400,
      prizes: [{ item: `tm.${gym.tm}`, qty: 1 }, { item: n % 3 === 0 ? 'goldbottlecap' : 'bottlecap', qty: n % 3 === 0 ? 1 : 2 }],
      team: leaderTeam,
    },
    { type: 'npc', x: 12, y: 4, dir: 'down', sprite: 'npc-ejecutivo', name: `Ayudante de ${gym.leader}`, if: { not: `trainer.gym${n}.lider` },
      text: `Combatimos juntos: ${gym.leader} y yo contra ti. ¡Los combates de gimnasio son dobles!` },
    { type: 'npc', x: 12, y: 4, dir: 'down', sprite: 'npc-ejecutivo', name: `Ayudante de ${gym.leader}`, if: { flag: `trainer.gym${n}.lider` },
      text: gym.after },
    {
      type: 'trainer', id: `trainer.gym${n}.a`, x: 5, y: 9, dir: 'right', sight: 10, sprite: pick(['npc-t1', 'npc-t3', 'npc-t5', 'npc-t9']), name: `Aprendiz ${pick(['Leo', 'Marta', 'Iker', 'Noa', 'Hugo', 'Alba'])}`,
      intro: `¡Para llegar a ${gym.leader} tendrás que pasar por encima de mí!`, defeat: 'Uf... Ve, el líder te espera.', reward: 200 + n * 120,
      team: team(types, [trainerLvl - 1, trainerLvl]),
    },
    {
      type: 'trainer', id: `trainer.gym${n}.b`, x: 15, y: 6, dir: 'left', sight: 10, sprite: pick(['npc-t2', 'npc-t4', 'npc-t6', 'npc-t10']), name: `Aprendiz ${pick(['Sara', 'Pol', 'Vega', 'Unai', 'Lola', 'Bruno'])}`,
      intro: `${gym.leader} nos enseñó que todo tiene un precio. ¡Hasta este combate!`, defeat: 'Hmpf. Ese precio lo has pagado tú.', reward: 220 + n * 120,
      team: team(types, [trainerLvl, trainerLvl + 1]),
    },
    { type: 'sign', x: 9, y: 3, text: `GIMNASIO DE ${st.name.toUpperCase()}\nLíder: Scalper ${gym.leader} · Tipo ${gym.typeEs}.` },
  ];
  interior(gid, `Gimnasio de ${st.name}`, 'int-gym', GYM_ROWS, town, [9, 10, 11].map((x) => ({ x, y: 12 })), { to: town, tx: out.x, ty: out.y }, events);
  void index;
}

// ------------------------------------------------------------------ rutas
interface RouteDef {
  slug: string; name: string; from: Town | null; side: Side; to: Town | null; fromName: string; toName: string;
  rooms: number; level: number; gates?: ('bush' | 'water' | 'rock' | 'climb')[]; pockets?: ('bush' | 'water' | 'rock')[];
  mandatory: number; optional: number; theme?: 'cave'; trainerTypes?: string[]; events?: Ev[]; flavor?: string;
  /** Eventos de historia en la entrada (bloqueos con condición, rival...): se colocan en el primer cuello. */
  story?: Ev[];
  /** Bloqueos en el otro extremo (atajos que se abren más adelante): en el último cuello. */
  storyEnd?: Ev[];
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
];
const BOYS = ['Lucas', 'Mario', 'Álex', 'Óscar', 'Rubén', 'Diego', 'Adrián', 'Gael', 'Samuel', 'Iván', 'Hugo', 'Pablo'];
const GIRLS = ['Paula', 'Irene', 'Nerea', 'Elena', 'Clara', 'Julia', 'Celia', 'Nora', 'Vera', 'Luna', 'Sara', 'Lucía'];
function buildRoute(r: RouteDef) {
  const vertical = r.side === 'N' || r.side === 'S';
  const Wc = 26; // anchura (de lado a lado)
  // Diseño como en los juegos: un camino serpenteante (curvas en S) de anchura constante, entre filas de árboles,
  // con tramos rectos, claros, hierba alta que hay que cruzar, desvíos sin salida con objetos y cuellos estrechos.
  // (u, v) = (de lado a lado, distancia desde la entrada).
  type Room = { v0: number; v1: number; u0: number; u1: number; lake?: boolean; clearing?: boolean };
  type Neck = { v0: number; v1: number; u: number; w: number; gate?: string };
  type Run = { v0: number; v1: number; u: number };
  const roomsL: Room[] = [];
  const necks: Neck[] = [];
  const runs: Run[] = [];
  const cells: [number, number, string][] = [];
  const put = (uu: number, vv: number, ch: string) => cells.push([uu, vv, ch]);
  const box = (u0: number, v0: number, u1: number, v1: number, ch: string) => { for (let vv = v0; vv <= v1; vv++) for (let uu = u0; uu <= u1; uu++) put(uu, vv, ch); };
  const offshoots: { u0: number; v0: number; u1: number; v1: number; mouthU: number; mouthV: number; endU: number; endV: number; faceLeft: boolean }[] = [];
  const fishSpots: { u: number; v: number }[] = [];
  const signSpots: { u: number; v: number }[] = [];
  let u = 11;
  necks.push({ v0: 0, v1: 2, u, w: 2 });
  box(u, 0, u + 1, 2, ',');
  let v = 3;
  const lakeAt = r.gates?.includes('water') ? Math.floor(r.rooms / 2) : -1;
  for (let i = 0; i < r.rooms; i++) {
    if (i === lakeAt) {
      // Lago: hay que cruzarlo haciendo surf. Orillas solo junto a la entrada y la salida.
      const len = ri(8, 11), width = ri(12, 16);
      const u0 = Math.max(2, Math.min(Wc - 2 - width, u - ri(3, width - 5)));
      const room: Room = { v0: v, v1: v + len - 1, u0, u1: u0 + width - 1, lake: true };
      roomsL.push(room);
      box(room.u0, room.v0, room.u1, room.v1, '~');
      box(u - 1, room.v0, u + 2, room.v0, '.');
      // Un hueco en la orilla para un Pescador, mirando al agua (reta a quien pase haciendo surf).
      if (room.u0 >= 3) { const fv = ri(room.v0 + 2, room.v1 - 2); put(room.u0 - 1, fv, '.'); fishSpots.push({ u: room.u0 - 1, v: fv }); }
      v += len;
      const nu = ri(room.u0 + 2, room.u1 - 3);
      box(nu - 1, room.v1, nu + 2, room.v1, '.');
      const iu = ri(room.u0 + 2, room.u1 - 4), iv = ri(room.v0 + 3, room.v1 - 3);
      box(iu, iv, iu + 2, iv + 1, '.');
      put(iu + 1, iv, 'I');
      u = nu;
    } else {
      // Tramo recto: camino de tierra de 2 con hierba corta a los lados (4 de ancho).
      const run = ri(5, 9);
      const rv0 = v, rv1 = v + run - 1;
      box(u - 1, rv0, u + 2, rv1, '.');
      box(u, rv0, u + 1, rv1, ',');
      runs.push({ v0: rv0, v1: rv1, u });
      roomsL.push({ v0: rv0, v1: rv1, u0: u - 1, u1: u + 2 });
      // Hierba alta de lado a lado: no se puede esquivar.
      let band: [number, number] | null = null;
      if (rnd() < 0.65 && run >= 5) { const g0 = ri(rv0 + 1, rv1 - 3); const g1 = g0 + ri(1, 3); box(u - 1, g0, u + 2, g1, '"'); band = [g0, g1]; }
      // Atajo con salto, como en la Ruta 1 de los juegos: un carril al lado del camino, separado por una fila
      // de árboles, que solo se puede recorrer en un sentido (bajando el bordillo). Así a la vuelta (o a la ida)
      // se esquiva la hierba alta. Solo en rutas verticales, porque los saltos se bajan hacia el sur.
      let lane: 'L' | 'R' | null = null;
      if (run >= 5 && rnd() < 0.85) {
        if (!band) { const g0 = ri(rv0 + 1, rv1 - 2); band = [g0, Math.min(rv1 - 1, g0 + ri(1, 2))]; box(u - 1, band[0], u + 2, band[1], '"'); }
        if (vertical) {
          // Rutas verticales: carril paralelo con una fila de bordillo que lo cruza.
          const leftOk = u - 4 >= 2, rightOk = u + 5 <= Wc - 3;
          if (leftOk || rightOk) {
            lane = leftOk && (!rightOk || rnd() < 0.5) ? 'L' : 'R';
            const l0 = lane === 'L' ? u - 4 : u + 4;
            box(l0, rv0, l0 + 1, rv1, '.');
            box(Math.min(l0, u - 1), rv0, Math.max(l0 + 1, u + 2), rv0, '.');
            box(Math.min(l0, u - 1), rv1, Math.max(l0 + 1, u + 2), rv1, '.');
            const vL = Math.max(rv0 + 2, Math.min(rv1 - 2, Math.floor((band[0] + band[1]) / 2)));
            put(l0, vL, '_'); put(l0 + 1, vL, '_');
            if (rnd() < 0.5) put(l0 + (rnd() < 0.5 ? 0 : 1), ri(rv0 + 1, rv1 - 1), 'f');
          }
        } else if (u - 6 >= 2) {
          // Rutas horizontales: un prado más alto al norte del camino. Se entra por el final del tramo y se
          // baja de un salto en cualquier punto (el bordillo corre a lo largo del camino).
          lane = 'L';
          box(u - 5, rv0 + 1, u - 3, rv1, '.');
          box(u - 3, rv1, u - 1, rv1, '.');
          for (let vv = rv0 + 1; vv < rv1; vv++) put(u - 2, vv, '_');
          put(ri(u - 5, u - 3), ri(rv0 + 1, rv1 - 1), 'f');
          if (rnd() < 0.6) box(u - 5, ri(rv0 + 1, rv1 - 2), u - 4, rv0 + 2, 'g');
        }
      }
      if (run >= 6) signSpots.push({ u: lane === 'L' ? u + 2 : u - 1, v: rv0 + 1 });
      // Desvío sin salida con un objeto (a veces tras un obstáculo); nunca por el lado del atajo.
      if (rnd() < 0.7) {
        const left = lane === 'L' ? false : lane === 'R' ? u - 1 > 8 : u - 1 > 8 ? (u + 2 < Wc - 9 ? rnd() < 0.5 : true) : false;
        const right = !left && lane !== 'R' && u + 2 < Wc - 9;
        if (left || right) {
          const ov = ri(rv0 + 1, Math.max(rv0 + 1, rv1 - 3));
          const len = ri(3, 5);
          const a = left ? u - 1 - len : u + 3, b = left ? u - 2 : u + 2 + len;
          box(a, ov, b, ov + 1, '.');
          const ea = left ? a - 2 : b + 1, eb = left ? a - 1 : b + 2;
          box(Math.min(ea, eb), ov - 1, Math.max(ea, eb), ov + 2, '.');
          if (rnd() < 0.5) box(Math.min(ea, eb), ov + 2, Math.max(ea, eb), ov + 2, '"');
          offshoots.push({ u0: Math.min(a, ea), v0: ov - 1, u1: Math.max(b, eb), v1: ov + 2, mouthU: left ? u - 2 : u + 3, mouthV: ov, endU: left ? ea : eb, endV: ov, faceLeft: !left });
        }
      }
      v = rv1 + 1;
      // Curva: el camino cruza de lado (en S). A veces se abre un claro con hierba y árboles.
      const nu = u < Wc / 2 ? ri(Math.min(u + 6, Wc - 7), Wc - 7) : ri(4, Math.max(4, u - 6));
      const lo = Math.min(u, nu) - 1, hi = Math.max(u, nu) + 2;
      if (rnd() < 0.5) {
        const len = ri(6, 8);
        const c0 = Math.max(2, lo - ri(0, 2)), c1 = Math.min(Wc - 3, hi + ri(0, 2));
        const room: Room = { v0: v, v1: v + len - 1, u0: c0, u1: c1, clearing: true };
        roomsL.push(room);
        box(c0, v, c1, v + len - 1, '.');
        const mid = v + Math.floor(len / 2) - 1;
        box(u, v, u + 1, mid, ',');
        box(Math.min(u, nu), mid, Math.max(u, nu) + 1, mid + 1, ',');
        box(nu, mid, nu + 1, v + len - 1, ',');
        // Manchas de hierba de forma irregular (unión de rectángulos), no bloques.
        for (let k = 0; k < 2; k++) {
          const pw = ri(3, 5), pl = ri(2, 3);
          const pu = ri(c0, Math.max(c0, c1 - pw)), pv = ri(v, Math.max(v, v + len - pl));
          box(pu, pv, pu + pw - 1, pv + pl - 1, 'g');
          const qu = pu + ri(-2, 2), qv = pv + ri(-1, 1);
          box(qu, qv, qu + ri(1, 3), qv + ri(1, 2), 'g');
        }
        for (let k = 0; k < 3; k++) put(ri(c0, c1), ri(v, v + len - 1), 'f');
        put(ri(c0 + 1, c1 - 2), ri(v + 1, v + len - 3), 't');
        v += len;
      } else {
        box(lo, v, hi, v + 3, '.');
        box(u, v, u + 1, v + 2, ',');
        box(Math.min(u, nu), v + 1, Math.max(u, nu) + 1, v + 2, ',');
        box(nu, v + 1, nu + 1, v + 3, ',');
        v += 4;
      }
      u = nu;
    }
    // Cuello estrecho (2 de ancho) entre secciones: aquí van los obstáculos y los entrenadores que cortan el paso.
    const nlen = i === r.rooms - 1 ? 3 : ri(3, 4);
    necks.push({ v0: v, v1: v + nlen - 1, u, w: 2 });
    box(u, v, u + 1, v + nlen - 1, ',');
    v += nlen;
  }
  const Lc = v;
  const c = grid(Wc, Lc);
  for (const [uu, vv, ch] of cells) {
    if (c[vv]?.[uu] === undefined || uu < 1 || uu > Wc - 2) continue;
    const cur = c[vv][uu];
    // El camino y el agua mandan; los adornos ('g' hierba, 'f' flor, 't' árbol 2x2) solo van sobre suelo libre.
    if (ch === 'g') { if (cur === '.') c[vv][uu] = '"'; }
    else if (ch === '_') { if (cur === '.' || cur === 'T') c[vv][uu] = '_'; }
    else if (ch === 'f') { if (cur === '.') c[vv][uu] = 'F'; }
    else if (ch === 't') {
      if ([c[vv][uu], c[vv][uu + 1], c[vv + 1]?.[uu], c[vv + 1]?.[uu + 1]].every((x) => x === '.' || x === '"')) rect(c, uu, vv, uu + 1, vv + 1, 'T');
    }
    else if (ch === '.' && (cur === ',' || cur === '~' || cur === '"')) continue;
    else c[vv][uu] = ch;
  }
  // Obstáculos de la ruta (en cuellos del recorrido principal, repartidos).
  const landGates = (r.gates ?? []).filter((x) => x !== 'water');
  landGates.forEach((gate, k) => {
    const nk = necks[1 + Math.floor(((k + 0.5) * (necks.length - 2)) / landGates.length)];
    const ch = gate === 'bush' ? 'B' : gate === 'rock' ? 'R' : 'C';
    if (gate === 'climb') rect(c, nk.u, nk.v0, nk.u + 1, nk.v1, 'C');
    else rect(c, nk.u, nk.v0 + 1, nk.u + 1, nk.v0 + 1, ch);
    nk.gate = gate;
  });
  // Rincones escondidos: algunos desvíos quedan tras un obstáculo y guardan un objeto raro.
  const pockets: { u: number; v: number }[] = [];
  const kinds = [...(r.pockets ?? [])];
  for (const o of offshoots) {
    const kind = kinds.shift();
    if (!kind) break;
    c[o.mouthV][o.mouthU] = kind === 'bush' ? 'B' : kind === 'rock' ? 'R' : '~';
    c[o.mouthV + 1][o.mouthU] = c[o.mouthV][o.mouthU];
    pockets.push({ u: o.endU, v: o.endV });
    (o as { pocket?: boolean }).pocket = true;
  }

  // De coordenadas de recorrido (u, v) a casillas del mapa.
  const W = vertical ? Wc : Lc, H = vertical ? Lc : Wc;
  const toXY = (uu: number, vv: number) => {
    if (r.side === 'N') return { x: uu, y: Lc - 1 - vv };
    if (r.side === 'S') return { x: uu, y: vv };
    if (r.side === 'E') return { x: vv, y: uu };
    return { x: Lc - 1 - vv, y: uu };
  };
  const fwdDir: Dir = r.side === 'N' ? 'up' : r.side === 'S' ? 'down' : r.side === 'E' ? 'right' : 'left';
  const sideDir = (positive: boolean): Dir => (vertical ? (positive ? 'right' : 'left') : (positive ? 'down' : 'up'));
  const g = grid(W, H);
  for (let vv = 0; vv < Lc; vv++) for (let uu = 0; uu < Wc; uu++) { const p = toXY(uu, vv); g[p.y][p.x] = c[vv][uu]; }

  const id = `map.${r.slug}`;
  const encId = `enc.${r.slug}`;
  const lo = Math.max(2, r.level - 5), hi = Math.max(lo + 1, r.level - 1);
  encounters.push({ id: encId, name: `Encuentros de ${r.name}`, count: 2, levels: [lo, hi], slots: [{ species: 'rattata', weight: 1 }] });
  const m: MapOut = {
    id, name: r.name, tileSize: 16, legend: { ...OUTDOOR_LEGEND }, solid: [...OUTDOOR_SOLID], encounterTile: 'tallgrass', encounters: encId,
    encounterRate: r.theme === 'cave' ? 0.07 : 0.09, area: id, spawn: [], warps: [], events: [], rows: [], ...(r.theme ? { theme: r.theme } : {}),
  };
  if (r.theme === 'cave') {
    // En las cuevas, grava oscura en vez de hierba alta y nada de flores.
    for (const row of g) for (let x = 0; x < row.length; x++) if (row[x] === 'F') row[x] = '.';
  }
  // Islita con objeto (lago).
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === 'I') { g[y][x] = '.'; m.events.push({ type: 'item', id: `item.${r.slug}.isla`, x, y, item: pick(['ultraball', 'revive', 'hyperpotion', 'elixir']), qty: 1 }); }

  // Entrada (v = 0) y salida (v = Lc - 1).
  const n0 = necks[0], nl = necks[necks.length - 1];
  const entry = [toXY(n0.u, 0), toXY(n0.u + 1, 0)];
  const exit = [toXY(nl.u, Lc - 1), toXY(nl.u + 1, Lc - 1)];
  // Con una ciudad a cada lado se enlaza aquí; si al otro lado hay otra ruta, se enlaza después (linkRoutes).
  if (r.from) {
    const from = r.from.exits[r.side]!;
    entry.forEach((p, i) => m.warps.push({ ...p, to: r.from!.id, tx: inward(r.side, from[i]).x, ty: inward(r.side, from[i]).y }));
    from.forEach((p, i) => { const q = toXY([n0.u, n0.u + 1][i], 1); r.from!.map.warps.push({ ...p, to: id, tx: q.x, ty: q.y }); });
  }
  if (r.to) {
    const target = { id: r.to.id, arrive: r.to.exits[OPP[r.side]]!.map((p) => inward(OPP[r.side], p)), exit: r.to.exits[OPP[r.side]]!, map: r.to.map };
    exit.forEach((p, i) => m.warps.push({ ...p, to: target.id, tx: target.arrive[i].x, ty: target.arrive[i].y }));
    target.exit.forEach((p, i) => { const q = toXY([nl.u, nl.u + 1][i], Lc - 2); target.map.warps.push({ ...p, to: id, tx: q.x, ty: q.y }); });
  }
  m.spawn = [toXY(n0.u, 1), toXY(n0.u + 1, 1)];

  // Entrenadores obligatorios: junto a un cuello, mirando a través de él (no se pueden esquivar).
  const free = (x: number, y: number) => g[y]?.[x] !== undefined && !m.events.some((e) => e.x === x && e.y === y);
  const usable = necks.slice(1, -1).filter((nk) => !nk.gate && nk.v1 - nk.v0 >= 2);
  const trainerTypes = r.trainerTypes ?? [];
  let made = 0;
  const lvl = r.level;
  // Una clase de entrenador que encaje con la ruta (sus tipos), y un equipo de su estilo: de 1-2 Pokémon
  // al principio hasta 3-4 al final, con niveles escalonados y el más fuerte el último.
  const fitting = CLASSES.filter((k) => k.types.some((t) => trainerTypes.includes(t)));
  const usedClasses: string[] = [];
  const mkTrainer = (x: number, y: number, dir: Dir, sight: number, tag: string, strong: boolean, force?: string): Ev => {
    const pool = (fitting.length ? fitting : CLASSES).filter((k) => !usedClasses.includes(k.name));
    const k = CLASSES.find((x) => x.name === force) ?? pick(pool.length ? pool : fitting.length ? fitting : CLASSES);
    usedClasses.push(k.name);
    const [intro, defeat] = pick(k.quotes);
    const first = k.girls ? pick(GIRLS) : k.boys ? pick(BOYS) : pick(rnd() < 0.5 ? BOYS : GIRLS);
    const stage = lvl < 25 ? 0 : lvl < 50 ? 1 : lvl < 75 ? 2 : 3;
    const size = Math.min(6, (strong ? 2 : 1) + stage + (rnd() < 0.4 ? 1 : 0));
    const top = lvl - (strong ? 1 : 2);
    const levels = Array.from({ length: size }, (_, i) => Math.max(2, top - (size - 1 - i) - (i < size - 1 ? ri(0, 1) : 0)));
    const own = k.types.filter((t) => trainerTypes.includes(t));
    const types = own.length ? own : k.types;
    return {
      type: 'trainer', id: `trainer.${r.slug}.${tag}`, x, y, dir, sight, sprite: pick(k.sprites),
      name: `${k.name} ${first}`, intro, defeat, reward: (strong ? 48 : 40) * lvl + 100, team: team(types, levels, { smart: lvl >= 30, tms: lvl >= 55 }),
    };
  };
  for (const nk of usable) {
    if (made >= r.mandatory) break;
    const vv = Math.floor((nk.v0 + nk.v1) / 2);
    const leftSide = rnd() < 0.5;
    const su = leftSide ? nk.u - 1 : nk.u + 2;
    if (c[vv][su] !== 'T') continue;
    const p = toXY(su, vv);
    if (!free(p.x, p.y)) continue;
    g[p.y][p.x] = '.';
    // Mira hacia el cuello: si está a la izquierda (u menor), mira hacia u creciente.
    m.events.push(mkTrainer(p.x, p.y, sideDir(leftSide), 2, `o${made + 1}`, true));
    made++;
  }
  // Si faltan, en los tramos rectos: en la fila de árboles, mirando a través de todo el camino (4 de ancho).
  for (const run of runs) {
    if (made >= r.mandatory) break;
    for (let t = 0; t < 4; t++) {
      const vv = ri(run.v0 + 1, run.v1 - 1);
      const leftSide = rnd() < 0.5;
      const su = leftSide ? run.u - 2 : run.u + 3;
      if (c[vv][su] !== 'T' || c[vv - 1][su] !== 'T' || c[vv + 1][su] !== 'T') continue;
      const p = toXY(su, vv);
      if (!free(p.x, p.y)) continue;
      g[p.y][p.x] = '.';
      m.events.push(mkTrainer(p.x, p.y, sideDir(leftSide), 4, `o${made + 1}`, true));
      made++;
      break;
    }
  }
  // Entrenadores opcionales: al fondo de un desvío guardando su objeto, en el borde de un claro,
  // o al borde del camino mirando solo una casilla (se pueden esquivar).
  let opt = 0;
  const dead = offshoots.filter((o) => !(o as { pocket?: boolean }).pocket);
  for (const o of dead) {
    if (opt >= r.optional) break;
    const uu = o.faceLeft ? o.endU - 1 : o.endU + 1;
    const p = toXY(o.endU, o.endV + 1);
    if (!free(p.x, p.y) || c[o.endV + 1][o.endU] === undefined) continue;
    void uu;
    g[p.y][p.x] = g[p.y][p.x] === 'T' ? '.' : g[p.y][p.x];
    m.events.push(mkTrainer(p.x, p.y, sideDir(!o.faceLeft), 2, `${opt + 1}`, false));
    opt++;
  }
  for (let tries = 0; opt < r.optional && tries < 80; tries++) {
    const pool = roomsL.filter((x) => !x.lake);
    const room = pick(pool);
    if (!room) break;
    const vv = ri(room.v0 + 1, room.v1 - 1);
    const leftSide = rnd() < 0.5;
    const uu = leftSide ? room.u0 : room.u1;
    if (c[vv][uu] !== '.' && c[vv][uu] !== '"') continue;
    const p = toXY(uu, vv);
    if (!free(p.x, p.y) || m.warps.some((w) => w.x === p.x && w.y === p.y)) continue;
    g[p.y][p.x] = '.';
    m.events.push(mkTrainer(p.x, p.y, sideDir(leftSide), room.clearing ? 3 : 1, `${opt + 1}`, false));
    opt++;
  }
  const goodies = lvl < 30 ? ['potion', 'superpotion', 'greatball', 'antidote', 'ether'] : lvl < 60 ? ['superpotion', 'hyperpotion', 'greatball', 'ultraball', 'revive', 'elixir'] : ['hyperpotion', 'fullrestore', 'ultraball', 'maxrevive', 'elixir'];
  // Lo escondido, como en los juegos: además de curas, objetos de valor para vender en las tiendas.
  const treasure = lvl < 30 ? ['tinymushroom', 'pearl', 'stardust', 'nugget'] : lvl < 60 ? ['bigmushroom', 'bigpearl', 'starpiece', 'nugget', 'rarebone'] : ['balmmushroom', 'pearlstring', 'cometshard', 'bignugget', 'starpiece'];
  const rare = ['goldbottlecap', 'bottlecap', 'maxrevive', 'ultraball', 'firestone', 'waterstone', 'thunderstone', 'leafstone', 'moonstone', 'sunstone', 'shinystone', 'duskstone', 'dawnstone', 'icestone', 'linkingcord'];
  // Pescador a la orilla del lago, mirando al agua: reta a quien pase haciendo surf.
  for (const f of fishSpots.slice(0, 1)) {
    const p = toXY(f.u, f.v);
    if (!free(p.x, p.y) || g[p.y][p.x] !== '.') continue;
    m.events.push(mkTrainer(p.x, p.y, sideDir(true), 4, 'pescador', false, 'Pescador'));
  }
  // Pareja de entrenadoras en un claro: combate doble, como las gemelas de los juegos.
  const clearings = roomsL.filter((x) => x.clearing);
  if (r.rooms >= 3 && clearings.length) {
    for (let tries = 0; tries < 30; tries++) {
      const room = pick(clearings);
      const vv = ri(room.v0 + 1, room.v1 - 1);
      const leftSide = rnd() < 0.5;
      const uu = leftSide ? room.u0 : room.u1;
      const p = toXY(uu, vv);
      if (c[vv][uu] !== '.' || !free(p.x, p.y)) continue;
      const a = pick(GIRLS), b = pick(GIRLS.filter((n) => n !== a));
      const stage = lvl < 25 ? 0 : lvl < 50 ? 1 : 2;
      const lv = Array.from({ length: 2 + 2 * Math.min(1, stage) }, () => Math.max(2, lvl - ri(1, 3)));
      const tw = pick([['Normal', 'Fairy'], ['Bug', 'Grass'], ['Water', 'Ice'], ['Fire', 'Electric'], ['Psychic', 'Fairy']]);
      m.events.push({
        type: 'trainer', id: `trainer.${r.slug}.pareja`, x: p.x, y: p.y, dir: sideDir(leftSide), sight: 2, sprite: pick(['npc-chica', 'npc-t1', 'npc-t3']),
        name: `Gemelas ${a} y ${b}`, intro: pick(['¡Somos dos y luchamos juntas! ¡Combate doble!', '¡Una, dos... y a por ti! ¡Combate doble!']),
        defeat: pick(['¡Ni juntas hemos podido!', '¡Nos has ganado a las dos a la vez!']), reward: 44 * lvl + 120,
        team: team(tw, lv, { smart: lvl >= 30, tms: lvl >= 55 }), doubles: true, casual: true,
      } as Ev);
      break;
    }
  }
  // En las rutas largas, una excursionista amable cura al equipo (como las casas de descanso de los juegos).
  if (r.rooms >= 4 && clearings.length && r.theme !== 'cave') {
    for (let tries = 0; tries < 30; tries++) {
      const room = clearings[Math.floor(clearings.length / 2)];
      const uu = rnd() < 0.5 ? room.u0 : room.u1, vv = ri(room.v0 + 1, room.v1 - 1);
      const p = toXY(uu, vv);
      if (c[vv][uu] !== '.' || !free(p.x, p.y)) continue;
      m.events.push({ type: 'heal', x: p.x, y: p.y, dir: 'down', sprite: 'npc-senora',
        text: '¡Hola! Se os ve cansados del viaje.\nDejad que cuide de vuestros Pokémon un ratito...' } as Ev);
      break;
    }
  }
  // Cartel con un consejo a mitad de ruta.
  const tipAt = signSpots[Math.floor(signSpots.length / 2)];
  if (tipAt && signSpots.length >= 2) {
    const p = toXY(tipAt.u, tipAt.v);
    if (free(p.x, p.y) && g[p.y]?.[p.x] === '.') m.events.push({ type: 'sign', x: p.x, y: p.y, text: `CONSEJO DEL ENTRENADOR\n${TIPS[[...r.slug].reduce((h, ch) => h * 31 + ch.charCodeAt(0), r.level) % TIPS.length]}` });
  }
  // Objetos escondidos: no se ven, pero un destello los delata de vez en cuando.
  const hiddenWant = r.rooms >= 4 ? 2 : 1;
  for (let tries = 0, hid = 0; hid < hiddenWant && tries < 120; tries++) {
    const room = pick(roomsL.filter((x) => !x.lake));
    if (!room) break;
    const uu = ri(room.u0, room.u1), vv = ri(room.v0, room.v1);
    if (!['.', 'F'].includes(c[vv]?.[uu] ?? '')) continue;
    // Junto a un árbol: en un rincón, no en mitad del camino.
    if (![c[vv][uu - 1], c[vv][uu + 1], c[vv - 1]?.[uu], c[vv + 1]?.[uu]].includes('T')) continue;
    const p = toXY(uu, vv);
    const signAt = toXY(necks[0].u - 1, 3); // ahí va el cartel de la entrada
    if (!free(p.x, p.y) || m.warps.some((w) => w.x === p.x && w.y === p.y) || (p.x === signAt.x && p.y === signAt.y)) continue;
    m.events.push({ type: 'item', id: `item.${r.slug}.oculto${hid + 1}`, x: p.x, y: p.y, item: pick(rnd() < 0.3 ? rare : [...goodies, ...treasure]), qty: 1, hidden: true } as Ev);
    hid++;
  }
  // Objetos: al fondo de los desvíos, y alguno suelto por los claros y tramos.
  let items = 0;
  for (const o of dead) {
    const p = toXY(o.endU, o.endV);
    if (!free(p.x, p.y)) continue;
    m.events.push({ type: 'item', id: `item.${r.slug}.${items + 1}`, x: p.x, y: p.y, item: pick(goodies), qty: 1 });
    items++;
  }
  for (let tries = 0; items < Math.max(2, r.rooms) && tries < 80; tries++) {
    const room = pick(roomsL.filter((x) => !x.lake));
    if (!room) break;
    const uu = ri(room.u0, room.u1), vv = ri(room.v0 + 1, room.v1 - 1);
    if (c[vv][uu] !== '.') continue;
    const p = toXY(uu, vv);
    if (!free(p.x, p.y) || g[p.y][p.x] !== '.') continue;
    m.events.push({ type: 'item', id: `item.${r.slug}.${items + 1}`, x: p.x, y: p.y, item: pick(goodies), qty: 1 });
    items++;
  }
  pockets.forEach((pk, i) => { const p = toXY(pk.u, pk.v); m.events.push({ type: 'item', id: `item.${r.slug}.escondido${i + 1}`, x: p.x, y: p.y, item: pick(rare), qty: 1 }); });
  // Cartel en la entrada.
  const sp = toXY(n0.u - 1, 3);
  if (g[sp.y]?.[sp.x] !== undefined) { g[sp.y][sp.x] = '.'; m.events.push({ type: 'sign', x: sp.x, y: sp.y, text: `${r.name.toUpperCase()}\n${r.flavor ?? `${r.fromName} · ${r.toName}`}` }); }
  // Historia en la entrada: en el segundo cuello o al principio del primero.
  for (const e of r.story ?? []) {
    const where = e.at as string | undefined;
    const nk = necks[0];
    let p: { x: number; y: number };
    if (where === 'block0') p = toXY(nk.u, 2);
    else if (where === 'block1') p = toXY(nk.u + 1, 2);
    else if (where === 'side') { const pu = nk.u - 1; const q = toXY(pu, 1); g[q.y][q.x] = '.'; p = q; }
    else p = toXY(nk.u, 2);
    const { at: _a, ...rest } = e;
    void _a;
    m.events.push({ ...rest, x: p.x, y: p.y } as Ev);
  }
  // Y en el otro extremo (atajos): en el último cuello, justo antes de la salida.
  for (const e of r.storyEnd ?? []) {
    const { at, ...rest } = e as Ev & { at?: string };
    const p = toXY(at === 'block1' ? nl.u + 1 : nl.u, Lc - 3);
    m.events = m.events.filter((x) => x.x !== p.x || x.y !== p.y);
    m.events.push({ ...rest, x: p.x, y: p.y } as Ev);
  }
  for (const e of r.events ?? []) m.events.push(e);
  // Saltos (solo bajando): franjas dentro de las habitaciones de las rutas verticales, con huecos a los lados.
  if (vertical && r.theme !== 'cave') {
    for (const room of roomsL) {
      if (room.lake || rnd() < 0.4) continue;
      const a = toXY(room.u0, room.v0), b = toXY(room.u1, room.v1);
      const y0 = Math.min(a.y, b.y) + 3, y1 = Math.max(a.y, b.y) - 3;
      if (y1 <= y0) continue;
      const y = ri(y0, y1);
      const xa = Math.min(a.x, b.x) + 3, xb = Math.max(a.x, b.x) - 3;
      const soft = (ch: string) => ch === '.' || ch === '"' || ch === 'F' || ch === ',';
      for (let x = xa; x <= xb; x++) if ((g[y][x] === '.' || g[y][x] === '"' || g[y][x] === 'F') && soft(g[y - 1][x]) && soft(g[y + 1][x])) { if (!m.events.some((e) => e.x === x && (e.y === y || e.y === y - 1 || e.y === y + 1))) g[y][x] = '_'; }
    }
  }
  // Un salto que cae encima de alguien o de algo no sirve: ese trozo de bordillo pasa a ser un árbol.
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[y].length; x++) {
    if (g[y][x] !== '_') continue;
    const land = g[y + 1]?.[x];
    if (land === undefined || land === 'T' || land === '_' || m.events.some((e) => e.x === x && e.y === y + 1 && !(e.type === 'item' && e.hidden))) g[y][x] = 'T';
  }
  // Si algún salto deja a alguien sin vuelta atrás, se quitan los saltos de esta ruta.
  if (ledgeTrap(g, m.events, m.spawn[0])) for (const row of g) for (let x = 0; x < row.length; x++) if (row[x] === '_') row[x] = '.';
  // Lo que haya quedado encerrado (un objeto entre árboles...) se quita.
  const there = walkFrom(g, m.events, m.spawn[0], false);
  m.events = m.events.filter((e) => e.if || (e.type === 'trainer' && (e.sight as number) > 0) || [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => there.has(`${e.x + dx},${e.y + dy}`)));
  m.rows = rows(g);
  maps.push(m);
  return {
    id, map: m,
    entry, entryIn: [toXY(n0.u, 1), toXY(n0.u + 1, 1)],
    exit, exitIn: [toXY(nl.u, Lc - 2), toXY(nl.u + 1, Lc - 2)],
  };
}
type BuiltRoute = ReturnType<typeof buildRoute>;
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

/** ¿Hay alguna casilla a la que se llega pero desde la que no se puede volver? (con todo desbloqueado) */
function ledgeTrap(g: string[][], events: Ev[], start: { x: number; y: number }): boolean {
  const there = walkFrom(g, events, start, false), back = walkFrom(g, events, start, true);
  return [...there].some((k) => !back.has(k));
}

/** Casillas a las que se llega desde `start` (o desde las que se llega a `start`, con `rev`), con todo desbloqueado. */
function walkFrom(g: string[][], events: Ev[], start: { x: number; y: number }, rev: boolean): Set<string> {
  const H = g.length, W = g[0].length;
  // Las personas y los objetos sin recoger tapan el paso (los objetos escondidos, no).
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && g[y][x] !== 'T' && !events.some((e) => e.x === x && e.y === y && !(e.type === 'item' && e.hidden) && !e.if);
  const can = (fx: number, fy: number, x: number, y: number) => {
    if (!open(x, y) || !open(fx, fy)) return false;
    const down = x === fx && y === fy + 1;
    if ((g[y][x] === '_' || g[fy][fx] === '_') && !down) return false;
    if ((g[y][x] === 'C' || g[fy][fx] === 'C') && x !== fx) return false;
    return true;
  };
  const walk = (rev: boolean) => {
    const seen = new Set([`${start.x},${start.y}`]);
    const q = [[start.x, start.y]];
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
        if (seen.has(k) || !(rev ? can(nx, ny, x, y) : can(x, y, nx, ny))) continue;
        seen.add(k); q.push([nx, ny]);
      }
    }
    return seen;
  };
  return walk(rev);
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
  T['ciudad-sobre'].map.warps.push(
    { x: 15, y: TH - 1, to: 'map.ruta-1', tx: 14, ty: 1 },
    { x: 16, y: TH - 1, to: 'map.ruta-1', tx: 15, ty: 1 },
  );
  void ruta1;
  const R: Record<string, BuiltRoute> = {};
  const nameOf = (slug: string) => (slug === 'pueblo-barajas' ? 'Pueblo Barajas' : T[slug]?.name ?? STORY.routes.find((x) => x.slug === slug)!.name);
  for (const r of STORY.routes) {
    R[r.slug] = buildRoute({ ...r, from: T[r.from] ?? null, to: T[r.to] ?? null, fromName: nameOf(r.from), toName: nameOf(r.to) } as RouteDef);
  }
  // Rutas seguidas: cada una que empieza en otra ruta se enlaza con ella.
  for (const r of STORY.routes) {
    if (T[r.from]) continue;
    const prev = STORY.routes.find((x) => x.slug === r.from);
    if (!prev || prev.to !== r.slug) throw new Error(`${r.slug} empieza en ${r.from}, pero esa ruta no lleva a ${r.slug}`);
    linkRoutes(R[r.from], R[r.slug]);
  }
  for (const r of STORY.routes) if (!T[r.to] && !R[r.to] && r.to !== 'pueblo-barajas') throw new Error(`${r.slug} lleva a ${r.to}, que no existe`);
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
}
main();
