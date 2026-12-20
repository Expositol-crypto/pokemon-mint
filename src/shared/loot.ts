// Objetos del suelo al azar: cada partida nueva tiene su semilla (`lootSeed`) y con ella cada Poké Ball del suelo
// (también las escondidas) lleva algo distinto, del mismo nivel que lo que había. Las MT doradas se barajan entre
// rutas de nivel parecido: en cada partida siguen estando todas, una vez cada una, pero en otros sitios.
// El cliente y el servidor usan las mismas funciones: lo que se ve en el suelo es lo que se coge.
// Las partidas creadas antes (guardado anterior a la versión 9) no tienen semilla y conservan los objetos de siempre.
import { ENCOUNTERS, ITEMS, MAPS, type MapEvent } from './content';

type ItemEvent = Extract<MapEvent, { type: 'item' }>;

/**
 * Lo que puede salir en una Poké Ball del suelo, por nivel (de principio a final del juego). Un objeto que estaba en
 * el suelo se cambia por otro de su mismo nivel (a veces, del siguiente). Lo que no está aquí no cambia nunca:
 * objetos de misión, MT (se barajan aparte), Caramelo Raro...
 */
export const LOOT_TIERS: string[][] = [
  ['potion', 'antidote', 'paralyzeheal', 'awakening', 'burnheal', 'iceheal', 'repel', 'pokeball', 'healball', 'freshwater', 'sodapop',
    'tinymushroom', 'pearl', 'escaperope'],
  ['superpotion', 'fullheal', 'superrepel', 'greatball', 'netball', 'nestball', 'premierball', 'lemonade', 'moomoomilk', 'energypowder',
    'healpowder', 'ether', 'stardust', 'xattack', 'xdefense', 'xspeed'],
  ['hyperpotion', 'revive', 'energyroot', 'revivalherb', 'maxrepel', 'ultraball', 'quickball', 'duskball', 'timerball', 'repeatball',
    'fastball', 'levelball', 'firestone', 'waterstone', 'thunderstone', 'leafstone', 'moonstone', 'bigmushroom', 'bigpearl', 'maxether',
    'xspatk', 'xspdef', 'direhit', 'guardspec'],
  ['maxpotion', 'maxrevive', 'elixir', 'sunstone', 'shinystone', 'duskstone', 'dawnstone', 'icestone', 'starpiece', 'nugget', 'rarebone',
    'hpup', 'protein', 'iron', 'calcium', 'zinc', 'carbos', 'heavyball', 'loveball', 'moonball', 'linkingcord', 'kingsrock', 'metalcoat',
    'charcoal', 'mysticwater', 'miracleseed', 'magnet', 'quickclaw', 'scopelens', 'adamantmint', 'modestmint', 'jollymint', 'timidmint'],
  ['fullrestore', 'maxelixir', 'bignugget', 'cometshard', 'pearlstring', 'balmmushroom', 'bottlecap', 'leftovers', 'lifeorb', 'expertbelt',
    'focussash', 'choiceband', 'choicespecs', 'choicescarf', 'assaultvest', 'eviolite', 'luckyegg', 'amuletcoin'],
];
const TIER_OF = new Map(LOOT_TIERS.flatMap((t, i) => t.map((id) => [id, i] as const)));
/** Probabilidad de que salga algo del nivel siguiente (una alegría de vez en cuando). */
const BETTER = 0.15;
/** Las MT se barajan en grupos de este tamaño, de rutas de nivel parecido. */
const TM_WINDOW = 5;

/** Número pseudoaleatorio entre 0 y 1, siempre el mismo para la misma semilla y el mismo texto. */
function rand(seed: number, key: string): () => number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 0x5bd1e995) >>> 0;
    h ^= h >>> 13;
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isBall = (id: string) => ITEMS[id]?.kind === 'ball';
const isTm = (id: string) => ITEMS[id]?.kind === 'tm';

/**
 * Las MT del suelo, de la ruta más fácil a la más difícil. Se calcula la primera vez que hace falta (no al arrancar:
 * el Worker tiene un tiempo de arranque muy corto y ya carga todos los mapas).
 */
let groundTms: ItemEvent[] | null = null;
const GROUND_TMS = (): ItemEvent[] => (groundTms ??= (() => {
  const level = (mapId: string) => ENCOUNTERS[MAPS[mapId]?.encounters]?.levels[1] ?? 0;
  const out: { e: ItemEvent; lvl: number; map: string }[] = [];
  for (const m of Object.values(MAPS)) {
    for (const e of m.events ?? []) if (e.type === 'item' && isTm(e.item)) out.push({ e, lvl: level(m.id), map: m.id });
  }
  out.sort((a, b) => a.lvl - b.lvl || a.map.localeCompare(b.map) || a.e.id.localeCompare(b.e.id));
  return out.map((x) => x.e);
})());

const tmCache = new Map<number, Map<string, string>>();
/** Qué MT hay en cada Ball dorada con esta semilla (barajadas dentro de cada grupo de rutas parecidas). */
function tmsFor(seed: number): Map<string, string> {
  let got = tmCache.get(seed);
  if (got) return got;
  got = new Map();
  const all = GROUND_TMS();
  const n = all.length;
  for (let start = 0; start < n; start += TM_WINDOW) {
    // El último grupo, si quedara muy corto, se junta con el anterior.
    const end = n - (start + TM_WINDOW) < 2 ? n : start + TM_WINDOW;
    const group = all.slice(start, end);
    const tms = group.map((e) => e.item);
    const r = rand(seed, `tm:${start}`);
    for (let i = tms.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [tms[i], tms[j]] = [tms[j], tms[i]];
    }
    group.forEach((e, i) => got!.set(e.id, tms[i]));
    if (end === n) break;
  }
  if (tmCache.size > 8) tmCache.clear();
  tmCache.set(seed, got);
  return got;
}

/**
 * Lo que hay de verdad en una Poké Ball del suelo en esta partida. Sin semilla (partidas antiguas), lo de siempre.
 * Si sale una Poké Ball, vienen 2 o 3 como siempre; si una Ball se cambia por otra cosa, viene 1.
 */
export function lootOf(e: { id: string; item: string; qty: number }, seed: number | null | undefined): { item: string; qty: number } {
  if (seed == null) return { item: e.item, qty: e.qty };
  if (isTm(e.item)) return { item: tmsFor(seed).get(e.id) ?? e.item, qty: e.qty };
  const tier = TIER_OF.get(e.item);
  if (tier === undefined) return { item: e.item, qty: e.qty };
  const r = rand(seed, e.id);
  const t = Math.min(LOOT_TIERS.length - 1, tier + (r() < BETTER ? 1 : 0));
  const pool = LOOT_TIERS[t];
  const item = pool[Math.floor(r() * pool.length)];
  const qty = isBall(item) ? (isBall(e.item) ? Math.max(2, e.qty) : 2 + Math.floor(r() * 2)) : isBall(e.item) ? 1 : e.qty;
  return { item, qty };
}

/** Semilla para una partida nueva. */
export const newLootSeed = () => Math.floor(Math.random() * 2 ** 31);
