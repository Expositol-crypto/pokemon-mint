// Genera los datos de Pokémon que usa el juego a partir de:
//  - @pkmn/sim (motor de Showdown): tipos, estadísticas, habilidades, evoluciones, movimientos.
//  - content/data/species.json y names-es.json (importados de PokéAPI con import_pokeapi.py).
// Salida:
//  - content/data/rules.json   (servidor y cliente): ratio de captura, experiencia base, curva, lista aleatoria y legendarios.
//  - content/data/names.json   (cliente): nombres en español.
//  - public/data/dex.json      (cliente, se descarga al jugar): Pokédex completa.
// Uso: npx tsx scripts/data/build_dex.ts
import { Dex } from '@pkmn/sim';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const species = JSON.parse(readFileSync('content/data/species.json', 'utf8')) as Record<string, {
  id: string; name: string; capture: number; baseExp: number; growth: number; genderRate: number;
  legendary: boolean; mythical: boolean; evolvesFrom: number | null; chain: number; flavor: string;
}>;
const names = JSON.parse(readFileSync('content/data/names-es.json', 'utf8')) as Record<string, Record<string, string>>;
const moveDesc = JSON.parse(readFileSync('content/data/move-desc-es.json', 'utf8')) as Record<string, string>;
const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Líneas que nunca salen en los encuentros aleatorios: pseudolegendarios y ultraentes (con sus preevoluciones).
const PSEUDO = ['dratini', 'larvitar', 'bagon', 'beldum', 'gible', 'deino', 'goomy', 'jangmoo', 'dreepy', 'frigibax'];
const ULTRA = ['nihilego', 'buzzwole', 'pheromosa', 'xurkitree', 'celesteela', 'kartana', 'guzzlord', 'poipole', 'naganadel', 'stakataka', 'blacephalon'];

const rules: Record<string, [number, number, number, number, number]> = {}; // id -> [num, captura, expBase, curva, ratioGénero]
const dex: Record<string, unknown> = {};
const speciesNames: Record<string, string> = {};
const banChains = new Set<number>();
for (const s of Object.values(species)) {
  if (s.legendary || s.mythical) banChains.add(s.chain);
  const id = toId(s.id);
  if (PSEUDO.includes(id) || ULTRA.includes(id)) banChains.add(s.chain);
}
const pool: string[] = [];
/** Legendarios y singulares: no salen en estado salvaje ni se consiguen con Don Prodigio. */
const legendary: string[] = [];

for (const [numStr, s] of Object.entries(species)) {
  const num = Number(numStr);
  const sp = Dex.species.get(s.id);
  if (!sp.exists || sp.num !== num) { console.warn('sin especie en el motor:', s.id); continue; }
  const id = sp.id;
  speciesNames[id] = s.name;
  rules[id] = [num, s.capture, s.baseExp, s.growth, s.genderRate];
  if (!s.evolvesFrom && !banChains.has(s.chain)) pool.push(id);
  if (s.legendary || s.mythical) legendary.push(id);

  // Movimientos por nivel: se toma la generación más reciente que tenga ese movimiento por nivel.
  const ls = Dex.data.Learnsets[id]?.learnset ?? (sp.changesFrom ? Dex.data.Learnsets[toId(sp.changesFrom)]?.learnset : undefined) ?? {};
  const level: [number, string][] = [];
  const tm: string[] = [];
  for (const [move, how] of Object.entries(ls)) {
    let best = -1, lvl = 0;
    for (const h of how) {
      const m = h.match(/^(\d)L(\d+)$/);
      if (m && Number(m[1]) > best) { best = Number(m[1]); lvl = Number(m[2]); }
    }
    if (best >= 0) level.push([lvl, move]);
    else if (how.some((h) => /^\dM/.test(h))) tm.push(move);
  }
  level.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  const evos = sp.evos.map((e) => {
    const ev = Dex.species.get(e);
    return { id: ev.id, type: ev.evoType ?? 'level', level: ev.evoLevel ?? null, item: ev.evoItem ? toId(ev.evoItem) : null, cond: ev.evoCondition ?? null };
  }).filter((e) => rules[e.id] !== undefined || Dex.species.get(e.id).num <= 1025);
  dex[id] = {
    num, name: s.name, types: sp.types, stats: sp.baseStats, abilities: Object.values(sp.abilities).map(toId),
    prevo: sp.prevo ? toId(sp.prevo) : null, evos, level, tm, flavor: s.flavor, capture: s.capture,
    height: sp.heightm, weight: sp.weightkg,
  };
}

const moves: Record<string, unknown> = {};
for (const m of Dex.moves.all()) {
  if (m.isNonstandard && m.isNonstandard !== 'Past') continue;
  moves[m.id] = { name: names.moves[m.id] ?? m.name, type: m.type, cat: m.category, power: m.basePower, acc: m.accuracy === true ? 0 : m.accuracy, pp: m.pp, target: m.target, desc: moveDesc[m.id] ?? m.shortDesc };
}

mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/dex.json', JSON.stringify({ species: dex, moves }));
writeFileSync('content/data/rules.json', JSON.stringify({ species: rules, randomPool: pool, legendary }));
writeFileSync('content/data/names.json', JSON.stringify({
  species: speciesNames, moves: names.moves, abilities: names.abilities, items: names.items, natures: names.natures, types: names.types,
}));
console.log(`especies ${Object.keys(dex).length}, movimientos ${Object.keys(moves).length}, aleatorias ${pool.length}`);
