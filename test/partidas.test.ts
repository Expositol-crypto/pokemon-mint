// Varias partidas guardadas y objetos del suelo distintos en cada partida nueva.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SOLO, isPairGame, pairCandidates, summarize, upsert } from '../src/server/games';
import { pairRoom, soloRoom, newSlot, ROOM_RE } from '../src/server/identity';
import { MIGRATIONS, newSave, withV4Fields } from '../src/server/save';
import { ITEMS, MAPS } from '../src/shared/content';
import { LOOT_TIERS, lootOf } from '../src/shared/loot';
import type { RoomSummary } from '../src/shared/protocol';

type ItemEv = { id: string; item: string; qty: number; map: string };
const ground: ItemEv[] = Object.values(MAPS).flatMap((m) => (m.events ?? []).flatMap((e) => (e.type === 'item' ? [{ id: e.id, item: e.item, qty: e.qty, map: m.id }] : [])));
const tierOf = (id: string) => LOOT_TIERS.findIndex((t) => t.includes(id));

test('todo lo que puede salir en el suelo existe', () => {
  for (const t of LOOT_TIERS) for (const id of t) assert.ok(ITEMS[id], `${id} no existe`);
});

test('sin semilla (partidas de antes) los objetos del suelo son los de siempre', () => {
  for (const e of ground) assert.deepEqual(lootOf(e, null), { item: e.item, qty: e.qty });
});

test('cada partida nueva tiene otras cosas en el suelo, siempre las mismas para esa partida', () => {
  const a = ground.map((e) => lootOf(e, 1234).item);
  assert.deepEqual(a, ground.map((e) => lootOf(e, 1234).item), 'la misma semilla da lo mismo (cliente y servidor ven igual)');
  const b = ground.map((e) => lootOf(e, 98765).item);
  const changed = a.filter((x, i) => x !== b[i]).length;
  assert.ok(changed > ground.length * 0.6, `solo cambian ${changed} de ${ground.length} entre dos partidas`);
});

test('lo que sale es del mismo nivel que lo que había (o del siguiente), y las Balls vienen de 2 o 3', () => {
  for (const seed of [1, 2, 3, 77, 4242]) {
    for (const e of ground) {
      const got = lootOf(e, seed);
      const t = tierOf(e.item);
      if (t < 0) continue;
      const g = tierOf(got.item);
      assert.ok(g === t || g === t + 1 || (t === LOOT_TIERS.length - 1 && g === t), `${e.id}: ${e.item} -> ${got.item}`);
      if (ITEMS[got.item].kind === 'ball') assert.ok(got.qty >= 2, `${e.id}: ${got.qty} Balls`);
      assert.ok(got.qty >= 1);
    }
  }
});

test('los objetos de misión no cambian nunca', () => {
  for (const e of ground.filter((x) => ITEMS[x.item]?.kind === 'quest')) {
    for (const seed of [5, 6, 7]) assert.equal(lootOf(e, seed).item, e.item);
  }
});

test('las MT del suelo se barajan: siguen estando todas, una vez cada una, en rutas de nivel parecido', () => {
  const tms = ground.filter((e) => ITEMS[e.item]?.kind === 'tm');
  assert.ok(tms.length >= 20);
  for (const seed of [11, 12, 13]) {
    const got = tms.map((e) => lootOf(e, seed).item);
    assert.deepEqual([...got].sort(), tms.map((e) => e.item).sort(), 'las mismas MT, sin repetir');
    assert.ok(got.some((x, i) => x !== tms[i].item), 'alguna MT cambia de sitio');
  }
});

test('cada partida nueva lleva su semilla; las de antes pasan a la v9 sin ella', () => {
  const a = newSave('solo', ['p_a']), b = newSave('solo', ['p_a']);
  assert.equal(typeof a.lootSeed, 'number');
  assert.notEqual(a.lootSeed, b.lootSeed);
  const old = MIGRATIONS[8]({ saveVersion: 8, players: [], flags: {} });
  assert.equal(old.saveVersion, 9);
  assert.equal(old.lootSeed, null);
});

test('varias partidas en solitario: cada una tiene su nombre, y la primera sigue siendo la de siempre', async () => {
  const first = await soloRoom('p_ana');
  const s1 = await soloRoom('p_ana', newSlot()), s2 = await soloRoom('p_ana', newSlot());
  for (const r of [s1, s2]) { assert.match(r, ROOM_RE); assert.notEqual(r, first); }
  assert.notEqual(s1, s2);
  assert.equal(first, await soloRoom('p_ana'));
});

test('varias partidas por pareja: la misma la cree quien la cree, y otra pareja nunca da la misma', async () => {
  const slot = newSlot();
  const ab = await pairRoom('p_ana', 'p_beto', slot);
  assert.equal(ab, await pairRoom('p_beto', 'p_ana', slot));
  assert.notEqual(ab, await pairRoom('p_ana', 'p_beto'));
  assert.notEqual(ab, await pairRoom('p_ana', 'p_caco', slot));
  assert.ok(isPairGame({ mode: 'coop', members: ['p_beto', 'p_ana'] }, 'p_ana', 'p_beto'));
  assert.ok(!isPairGame({ mode: 'coop', members: ['p_ana', 'p_caco'] }, 'p_ana', 'p_beto'), 'con otra pareja no se entra');
  assert.ok(!isPairGame({ mode: 'solo', members: ['p_ana'] }, 'p_ana', 'p_beto'));
  assert.ok(!isPairGame(null, 'p_ana', 'p_beto'));
});

test('la sala busca las partidas de la pareja en las listas de los dos', () => {
  const e = (room: string, mode: 'solo' | 'coop', partnerId?: string | null): RoomSummary =>
    ({ room, mode, players: [], partner: null, lastPlayed: 0, savedAt: 0, ...(partnerId !== undefined ? { partnerId } : {}) });
  const host = [e('pair-1', 'coop', 'p_beto'), e('pair-2', 'coop', 'p_caco'), e('solo-1', 'solo', null), e('pair-viejo', 'coop')];
  const guest = [e('pair-3', 'coop', 'p_ana')];
  const got = pairCandidates([host, guest], 'p_ana', 'p_beto', ['pair-0']);
  assert.deepEqual(got.sort(), ['pair-0', 'pair-1', 'pair-3', 'pair-viejo']);
});

test('la lista de partidas pone la última jugada arriba y no repite', () => {
  const e = (room: string, t: number): RoomSummary => ({ room, mode: 'solo', players: [], partner: null, lastPlayed: t, savedAt: t });
  let list: RoomSummary[] = [];
  for (let i = 0; i < 50; i++) list = upsert(list, e(`solo-${i % 12}`, i));
  assert.equal(list.length, 12);
  assert.equal(list[0].room, 'solo-1');
  assert.ok(MAX_SOLO <= 12);
});

test('el resumen de una partida dice dónde va, medallas, reglas y equipo', () => {
  const save = newSave('coop', ['p_a', 'p_b']);
  save.medals = 3;
  const a = withV4Fields({ id: 'p_a', name: 'Juan', starter: 'starter.planta', x: 1, y: 1, dir: 'down', map: 'map.ruta-4' } as never, false);
  save.players = [a];
  const s = summarize(save, 'pair-x', 'p_a', { p_b: 'Ana' });
  assert.equal(s.partner, 'Ana');
  assert.equal(s.partnerId, 'p_b');
  assert.equal(s.medals, 3);
  assert.equal(s.place, MAPS['map.ruta-4'].name);
  assert.equal(s.team?.length, a.team.length);
  assert.deepEqual(s.players, ['Juan', 'Ana']);
});
