// Valida /content antes de publicar: ids que existen en el simulador, mapas bien formados, etc.
// Lo ejecuta GitHub Actions en cada cambio. Uso: npm run validate
import { existsSync } from 'node:fs';
import { Dex } from '@pkmn/sim';
import {
  DIRS, ENCOUNTERS, GAME, ITEMS, MAPS, NAMES, OBJECT_SPRITES, PROGRESSION, REGION, SHOPS, STARTERS, STARTING_BAG, ES, canEnter, canReach, condOk, isSolid,
  ICE, forcedStep, medalFlag, switchOf, tileAt, warpAt, type Flags, type MapData, type MapEvent,
} from '../src/shared/content';
import type { Dir } from '../src/shared/protocol';
import { simulateStory } from '../src/shared/progress';

// Todas las marcas que aparecen en alguna condición (y las 14 medallas): el final de la partida.
const ALL: Flags = {};
for (let i = 1; i <= 14; i++) ALL[medalFlag(i)] = true;
const list = (v?: string | string[]) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
for (const m of Object.values(MAPS)) for (const e of m.events ?? []) { list(e.if?.flag).forEach((f) => { ALL[f] = true; }); list(e.if?.not).forEach((f) => { ALL[f] = true; }); if (e.sets) ALL[e.sets] = true; }
/** Marcas con las que este evento existe (para comprobar que se puede hablar con él). */
const flagsFor = (e: MapEvent): Flags => {
  const f = { ...ALL };
  list(e.if?.not).forEach((k) => { delete f[k]; });
  return f;
};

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
  if (map.interior ? map.encounters !== '' : !ENCOUNTERS[map.encounters]) err(`${map.id}: la tabla de encuentros "${map.encounters}" no existe`);
  if (map.image && !existsSync(`public/assets/bw/${map.image}.png`)) err(`${map.id}: falta la imagen public/assets/bw/${map.image}.png`);
  for (const o of map.objects ?? []) {
    const def = OBJECT_SPRITES[o.sprite];
    if (!def) { err(`${map.id}: el objeto "${o.sprite}" no existe`); continue; }
    // Lo que se ve tiene que ser sólido (o una puerta): si no, se podría caminar por encima de la casa.
    // Las dos filas de arriba son tejado: por ahí se pasa por detrás (el tejado tapa al personaje).
    // En los adornos solo las filas de su base (una farola, un faro: se pasa por detrás de la parte alta).
    for (let y = o.y + (def.base ? def.h - def.base : 2); y < o.y + def.h; y++) for (let x = o.x; x < o.x + def.w; x++) {
      const ch = map.rows[y]?.[x];
      // Las rocas del mar van sobre el arrecife (agua que no se puede cruzar).
      const under = o.sprite.startsWith('deco-searock') ? ['reef'] : ['house', 'door'];
      if (ch === undefined || !under.includes(map.legend[ch])) err(`${map.id}: ${o.sprite} en (${o.x},${o.y}) tapa la casilla (${x},${y}), que no es casa ni puerta`);
    }
  }
  // En las rutas del mar se aparece nadando (agua), y a los pasos de agua a agua se llega nadando.
  const swim = (m: MapData, x: number, y: number) => tileAt(m, x, y) === 'water' && m.encounterTile === 'water';
  map.spawn.forEach((s, i) => { if (isSolid(map, s.x, s.y) && !swim(map, s.x, s.y)) err(`${map.id}: el punto de inicio ${i} está sobre una casilla sólida`); });
  if (map.area && !MAPS[map.area]) err(`${map.id}: el área "${map.area}" no existe`);
  for (const w of map.warps ?? []) {
    const to = MAPS[w.to];
    if (!to) { err(`${map.id}: el paso a "${w.to}" lleva a un mapa que no existe`); continue; }
    if (isSolid(to, w.tx, w.ty) && !(tileAt(to, w.tx, w.ty) === 'water' && tileAt(map, w.x, w.y) === 'water')) err(`${map.id}: el paso a ${w.to} llega a una casilla sólida (${w.tx},${w.ty})`);
    if (warpAt(to, w.tx, w.ty) && !(w.to === map.id && tileAt(to, w.tx, w.ty) === 'pad')) err(`${map.id}: el paso a ${w.to} llega encima de otro paso (${w.tx},${w.ty})`);
    if (!(to.warps ?? []).some((b) => b.to === map.id)) err(`${map.id}: ${w.to} no tiene un paso de vuelta`);
  }
  // Se puede ir del punto de inicio a todos los pasos y eventos, y volver siempre (los saltos son de un solo sentido).
  // Se recorre como el servidor: el hielo y las flechas empujan, los interruptores cambian puertas y las
  // baldosas del mismo mapa teletransportan (al llegar por una no se vuelve a usar sin moverse).
  if (!map.image) {
    const W = map.rows[0].length, Hh = map.rows.length;
    const steps = (x: number, y: number) => Object.values(DIRS).map(([dx, dy]) => [x + dx, y + dy] as const).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < W && ny < Hh);
    const base: Flags = { ...ALL };
    const flagsOf = (ov: string) => { const f = { ...base }; for (const k of ov ? ov.split(',') : []) f[k] = !f[k]; return f; };
    const states = new Map<string, { x: number; y: number; dir: Dir; ov: string; warped: boolean; next: string[]; exit: boolean }>();
    const keyOf = (x: number, y: number, dir: Dir, ov: string, warped: boolean) => `${x},${y}|${tileAt(map, x, y) === ICE ? dir : ''}|${ov}|${warped ? 'w' : ''}`;
    const q: string[] = [];
    const add = (x: number, y: number, dir: Dir, ov: string, warped = false): string => {
      const sw = switchOf(tileAt(map, x, y));
      if (sw) {
        const set = new Set(ov ? ov.split(',') : []);
        const on = !!base[sw.flag] !== set.has(sw.flag);
        if (sw.toggle || !on) { if (set.has(sw.flag)) set.delete(sw.flag); else set.add(sw.flag); }
        ov = [...set].sort().join(',');
      }
      const k = keyOf(x, y, dir, ov, warped);
      if (!states.has(k)) { states.set(k, { x, y, dir, ov, warped, next: [], exit: false }); q.push(k); }
      return k;
    };
    const s0 = map.spawn[0];
    add(s0.x, s0.y, 'down', '', true);
    for (let qi = 0; qi < q.length; qi++) {
      const st = states.get(q[qi])!;
      const { x, y, dir, ov, warped } = st;
      const f = flagsOf(ov);
      const w = warpAt(map, x, y);
      if (w && !warped) {
        if (w.to !== map.id) { st.exit = true; continue; }
        st.next.push(add(w.tx, w.ty, dir, ov, true)); continue;
      }
      const forced = forcedStep(map, x, y, dir, f);
      if (forced) { const [dx, dy] = DIRS[forced]; st.next.push(add(x + dx, y + dy, forced, ov)); continue; }
      for (const [d, [dx, dy]] of Object.entries(DIRS) as [Dir, [number, number]][]) {
        if (canEnter(map, x, y, x + dx, y + dy, f)) st.next.push(add(x + dx, y + dy, d, ov));
      }
    }
    // Volver: al inicio o a cualquier salida a otro mapa.
    const prev = new Map<string, string[]>();
    for (const [k, st] of states) for (const n of st.next) { if (!prev.has(n)) prev.set(n, []); prev.get(n)!.push(k); }
    const back = new Set<string>();
    const bq: string[] = [];
    for (const [k, st] of states) if (st.exit || (st.x === s0.x && st.y === s0.y)) { back.add(k); bq.push(k); }
    for (let qi = 0; qi < bq.length; qi++) for (const p of prev.get(bq[qi]) ?? []) if (!back.has(p)) { back.add(p); bq.push(p); }
    const there = new Set([...states.values()].map((st) => `${st.x},${st.y}`));
    for (const [k, st] of states) if (!back.has(k)) { err(`${map.id}: desde (${st.x},${st.y}) no se puede volver al inicio (¿un salto sin salida?)`); break; }
    // (los agujeros son trampas: no hace falta poder caer en todos)
    for (const w of map.warps ?? []) if (!there.has(`${w.x},${w.y}`) && tileAt(map, w.x, w.y) !== 'pit') err(`${map.id}: no se puede llegar al paso (${w.x},${w.y})`);
    for (const e of map.events ?? []) {
      if (!condOk(e.if, flagsFor(e))) continue;
      const near = steps(e.x, e.y).some(([x, y]) => there.has(`${x},${y}`));
      if (!near && !(e.type === 'trainer' && e.sight > 0)) err(`${map.id} (${e.x},${e.y}): no se puede llegar hasta este evento`);
    }
  }
  const seen = new Set<string>();
  for (const e of map.events ?? []) {
    const at = `${map.id} (${e.x},${e.y})`;
    // Varios eventos en la misma casilla solo si tienen condiciones (la historia decide cuál está).
    if (seen.has(`${e.x},${e.y}`) && !e.if) err(`${at}: dos eventos en la misma casilla`);
    if (!e.if) seen.add(`${e.x},${e.y}`);
    if ((e.type === 'item' || e.type === 'gift') && !ITEMS[e.item]) err(`${at}: el objeto "${e.item}" no existe en content/items.json`);
    if ('sprite' in e && e.sprite && !existsSync(`public/assets/bw/${e.sprite}.png`)) err(`${at}: falta el sprite public/assets/bw/${e.sprite}.png`);
    if (e.type === 'trainer') {
      if (!e.team.length) err(`${at}: el entrenador no tiene Pokémon`);
      e.team.forEach((m, i) => { checkMon(`${at} Pokémon ${i}`, m.species, m.moves); if (m.level < 1 || m.level > 100) err(`${at}: nivel no válido`); });
    }
    // Se tiene que poder hablar con cada persona o cosa desde alguna casilla libre (de frente o por encima de un mostrador).
    const fl = flagsFor(e);
    const reachable = (['up', 'down', 'left', 'right'] as const).some((d) => {
      const [dx, dy] = DIRS[d];
      for (let i = 1; i <= 3; i++) {
        const x = e.x - dx * i, y = e.y - dy * i;
        if (!isSolid(map, x, y, fl) && !map.events?.some((o) => o !== e && o.x === x && o.y === y && o.type !== 'item' && condOk(o.if, fl))) return canReach(map, x, y, e.x, e.y, fl, 0); // (los que pasean, en su sitio de partida)
        if (tileAt(map, x, y) !== 'counter') return false;
      }
      return false;
    });
    if (!reachable && e.type !== 'trainer') err(`${at}: no se puede llegar a hablar con este evento`);
    if (e.type === 'item' && isSolid(map, e.x, e.y)) err(`${at}: el objeto está sobre una casilla sólida`);
  }
}
for (const [id, def] of Object.entries(ITEMS)) {
  if (def.kind === 'tm') {
    if (!def.move || !Dex.moves.get(def.move).exists) err(`items.json: la MT "${id}" enseña un movimiento que no existe`);
    else if (!NAMES.moves[def.move]) err(`items.json: falta el nombre en español de "${def.move}"`);
    continue;
  }
  if (def.kind === 'quest') {
    // Objetos de misión: con nombre y descripción propios; no se venden.
    if (!def.name || !def.desc) err(`items.json: al objeto de misión "${id}" le falta el nombre o la descripción`);
    if (def.price !== 0 || def.pocket !== 'key') err(`items.json: el objeto de misión "${id}" va en Objetos clave y no se vende (precio 0)`);
    continue;
  }
  if (!NAMES.items[id]) err(`items.json: falta el nombre en español de "${id}"`);
  if (def.kind === 'evolution' && id !== 'linkingcord' && !Dex.items.get(id).exists) err(`items.json: "${id}" no existe en el motor`);
}
for (const id of Object.keys(STARTING_BAG)) if (!ITEMS[id]) err(`items.json: "${id}" (Mochila inicial) no existe`);
// Misiones: ids únicos; lo que piden, dan y regalan existe; cada paso es de una misión que existe; cada objeto de
// misión sale en alguna; los objetos del suelo que solo se ven con una misión empezada son de una misión que existe.
{
  type Q = { id: string; want: { item?: string; species?: string[]; type?: string }; reward: { item?: string; species?: string }; give?: { item: string } };
  const quests = new Map<string, string>();
  const used = new Set<string>();
  const evs = Object.values(MAPS).flatMap((m) => (m.events ?? []).map((e) => ({ m, e: e as unknown as Record<string, unknown> & { type: string; x: number; y: number } })));
  const item = (at: string, it: string | undefined) => { if (!it) return; used.add(it); if (!ITEMS[it]) err(`${at}: el objeto "${it}" no existe`); };
  for (const { m, e } of evs) {
    const at = `${m.id} (${e.x},${e.y})`;
    if (e.type === 'quest') {
      const q = e as unknown as Q;
      if (quests.has(q.id)) err(`${at}: la misión ${q.id} ya está en ${quests.get(q.id)}`);
      quests.set(q.id, m.id);
      item(at, q.want.item); item(at, q.reward.item); item(at, q.give?.item);
      for (const sp of [...(q.want.species ?? []), ...(q.reward.species ? [q.reward.species] : [])]) if (!Dex.species.get(sp).exists) err(`${at}: la especie "${sp}" no existe`);
      if (q.want.type && !Dex.types.get(q.want.type).exists) err(`${at}: el tipo "${q.want.type}" no existe`);
      for (const k of ['title', 'text', 'hint', 'done', 'after']) if (!e[k]) err(`${at}: a la misión ${q.id} le falta "${k}"`);
    }
    if (e.type === 'questStep') { item(at, (e.take as { item?: string } | undefined)?.item); item(at, (e.give as { item?: string } | undefined)?.item); }
    if (e.type === 'berry' && ITEMS[e.berry as string]?.pocket !== 'berries') err(`${at}: el árbol da "${e.berry}", que no es una baya`);
  }
  for (const { m, e } of evs) {
    const at = `${m.id} (${e.x},${e.y})`;
    if (e.type === 'questStep' && !quests.has(e.quest as string)) err(`${at}: el paso es de la misión ${e.quest}, que no existe`);
    const need = ([] as string[]).concat((e.if as { flag?: string | string[] } | undefined)?.flag ?? []).find((f) => f.endsWith('.start'));
    if (need && need.startsWith('quest.') && !quests.has(need.slice(0, -6))) err(`${at}: depende de la misión ${need.slice(0, -6)}, que no existe`);
    if (e.type === 'item') used.add(e.item as string);
  }
  for (const [id, def] of Object.entries(ITEMS)) if (def.kind === 'quest' && !used.has(id)) err(`items.json: el objeto de misión "${id}" no sale en ninguna misión`);
}
// Tiendas: cada objeto existe, se puede pagar y no se repite; las medallas de cada tanda van subiendo.
const shopsOnMaps = new Set(Object.values(MAPS).flatMap((m) => (m.events ?? []).filter((e) => e.type === 'shop').map((e) => (e as { shop?: string }).shop ?? 'centro')));
for (const [shop, def] of Object.entries(SHOPS)) {
  const seen = new Set<string>();
  def.tiers.forEach(([medal, list], i) => {
    if (i > 0 && medal <= def.tiers[i - 1][0]) err(`items.json: la tienda "${shop}" tiene las tandas desordenadas`);
    for (const id of list) {
      if (!ITEMS[id]) err(`items.json: la tienda "${shop}" vende "${id}", que no existe`);
      else if (!(ITEMS[id].price > 0)) err(`items.json: la tienda "${shop}" vende "${id}" sin precio`);
      if (seen.has(id)) err(`items.json: la tienda "${shop}" vende "${id}" dos veces`);
      seen.add(id);
    }
  });
  if (!shopsOnMaps.has(shop)) err(`items.json: la tienda "${shop}" no está en ningún mapa`);
}
for (const m of Object.values(MAPS)) for (const e of m.events ?? []) {
  if (e.type === 'shop' && !SHOPS[(e as { shop?: string }).shop ?? 'centro']) err(`${m.id}: la tienda "${(e as { shop?: string }).shop}" no existe`);
}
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

// Mapa de la región: cada lugar existe.
for (const n of REGION.nodes) if (!MAPS[n.map]) err(`region.json: el lugar "${n.name}" apunta a ${n.map}, que no existe`);
for (const [id, def] of Object.entries(ITEMS)) if (def.kind === 'tm' && Object.values(ITEMS).filter((d) => d.kind === 'tm' && d.num === def.num).length > 1) err(`items.json: número de MT repetido (${id})`);

// La historia se puede terminar: desde el principio, con lo que se va consiguiendo, se llega a todo.
const sim = simulateStory();
for (const e of sim.errors) err(`historia: ${e}`);

if (errors.length) {
  console.error(`✗ ${errors.length} error(es) en el contenido:\n` + errors.map((e) => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log(`✓ Contenido válido (versión ${GAME.contentVersion}): ${Object.keys(MAPS).length} mapa(s), ${Object.keys(ENCOUNTERS).length} tabla(s) de encuentros.`);
console.log(`✓ Historia completa: ${sim.order.length} pasos, de ${sim.order[0]} a ${sim.order[sim.order.length - 1]}.`);
