import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_RE, ROOM_RE, indexName, pairRoom, publicId, randomCode, soloRoom } from '../src/server/identity';
import { CURRENT_SAVE_VERSION, migrate } from '../src/server/save';

const key = '6f1c2a90-1111-4c4c-9e9e-0123456789ab';

test('el id público es estable y no revela la clave', async () => {
  const a = await publicId(key);
  assert.equal(a, await publicId(key));
  assert.match(a, /^p_[0-9a-f]{16}$/);
  assert.ok(!a.includes(key.slice(0, 8)));
  assert.notEqual(a, await publicId(key + 'x'));
});

test('el índice de partidas usa un nombre distinto del id público', async () => {
  const idx = await indexName(key);
  assert.ok(!idx.includes((await publicId(key)).slice(2)));
});

test('un guardado v1 se migra a la versión actual', () => {
  const s = migrate({ saveVersion: 1, mode: 'coop', createdAt: 5, players: [{ id: 'p_a' }, { id: 'p_b' }], flags: {} });
  assert.equal(s.saveVersion, CURRENT_SAVE_VERSION);
  assert.deepEqual(s.members, ['p_a', 'p_b']);
  assert.equal(s.savedAt, 5);
});

test('la partida de una pareja es la misma la cree quien la cree', async () => {
  const ab = await pairRoom('p_ana', 'p_beto');
  assert.equal(ab, await pairRoom('p_beto', 'p_ana'));
  assert.match(ab, ROOM_RE);
});

test('cada pareja distinta tiene su propia partida', async () => {
  const ab = await pairRoom('p_ana', 'p_beto');
  const ac = await pairRoom('p_ana', 'p_caco');
  assert.notEqual(ab, ac);
  assert.notEqual(await soloRoom('p_ana'), ab);
});

test('los códigos de sala tienen 6 dígitos', () => {
  for (let i = 0; i < 200; i++) assert.match(randomCode(), CODE_RE);
});
