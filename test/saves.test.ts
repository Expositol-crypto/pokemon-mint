// Garantía de que las actualizaciones nunca pierden partidas:
// - cada versión antigua del guardado tiene una migración hasta la actual;
// - hay una partida de ejemplo de cada versión en test/fixtures/saves y todas se cargan;
// - si subes saveVersion sin añadir migración y partida de ejemplo, la CI falla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CURRENT_SAVE_VERSION, MIGRATIONS, convertLegacyRoom, migrate } from '../src/server/save';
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
