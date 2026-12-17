import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alliesFor, allyResults, deserialize, drainLog, growInBattle, newlyDefeated, rollEncounter, serialize, startBattle, submitAction, view,
  type BattleMeta,
} from '../src/server/battle';
import { awardExp, finishBattle } from '../src/server/game';
import { createMon, currentHp } from '../src/server/pokemon';
import { newSave, withV4Fields } from '../src/server/save';
import { ENCOUNTERS, RULES } from '../src/shared/content';
import type { BattleAction } from '../src/shared/protocol';

const table = ENCOUNTERS['enc.ruta-1'];
const seq = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function players(coop: boolean) {
  const a = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta' } as any, !coop);
  const b = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego' } as any, false);
  return coop ? [a, b] : [a];
}

/** Juega hasta el final eligiendo siempre el primer movimiento (y cambios forzados cuando hace falta). */
function playOut(battle: ReturnType<typeof startBattle>['battle'], meta: BattleMeta, ps: ReturnType<typeof players>, pick?: (slot: number) => BattleAction) {
  let b = battle;
  for (let turn = 0; turn < 120 && !view(b, meta).ended; turn++) {
    b = deserialize(serialize(b));
    const v = view(b, meta);
    const slots = v.mustSwitch.length ? v.mustSwitch : v.waitingFor;
    assert.ok(slots.length > 0, `nadie puede elegir en el turno ${turn}`);
    for (const slot of slots) {
      const mon = v.allies.find((m) => m.active === slot)!;
      const owner = ps.find((p) => p.id === mon.owner)!;
      let action: BattleAction = pick?.(slot) ?? { kind: 'move', move: 0, target: 0 };
      if (v.mustSwitch.length) {
        const bench = v.allies.find((m) => m.active < 0 && !m.fainted && (m.owner === owner.id || !v.allies.some((x) => x.active < 0 && !x.fainted && x.owner === owner.id)));
        action = { kind: 'switch', uid: bench!.uid! };
      }
      const r = submitAction(b, meta, { id: owner.id, name: owner.name, bag: owner.bag }, slot, action, seq(turn + 7));
      assert.ok(r.ok, r.error);
      if (r.played) assert.ok(!r.log.some((l) => l.startsWith('|error|')), r.log.join('\n'));
    }
  }
  return b;
}

test('el encuentro salvaje genera Pokémon dentro del rango de nivel', () => {
  const foes = rollEncounter(table, { count: 2 }, seq(3));
  assert.equal(foes.length, 2);
  for (const f of foes) assert.ok(f.level >= table.levels[0] && f.level <= table.levels[1]);
});

test('encuentros aleatorios: nunca legendarios, singulares, pseudolegendarios ni ultraentes', () => {
  for (const banned of ['mewtwo', 'mew', 'dratini', 'larvitar', 'beldum', 'gible', 'cosmog', 'poipole', 'typenull', 'articuno', 'frigibax']) {
    assert.ok(!RULES.randomPool.includes(banned), banned);
  }
  const foes = rollEncounter(table, { count: 2, random: true }, seq(11));
  for (const f of foes) assert.ok(RULES.randomPool.includes(f.species));
});

test('cooperativo: los Pokémon se intercalan para que cada jugador saque el suyo', () => {
  const ps = players(true);
  const allies = alliesFor(ps);
  assert.deepEqual(allies.map((x) => x.owner), ['a', 'b']);
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies, foes: rollEncounter(table, { count: 2 }, seq(5)), zone: 'z', seed: [1, 2, 3, 4] });
  const v = view(battle, meta);
  assert.equal(v.doubles, true);
  assert.deepEqual(v.allies.filter((m) => m.active >= 0).map((m) => m.owner), ['a', 'b']);
  assert.ok(!submitAction(battle, meta, { id: 'a', name: 'Juan', bag: {} }, 1, { kind: 'move', move: 0 }).ok, 'no puede elegir por el Pokémon del compañero');
});

test('solitario: combate individual con todo el equipo', () => {
  const ps = players(false);
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: rollEncounter(table, { count: 1 }, seq(5)), zone: 'z', seed: [1, 2, 3, 4] });
  const v = view(battle, meta);
  assert.equal(v.doubles, false);
  assert.equal(v.allies.length, 2);
  assert.deepEqual(v.waitingFor, [0]);
});

test('un combate doble llega al final sobreviviendo a serializar en cada turno', () => {
  const ps = players(true);
  const { battle, meta } = startBattle({ id: 't1', kind: 'wild', allies: alliesFor(ps), foes: rollEncounter(table, { count: 2 }, seq(9)), zone: 'z', seed: [1, 2, 3, 4] });
  drainLog(battle, meta);
  const b = playOut(battle, meta, ps);
  const v = view(b, meta);
  assert.equal(v.ended, true);
  assert.ok(v.winner === 'players' || v.winner === 'wild');
});

test('usar una Poción gasta el turno y cura', () => {
  const ps = players(false);
  ps[0].team[0].hp = 5;
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: [createMon('patrat', 3, seq(1), { moves: ['growl'] })], zone: 'z', seed: [1, 2, 3, 4] });
  drainLog(battle, meta);
  const uid = ps[0].team[0].uid;
  const r = submitAction(battle, meta, { id: 'a', name: 'Juan', bag: ps[0].bag }, 0, { kind: 'item', item: 'potion', uid });
  assert.ok(r.ok && r.played, r.error);
  assert.ok(r.log.some((l) => l.includes('ha usado Poción')), r.log.join('\n'));
  assert.ok(!r.log.some((l) => l.startsWith(`|move|p1a: ${uid}|`)), 'no debe atacar el turno que usa el objeto');
  assert.deepEqual(meta.usedItems, [{ owner: 'a', item: 'potion' }]);
  assert.equal(battle.sides[0].pokemon[0].hp, Math.min(25, battle.sides[0].pokemon[0].maxhp));
});

test('capturar con Poké Ball: el Pokémon pasa al equipo y el combate termina', () => {
  const ps = players(false);
  const save = newSave('solo', ['a']);
  save.players = ps;
  const foe = createMon('patrat', 3, seq(1), { moves: ['growl'] });
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: [foe], zone: 'map.ruta-1', seed: [1, 2, 3, 4] });
  drainLog(battle, meta);
  battle.sides[1].pokemon[0].hp = 1;
  let r = { ok: false, played: false, log: [] as string[] } as ReturnType<typeof submitAction>;
  for (let i = 0; i < 30 && !view(battle, meta).ended; i++) {
    r = submitAction(battle, meta, { id: 'a', name: 'Juan', bag: { pokeball: 99 } }, 0, { kind: 'ball', item: 'pokeball' }, seq(i + 1));
    assert.ok(r.ok, r.error);
  }
  const v = view(battle, meta);
  assert.equal(v.winner, 'caught');
  assert.ok(!r.log.some((l) => l.startsWith('|faint|')), 'la captura no se muestra como debilitado');
  const lines = finishBattle(save, meta, { winner: 'caught', results: allyResults(battle), foeSpecies: ['patrat'] });
  assert.equal(ps[0].team.length, 3);
  assert.equal(ps[0].team[2].species, 'patrat');
  assert.ok(ps[0].caught.includes('patrat'));
  assert.ok(Array.isArray(lines));
});

test('no se puede capturar el Pokémon de un entrenador', () => {
  const ps = players(false);
  const { battle, meta } = startBattle({ id: 't', kind: 'trainer', allies: alliesFor(ps), foes: [createMon('patrat', 3)], zone: 'z', trainer: { id: 'x', name: 'Joven', reward: 100, defeat: '...' } });
  const r = submitAction(battle, meta, { id: 'a', name: 'Juan', bag: { pokeball: 5 } }, 0, { kind: 'ball', item: 'pokeball' });
  assert.equal(r.ok, false);
});

test('entrenador con IA experta: cambios forzados, experiencia y recompensa', () => {
  const ps = players(true);
  for (const p of ps) { p.team[0].level = 13; p.team[0].exp = 1500; }
  const save = newSave('coop', ['a', 'b']);
  save.players = ps;
  const foes = [createMon('patrat', 5, seq(2)), createMon('lillipup', 5, seq(3)), createMon('pidove', 6, seq(4))];
  const { battle, meta } = startBattle({ id: 't', kind: 'trainer', allies: alliesFor(ps), foes, zone: 'z', ai: 'expert', trainer: { id: 'trainer.x', name: 'Joven', reward: 200, defeat: '¡Vaya!' }, seed: [5, 6, 7, 8] });
  drainLog(battle, meta);
  const exp0 = ps[0].team[0].exp;
  let b = battle;
  const allExp: string[] = [];
  for (let turn = 0; turn < 60 && !view(b, meta).ended; turn++) {
    b = playOut(b, meta, ps, () => ({ kind: 'move', move: 0, target: 0 }));
  }
  const fainted = new Set(b.sides[0].pokemon.filter((p) => p.fainted).map((p) => p.set.name));
  allExp.push(...awardExp(save, meta, newlyDefeated(b, meta), fainted));
  const v = view(b, meta);
  assert.equal(v.winner, 'players');
  assert.ok(ps[0].team[0].exp > exp0, 'gana experiencia');
  const money = ps[0].money;
  finishBattle(save, meta, { winner: 'players', results: allyResults(b), foeSpecies: foes.map((f) => f.species) });
  assert.equal(ps[0].money, money + 200);
  assert.equal(ps[1].money, money + 200);
  assert.equal(save.flags['trainer.x'], true);
});

test('sube de nivel dentro del combate: nivel, características y PS al momento', () => {
  const ps = players(false);
  const save = newSave('solo', ['a']);
  save.players = ps;
  const me = ps[0].team[0];
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: [createMon('patrat', 30, seq(9))], zone: 'z' });
  drainLog(battle, meta);
  const sim = battle.sides[0].pokemon[0];
  const lvl0 = sim.level, atk0 = sim.storedStats.atk, max0 = sim.maxhp;
  sim.hp = 5;
  meta.participants[meta.foes[0].uid] = [me.uid];
  battle.sides[1].pokemon[0].hp = 0;
  const log = awardExp(save, meta, newlyDefeated(battle, meta), new Set(), (uid, level, moves) => growInBattle(battle, uid, level, moves));
  assert.ok(me.level > lvl0, 'sube en el guardado');
  assert.equal(sim.level, me.level, 'y en el combate');
  assert.ok(sim.storedStats.atk > atk0);
  assert.ok(sim.maxhp > max0);
  assert.equal(sim.hp, 5 + sim.maxhp - max0, 'los PS suben lo mismo que el máximo');
  assert.ok(log.some((l) => l.startsWith('|mint-level|')));
  assert.ok(log.some((l) => l.startsWith('|mint-exp|')));
  const copy = deserialize(serialize(battle));
  assert.equal(copy.sides[0].pokemon[0].level, me.level, 'sobrevive a guardar el combate');
  assert.equal(copy.sides[0].pokemon[0].maxhp, sim.maxhp);
});

test('la vida y los PP del combate se guardan en el Pokémon', () => {
  const ps = players(false);
  const save = newSave('solo', ['a']);
  save.players = ps;
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: [createMon('patrat', 3)], zone: 'z' });
  battle.sides[0].pokemon[0].hp = 7;
  battle.sides[0].pokemon[0].moveSlots[0].pp = 3;
  meta.fled = true;
  finishBattle(save, meta, { winner: 'fled', results: allyResults(battle), foeSpecies: ['patrat'] });
  assert.equal(currentHp(ps[0].team[0]), 7);
  assert.equal(ps[0].team[0].moves[0].pp, 3);
});

test('combate doble: una Poké Ball fallida no bloquea el turno', () => {
  const ps = players(true);
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor(ps), foes: rollEncounter(table, { count: 2 }, seq(4)), zone: 'z', seed: [1, 2, 3, 4] });
  drainLog(battle, meta);
  assert.ok(submitAction(battle, meta, { id: 'a', name: 'Juan', bag: ps[0].bag }, 0, { kind: 'ball', item: 'pokeball', target: 0 }, () => 0.999).ok);
  const r = submitAction(battle, meta, { id: 'b', name: 'Ana', bag: ps[1].bag }, 1, { kind: 'move', move: 0, target: 0 }, () => 0.999);
  assert.ok(r.played);
  assert.ok(r.log.some((l) => l.startsWith('|turn|2')), r.log.join('\n'));
});

test('objetos de combate (Ataque X) y objetos equipados entran en el combate', () => {
  const ps = players(false);
  ps[0].team[0].item = 'leftovers';
  ps[0].bag.xattack = 1;
  const { battle, meta } = startBattle({ id: 'x', kind: 'wild', allies: alliesFor(ps), foes: [createMon('rattata', 3)], zone: 'map.ruta-1', seed: [1, 2, 3, 4] });
  drainLog(battle, meta);
  const lead = battle.sides[0].active[0]!;
  assert.equal(lead.item, 'leftovers', 'lleva su objeto en el combate');
  const r = submitAction(battle, meta, { id: 'a', name: 'Juan', bag: ps[0].bag }, 0, { kind: 'item', item: 'xattack', uid: lead.set.name }, seq(3));
  assert.ok(r.ok, r.error);
  assert.ok(r.log.some((l) => l.startsWith('|-boost|') && l.includes('|atk|2')), r.log.join('\n'));
  assert.deepEqual(meta.usedItems, [{ owner: 'a', item: 'xattack' }]);
  const res = allyResults(battle).find((x) => x.uid === lead.set.name)!;
  assert.equal(res.item, 'leftovers');
});
