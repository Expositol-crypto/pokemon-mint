// Valida /content antes de publicar: ids que existen en el simulador, mapas bien formados, etc.
// Lo ejecuta GitHub Actions en cada cambio. Uso: npm run validate
import { Dex } from '@pkmn/sim';
import { ENCOUNTERS, GAME, ITEMS, MAPS, NAMES, OBJECT_SPRITES, PROGRESSION, SHOP, STARTERS, STARTING_BAG, ES, isSolid } from '../src/shared/content';

const errors: string[] = [];
const err = (m: string) => errors.push(m);

function checkMon(where: string, species: string, moves: string[] = []) {
  const sp = Dex.species.get(species);
  if (!sp.exists) err(`${where}: la especie "${species}" no existe`);
  if (!ES.species[species]) err(`${where}: falta el nombre en español de "${species}" (content/data/names.json)`);
  if (moves.length > 4) err(`${where}: como mucho 4 movimientos`);
  for (const m of moves) {
    if (!Dex.moves.get(m).exists) err(`${where}: el movimiento "${m}" no existe`);
    if (!ES.moves[m]) err(`${where}: falta el nombre en español de "${m}"`);
  }
}

if (!MAPS[GAME.startMap]) err(`game.json: startMap "${GAME.startMap}" no existe`);
for (const map of Object.values(MAPS)) {
  const w = map.rows[0]?.length ?? 0;
  map.rows.forEach((r, y) => { if (r.length !== w) err(`${map.id}: la fila ${y} mide ${r.length} y debería medir ${w}`); });
  for (const ch of new Set(map.rows.join(''))) if (!map.legend[ch]) err(`${map.id}: el carácter "${ch}" no está en la leyenda`);
  if (!ENCOUNTERS[map.encounters]) err(`${map.id}: la tabla de encuentros "${map.encounters}" no existe`);
  for (const o of map.objects ?? []) {
    const def = OBJECT_SPRITES[o.sprite];
    if (!def) { err(`${map.id}: el objeto "${o.sprite}" no existe`); continue; }
    // Lo que se ve tiene que ser sólido (o una puerta): si no, se podría caminar por encima de la casa.
    for (let y = o.y; y < o.y + def.h; y++) for (let x = o.x; x < o.x + def.w; x++) {
      const ch = map.rows[y]?.[x];
      if (ch === undefined || !['house', 'door'].includes(map.legend[ch])) err(`${map.id}: ${o.sprite} en (${o.x},${o.y}) tapa la casilla (${x},${y}), que no es casa ni puerta`);
    }
  }
  map.spawn.forEach((s, i) => { if (isSolid(map, s.x, s.y)) err(`${map.id}: el punto de inicio ${i} está sobre una casilla sólida`); });
  for (const w of map.warps ?? []) {
    const to = MAPS[w.to];
    if (!to) { err(`${map.id}: el paso a "${w.to}" lleva a un mapa que no existe`); continue; }
    if (isSolid(to, w.tx, w.ty)) err(`${map.id}: el paso a ${w.to} llega a una casilla sólida (${w.tx},${w.ty})`);
  }
  const seen = new Set<string>();
  for (const e of map.events ?? []) {
    const at = `${map.id} (${e.x},${e.y})`;
    if (seen.has(`${e.x},${e.y}`)) err(`${at}: dos eventos en la misma casilla`);
    seen.add(`${e.x},${e.y}`);
    if (e.type === 'item' && !ITEMS[e.item]) err(`${at}: el objeto "${e.item}" no existe en content/items.json`);
    if (e.type === 'trainer') {
      if (!e.team.length) err(`${at}: el entrenador no tiene Pokémon`);
      e.team.forEach((m, i) => { checkMon(`${at} Pokémon ${i}`, m.species, m.moves); if (m.level < 1 || m.level > 100) err(`${at}: nivel no válido`); });
    }
    if ((e.type === 'heal' || e.type === 'shop' || e.type === 'pc') && map.legend[map.rows[e.y][e.x]] !== 'door') err(`${at}: ${e.type} debe estar en una puerta`);
    if (e.type !== 'heal' && e.type !== 'shop' && e.type !== 'pc' && isSolid(map, e.x, e.y)) err(`${at}: el evento está sobre una casilla sólida`);
  }
}
for (const [id, def] of Object.entries(ITEMS)) {
  if (!NAMES.items[id]) err(`items.json: falta el nombre en español de "${id}"`);
  if (def.kind === 'evolution' && id !== 'linkingcord' && !Dex.items.get(id).exists) err(`items.json: "${id}" no existe en el motor`);
}
for (const id of [...SHOP, ...Object.keys(STARTING_BAG)]) if (!ITEMS[id]) err(`items.json: "${id}" (tienda o Mochila inicial) no existe`);
if (PROGRESSION.levelCaps.some((c, i, a) => i > 0 && c < a[i - 1])) err('progression.json: los topes de nivel deben ir subiendo');
for (const t of Object.values(ENCOUNTERS)) {
  if (t.levels[0] > t.levels[1] || t.levels[0] < 1 || t.levels[1] > 100) err(`${t.id}: rango de niveles no válido`);
  t.slots.forEach((s, i) => checkMon(`${t.id} hueco ${i}`, s.species, s.moves));
}
const ids = new Set<string>();
for (const s of STARTERS.starters) {
  if (ids.has(s.id)) err(`starters: id repetido ${s.id}`);
  ids.add(s.id);
  checkMon(s.id, s.species, s.moves);
}
checkMon('soloPartner', STARTERS.soloPartner.species, STARTERS.soloPartner.moves);

if (errors.length) {
  console.error(`✗ ${errors.length} error(es) en el contenido:\n` + errors.map((e) => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log(`✓ Contenido válido (versión ${GAME.contentVersion}): ${Object.keys(MAPS).length} mapa(s), ${Object.keys(ENCOUNTERS).length} tabla(s) de encuentros.`);
