import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alliesFor, deserialize, drainLog, rollEncounter, serialize, startBattle, submitChoice, view } from '../src/server/battle';
import { ENCOUNTERS } from '../src/shared/content';

const table = ENCOUNTERS['enc.ruta-prueba'];

test('el encuentro salvaje genera 2 Pokémon dentro del rango de nivel', () => {
  const foes = rollEncounter(table);
  assert.equal(foes.length, 2);
  for (const f of foes) assert.ok(f.level >= table.levels[0] && f.level <= table.levels[1]);
});

test('cooperativo: cada jugador controla su inicial', () => {
  const allies = alliesFor([{ id: 'a', starter: 'starter.planta' }, { id: 'b', starter: 'starter.fuego' }]);
  assert.deepEqual(allies.map((x) => [x.owner, x.species]), [['a', 'snivy'], ['b', 'tepig']]);
});

test('solitario: el jugador controla dos Pokémon', () => {
  const allies = alliesFor([{ id: 'a', starter: 'starter.agua' }]);
  assert.deepEqual(allies.map((x) => x.owner), ['a', 'a']);
});

test('un combate doble llega al final sobreviviendo a serializar en cada turno', () => {
  const allies = alliesFor([{ id: 'a', starter: 'starter.planta' }, { id: 'b', starter: 'starter.fuego' }]);
  let { battle, meta } = startBattle('t1', allies, rollEncounter(table), [1, 2, 3, 4]);
  drainLog(battle, meta);
  for (let turn = 0; turn < 60 && !battle.ended; turn++) {
    battle = deserialize(serialize(battle));
    const v = view(battle, meta);
    assert.ok(!submitChoice(battle, meta, v.waitingFor[0], 0, 0) || v.waitingFor.length === 1);
    if (v.waitingFor.length > 1) assert.ok(submitChoice(battle, meta, v.waitingFor[1], 0, 1));
    const log = drainLog(battle, meta);
    assert.ok(log.length > 0);
    assert.ok(!log.some((l) => l.startsWith('|error|')), log.join('\n'));
  }
  const v = view(battle, meta);
  assert.equal(v.ended, true);
  assert.ok(v.winner === 'players' || v.winner === 'wild');
});
