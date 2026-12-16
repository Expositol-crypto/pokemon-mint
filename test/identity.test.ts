import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexName, publicId } from '../src/server/identity';
import { migrate } from '../src/server/save';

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
  const s = migrate({ saveVersion: 1, mode: 'coop', createdAt: 1, players: [], flags: {} });
  assert.equal(s.saveVersion, 2);
});
