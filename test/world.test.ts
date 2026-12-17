// La región completa: historia que se puede terminar, combates obligatorios, bloqueos de la historia,
// obstáculos del campo, gimnasios dobles, Don Prodigio y el paso de partidas antiguas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alliesFor, startBattle } from '../src/server/battle';
import { chooseStarter, finishBattle, interact, setMedals, spottedBy, trade, type Trainer } from '../src/server/game';
import { createMon } from '../src/server/pokemon';
import { cleanSettings, migrate, newSave, withV4Fields } from '../src/server/save';
import { DIRS, MAPS, REGION, canEnter, eventAt, medalFlag, vialUses, warpAt, type Flags } from '../src/shared/content';
import { simulateStory } from '../src/shared/progress';

function solo(map = 'map.pueblo-barajas', x = 14, y = 13) {
  const save = newSave('solo', ['a']);
  const p = withV4Fields({ id: 'a', name: 'Juan', starter: 'starter.planta', x, y, dir: 'down', map } as any, true);
  save.players = [p];
  return { save, p };
}
const allMedals = (): Flags => Object.fromEntries(Array.from({ length: 14 }, (_, i) => [medalFlag(i + 1), true]));

test('la historia se puede terminar: 14 gimnasios en orden, la Liga y Arceus', () => {
  const run = simulateStory();
  assert.deepEqual(run.errors, []);
  for (let i = 1; i <= 14; i++) assert.ok(run.flags[medalFlag(i)]);
  assert.ok(run.flags['trainer.liga.lacre'] && run.flags['legend.arceus']);
  // Antes de la primera medalla hay que hablar con la abuela.
  assert.equal(run.order[0], 'story.robo');
});

test('la región tiene 14 gimnasios, 5 Don Prodigio, la Liga y rutas largas y cortas', () => {
  const maps = Object.values(MAPS);
  const leaders = maps.flatMap((m) => m.events ?? []).filter((e) => e.type === 'trainer' && e.medal !== undefined);
  assert.deepEqual(leaders.map((e) => (e as Trainer).medal).sort((a, b) => a! - b!), [...Array(14).keys()]);
  assert.ok(leaders.every((e) => (e as Trainer).doubles), 'los gimnasios son combates dobles');
  assert.equal(new Set(maps.flatMap((m) => m.events ?? []).filter((e) => e.type === 'trade').map((e) => (e as { id: string }).id)).size, 5);
  const routes = maps.filter((m) => !m.interior && /ruta|cueva|calle/.test(m.id));
  const sizes = routes.map((m) => m.rows.length * m.rows[0].length);
  assert.ok(Math.max(...sizes) > Math.min(...sizes) * 2, 'hay rutas mucho más largas que otras');
});

test('en cada ruta nueva hay entrenadores que no se pueden esquivar (y otros que sí)', () => {
  let optional = 0;
  for (const map of Object.values(MAPS)) {
    if (map.interior || !/^map\.(ruta-([2-9]|1\d|2\d)|cueva-relieve|calle-victoria)$/.test(map.id)) continue;
    const { save, p } = solo(map.id);
    // Con todas las medallas y la historia al día (los atajos de la historia, abiertos).
    Object.assign(save.flags, allMedals(), { 'story.calco': true, 'story.tabla': true });
    const forced = (map.events ?? []).filter((e) => e.type === 'trainer' && /\.o\d$/.test(e.id));
    optional += (map.events ?? []).filter((e) => e.type === 'trainer' && /\.\d$/.test(e.id)).length;
    assert.ok(forced.length >= 1, `${map.id}: sin combates obligatorios`);
    const exits = (map.warps ?? []).filter((w) => w.to !== map.warps![0].to);
    const reach = () => {
      const s = map.spawn[0];
      const seen = new Set([`${s.x},${s.y}`]);
      const q = [[s.x, s.y]];
      for (let i = 0; i < q.length; i++) {
        const [x, y] = q[i];
        for (const [dx, dy] of Object.values(DIRS)) {
          const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
          if (seen.has(k) || !canEnter(map, x, y, nx, ny, save.flags)) continue;
          p.x = nx; p.y = ny;
          if (spottedBy(save, p)) continue;
          seen.add(k); q.push([nx, ny]);
        }
      }
      return exits.some((w) => seen.has(`${w.x},${w.y}`));
    };
    // Los combates de historia de la entrada (rival, Tasadores) también cuentan como vencidos aquí.
    for (const e of map.events ?? []) if (e.type === 'trainer' && !/\.o\d$/.test(e.id)) save.flags[e.id] = true;
    assert.equal(reach(), false, `${map.id}: se llega a la salida sin combatir`);
    for (const e of forced) save.flags[(e as Trainer).id] = true;
    assert.equal(reach(), true, `${map.id}: con los combates ganados se llega a la salida`);
  }
  assert.ok(optional > 10, 'también hay combates opcionales');
});

test('El Comodín: la abuela cuenta el robo y entonces se puede salir del pueblo', () => {
  const { save, p } = solo('map.pueblo-barajas', 13, 2);
  const town = MAPS['map.pueblo-barajas'];
  assert.equal(canEnter(town, 13, 2, 13, 1, save.flags), false, 'Dani corta el paso');
  p.map = 'map.casa-barajas-1'; p.x = 5; p.y = 8; p.dir = 'up';
  const r = interact(save, p, 5, 7);
  assert.ok(r?.changed);
  assert.match(r!.lines.join(' '), /Sindicato Holo/);
  assert.ok(save.flags['story.robo']);
  // Sin Pokémon aún no se sale: la Profesora Valeria da el primero.
  assert.equal(canEnter(town, 13, 2, 13, 1, save.flags), false, 'sin Pokémon no se sale');
  p.team = []; p.box = [];
  p.map = 'map.pueblo-barajas'; p.x = 17; p.y = 5; p.dir = 'up';
  assert.equal(interact(save, p, 17, 4)?.open, 'starter');
  const got = chooseStarter(save, p, 17, 4, 'starter.fuego');
  assert.ok(got.ok, got.lines.join(' '));
  assert.deepEqual(p.team.map((m) => m.species), ['tepig', 'lillipup']);
  assert.equal(canEnter(town, 13, 2, 13, 1, save.flags), true);
  assert.equal(eventAt(town, 13, 1, save.flags), undefined);
});

test('la Profesora da el primer Pokémon con las reglas elegidas al inicio, y en Nuzlocke es al azar', () => {
  const save = newSave('coop', ['a', 'b'], cleanSettings({ nuzlocke: true, soulLink: true }));
  const mk = (id: string) => withV4Fields({ id, name: id, starter: '', team: [], x: 17, y: 5, dir: 'up', map: 'map.pueblo-barajas' } as any, false);
  const a = mk('a'), b = mk('b');
  save.players = [a, b];
  save.flags['story.robo'] = true;
  assert.equal(a.team.length, 0);
  const r = chooseStarter(save, a, 17, 4, '', () => 0);
  assert.ok(r.ok);
  assert.ok(save.settings.nuzlocke && save.settings.soulLink && save.flags['story.reglas']);
  assert.equal(a.team.length, 1, 'en cooperativo, solo el inicial');
  assert.equal(a.team[0].species, 'bulbasaur');
  // El compañero también recibe uno al azar, aunque pida otro.
  assert.ok(chooseStarter(save, b, 17, 4, 'starter.agua', () => 0.99).ok);
  assert.ok(save.settings.nuzlocke);
  assert.equal(b.team[0].species, 'quaxly');
  assert.equal(chooseStarter(save, b, 17, 4, 'starter.agua').ok, false, 'solo uno');
});

test('cooperativo: el salvaje sale solo y, si se captura, los dos reciben uno', () => {
  const save = newSave('coop', ['a', 'b']);
  const a = withV4Fields({ id: 'a', name: 'Ana', starter: 'starter.planta', x: 5, y: 5, dir: 'down', map: 'map.ruta-2' } as any, false);
  const b = withV4Fields({ id: 'b', name: 'Bea', starter: 'starter.fuego', x: 5, y: 5, dir: 'down', map: 'map.ruta-2' } as any, false);
  save.players = [a, b];
  const foe = createMon('pidove', 5, () => 0.5);
  const { meta } = startBattle({ id: 'w', kind: 'wild', allies: alliesFor([a, b]), foes: [foe], zone: 'map.ruta-2' });
  assert.ok(meta.doubles, 'dos contra uno');
  meta.caught.push({ by: 'a', mon: structuredClone(foe) });
  meta.endedByCatch = true;
  finishBattle(save, meta, { winner: 'caught' as never, results: [], foeSpecies: ['pidove'] });
  assert.ok(a.team.some((m) => m.species === 'pidove') && b.team.some((m) => m.species === 'pidove'));
});

test('obstáculos del campo: cortar, nadar, romper rocas y escalar con su medalla', () => {
  const find = (ch: string) => {
    for (const m of Object.values(MAPS)) {
      if (m.interior) continue;
      const key = Object.entries(m.legend).find(([, t]) => t === ch)?.[0];
      if (!key) continue;
      for (let y = 0; y < m.rows.length; y++) {
        const x = m.rows[y].indexOf(key);
        if (x < 0) continue;
        for (const [dx, dy] of Object.values(DIRS)) {
          const t = m.legend[m.rows[y + dy]?.[x + dx] ?? ''];
          if (t === 'grass' || t === 'path' || t === 'tallgrass' || t === 'flowers') return { m, x, y, fx: x + dx, fy: y + dy };
        }
      }
    }
    throw new Error(`no hay ${ch}`);
  };
  for (const [tile, medal] of [['bush', 3], ['rock', 8], ['water', 4], ['climb', 10]] as const) {
    const { m, x, y, fx, fy } = find(tile);
    const flags: Flags = {};
    for (let i = 1; i < medal; i++) flags[medalFlag(i)] = true;
    if (tile !== 'climb' || fx === x) {
      assert.equal(canEnter(m, fx, fy, x, y, flags), false, `${tile} sin la medalla ${medal}`);
      flags[medalFlag(medal)] = true;
      assert.equal(canEnter(m, fx, fy, x, y, flags), true, `${tile} con la medalla ${medal}`);
    }
  }
});

test('gimnasio: combate doble también en solitario, medalla, marcas, MT y Pokévial', () => {
  const { save, p } = solo();
  p.team.push(createMon('pikachu', 20), createMon('eevee', 20), createMon('pidgey', 20));
  setMedals(save, 4);
  const gym = MAPS['map.gimnasio-ciudad-calcomania'];
  const leader = gym.events!.find((e) => e.type === 'trainer' && e.medal === 4) as Trainer;
  const { meta } = startBattle({
    id: 't', kind: 'trainer', allies: alliesFor([p]), foes: leader.team.map((t) => createMon(t.species, t.level)), zone: gym.id,
    trainer: { id: leader.id, name: leader.name, reward: leader.reward, defeat: leader.defeat, medal: leader.medal, prizes: leader.prizes }, doubles: true,
  });
  assert.equal(meta.doubles, true);
  const vials = vialUses(4);
  const lines = finishBattle(save, meta, { winner: 'players', results: [], foeSpecies: [] });
  assert.equal(save.medals, 5);
  assert.ok(save.flags[medalFlag(5)] && save.flags[medalFlag(1)]);
  assert.equal(vialUses(5), vials + 1);
  assert.equal(p.bag['tm.flamethrower'], 1);
  assert.ok(!p.bag.sacredash, 'la Ceniza Sagrada solo en Nuzlocke');
  assert.match(lines.join(' '), /Medalla Tinta/);
});

test('Nuzlocke: cada líder da Cenizas Sagradas según la dificultad (3, 1 o ninguna)', () => {
  const gym = MAPS['map.gimnasio-ciudad-calcomania'];
  const leader = gym.events!.find((e) => e.type === 'trainer' && e.medal === 4) as Trainer;
  for (const [level, ashes] of [['facil', 3], ['normal', 1], ['dificil', 0], [undefined, 0]] as const) {
    const { save, p } = solo();
    save.settings.nuzlocke = true;
    if (level) save.settings.nuzlockeLevel = level;
    p.team.push(createMon('pikachu', 20));
    setMedals(save, 4);
    const { meta } = startBattle({
      id: 't', kind: 'trainer', allies: alliesFor([p]), foes: leader.team.map((t) => createMon(t.species, t.level)), zone: gym.id,
      trainer: { id: leader.id, name: leader.name, reward: leader.reward, defeat: leader.defeat, medal: leader.medal, prizes: leader.prizes }, doubles: true,
    });
    const lines = finishBattle(save, meta, { winner: 'players', results: [], foeSpecies: [] });
    assert.equal(p.bag.sacredash ?? 0, ashes, `Nuzlocke ${level ?? 'de antes'}`);
    assert.equal(lines.some((l) => l.includes('Ceniza Sagrada')), ashes > 0);
  }
});

test('Nuzlocke: la dificultad elegida al inicio sale en las reglas que explica la Profesora', () => {
  const save = newSave('solo', ['a'], cleanSettings({ nuzlocke: true, nuzlockeLevel: 'facil' }));
  const a = withV4Fields({ id: 'a', name: 'a', starter: '', team: [], x: 17, y: 5, dir: 'up', map: 'map.pueblo-barajas' } as any, true);
  save.players = [a];
  save.flags['story.robo'] = true;
  const r = chooseStarter(save, a, 17, 4, '', () => 0);
  assert.ok(r.ok);
  assert.equal(save.settings.nuzlockeLevel, 'facil');
  assert.ok(r.lines.some((l) => /dificultad Fácil/.test(l)));
  assert.ok(r.lines.some((l) => /te da 3/.test(l)));
  assert.equal(cleanSettings({ nuzlocke: true, nuzlockeLevel: 'trampa' }).nuzlockeLevel, 'normal');
  assert.equal(cleanSettings({ nuzlocke: false, nuzlockeLevel: 'facil' }).nuzlockeLevel, undefined);
});

test('Don Prodigio: cambia un Pokémon por el que elijas, al mismo nivel, una vez y sin legendarios', () => {
  const town = MAPS['map.casa-pueblo-brillo-1'];
  const d = town.events!.find((e) => e.type === 'trade')!;
  const { save, p } = solo(town.id, d.x, d.y + 1);
  p.dir = 'up';
  assert.equal(interact(save, p, d.x, d.y)?.open, undefined, 'sin la medalla 2 no hay trato');
  setMedals(save, 2);
  assert.equal(interact(save, p, d.x, d.y)?.open, 'trade');
  const mon = p.team[0];
  const lvl = mon.level, uid = mon.uid;
  assert.equal(trade(save, p, d.x, d.y, uid, 'mewtwo').ok, false);
  const r = trade(save, p, d.x, d.y, uid, 'dragapult');
  assert.ok(r.ok, r.lines.join(' '));
  assert.equal(p.team[0].species, 'dragapult');
  assert.equal(p.team[0].level, lvl);
  assert.equal(p.team[0].uid, uid);
  assert.ok(p.caught.includes('dragapult'));
  assert.equal(trade(save, p, d.x, d.y, uid, 'garchomp').ok, false, 'solo un cambio');
});

test('Arceus aparece tras vencer a Lacre y desaparece al capturarlo', () => {
  const room = MAPS['map.liga-6'];
  const arceus = room.events!.find((e) => e.type === 'legend')!;
  const { save, p } = solo(room.id, arceus.x - 1, arceus.y);
  p.dir = 'right';
  assert.equal(interact(save, p, arceus.x, arceus.y), null);
  save.flags['trainer.liga.lacre'] = true;
  const r = interact(save, p, arceus.x, arceus.y);
  assert.equal(r?.legend?.species, 'arceus');
  const foe = createMon('arceus', 80);
  const { meta } = startBattle({ id: 't', kind: 'wild', allies: alliesFor([p]), foes: [foe], zone: room.id, legend: 'legend.arceus' });
  meta.caught.push({ by: 'a', mon: foe });
  finishBattle(save, meta, { winner: 'caught', results: [], foeSpecies: ['arceus'] });
  assert.ok(save.flags['legend.arceus']);
  assert.ok(p.team.some((m) => m.species === 'arceus'));
  assert.equal(interact(save, p, arceus.x, arceus.y), null);
});

test('partidas antiguas: las medallas pasan a ser marcas y nadie se queda dentro de algo sólido', () => {
  const old = { saveVersion: 4, mode: 'solo', createdAt: 1, savedAt: 1, members: ['a'], players: [], flags: {}, medals: 1, settings: {}, nuzlockeZones: {} };
  const s = migrate(old);
  assert.equal(s.saveVersion, 6);
  assert.ok(s.flags[medalFlag(1)] && s.flags['story.robo']);
  // Cada paso de un mapa lleva a uno que existe y vuelve.
  for (const m of Object.values(MAPS)) for (const w of m.warps ?? []) {
    assert.ok(MAPS[w.to], `${m.id} -> ${w.to}`);
    assert.equal(warpAt(MAPS[w.to], w.tx, w.ty), undefined);
  }
});

test('Naipa tiene al menos 20 rutas, todas en el mapa de la región', () => {
  const rutas = Object.values(MAPS).filter((m) => /^map\.ruta-\d+$/.test(m.id));
  assert.ok(rutas.length >= 20, `solo hay ${rutas.length} rutas`);
  for (const m of rutas) assert.ok(REGION.nodes.some((n) => n.map === m.id), `${m.id} no sale en el mapa`);
});
