// Reglas fuera del combate: objetos, tope de nivel, evoluciones, tienda, Pokévial, entrenadores y Nuzlocke.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alliesFor, allyResults, ballMult, startBattle } from '../src/server/battle';
import {
  awardExp, buy, canEscape, finishBattle, holdItem, interact, learnMove, sell, setNickname, spottedBy, toggleBox, useItem, useRepel, useVial,
} from '../src/server/game';
import { createMon, currentHp, gainExp, levelEvolution } from '../src/server/pokemon';
import { newSave, withV4Fields } from '../src/server/save';
import { ITEMS, MAPS, SHOPS, STARTING_BAG, canEnter, levelCap, sellPrice, shopStock } from '../src/shared/content';
import { lootOf } from '../src/shared/loot';

function solo() {
  const save = newSave('solo', ['a']);
  const p = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta', x: 14, y: 13, dir: 'down', map: 'map.pueblo-barajas' } as any, true);
  save.players = [p];
  return { save, p };
}

test('el Caramelo Raro respeta el tope de nivel', () => {
  const { save, p } = solo();
  p.bag.rarecandy = 3;
  const m = p.team[0];
  m.level = levelCap(0);
  const r = useItem(save, p, 'rarecandy', m.uid);
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /tope de nivel/);
  assert.equal(p.bag.rarecandy, 3);
});

test('el Caramelo Raro es infinito: no se gasta y aparece en partidas antiguas', () => {
  const { save, p } = solo();
  assert.equal(p.bag.rarecandy, 1, 'ya viene en la mochila');
  const m = p.team[0];
  m.level = 5;
  for (let i = 0; i < 3; i++) assert.ok(useItem(save, p, 'rarecandy', m.uid).ok);
  assert.equal(m.level, 8);
  assert.equal(p.bag.rarecandy, 1, 'se recarga al momento');
  const old = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x: 1, y: 1, dir: 'down', map: 'map.pueblo-barajas', bag: { potion: 2 } } as any, false);
  assert.equal(old.bag.rarecandy, 1);
});

test('se pueden dar varios Caramelos Raros de golpe, sin pasar del tope de nivel', () => {
  const { save, p } = solo();
  const m = p.team[0];
  m.level = 5;
  const r = useItem(save, p, 'rarecandy', m.uid, undefined, 4);
  assert.ok(r.ok);
  assert.equal(m.level, 9);
  assert.match(r.lines[0], /×4/);
  assert.equal(r.lines.filter((l) => /ha subido al nivel/.test(l)).length, 1, 'un solo aviso de nivel');
  const cap = levelCap(save.medals);
  const r2 = useItem(save, p, 'rarecandy', m.uid, undefined, 99);
  assert.ok(r2.ok);
  assert.equal(m.level, cap, 'se para en el tope');
  assert.match(r2.lines.at(-1)!, /tope de nivel/);
});

test('los saltos de la Ruta 1 solo se cruzan hacia abajo', () => {
  const map = MAPS['map.ruta-1'];
  let lx = -1, ly = -1;
  map.rows.forEach((r, y) => { const x = [...r].findIndex((c) => map.legend[c] === 'ledge'); if (x >= 0 && lx < 0) { lx = x; ly = y; } });
  assert.ok(lx >= 0, 'la ruta tiene algún salto');
  assert.ok(canEnter(map, lx, ly - 1, lx, ly), 'se salta desde arriba');
  assert.ok(!canEnter(map, lx, ly + 1, lx, ly), 'no se sube desde abajo');
  assert.ok(!canEnter(map, lx, ly, lx + 1, ly), 'desde el salto solo se baja');
  assert.ok(canEnter(map, lx, ly, lx, ly + 1));
});

test('Ruta 1: sus cuatro entrenadores cierran el paso antes del gimnasio', () => {
  const { save, p } = solo();
  const map = MAPS['map.ruta-1'];
  p.map = map.id;
  const reach = () => {
    const seen = new Set([`${map.spawn[0].x},${map.spawn[0].y}`]);
    const q = [[map.spawn[0].x, map.spawn[0].y]];
    while (q.length) {
      const [x, y] = q.shift()!;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
        if (seen.has(k) || !canEnter(map, x, y, nx, ny, save.flags)) continue;
        p.x = nx; p.y = ny;
        if (spottedBy(save, p)) continue; // te ve un entrenador: combate obligatorio
        seen.add(k); q.push([nx, ny]);
      }
    }
    return seen.has('14,2');
  };
  // Los cuatro cierran el paso, en orden: la entrada, el bordillo del sur, el del centro y el pasillo norte.
  const order = ['trainer.ruta1.joven', 'trainer.ruta1.chica', 'trainer.ruta1.dominguera', 'trainer.ruta1.campista'];
  assert.equal(reach(), false, 'sin combatir no se llega al líder');
  for (const [i, id] of order.entries()) {
    for (const other of order) if (other !== id) save.flags[other] = true;
    save.flags[id] = false;
    assert.equal(reach(), false, `sin vencer a ${id} no se llega`);
    save.flags[id] = true;
    if (i === order.length - 1) assert.equal(reach(), true, 'con los cuatro vencidos se llega');
  }
});

test('la experiencia se para en el tope de nivel', () => {
  const m = createMon('snivy', 14);
  gainExp(m, 999999, 15);
  assert.equal(m.level, 15);
  assert.equal(gainExp(m, 5000, 15).gained, 0);
});

test('evoluciona por nivel y con piedra', () => {
  const m = createMon('snivy', 16);
  const { events } = gainExp(m, 999999, 17);
  assert.ok(events.some((e) => e.kind === 'evolve'));
  assert.equal(m.species, 'servine');
  const { save, p } = solo();
  const eevee = createMon('eevee', 10);
  p.team.push(eevee);
  p.bag.waterstone = 1;
  assert.ok(useItem(save, p, 'waterstone', eevee.uid).ok);
  assert.equal(eevee.species, 'vaporeon');
  assert.equal(levelEvolution(createMon('pidove', 5)), null);
});

test('Cordón Unión: evoluciones por intercambio', () => {
  const { save, p } = solo();
  const m = createMon('roggenrola', 25);
  m.level = 25;
  const boldore = createMon('boldore', 25);
  p.team.push(boldore);
  p.bag.linkingcord = 1;
  assert.ok(useItem(save, p, 'linkingcord', boldore.uid).ok);
  assert.equal(boldore.species, 'gigalith');
});

test('Poción, Revivir y el Pokévial', () => {
  const { save, p } = solo();
  const m = p.team[0];
  m.hp = 3;
  assert.ok(useItem(save, p, 'potion', m.uid).ok);
  assert.ok(currentHp(m) > 3);
  m.hp = 0;
  assert.equal(useItem(save, p, 'potion', m.uid).ok, false);
  p.bag.revive = 1;
  assert.ok(useItem(save, p, 'revive', m.uid).ok);
  assert.ok(currentHp(m) > 0);
  m.hp = 1;
  assert.ok(useVial(p).ok);
  assert.equal(p.vial, 0);
  assert.equal(useVial(p).ok, false);
});

test('Recordador de movimientos', () => {
  const { p } = solo();
  const m = p.team[0];
  m.level = 10;
  const r = learnMove(p, m.uid, 'wrap', -1);
  assert.ok(r.ok, r.lines.join());
  assert.ok(m.moves.some((x) => x.id === 'wrap'));
  assert.equal(learnMove(p, m.uid, 'leafstorm', 0).ok, false, 'no puede recordar lo que aún no aprende');
});

test('tienda y Caja', () => {
  const { p } = solo();
  const money = p.money;
  assert.equal(buy(p, 'greatball', 2).ok, false, 'sin medallas, el Centro aún no tiene Super Balls');
  assert.ok(buy(p, 'greatball', 2, 'centro', 1).ok);
  assert.equal(p.money, money - 1200);
  assert.equal(buy(p, 'rarecandy', 1).ok, false, 'el Caramelo Raro no se vende');
  assert.equal(buy(p, 'ultraball', 99).ok, false);
  const second = p.team[1];
  assert.ok(toggleBox(p, second.uid).ok);
  assert.equal(p.box.length, 1);
  assert.equal(toggleBox(p, p.team[0].uid).ok, false, 'siempre queda uno en el equipo');
});

test('los entrenadores ven al jugador en su línea de visión', () => {
  const { save, p } = solo();
  p.map = 'map.ruta-1';
  p.x = 14; p.y = 41;
  assert.equal(spottedBy(save, p)?.id, 'trainer.ruta1.joven');
  save.flags['trainer.ruta1.joven'] = true;
  assert.equal(spottedBy(save, p), null);
});

test('objetos del suelo: se recogen una vez y en cooperativo los recibe cada jugador', () => {
  const save = newSave('coop', ['a', 'b']);
  const a = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta', x: 26, y: 16, dir: 'down', map: 'map.pueblo-barajas' } as any, false);
  const b = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x: 0, y: 0, dir: 'down', map: 'map.pueblo-barajas' } as any, false);
  save.players = [a, b];
  // Lo que hay dentro depende de la semilla de la partida: los dos reciben lo mismo.
  const ev = (MAPS['map.pueblo-barajas'].events ?? []).find((e) => e.type === 'item' && e.x === 26 && e.y === 17) as { id: string; item: string; qty: number };
  const got = lootOf(ev, save.lootSeed);
  const before = { a: a.bag[got.item] ?? 0, b: b.bag[got.item] ?? 0 };
  const r = interact(save, a, 26, 17);
  assert.ok(r?.changed);
  assert.equal(a.bag[got.item], before.a + got.qty);
  assert.equal(b.bag[got.item], before.b + got.qty);
  assert.equal(interact(save, a, 26, 17), null);
});

test('objetos del suelo: en una partida de antes (sin semilla) siguen siendo los de siempre', () => {
  const save = newSave('solo', ['a']);
  save.lootSeed = null;
  const a = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta', x: 26, y: 16, dir: 'down', map: 'map.pueblo-barajas' } as any, true);
  save.players = [a];
  interact(save, a, 26, 17);
  assert.equal(a.bag.potion, 7);
});

test('Nuzlocke: el Pokémon debilitado cae y la zona queda gastada', () => {
  const { save, p } = solo();
  save.settings.nuzlocke = true;
  const foe = createMon('patrat', 3, Math.random, { shiny: false });
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor([p]), foes: [foe], zone: 'map.ruta-1' });
  battle.sides[0].pokemon[0].hp = 0;
  battle.sides[0].pokemon[0].fainted = true;
  const lines = finishBattle(save, meta, { winner: 'players', results: allyResults(battle), foeSpecies: ['patrat'] });
  assert.equal(p.graveyard.length, 1);
  assert.equal(p.team.length, 1);
  assert.ok(save.nuzlockeZones.a.includes('map.ruta-1'));
  assert.ok(lines.some((l) => l.includes('ha caído')));
  p.bag.sacredash = 1;
  assert.ok(useItem(save, p, 'sacredash', p.graveyard[0].uid).ok);
  assert.equal(p.team.length, 2);
});

test('Nuzlocke: huir también gasta el encuentro, salvo duplicados y variocolores', () => {
  const { save, p } = solo();
  save.settings.nuzlocke = true;
  const run = (foe: ReturnType<typeof createMon>, zone: string) => {
    const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor([p]), foes: [foe], zone });
    meta.fled = true;
    return finishBattle(save, meta, { winner: 'fled' as any, results: allyResults(battle), foeSpecies: [foe.species] });
  };
  run(createMon('patrat', 3, Math.random, { shiny: false }), 'map.ruta-2');
  assert.ok(save.nuzlockeZones.a.includes('map.ruta-2'), 'huir gasta el encuentro');
  p.caught.push('lillipup');
  run(createMon(p.team[1].species, 3, Math.random, { shiny: false }), 'map.ruta-3');
  assert.ok(!save.nuzlockeZones.a.includes('map.ruta-3'), 'un duplicado no cuenta');
  const shiny = createMon('patrat', 3, Math.random, { shiny: true });
  run(shiny, 'map.ruta-4');
  assert.ok(!save.nuzlockeZones.a.includes('map.ruta-4'), 'un variocolor no cuenta');
});

test('Nuzlocke: si cae todo el equipo, el reto termina y se sigue en modo normal', () => {
  const { save, p } = solo();
  save.settings.nuzlocke = true;
  const boxed = createMon('patrat', 5);
  p.box.push(boxed);
  const { battle, meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor([p]), foes: [createMon('patrat', 50, Math.random, { shiny: false })], zone: 'map.ruta-1' });
  for (const mon of battle.sides[0].pokemon) { mon.hp = 0; mon.fainted = true; }
  const lines = finishBattle(save, meta, { winner: 'wild', results: allyResults(battle), foeSpecies: ['patrat'] });
  assert.equal(save.settings.nuzlocke, false);
  assert.ok(save.flags['nuzlocke.perdido']);
  assert.ok(lines.some((l) => /reto Nuzlocke ha terminado/.test(l)));
  assert.equal(p.graveyard.length, 2, 'los caídos se quedan en el cementerio');
  assert.deepEqual(p.team.map((m) => m.uid), [boxed.uid], 'sale de la Caja el que quedaba');
});

test('Soul Link: la pareja va a la Caja y sale de ella junto a su compañero', () => {
  const { save, p } = solo();
  save.mode = 'coop'; save.settings.nuzlocke = true; save.settings.soulLink = true;
  const q = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x: 1, y: 1, dir: 'down', map: 'map.pueblo-barajas' } as any, false);
  save.players.push(q);
  const a1 = createMon('patrat', 5, Math.random, { shiny: false }), b1 = createMon('patrat', 5, Math.random, { shiny: false });
  a1.linked = b1.uid; b1.linked = a1.uid;
  p.team.push(a1); q.team.push(b1);
  const r = toggleBox(p, a1.uid, save);
  assert.ok(r.ok);
  assert.ok(p.box.includes(a1) && q.box.includes(b1));
  assert.match(r.lines[0], /Soul Link/);
  assert.ok(toggleBox(q, b1.uid, save).ok);
  assert.ok(p.team.includes(a1) && q.team.includes(b1));
});

test('Soul Link: la Ceniza Sagrada devuelve a la vida a los dos de la pareja', () => {
  const { save, p } = solo();
  save.mode = 'coop'; save.settings.nuzlocke = true; save.settings.soulLink = true;
  const q = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x: 1, y: 1, dir: 'down', map: 'map.pueblo-barajas' } as any, false);
  save.players.push(q);
  const a1 = createMon('patrat', 5, Math.random, { shiny: false }), b1 = createMon('patrat', 5, Math.random, { shiny: false });
  a1.linked = b1.uid; b1.linked = a1.uid;
  a1.dead = b1.dead = true; a1.hp = b1.hp = 0;
  p.graveyard.push(a1); q.graveyard.push(b1);
  p.bag.sacredash = 1;
  const r = useItem(save, p, 'sacredash', a1.uid);
  assert.ok(r.ok);
  assert.ok(p.team.includes(a1) && q.team.includes(b1));
  assert.ok(!a1.dead && !b1.dead && currentHp(b1) > 0);
  assert.equal(p.bag.sacredash ?? 0, 0);
  assert.ok(r.lines.some((l) => /Soul Link/.test(l)));
});

test('motes: se ponen, se ven en el equipo y se quitan', () => {
  const { p } = solo();
  const m = p.team[0];
  assert.ok(setNickname(p, m.uid, '  [[Chispi]]  ').ok);
  assert.equal(m.nickname, 'Chispi');
  assert.ok(setNickname(p, m.uid, 'Nombre larguísimo de más').ok);
  assert.equal(m.nickname!.length, 12);
  setNickname(p, m.uid, '');
  assert.equal(m.nickname, undefined);
});

test('regalos: cada jugador recibe el objeto una vez y después oye otra frase', () => {
  const { save, p } = solo();
  p.map = 'map.casa-barajas-1'; p.x = 2; p.y = 5; // debajo de la señora (2,4)
  const before = p.bag.potion ?? 0;
  const r1 = interact(save, p, 2, 4)!;
  assert.ok(r1.changed);
  assert.equal(p.bag.potion, before + 3);
  assert.ok(r1.lines.some((l) => /ha recibido \[\[3 × Poción\]\]/.test(l)));
  const r2 = interact(save, p, 2, 4)!;
  assert.equal(p.bag.potion, before + 3);
  assert.ok(!r2.changed);
  assert.match(r2.lines[0], /Centro Pokémon/);
  // En cooperativo el compañero también puede recibir el suyo.
  const q = withV4Fields({ id: 'b', name: 'Ana', starter: 'starter.fuego', x: 2, y: 5, dir: 'up', map: 'map.casa-barajas-1' } as any, false);
  save.players.push(q);
  const r3 = interact(save, q, 2, 4)!;
  assert.ok(r3.changed);
  assert.equal(q.bag.potion, STARTING_BAG.potion + 3);
});

test('Centro Pokémon: se habla con la enfermera y el dependiente por encima del mostrador', () => {
  const { save, p } = solo();
  p.map = 'map.centro-barajas'; p.x = 6; p.y = 11;
  p.team[0].hp = 1;
  const heal = interact(save, p, 6, 8)!;
  assert.ok(heal.changed);
  assert.equal(p.lastHeal?.map, 'map.centro-barajas');
  p.x = 8; p.y = 14;
  assert.equal(interact(save, p, 10, 14)?.open, 'shop');
  p.x = 4; p.y = 11;
  assert.equal(interact(save, p, 4, 10)?.open, 'pc');
  // Desde lejos o en diagonal, no.
  p.x = 2; p.y = 11;
  assert.equal(interact(save, p, 6, 8), null);
  assert.equal(interact(save, p, 4, 10), null);
});

test('MT: enseña el movimiento sin gastarse, comprueba si puede aprenderlo y deja elegir cuál olvidar', () => {
  const { save, p } = solo();
  const m = p.team[0];
  p.bag['tm.bulletseed'] = 1;
  p.bag['tm.waterpulse'] = 1;
  const species = m.species;
  const learns = useItem(save, p, 'tm.bulletseed', m.uid);
  if (m.moves.length <= 4 && learns.ok) assert.ok(m.moves.some((x) => x.id === 'bulletseed'), species);
  assert.equal(p.bag['tm.bulletseed'], 1, 'la MT no se gasta');
  // Un Pokémon de fuego no aprende Hidropulso.
  const fire = createMon('tepig', 10);
  p.team.push(fire);
  const no = useItem(save, p, 'tm.waterpulse', fire.uid);
  assert.equal(no.ok, false);
  // Con cuatro movimientos hay que elegir cuál olvidar.
  const full = createMon('oshawott', 20);
  while (full.moves.length < 4) full.moves.push({ id: ['tackle', 'growl', 'tailwhip', 'watergun'].find((x) => !full.moves.some((y) => y.id === x))!, pp: 10 });
  p.team.push(full);
  const ask = useItem(save, p, 'tm.waterpulse', full.uid);
  assert.equal(ask.ok, false);
  const ok = useItem(save, p, 'tm.waterpulse', full.uid, 0);
  assert.ok(ok.ok, ok.lines.join(' '));
  assert.equal(full.moves[0].id, 'waterpulse');
  assert.equal(p.bag['tm.waterpulse'], 1);
});

test('las puertas del pueblo llevan dentro y las salidas devuelven delante de la puerta', () => {
  const town = MAPS['map.pueblo-barajas'];
  for (const [door, inside] of [[[4, 6], 'map.centro-barajas'], [[8, 14], 'map.casa-barajas-1'], [[20, 14], 'map.casa-barajas-2']] as const) {
    const w = town.warps!.find((x) => x.x === door[0] && x.y === door[1]);
    assert.equal(w?.to, inside);
    const back = MAPS[inside].warps!.find((x) => x.to === town.id)!;
    assert.deepEqual([back.tx, back.ty], [door[0], door[1] + 1]);
  }
});

// ---------------------------------------------------------------- objetos y tiendas (v0.8)

test('las tiendas traen género nuevo con cada medalla, y por cada 10 Balls regalan una Honor Ball', () => {
  const { p } = solo();
  p.money = 100000;
  assert.ok(!shopStock('centro', 0).items.includes('ultraball'));
  assert.ok(shopStock('centro', 4).items.includes('ultraball'));
  assert.equal(shopStock('centro', 0).next, 1, 'dice con cuántas medallas habrá más');
  assert.equal(buy(p, 'netball', 1, 'balls', 0).ok, false, 'el Bazar abre con la primera medalla');
  const r = buy(p, 'pokeball', 20, 'centro', 0);
  assert.ok(r.ok);
  assert.equal(p.bag.premierball, 2);
  assert.equal(buy(p, 'netball', 1, 'centro', 13).ok, false, 'cada tienda vende lo suyo');
  for (const [id, def] of Object.entries(SHOPS)) {
    for (const [, list] of def.tiers) for (const item of list) assert.ok(ITEMS[item]?.price > 0, `${id}: ${item}`);
  }
});

test('vender: la mitad del precio, o su valor si es un objeto valioso; lo importante no se vende', () => {
  const { p } = solo();
  p.bag.nugget = 2; p.bag.potion = 3;
  const money = p.money;
  assert.ok(sell(p, 'nugget', 2).ok);
  assert.equal(p.money, money + 2 * ITEMS.nugget.sell!);
  assert.equal(p.bag.nugget, undefined);
  assert.ok(sell(p, 'potion', 1).ok);
  assert.equal(p.money, money + 2 * ITEMS.nugget.sell! + ITEMS.potion.price / 2);
  assert.equal(sell(p, 'potion', 5).ok, false, 'no puedes vender más de los que tienes');
  assert.equal(sellPrice('rarecandy'), 0);
  assert.equal(sell(p, 'rarecandy', 1).ok, false);
});

test('equipar y quitar objetos: el que llevaba vuelve a la Mochila', () => {
  const { p } = solo();
  const m = p.team[0];
  p.bag.leftovers = 1; p.bag.luckyegg = 1;
  assert.equal(holdItem(p, m.uid, 'potion').ok, false, 'una Poción no se equipa');
  assert.ok(holdItem(p, m.uid, 'leftovers').ok);
  assert.equal(m.item, 'leftovers');
  assert.equal(p.bag.leftovers, undefined);
  assert.ok(holdItem(p, m.uid, 'luckyegg').ok);
  assert.equal(m.item, 'luckyegg');
  assert.equal(p.bag.leftovers, 1);
  assert.ok(holdItem(p, m.uid, null).ok);
  assert.equal(m.item, undefined);
  assert.equal(p.bag.luckyegg, 1);
});

test('vitaminas y bayas que bajan los puntos de esfuerzo, con sus topes', () => {
  const { save, p } = solo();
  const m = p.team[0];
  p.bag.protein = 30; p.bag.kelpsyberry = 2;
  for (let i = 0; i < 26; i++) useItem(save, p, 'protein', m.uid);
  assert.equal(m.evs.atk, 252, 'como mucho 252 en una característica');
  assert.equal(useItem(save, p, 'protein', m.uid).ok, false);
  assert.ok(useItem(save, p, 'kelpsyberry', m.uid).ok);
  assert.equal(m.evs.atk, 242);
});

test('Cápsula y Parche Habilidad', () => {
  const { save, p } = solo();
  const m = createMon('bulbasaur', 10);
  m.ability = 'overgrow';
  p.team = [m];
  p.bag.abilitycapsule = 1; p.bag.abilitypatch = 2;
  assert.equal(useItem(save, p, 'abilitycapsule', m.uid).ok, false, 'Bulbasaur solo tiene una habilidad normal');
  assert.ok(useItem(save, p, 'abilitypatch', m.uid).ok);
  assert.equal(m.ability, 'chlorophyll');
  assert.ok(useItem(save, p, 'abilitypatch', m.uid).ok);
  assert.equal(m.ability, 'overgrow');
});

test('Repelente y Cuerda Huida', () => {
  const { p } = solo();
  p.bag.repel = 1;
  assert.ok(useRepel(p, 'repel').ok);
  assert.equal(p.repel, 100);
  assert.equal(p.bag.repel, undefined);
  assert.equal(canEscape(MAPS['map.pueblo-barajas']), false);
  assert.equal(canEscape(MAPS['map.cueva-relieve']), true);
  assert.equal(canEscape(MAPS['map.ruta-3']), true);
  assert.equal(canEscape(MAPS['map.centro-barajas']), false);
});

test('Poké Balls especiales: cada una funciona mejor en su caso', () => {
  const foe = (species: string, level: number) => createMon(species, level, Math.random, { shiny: false });
  const { battle, meta } = startBattle({ id: 'b', kind: 'wild', allies: alliesFor([{ id: 'a', team: [createMon('pikachu', 40)] }]), foes: [foe('magikarp', 5)], zone: 'map.ruta-3', dex: { a: ['magikarp'] } });
  const f = battle.sides[1].active[0]!;
  assert.equal(ballMult(battle, meta, 'netball', f, 'a'), 3.5, 'Malla Ball con un Pokémon de agua');
  assert.equal(ballMult(battle, meta, 'nestball', f, 'a'), 3.6, 'Nido Ball con nivel bajo');
  assert.equal(ballMult(battle, meta, 'repeatball', f, 'a'), 3.5, 'Acopio Ball con una especie ya capturada');
  assert.equal(ballMult(battle, meta, 'quickball', f, 'a'), 5, 'Veloz Ball en el primer turno');
  assert.equal(ballMult(battle, meta, 'levelball', f, 'a'), 8, 'Nivel Ball: tu Pokémon tiene cuatro veces su nivel');
  assert.equal(ballMult(battle, meta, 'duskball', f, 'a', 12), 1, 'Ocaso Ball a mediodía en una ruta');
  assert.equal(ballMult(battle, meta, 'duskball', f, 'a', 23), 3, 'Ocaso Ball de noche');
  assert.equal(ballMult(battle, meta, 'masterball', f, 'a'), 255);
  assert.equal(ballMult(battle, meta, 'greatball', f, 'a'), 1.5);
});

test('objetos equipados en combate: Huevo Suerte, bayas que se gastan y Moneda Amuleto', () => {
  const { save, p } = solo();
  const a = createMon('pikachu', 8), b = createMon('pikachu', 8);
  a.item = 'luckyegg';
  p.team = [a, b];
  const { meta } = startBattle({ id: 'b', kind: 'wild', allies: alliesFor([p]), foes: [createMon('rattata', 10, Math.random, { shiny: false })], zone: 'map.ruta-3' });
  meta.participants = { x: [a.uid, b.uid] };
  awardExp(save, meta, [{ uid: 'x', species: 'rattata', level: 10 }], new Set());
  assert.ok(a.exp > b.exp, 'el que lleva el Huevo Suerte gana más experiencia');
  // Una baya que se ha comido en combate desaparece; un objeto que le han quitado, vuelve.
  a.item = 'sitrusberry'; b.item = 'leftovers';
  finishBattle(save, meta, { winner: 'players', foeSpecies: ['rattata'], results: [
    { uid: a.uid, hp: 10, maxhp: 50, status: '', pp: [], item: '', lastItem: 'sitrusberry' },
    { uid: b.uid, hp: 10, maxhp: 50, status: '', pp: [], item: '', lastItem: '' },
  ] });
  assert.equal(a.item, undefined);
  assert.equal(b.item, 'leftovers');
});

test('Moneda Amuleto: el doble de dinero contra Entrenadores', () => {
  const { save, p } = solo();
  const m = createMon('pikachu', 20);
  m.item = 'amuletcoin';
  p.team = [m];
  const { meta } = startBattle({ id: 'b', kind: 'trainer', allies: alliesFor([p]), foes: [createMon('rattata', 10)], zone: 'map.ruta-3',
    trainer: { id: 't', name: 'Joven', reward: 500, defeat: '...' } });
  const money = p.money;
  finishBattle(save, meta, { winner: 'players', foeSpecies: ['rattata'], results: [] });
  assert.equal(p.money, money + 1000);
});
