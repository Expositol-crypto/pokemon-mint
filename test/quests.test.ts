// Misiones secundarias, árboles de bayas, rutas del mar e Isla Comodín (versión 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomWaterPool, rollEncounter } from '../src/server/battle';
import { interact } from '../src/server/game';
import { newSave, withV4Fields } from '../src/server/save';
import { DIRS, ENCOUNTERS, ITEMS, MAPS, REGION, canEnter, condOk, medalFlag, questStart, tileAt, type MapEvent } from '../src/shared/content';
import { Dex } from '@pkmn/sim';

function solo(map = 'map.pueblo-barajas') {
  const save = newSave('solo', ['a']);
  const p = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta', x: 1, y: 1, dir: 'up', map } as any, true);
  save.players = [p];
  return { save, p };
}
const partner = (map: string, x: number, y: number) => withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x, y, dir: 'up', map } as any, false);

/** El mapa y el evento de una misión (o de un paso). */
function find(pred: (e: MapEvent) => boolean) {
  for (const m of Object.values(MAPS)) for (const e of m.events ?? []) if (pred(e)) return { map: m.id, e };
  throw new Error('no está');
}
/** Se pone al jugador debajo del evento y habla con él. */
function talk(save: ReturnType<typeof solo>['save'], p: ReturnType<typeof solo>['p'], map: string, e: MapEvent) {
  Object.assign(p, { map, x: e.x, y: e.y + 1, dir: 'up' });
  return interact(save, p, e.x, e.y)!;
}

test('misión de traer algo: se encarga, dice lo que falta, se entrega y los dos reciben la recompensa', () => {
  const { map, e } = find((x) => x.type === 'quest' && x.id === 'quest.sobre.oran');
  const { save, p } = solo(map);
  const q = partner(map, 1, 1);
  save.players.push(q);
  const start = talk(save, p, map, e);
  assert.ok(start.changed);
  assert.ok(save.flags[questStart('quest.sobre.oran')]);
  assert.ok(start.lines.some((l) => /Nueva misión/.test(l)));
  const missing = talk(save, p, map, e);
  assert.ok(missing.lines.some((l) => /Tienes 0 de 3/.test(l)), 'dice cuántas faltan');
  assert.ok(!save.flags['quest.sobre.oran']);
  p.bag.oranberry = 3;
  const done = talk(save, p, map, e);
  assert.ok(done.changed && save.flags['quest.sobre.oran']);
  assert.equal(p.bag.oranberry, 0, 'se entregan las bayas');
  assert.equal(p.bag.leftovers, 1);
  assert.equal(q.bag.leftovers, 1, 'en cooperativo la recompensa es para los dos');
  assert.ok(done.lines.some((l) => /Misión cumplida/.test(l)));
  const after = talk(save, p, map, e);
  assert.ok(!after.changed);
  assert.equal(p.bag.leftovers, 1, 'no se cobra dos veces');
});

test('misión de reparto: el paquete se recibe al empezar, se entrega en otra ciudad y se cobra al volver', () => {
  const giver = find((x) => x.type === 'quest' && x.id === 'quest.brillo.carta');
  const step = find((x) => x.type === 'questStep' && x.quest === 'quest.brillo.carta');
  const { save, p } = solo(giver.map);
  assert.notEqual(giver.map, step.map, 'el destinatario está en otra ciudad');
  // Antes de empezar, el destinatario no sabe nada.
  const before = talk(save, p, step.map, step.e);
  assert.ok(!before.changed && !save.flags['quest.brillo.carta.entregada']);
  talk(save, p, giver.map, giver.e);
  assert.equal(p.bag['carta-brillo'], 1, 'te dan la carta');
  assert.equal(ITEMS['carta-brillo'].pocket, 'key');
  const hint = talk(save, p, giver.map, giver.e);
  assert.ok(!save.flags['quest.brillo.carta'] && !hint.changed);
  const given = talk(save, p, step.map, step.e);
  assert.ok(given.changed && save.flags['quest.brillo.carta.entregada']);
  assert.equal(p.bag['carta-brillo'], 0, 'se entrega la carta');
  const money = p.money;
  talk(save, p, giver.map, giver.e);
  assert.ok(save.flags['quest.brillo.carta']);
  assert.equal(p.money, money + 1500);
  assert.equal(p.bag.quickball, 3);
});

test('misión de enseñar un Pokémon de un tipo y misión de la Pokédex', () => {
  const bug = find((x) => x.type === 'quest' && x.id === 'quest.brillo.bicho');
  const { save, p } = solo(bug.map);
  talk(save, p, bug.map, bug.e);
  const no = talk(save, p, bug.map, bug.e);
  assert.ok(no.lines.some((l) => /tipo Bicho/.test(l)));
  p.team[0].species = 'caterpie';
  talk(save, p, bug.map, bug.e);
  assert.ok(save.flags['quest.brillo.bicho']);
  const dex = find((x) => x.type === 'quest' && x.id === 'quest.folio.pokedex');
  talk(save, p, dex.map, dex.e);
  p.caught = Array.from({ length: 14 }, (_, i) => `x${i}`);
  talk(save, p, dex.map, dex.e);
  assert.ok(!save.flags['quest.folio.pokedex']);
  p.caught.push('pikachu');
  talk(save, p, dex.map, dex.e);
  assert.ok(save.flags['quest.folio.pokedex'] && p.bag.luckyegg === 1);
});

test('los objetos de misión del suelo solo se ven con la misión empezada, y hay una misión para cada uno', () => {
  type Item = Extract<MapEvent, { type: 'item' }>;
  const ground = Object.values(MAPS).flatMap((m) => (m.events ?? []).filter((e): e is Item => e.type === 'item' && e.id.startsWith('item.mision.')));
  assert.ok(ground.length >= 12);
  for (const e of ground) {
    const need = ([] as string[]).concat(e.if?.flag ?? [])[0];
    assert.ok(need?.endsWith('.start'), `${e.id} depende de una misión`);
    assert.ok(!condOk(e.if, {}), `${e.id} no se ve antes de empezar`);
    assert.ok(condOk(e.if, { [need]: true }), `${e.id} se ve con la misión empezada`);
  }
  const quests = Object.values(MAPS).flatMap((m) => (m.events ?? []).filter((e): e is Extract<MapEvent, { type: 'quest' }> => e.type === 'quest'));
  assert.ok(quests.length >= 30, `hay ${quests.length} misiones`);
  assert.equal(new Set(quests.map((q) => q.id)).size, quests.length, 'cada misión una vez');
});

test('árboles de bayas: dan bayas a los dos jugadores una vez al día', () => {
  const { map, e } = find((x) => x.type === 'berry');
  const m = MAPS[map];
  const { save, p } = solo(map);
  save.players.push(partner(map, 1, 1));
  const [dx, dy] = Object.values(DIRS).find(([ddx, ddy]) => canEnter(m, e.x + ddx, e.y + ddy, e.x + ddx, e.y + ddy, {}) && tileAt(m, e.x + ddx, e.y + ddy) !== 'water')!;
  Object.assign(p, { x: e.x + dx, y: e.y + dy });
  const berry = (e as { berry: string }).berry, qty = (e as { qty: number }).qty;
  const r1 = interact(save, p, e.x, e.y)!;
  assert.ok(r1.changed);
  assert.equal(p.bag[berry], qty);
  assert.equal(save.players[1].bag[berry], qty);
  const r2 = interact(save, p, e.x, e.y)!;
  assert.ok(!r2.changed && /Mañana/.test(r2.lines.join(' ')));
  assert.equal(p.bag[berry], qty);
});

test('rutas del mar: se entra nadando (medalla 4), salen Pokémon de agua y la Ruta 25 acaba en Lugia', () => {
  const mazo = MAPS['map.puerto-mazo'], r24 = MAPS['map.ruta-24'], r25 = MAPS['map.ruta-25'];
  assert.equal(r24.encounterTile, 'water');
  const door = mazo.warps!.find((w) => w.to === 'map.ruta-24')!;
  assert.equal(tileAt(mazo, door.x, door.y), 'water', 'la salida de Puerto Mazo hacia la Ruta 24 es por el agua');
  const [dx, dy] = DIRS.up;
  assert.ok(!canEnter(mazo, door.x + dx, door.y + dy - 1, door.x, door.y - 1, {}), 'sin la medalla de Bruno no se nada');
  assert.ok(canEnter(mazo, door.x, door.y - 2, door.x, door.y - 1, { [medalFlag(4)]: true }));
  assert.ok(r24.warps!.some((w) => w.to === 'map.isla-comodin'));
  assert.ok(MAPS['map.isla-comodin'].flyPoint && MAPS['map.isla-comodin'].healPoint, 'la isla tiene Centro y se puede volar');
  assert.ok(!r25.warps!.some((w) => w.to !== 'map.isla-comodin' && !MAPS[w.to].interior), 'la Ruta 25 no tiene salida');
  const lugia = r25.events!.find((e) => e.type === 'legend')!;
  assert.equal((lugia as { species: string }).species, 'lugia');
  assert.ok(!condOk(lugia.if, {}) && condOk(lugia.if, { [medalFlag(8)]: true }), 'Lugia aparece con 8 medallas');
  // Nadando, los Pokémon que salen son de tipo Agua.
  const pool = randomWaterPool();
  assert.ok(pool.length >= 30);
  for (let i = 0; i < 20; i++) {
    const [mon] = rollEncounter(ENCOUNTERS[r24.encounters], { count: 1, random: true, water: true });
    assert.ok(Dex.species.get(mon.species).types.includes('Water'), `${mon.species} es de agua`);
  }
  // En el mapa de la región: la isla, las dos rutas y la línea por el mar.
  for (const id of ['map.ruta-24', 'map.isla-comodin', 'map.ruta-25']) assert.ok(REGION.nodes.some((n) => n.map === id), `${id} está en el mapa`);
  assert.ok(REGION.seaLines?.length);
});
