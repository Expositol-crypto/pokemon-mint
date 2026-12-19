// Garantía de que las actualizaciones nunca pierden partidas:
// - cada versión antigua del guardado tiene una migración hasta la actual;
// - hay una partida de ejemplo de cada versión en test/fixtures/saves y todas se cargan;
// - si subes saveVersion sin añadir migración y partida de ejemplo, la CI falla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CURRENT_SAVE_VERSION, MIGRATIONS, adoptRedesignedRoutes, convertLegacyRoom, migrate } from '../src/server/save';
import { publicId } from '../src/server/identity';
import { MAPS, STARTERS } from '../src/shared/content';

const dir = join(import.meta.dirname, 'fixtures', 'saves');
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ f, data: JSON.parse(readFileSync(join(dir, f), 'utf8')) }));

test('hay migración para cada versión anterior', () => {
  for (let v = 1; v < CURRENT_SAVE_VERSION; v++) assert.ok(MIGRATIONS[v], `Falta la migración v${v} -> v${v + 1}`);
});

test('hay una partida de ejemplo de la versión actual', () => {
  assert.ok(fixtures.some((x) => x.data.saveVersion === CURRENT_SAVE_VERSION),
    `Añade test/fixtures/saves/v${CURRENT_SAVE_VERSION}-*.json con una partida de la versión actual`);
});

for (const { f, data } of fixtures) {
  test(`la partida de ejemplo ${f} se carga en la versión actual`, () => {
    const s = migrate(structuredClone(data));
    assert.equal(s.saveVersion, CURRENT_SAVE_VERSION);
    assert.ok(Array.isArray(s.members) && s.members.length >= 1);
    assert.ok(typeof s.savedAt === 'number');
    for (const p of s.players) {
      assert.ok(MAPS[p.map], `${f}: el mapa ${p.map} ya no existe (los ids nunca se borran)`);
      assert.ok(STARTERS.starters.some((x) => x.id === p.starter), `${f}: el inicial ${p.starter} ya no existe`);
    }
  });
}

test('una partida cooperativa v1 pasa a la partida de la pareja conservando posiciones y nombres', async () => {
  const raw = fixtures.find((x) => x.f === 'v1-coop.json')!.data;
  const s = (await convertLegacyRoom(structuredClone(raw), publicId))!;
  assert.equal(s.mode, 'coop');
  assert.deepEqual(s.players.map((p) => [p.name, p.x, p.y]), [['Juan', 20, 3], ['Amigo', 20, 3]]);
  assert.deepEqual(s.members, [await publicId(raw.players[0].id), await publicId(raw.players[1].id)]);
  assert.ok(!JSON.stringify(s).includes(raw.players[0].id), 'la clave secreta no debe quedar en la partida');
});

test('una partida v1 en solitario se conserva', async () => {
  const raw = fixtures.find((x) => x.f === 'v1-solo.json')!.data;
  const s = (await convertLegacyRoom(structuredClone(raw), publicId))!;
  assert.equal(s.mode, 'solo');
  assert.equal(s.players[0].x, 5);
  assert.equal(s.players[0].starter, 'starter.agua');
});

test('un cooperativo v1 al que nunca entró el compañero se conserva como partida en solitario', async () => {
  const raw = structuredClone(fixtures.find((x) => x.f === 'v1-coop.json')!.data);
  raw.players = raw.players.slice(0, 1);
  const s = (await convertLegacyRoom(raw, publicId))!;
  assert.equal(s.mode, 'solo');
  assert.equal(s.members.length, 1);
});

test('al pasar a la v4 cada jugador conserva su inicial (y en solitario, su compañero) y recibe Mochila', () => {
  const coop = migrate(structuredClone(fixtures.find((x) => x.f === 'v3-coop.json')!.data));
  assert.deepEqual(coop.players.map((p) => p.team.map((m) => m.species)), [['snivy'], ['tepig']]);
  for (const p of coop.players) {
    assert.equal(p.team[0].level, STARTERS.level);
    assert.ok((p.bag.pokeball ?? 0) > 0);
    assert.ok(p.money > 0);
    assert.ok(p.vial > 0);
  }
  assert.equal(coop.medals, 0);
  assert.equal(coop.settings.nuzlocke, false);
  const solo = migrate(structuredClone(fixtures.find((x) => x.f === 'v1-solo.json')!.data));
  assert.deepEqual(solo.players[0].team.map((m) => m.species), ['oshawott', STARTERS.soloPartner.species]);
});

test('rutas rediseñadas: quien ya cruzó una ruta no tiene que volver a pelear con sus entrenadores nuevos', () => {
  const v6 = fixtures.find((x) => x.data.saveVersion === CURRENT_SAVE_VERSION)!.data;
  const routeTrainers = (slug: string) => (MAPS[`map.${slug}`].events ?? [])
    .filter((e) => e.type === 'trainer').map((e) => (e as { id: string }).id).filter((id) => id.startsWith(`trainer.${slug}.`));
  const s = migrate(structuredClone(v6));
  // Venció a un entrenador de la Ruta 4 de antes (ese id ya no existe) y a uno de la Ruta 6 que sigue igual.
  s.flags = { ...s.flags, 'trainer.ruta-4.o1': true, [routeTrainers('ruta-6')[0]]: true };
  adoptRedesignedRoutes(s);
  for (const id of routeTrainers('ruta-4')) assert.equal(s.flags[id], true, `${id} cuenta como vencido`);
  assert.equal(routeTrainers('ruta-6').filter((id) => s.flags[id]).length, 1, 'la Ruta 6 no cambia');
  assert.equal(routeTrainers('ruta-5').filter((id) => s.flags[id]).length, 0, 'una ruta que no ha pisado sigue igual');
  const again = structuredClone(s.flags);
  adoptRedesignedRoutes(s);
  assert.deepEqual(s.flags, again, 'aplicarlo otra vez no cambia nada');
});

test('gimnasios rediseñados: si ya venció al líder, el gimnasio queda superado (entrenadores y barreras)', () => {
  const v6 = fixtures.find((x) => x.data.saveVersion === CURRENT_SAVE_VERSION)!.data;
  const s = migrate(structuredClone(v6));
  const gymTrainers = (slug: string) => (MAPS[`map.gimnasio-${slug}`].events ?? []).filter((e) => e.type === 'trainer').map((e) => (e as { id: string }).id);
  // Ganó el gimnasio de Pueblo Brillo con el diseño de antes (solo había dos entrenadores) y está a medias en el de Torneo.
  s.flags = { ...s.flags, 'trainer.gym2.lider': true, 'trainer.gym2.a': true, 'trainer.gym9.a': true };
  adoptRedesignedRoutes(s);
  for (const id of gymTrainers('pueblo-brillo')) assert.equal(s.flags[id], true, `${id} cuenta como vencido`);
  assert.equal(s.flags['gym2.flor1'], true, 'las barreras de flores quedan abiertas');
  assert.equal(s.flags['gym2.flor2'], true);
  assert.equal(gymTrainers('ciudad-torneo').filter((id) => s.flags[id]).length, 1, 'un gimnasio sin ganar no cambia');
  assert.ok(!s.flags['gym9.ronda2']);
  const again = structuredClone(s.flags);
  adoptRedesignedRoutes(s);
  assert.deepEqual(s.flags, again, 'aplicarlo otra vez no cambia nada');
});

test('ciudades que crecen por el oeste (v7): quien guardó dentro aparece en el mismo sitio de su ciudad', async () => {
  const { GREW_WEST_V10 } = await import('../src/server/save');
  const { ENSANCHES } = await import('../scripts/world/ensanches');
  // La tabla de la migración coincide con lo que crece cada ciudad en el generador.
  const west = Object.fromEntries(Object.entries(ENSANCHES).flatMap(([slug, ds]) => {
    const w = ds.filter((d) => d.cfg.side === 'W').reduce((a, d) => a + d.cfg.width, 0);
    return w ? [[`map.${slug}`, w]] : [];
  }));
  assert.deepEqual(GREW_WEST_V10, west);
  const v6 = structuredClone(fixtures.find((x) => x.f === 'v6-coop.json')!.data);
  v6.players[0] = { ...v6.players[0], map: 'map.ciudad-folio', x: 10, y: 20, lastHeal: { map: 'map.ciudad-folio', x: 7, y: 9 } };
  const s = migrate(v6);
  assert.deepEqual([s.players[0].x, s.players[0].y, s.players[0].lastHeal.x], [10 + west['map.ciudad-folio'], 20, 7 + west['map.ciudad-folio']]);
  assert.equal(s.players[1].x, v6.players[1].x, 'quien está en otro mapa no se mueve');
});

test('rutas rehechas (v8): quien guardó en una ruta vuelve a su entrada, y si ya pasó por ella no tiene que repetir combates', async () => {
  const { REDONE_V11 } = await import('../src/server/save');
  // Son justo las rutas que salen del generador (todas menos la Ruta 1, que es a mano, y las del mar).
  const gen = Object.keys(MAPS).filter((id) => /^map\.(ruta-\d+|cueva-relieve|calle-victoria)$/.test(id) && id !== 'map.ruta-1' && MAPS[id].encounterTile !== 'water');
  assert.deepEqual([...REDONE_V11].sort(), gen.sort());
  const v7 = structuredClone(fixtures.find((x) => x.f === 'v7-coop.json')!.data);
  v7.players[0] = { ...v7.players[0], map: 'map.ruta-3', x: 3, y: 3, lastHeal: { map: 'map.ruta-9', x: 1, y: 1 } };
  v7.flags = { ...v7.flags, 'trainer.ruta-3.paso1': true };
  const s = migrate(v7);
  assert.deepEqual([s.players[0].x, s.players[0].y], [MAPS['map.ruta-3'].spawn[0].x, MAPS['map.ruta-3'].spawn[0].y]);
  assert.deepEqual([s.players[0].lastHeal.x, s.players[0].lastHeal.y], [MAPS['map.ruta-9'].spawn[0].x, MAPS['map.ruta-9'].spawn[0].y]);
  const r3 = (MAPS['map.ruta-3'].events ?? []).filter((e) => e.type === 'trainer');
  assert.ok(r3.length > 3 && r3.every((e) => s.flags[(e as { id: string }).id]), 'los entrenadores de la Ruta 3 cuentan como vencidos');
  const r9 = (MAPS['map.ruta-9'].events ?? []).filter((e) => e.type === 'trainer');
  assert.ok(r9.every((e) => !s.flags[(e as { id: string }).id]), 'los de una ruta por la que no ha pasado, no');
  assert.equal(s.players[1].map, v7.players[1].map, 'quien está en otro sitio no se mueve');
  assert.deepEqual([s.players[1].x, s.players[1].y], [v7.players[1].x, v7.players[1].y]);
});
