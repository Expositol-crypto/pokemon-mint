// Reglas de la partida fuera del motor de combate: menú, objetos, tienda, Centro, Pokévial,
// viaje rápido, entrenadores, experiencia y final de combate (Nuzlocke incluido).
// Código puro sobre el guardado (RoomSave) para poder probarlo con node:test.
import {
  ITEMS, MAPS, MEDALS, PROGRESSION, STARTERS, abilityName, berryFlag, canReach, canTradeFor, condOk, eventAt, holdable, isBlocked, itemName, levelCap,
  medalFlag, moveName, natureName, questStart, sellPrice, shopStock, speciesName, typeName, vialUses, type MapData, type MapEvent, type QuestWant,
} from '../shared/content';
import { Dex } from '@pkmn/sim';
import { nuzlockeLevel, type Dir, type NuzlockeLevel, type PlayerState, type WorldView } from '../shared/protocol';
import { lootOf } from '../shared/loot';
import type { BattleMeta } from './battle';
import {
  canLearnByTM, createMon, currentHp, evolve, expRatio, expYield, gainExp, healFully, isAble, itemEvolution, levelMoves, levelUp, maxHp, maxPP, toView,
  type GrowthEvent, type Mon,
} from './pokemon';
import type { RoomSave, SavedPlayer } from './save';

export type Trainer = Extract<MapEvent, { type: 'trainer' }>;
export type Legend = Extract<MapEvent, { type: 'legend' }>;
export const MAX_TEAM = 6;

export function worldView(save: RoomSave): WorldView {
  return { medals: save.medals, levelCap: levelCap(save.medals), settings: save.settings, flags: save.flags, lootSeed: save.lootSeed ?? null };
}

export function playerState(save: RoomSave, p: SavedPlayer): PlayerState {
  const cap = levelCap(save.medals);
  const tms = Object.keys(p.bag).filter((id) => ITEMS[id]?.kind === 'tm' && p.bag[id] > 0);
  const view = (m: Mon) => ({ ...toView(m, cap), tmOk: tms.filter((id) => tmCompat(m, id) === 'si') });
  return {
    team: p.team.map(view),
    box: p.box.map(view),
    graveyard: p.graveyard.map((m) => toView(m, cap)),
    bag: p.bag,
    money: p.money,
    seen: p.seen,
    caught: p.caught,
    vial: { uses: p.vial, max: vialUses(save.medals) },
    expShare: p.expShare,
    visited: p.visited,
    repel: p.repel ?? 0,
  };
}

const nameOf = (m: Mon) => m.nickname || speciesName(m.species);

export function growthLines(m: Mon, events: GrowthEvent[]): string[] {
  const out: string[] = [];
  for (const e of events) {
    if (e.kind === 'level') out.push(`¡${nameOf(m)} ha subido al nivel ${e.level}!`);
    if (e.kind === 'learn') out.push(`¡${nameOf(m)} ha aprendido ${moveName(e.move)}!`);
    if (e.kind === 'wants') out.push(`${nameOf(m)} quiere aprender ${moveName(e.move)}. Enséñaselo desde Menú > Pokémon > Recordar movimientos.`);
    if (e.kind === 'evolve') out.push(`¡Enhorabuena! ¡Tu ${speciesName(e.from)} ha evolucionado a ${speciesName(e.to)}!`);
  }
  return out;
}

function addUnique(list: string[], v: string) {
  if (!list.includes(v)) list.push(v);
}

function findMon(p: SavedPlayer, uid: string): { mon: Mon; where: 'team' | 'box' | 'graveyard' } | null {
  for (const where of ['team', 'box', 'graveyard'] as const) {
    const mon = p[where].find((m) => m.uid === uid);
    if (mon) return { mon, where };
  }
  return null;
}

export function findMonAnywhere(save: RoomSave, uid: string): { player: SavedPlayer; mon: Mon } | null {
  for (const player of save.players) {
    const mon = player.team.find((m) => m.uid === uid) ?? player.box.find((m) => m.uid === uid);
    if (mon) return { player, mon };
  }
  return null;
}

// ---------------------------------------------------------------- objetos fuera de combate

export interface Result { ok: boolean; lines: string[] }
const no = (line: string): Result => ({ ok: false, lines: [line] });

/** Saca a un Pokémon del cementerio, curado, al equipo (o a la Caja si está lleno). */
function revive(p: SavedPlayer, m: Mon) {
  m.dead = false;
  healFully(m);
  p.graveyard = p.graveyard.filter((x) => x !== m);
  (p.team.length < MAX_TEAM ? p.team : p.box).push(m);
}

/** Usa un objeto fuera de combate. `count`: varios a la vez (Caramelos Raros: sube varios niveles de golpe). */
export function useItem(save: RoomSave, p: SavedPlayer, item: string, uid: string, arg?: number, count = 1): Result {
  const def = ITEMS[item];
  if (!def || (p.bag[item] ?? 0) <= 0) return no('No te quedan.');
  const found = findMon(p, uid);
  if (!found) return no('Ese Pokémon no está.');
  const m = found.mon;
  const name = nameOf(m);
  if (def.kind === 'tm') return teachTM(p, m, item, arg);
  if (def.kind === 'expshare') return no('Actívalo o desactívalo desde la Mochila.');
  if (def.kind === 'held') return holdItem(p, uid, item);
  if (def.kind === 'battle') return no('Ese objeto solo se puede usar en combate.');
  if (def.kind === 'valuable') return no('No sirve para nada... pero en las tiendas lo compran bien.');
  if (def.kind === 'repel' || def.kind === 'escape') return no('Úsalo desde la Mochila, sin elegir Pokémon.');
  if (def.kind === 'sacredash') {
    if (!m.dead) return no('Solo sirve con un Pokémon caído en el Nuzlocke.');
    const lines = [`¡${name} ha vuelto a la vida gracias a la Ceniza Sagrada!`];
    revive(p, m);
    // Soul Link: la pareja cayó con él y vuelve con él (si no, quedarían unidos a un Pokémon caído).
    if (save.settings.soulLink && m.linked) {
      for (const o of save.players) {
        const mate = o.graveyard.find((x) => x.uid === m.linked);
        if (mate) { revive(o, mate); lines.push(`Soul Link: ${nameOf(mate)} de ${o.name} vuelve también.`); }
      }
    }
    return consume(p, item, lines);
  }
  if (m.dead) return no(`${name} ya no puede luchar (Nuzlocke).`);
  const hp = currentHp(m), max = maxHp(m);
  switch (def.kind) {
    case 'heal': {
      if (hp <= 0) return no(`${name} está debilitado. Usa un Revivir.`);
      if (hp >= max && !(def.cure && m.status)) return no('No tendría ningún efecto.');
      m.hp = def.hp ? Math.min(max, hp + def.hp) : max;
      if (def.cure) m.status = '';
      return consume(p, item, [m.hp > hp ? `${name} ha recuperado ${m.hp - hp} PS.` : `${name} se ha curado.`]);
    }
    case 'status':
      if (!m.status || !def.list?.includes(m.status)) return no('No tendría ningún efecto.');
      m.status = '';
      return consume(p, item, [`${name} se ha curado.`]);
    case 'revive':
      if (hp > 0) return no('No tendría ningún efecto.');
      m.hp = Math.max(1, Math.floor(max * (def.fraction ?? 0.5)));
      m.status = '';
      return consume(p, item, [`¡${name} se ha recuperado!`]);
    case 'pp': {
      const targets = def.all ? m.moves : [m.moves[arg ?? 0]].filter(Boolean);
      if (!targets.some((x) => x.pp < maxPP(x.id))) return no('No tendría ningún efecto.');
      for (const mv of targets) mv.pp = Math.min(maxPP(mv.id), mv.pp + (def.pp ?? 10));
      return consume(p, item, [`${name} ha recuperado PP.`]);
    }
    case 'level': {
      const cap = levelCap(save.medals);
      if (m.level >= cap) return no(`${name} ha alcanzado el tope de nivel (${cap}). Consigue más medallas para subirlo.`);
      const want = Math.max(1, Math.min(100, Math.floor(Number(count) || 1)));
      const events: GrowthEvent[] = [];
      let used = 0;
      while (used < want && m.level < cap && (ITEMS[item].infinite || (p.bag[item] ?? 0) > 0)) {
        events.push(...levelUp(m));
        consume(p, item, []);
        used++;
      }
      // Varios niveles seguidos: un solo aviso con el nivel final (los movimientos y evoluciones, todos).
      const last = events.filter((e) => e.kind === 'level').pop();
      const lines = growthLines(m, events.filter((e) => e.kind !== 'level' || e === last));
      if (used > 1) lines.unshift(`Has usado ${itemName(item)} ×${used}.`);
      if (m.level >= cap && used < want) lines.push(`${nameOf(m)} ha llegado al tope de nivel (${cap}).`);
      return { ok: true, lines };
    }
    case 'evolution': {
      const to = itemEvolution(m, item);
      if (!to) return no('No tendría ningún efecto.');
      return consume(p, item, growthLines(m, evolve(m, to)));
    }
    case 'nature':
      if (m.nature === def.nature) return no('Ya tiene esa naturaleza.');
      m.nature = def.nature!;
      return consume(p, item, [`${name} ahora tiene naturaleza ${natureName(m.nature)}.`]);
    case 'iv': {
      const keys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
      if (def.all) keys.forEach((k) => { m.ivs[k] = 31; });
      else m.ivs[keys[Math.max(0, Math.min(5, arg ?? 0))]] = 31;
      return consume(p, item, [`¡${name} se ha hecho más fuerte!`]);
    }
    case 'ev': {
      // Vitaminas (+10) y bayas que los bajan (−10): como mucho 252 por característica y 510 en total.
      const k = def.stat!;
      const amount = def.amount ?? 10;
      const total = Object.values(m.evs).reduce((a, b) => a + b, 0);
      const before = m.evs[k];
      m.evs[k] = amount > 0 ? Math.min(252, before + Math.min(amount, 510 - total)) : Math.max(0, before + amount);
      if (m.evs[k] === before) return no('No tendría ningún efecto.');
      const was = maxHp(m);
      if (k === 'hp' && m.hp >= 0) m.hp = Math.max(1, Math.min(maxHp(m), m.hp + maxHp(m) - was));
      return consume(p, item, [`${name}: ${STAT_NAMES[k]} base ${amount > 0 ? 'ha subido' : 'ha bajado'}.`]);
    }
    case 'ability': {
      const abil = Dex.species.get(m.species).abilities as unknown as Record<string, string | undefined>;
      const ids = { a: Dex.toID(abil['0'] ?? ''), b: Dex.toID(abil['1'] ?? ''), h: Dex.toID(abil['H'] ?? '') };
      const cur = Dex.toID(m.ability || ids.a);
      let to = '';
      if (def.all) {
        if (!ids.h) return no(`${name} no tiene habilidad oculta.`);
        to = cur === ids.h ? ids.a : ids.h;
      } else {
        if (cur === ids.h && ids.h !== ids.a) return no(`${name} tiene su habilidad oculta: para cambiarla hace falta un Parche Habilidad.`);
        if (!ids.b || ids.b === ids.a) return no(`${name} solo tiene una habilidad normal.`);
        to = cur === ids.a ? ids.b : ids.a;
      }
      m.ability = to;
      return consume(p, item, [`¡${name} ahora tiene la habilidad ${abilityName(to)}!`]);
    }
    default:
      return no('Eso no se puede usar ahora.');
  }
}

/** Enseña el movimiento de una MT. Las MT no se gastan (como desde Negro/Blanco). `replace`: hueco a olvidar. */
function teachTM(p: SavedPlayer, m: Mon, item: string, replace?: number): Result {
  const move = ITEMS[item].move!;
  const name = nameOf(m);
  if (m.dead) return no(`${name} ya no puede luchar (Nuzlocke).`);
  if (!canLearnByTM(m.species, move)) return no(`${name} no puede aprender ${moveName(move)}.`);
  if (m.moves.some((x) => x.id === move)) return no(`${name} ya conoce ${moveName(move)}.`);
  if (m.moves.length < 4) {
    m.moves.push({ id: move, pp: maxPP(move) });
    return { ok: true, lines: [`¡${name} ha aprendido ${moveName(move)}!`] };
  }
  if (replace === undefined || replace < 0 || replace > 3) return no('Elige qué movimiento olvidar.');
  const old = m.moves[replace].id;
  m.moves[replace] = { id: move, pp: maxPP(move) };
  return { ok: true, lines: [`1, 2 y... ¡Puf! ${name} ha olvidado ${moveName(old)}.`, `¡Y ha aprendido ${moveName(move)}!`] };
}

/** ¿Puede aprender la MT? (para marcarlo en la pantalla del equipo). */
export function tmCompat(m: Mon, item: string): 'si' | 'no' | 'ya' {
  const move = ITEMS[item]?.move;
  if (!move) return 'no';
  if (m.moves.some((x) => x.id === move)) return 'ya';
  return canLearnByTM(m.species, move) ? 'si' : 'no';
}

const STAT_NAMES = { hp: 'PS', atk: 'Ataque', def: 'Defensa', spa: 'At. Esp.', spd: 'Def. Esp.', spe: 'Velocidad' } as const;

/** Equipa un objeto a un Pokémon (el que llevaba vuelve a la Mochila) o se lo quita (`item` null). */
export function holdItem(p: SavedPlayer, uid: string, item: string | null): Result {
  const found = findMon(p, uid);
  if (!found || found.where === 'graveyard') return no('Ese Pokémon no está.');
  const m = found.mon;
  const name = nameOf(m);
  if (!item) {
    if (!m.item) return no(`${name} no lleva ningún objeto.`);
    const old = m.item;
    delete m.item;
    p.bag[old] = (p.bag[old] ?? 0) + 1;
    return { ok: true, lines: [`Le has quitado ${itemName(old)} a ${name} y lo has guardado en la Mochila.`] };
  }
  if (!holdable(item)) return no('Ese objeto no se puede equipar.');
  if ((p.bag[item] ?? 0) <= 0) return no('No te quedan.');
  if (m.item === item) return no(`${name} ya lleva ${itemName(item)}.`);
  const lines: string[] = [];
  if (m.item) { p.bag[m.item] = (p.bag[m.item] ?? 0) + 1; lines.push(`${name} llevaba ${itemName(m.item)}: lo has guardado en la Mochila.`); }
  consume(p, item, []);
  m.item = item;
  lines.push(`${name} lleva ahora ${itemName(item)}.`);
  return { ok: true, lines };
}

/** Vende objetos de la Mochila (los objetos clave, las MT y los infinitos no se venden). */
export function sell(p: SavedPlayer, item: string, qty: number): Result {
  const price = sellPrice(item);
  const n = Math.floor(qty);
  if (!price) return no('Eso no lo compramos, lo siento.');
  if (!(n >= 1 && n <= (p.bag[item] ?? 0))) return no('No tienes tantos.');
  p.bag[item] -= n;
  if (p.bag[item] <= 0) delete p.bag[item];
  p.money += price * n;
  return { ok: true, lines: [`Has vendido ${n} × ${itemName(item)} por ${price * n} ₽.`] };
}

/** Repelente: durante unos pasos no salen salvajes más débiles que el primero del equipo. */
export function useRepel(p: SavedPlayer, item: string): Result {
  const def = ITEMS[item];
  if (!def || def.kind !== 'repel' || (p.bag[item] ?? 0) <= 0) return no('No te quedan.');
  p.repel = def.steps ?? 100;
  return consume(p, item, [`Has usado ${itemName(item)}. Los Pokémon salvajes débiles no se acercarán durante ${p.repel} pasos.`]);
}

/** ¿Se puede usar una Cuerda Huida aquí? (en cuevas y rutas, no en pueblos ni dentro de los edificios). */
export function canEscape(map: MapData | undefined): boolean {
  if (!map || map.interior) return false;
  return map.theme === 'cave' || /^map\.(ruta-|calle-victoria)/.test(map.id);
}

function consume(p: SavedPlayer, item: string, lines: string[]): Result {
  if (ITEMS[item]?.infinite) return { ok: true, lines };
  p.bag[item] = (p.bag[item] ?? 0) - 1;
  if (p.bag[item] <= 0) delete p.bag[item];
  return { ok: true, lines };
}

export function learnMove(p: SavedPlayer, uid: string, move: string, replace: number): Result {
  const found = findMon(p, uid);
  if (!found || found.mon.dead) return no('Ese Pokémon no está.');
  const m = found.mon;
  if (!levelMoves(m.species, m.level).some((x) => x.move === move)) return no('No puede aprender ese movimiento.');
  if (m.moves.some((x) => x.id === move)) return no('Ya lo conoce.');
  if (m.moves.length < 4) m.moves.push({ id: move, pp: maxPP(move) });
  else if (replace >= 0 && replace < 4) {
    const old = m.moves[replace].id;
    m.moves[replace] = { id: move, pp: maxPP(move) };
    return { ok: true, lines: [`${nameOf(m)} ha olvidado ${moveName(old)} y ha aprendido ${moveName(move)}.`] };
  } else return no('Elige qué movimiento olvidar.');
  return { ok: true, lines: [`¡${nameOf(m)} ha aprendido ${moveName(move)}!`] };
}

export function reorder(p: SavedPlayer, from: number, to: number): boolean {
  if (from === to || !p.team[from] || !p.team[to]) return false;
  [p.team[from], p.team[to]] = [p.team[to], p.team[from]];
  return true;
}

/** Pasa un Pokémon del equipo a la Caja o al revés. */
/**
 * Pasa un Pokémon del equipo a la Caja o al revés. Con Soul Link, su pareja del compañero va con él
 * (si uno se guarda en la Caja, el otro también; si sale, salen los dos).
 */
export function toggleBox(p: SavedPlayer, uid: string, save?: RoomSave): Result {
  const m = [...p.team, ...p.box].find((x) => x.uid === uid);
  if (!m) return no('Ese Pokémon no está.');
  const toBox = p.team.includes(m);
  const mate = save?.settings.soulLink && m.linked ? findMonAnywhere(save, m.linked) : null;
  const moves: [SavedPlayer, Mon][] = [[p, m]];
  if (mate && mate.player !== p && mate.player.team.includes(mate.mon) === toBox) moves.push([mate.player, mate.mon]);
  for (const [who, mon] of moves) {
    if (toBox && !who.team.filter((x) => x !== mon).some(isAble)) {
      return no(who === p ? 'Tienes que llevar al menos un Pokémon que pueda luchar.' : `Soul Link: ${who.name} se quedaría sin Pokémon para luchar.`);
    }
    if (!toBox && who.team.length >= MAX_TEAM) return no(who === p ? 'Tu equipo está lleno (6 Pokémon).' : `Soul Link: el equipo de ${who.name} está lleno.`);
  }
  for (const [who, mon] of moves) {
    if (toBox) { who.team.splice(who.team.indexOf(mon), 1); who.box.push(mon); }
    else { who.box.splice(who.box.indexOf(mon), 1); who.team.push(mon); }
  }
  const lines = moves.length > 1 ? [`Soul Link: ${nameOf(moves[1][1])} de ${moves[1][0].name} ${toBox ? 'va también a la Caja' : 'sale también de la Caja'}.`] : [];
  return { ok: true, lines };
}

/** Compra en una tienda. Lo que vende depende de la tienda y de las medallas. Por cada 10 Balls, una Honor Ball de regalo. */
export function buy(p: SavedPlayer, item: string, qty: number, shop = 'centro', medals = 0): Result {
  const def = ITEMS[item];
  const n = Math.floor(qty);
  if (!def || !shopStock(shop, medals).items.includes(item) || !(n >= 1 && n <= 99)) return no('Eso no se vende aquí.');
  const cost = def.price * n;
  if (p.money < cost) return no('No tienes suficiente dinero.');
  p.money -= cost;
  p.bag[item] = (p.bag[item] ?? 0) + n;
  const lines = [`Has comprado [[${n} × ${itemName(item)}]] por ${cost} ₽.`];
  const bonus = def.kind === 'ball' ? Math.floor(n / 10) : 0;
  if (bonus > 0) {
    p.bag.premierball = (p.bag.premierball ?? 0) + bonus;
    lines.push(`¡Y de regalo, [[${bonus > 1 ? `${bonus} × ` : ''}${itemName('premierball')}]]!`);
  }
  return { ok: true, lines };
}

export function useVial(p: SavedPlayer): Result {
  if (p.vial <= 0) return no('El Pokévial está vacío. Rellénalo en un Centro Pokémon.');
  p.vial--;
  p.team.forEach(healFully);
  return { ok: true, lines: [`¡Tus Pokémon se han recuperado! Al Pokévial le quedan ${p.vial} usos.`] };
}

export function healAtCenter(save: RoomSave, p: SavedPlayer, map: MapData) {
  p.team.forEach(healFully);
  p.box.forEach(healFully);
  p.vial = vialUses(save.medals);
  const hp = map.healPoint ?? map.spawn[0];
  p.lastHeal = { map: map.id, x: hp.x, y: hp.y };
}

// ---------------------------------------------------------------- mapa

export const DELTA: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function canTravel(p: SavedPlayer, mapId: string): boolean {
  return !!MAPS[mapId]?.flyPoint && p.visited.includes(mapId);
}

/** Entrenador que ve al jugador en su casilla actual (y aún no ha sido derrotado). */
export function spottedBy(save: RoomSave, p: SavedPlayer): Trainer | null {
  const map = MAPS[p.map];
  for (const e of map?.events ?? []) {
    if (e.type !== 'trainer' || e.sight <= 0 || save.flags[e.id] || !condOk(e.if, save.flags)) continue;
    const [dx, dy] = DELTA[e.dir];
    for (let i = 1; i <= e.sight; i++) {
      const x = e.x + dx * i, y = e.y + dy * i;
      if (x === p.x && y === p.y) return e;
      if (isBlocked(map, x, y, save.flags)) break;
    }
  }
  return null;
}

export interface Interaction { lines: string[]; open?: 'shop' | 'pc' | 'trade' | 'starter'; shop?: string; trainer?: Trainer; legend?: Legend; changed?: boolean }

/** Medallas conseguidas: el número y una marca por medalla (las condiciones de los mapas usan las marcas). */
export function setMedals(save: RoomSave, n: number) {
  save.medals = Math.max(save.medals, n);
  for (let i = 1; i <= save.medals; i++) save.flags[medalFlag(i)] = true;
}

/** Hablar con alguien, leer un cartel, entrar en el Centro o recoger un objeto. */
/** Nombre de un objeto con su cantidad, resaltado (entre [[ ]] el cliente lo pinta de otro color). */
const itemsText = (item: string, qty: number) => `[[${qty > 1 ? `${qty} × ` : ''}${itemName(item)}]]`;
const pocketOf = (item: string) => (ITEMS[item]?.kind === 'tm' ? 'el bolsillo de MT' : ITEMS[item]?.kind === 'quest' ? 'Objetos clave' : 'la Mochila');

/** ¿Cumple el jugador lo que pide la misión? (sin entregar nada todavía) */
export function questMet(want: QuestWant, save: RoomSave, p: SavedPlayer): boolean {
  if (want.item && (p.bag[want.item] ?? 0) < (want.qty ?? 1)) return false;
  if (want.species && !p.team.some((m) => want.species!.includes(m.species))) return false;
  if (want.type && !p.team.some((m) => Dex.species.get(m.species).types.includes(want.type!))) return false;
  if (want.flag && ![want.flag].flat().every((f) => save.flags[f])) return false;
  if (want.caught && p.caught.length < want.caught) return false;
  return true;
}

/** Lo que dice una misión que aún no se ha cumplido: la pista y, si hace falta, lo que falta. */
function questMissing(want: QuestWant, save: RoomSave, p: SavedPlayer): string[] {
  const out: string[] = [];
  if (want.item) {
    const have = p.bag[want.item] ?? 0, need = want.qty ?? 1;
    if (have < need) out.push(`(Tienes ${have} de ${need} × ${itemName(want.item)}.)`);
  }
  if (want.caught && p.caught.length < want.caught) out.push(`(Has capturado ${p.caught.length} de ${want.caught} especies.)`);
  if (want.type && !p.team.some((m) => Dex.species.get(m.species).types.includes(want.type!))) out.push(`(Hace falta un Pokémon de tipo ${typeName(want.type)} en el equipo.)`);
  return out;
}

/** Da un Pokémon de regalo al jugador (al equipo o, si está lleno, a la Caja). */
function giftMon(save: RoomSave, p: SavedPlayer, species: string, level: number): string[] {
  const mon = createMon(species, Math.min(level, levelCap(save.medals)), Math.random, { shiny: false });
  mon.zone = p.map;
  addUnique(p.seen, species); addUnique(p.caught, species);
  const lines = [`¡${p.name} ha recibido a [[${nameOf(mon)}]]!`];
  if (p.team.length < MAX_TEAM) p.team.push(mon);
  else { p.box.push(mon); lines.push(`${nameOf(mon)} se ha enviado a la Caja.`); }
  return lines;
}

export function interact(save: RoomSave, p: SavedPlayer, x: number, y: number): Interaction | null {
  const map = MAPS[p.map];
  if (!map || !canReach(map, p.x, p.y, x, y, save.flags)) return null;
  const e = eventAt(map, x, y, save.flags);
  if (!e) return null;
  // Hablar con alguien puede hacer avanzar la historia.
  let changed = false;
  if (e.sets && e.type !== 'trainer' && !save.flags[e.sets]) { save.flags[e.sets] = true; changed = true; }
  switch (e.type) {
    case 'sign': return { lines: e.text.split('\n'), changed };
    case 'npc': return { lines: e.text.split('\n'), changed };
    case 'starter':
      if (p.team.length || p.box.length) return { lines: e.after.split('\n'), changed };
      return { lines: e.text.split('\n'), open: 'starter', changed };
    case 'trade': {
      if (save.flags[`${e.id}.${p.id}`]) return { lines: e.after.split('\n'), changed };
      return { lines: e.text.split('\n'), open: 'trade', changed };
    }
    case 'legend':
      if (save.flags[e.id]) return null;
      return { lines: e.text.split('\n'), legend: e, changed };
    case 'gift': {
      // Cada jugador recibe el regalo una vez (en cooperativo, los dos).
      const flag = `${e.id}.${p.id}`;
      if (save.flags[flag]) return { lines: e.after.split('\n') };
      save.flags[flag] = true;
      p.bag[e.item] = (p.bag[e.item] ?? 0) + e.qty;
      // Entre [[ ]]: el cliente lo pinta de otro color (lo que se guarda en la Mochila).
      const what = `[[${e.qty > 1 ? `${e.qty} × ` : ''}${itemName(e.item)}]]`;
      const pocket = ITEMS[e.item]?.kind === 'tm' ? 'el bolsillo de MT' : 'la Mochila';
      return { lines: [...e.text.split('\n'), `¡${p.name} ha recibido ${what}!`, `${p.name} ha guardado ${what} en ${pocket}.`, ...e.after.split('\n')], changed: true };
    }
    case 'heal':
      healAtCenter(save, p, map);
      return { lines: [...e.text.split('\n'), '¡Tus Pokémon están como nuevos y el Pokévial está lleno!'], changed: true };
    case 'shop': return { lines: e.text.split('\n'), open: 'shop', shop: e.shop ?? 'centro', changed };
    case 'pc': return { lines: e.text.split('\n'), open: 'pc', changed };
    case 'item': {
      if (save.flags[e.id]) return null;
      save.flags[e.id] = true;
      // Lo que hay dentro depende de la partida (src/shared/loot.ts). En cooperativo, los dos lo reciben.
      const got = lootOf(e, save.lootSeed);
      for (const q of save.players) q.bag[got.item] = (q.bag[got.item] ?? 0) + got.qty;
      const who = save.players.length > 1 ? 'Habéis encontrado' : 'Has encontrado';
      return { lines: [`¡${who} [[${got.qty > 1 ? `${got.qty} × ` : ''}${itemName(got.item)}]]!`], changed: true };
    }
    case 'trainer':
      if (save.flags[e.id]) return { lines: [e.defeat] };
      return { lines: [e.intro], trainer: e };
    case 'berry': {
      // Un árbol da fruto una vez al día; en cooperativo, las bayas son para los dos.
      const flag = berryFlag(e.id);
      if (save.flags[flag]) return { lines: [`Es un árbol de ${itemName(e.berry)}.`, 'Ya no le quedan bayas. Mañana volverá a dar fruto.'] };
      for (const k of Object.keys(save.flags)) if (k.startsWith(`${e.id}@`)) delete save.flags[k];
      save.flags[flag] = true;
      for (const q of save.players) q.bag[e.berry] = (q.bag[e.berry] ?? 0) + e.qty;
      const who = save.players.length > 1 ? 'Habéis cogido' : 'Has cogido';
      return { lines: [`¡Es un árbol de ${itemName(e.berry)}!`, `¡${who} ${itemsText(e.berry, e.qty)}!`, 'Mañana volverá a dar fruto.'], changed: true };
    }
    case 'quest': {
      if (save.flags[e.id]) return { lines: e.after.split('\n'), changed };
      if (!save.flags[questStart(e.id)]) {
        save.flags[questStart(e.id)] = true;
        const lines = [...e.text.split('\n')];
        if (e.give) {
          p.bag[e.give.item] = (p.bag[e.give.item] ?? 0) + e.give.qty;
          lines.push(`¡${p.name} ha recibido ${itemsText(e.give.item, e.give.qty)}!`, `${p.name} ha guardado ${itemsText(e.give.item, e.give.qty)} en ${pocketOf(e.give.item)}.`);
        }
        lines.push(`Nueva misión: [[${e.title}]]. (Mira el diario en Menú > Misiones.)`);
        return { lines, changed: true };
      }
      if (!questMet(e.want, save, p)) return { lines: [...e.hint.split('\n'), ...questMissing(e.want, save, p)], changed };
      // Cumplida: se entrega lo pedido y cada jugador recibe la recompensa.
      if (e.want.item) p.bag[e.want.item] -= e.want.qty ?? 1;
      save.flags[e.id] = true;
      const lines = [...e.done.split('\n')];
      if (e.want.item) lines.push(`${p.name} ha entregado ${itemsText(e.want.item, e.want.qty ?? 1)}.`);
      const r = e.reward;
      for (const q of save.players) {
        if (r.item) q.bag[r.item] = (q.bag[r.item] ?? 0) + (r.qty ?? 1);
        if (r.money) q.money += r.money;
        if (r.species) lines.push(...giftMon(save, q, r.species, r.level ?? 10));
      }
      const all = save.players.length > 1 ? 'Cada uno recibe' : `${p.name} recibe`;
      if (r.item) lines.push(`¡${all} ${itemsText(r.item, r.qty ?? 1)}!`);
      if (r.money) lines.push(`¡${all} [[${r.money} ₽]]!`);
      lines.push(`¡Misión cumplida: [[${e.title}]]!`, ...e.after.split('\n'));
      return { lines, changed: true };
    }
    case 'questStep': {
      const flag = `${e.quest}.${e.step}`;
      if (save.flags[flag]) return { lines: e.after.split('\n'), changed };
      if (!save.flags[questStart(e.quest)] || save.flags[e.quest]) return e.before ? { lines: e.before.split('\n'), changed } : null;
      if (e.take && (p.bag[e.take.item] ?? 0) < e.take.qty) return { lines: (e.need ?? e.before ?? '...').split('\n'), changed };
      const lines = [...e.text.split('\n')];
      if (e.take) { p.bag[e.take.item] -= e.take.qty; lines.push(`${p.name} ha entregado ${itemsText(e.take.item, e.take.qty)}.`); }
      if (e.give) {
        p.bag[e.give.item] = (p.bag[e.give.item] ?? 0) + e.give.qty;
        lines.push(`¡${p.name} ha recibido ${itemsText(e.give.item, e.give.qty)}!`, `${p.name} ha guardado ${itemsText(e.give.item, e.give.qty)} en ${pocketOf(e.give.item)}.`);
      }
      save.flags[flag] = true;
      return { lines, changed: true };
    }
  }
}


export function trainerTeam(save: RoomSave, t: Trainer, rand = Math.random): Mon[] {
  const diff = PROGRESSION.difficulty[save.settings.difficulty] ?? PROGRESSION.difficulty.normal;
  const base = t.team.map((x) => ({ ...x, level: Math.min(100, x.level + diff.levelBonus) }));
  for (let i = 0; i < diff.extraMons && base.length < 6; i++) base.push({ ...t.team[i % t.team.length], level: base[i % base.length].level });
  return base.map((x) => createMon(x.species, x.level, rand, { moves: x.moves, shiny: false }));
}

// ---------------------------------------------------------------- experiencia y final de combate

/** Lo que awardExp necesita del combate en marcha para subir de nivel dentro de él. */
export type GrowHook = (uid: string, level: number, moves: { id: string; pp: number }[]) => { hp: number; maxhp: number; before: number[]; after: number[] } | null;

/**
 * Reparte experiencia por rivales derrotados (participantes completos; Repartir Experiencia a una
 * parte). Con `grow` (combate en marcha) devuelve líneas del registro: la barra de experiencia se
 * llena, el Pokémon sube de nivel en el propio combate con sus nuevas características, y las
 * evoluciones esperan al final del combate como en los juegos.
 */
export function awardExp(save: RoomSave, meta: BattleMeta, defeated: { uid: string; species: string; level: number }[], faintedAllies: Set<string>, grow?: GrowHook): string[] {
  const lines: string[] = [];
  const msg = (t: string) => lines.push(grow ? `|-message|${t}` : t);
  const cap = levelCap(save.medals);
  const involved = save.players.filter((p) => Object.values(meta.owners).includes(p.id));
  for (const d of defeated) {
    const share = new Map<string, number>();
    for (const u of meta.participants[d.uid] ?? []) if (!faintedAllies.has(u)) share.set(u, 1);
    let shared = false;
    for (const p of involved) {
      if (!p.expShare) continue;
      for (const m of p.team) if (!share.has(m.uid) && !faintedAllies.has(m.uid) && isAble(m)) { share.set(m.uid, PROGRESSION.expShareFraction); shared = true; }
    }
    let sharedSaid = false;
    for (const [uid, frac] of share) {
      const found = findMonAnywhere(save, uid);
      if (!found || found.mon.dead) continue;
      const m = found.mon;
      if (frac < 1 && !sharedSaid && shared) { msg('¡El resto del equipo recibe experiencia gracias al Repartir Experiencia!'); sharedSaid = true; }
      const egg = m.item === 'luckyegg' ? 1.5 : 1;
      const amount = Math.max(1, Math.floor(expYield(d.species, d.level, m.level, meta.kind === 'trainer') * frac * egg));
      let ratio = expRatio(m);
      const { gained, events } = gainExp(m, amount, cap);
      if (gained > 0) msg(`¡${nameOf(m)} ha ganado ${gained} puntos de experiencia!`);
      else if (frac === 1 && m.level >= cap) msg(`${nameOf(m)} está en el tope de nivel (${cap}).`);
      if (!grow) { lines.push(...growthLines(m, events)); continue; }
      for (const e of events) {
        if (e.kind === 'level') {
          lines.push(`|mint-exp|${uid}|${ratio}|1`);
          ratio = 0;
          const g = grow(uid, e.level, m.moves);
          if (g) lines.push(`|mint-level|${uid}|${e.level}|${g.hp}|${g.maxhp}|${g.before.join(',')}|${g.after.join(',')}`);
          msg(`¡${nameOf(m)} ha subido al nivel ${e.level}!`);
        } else if (e.kind === 'evolve') {
          (meta.after ??= []).push(...growthLines(m, [e]));
        } else {
          if (e.kind === 'learn') grow(uid, m.level, m.moves);
          msg(growthLines(m, [e])[0]);
        }
      }
      if (gained > 0) lines.push(`|mint-exp|${uid}|${ratio}|${expRatio(m)}`);
    }
  }
  return lines;
}

export interface EndInfo {
  winner: 'players' | 'wild' | 'fled' | 'caught';
  results: { uid: string; hp: number; maxhp: number; status: string; pp: number[]; item?: string; lastItem?: string }[];
  foeSpecies: string[];
}

/** Aplica el resultado del combate al guardado. Devuelve los mensajes para mostrar. */
export function finishBattle(save: RoomSave, meta: BattleMeta, end: EndInfo): string[] {
  const lines: string[] = [...(meta.after ?? [])];
  meta.after = [];
  const involved = save.players.filter((p) => Object.values(meta.owners).includes(p.id));
  const caughtBefore = new Map(involved.map((p) => [p.id, new Set(p.caught)]));

  // Vida, estado y PP tal como acabaron.
  for (const r of end.results) {
    const found = findMonAnywhere(save, r.uid);
    if (!found) continue;
    const m = found.mon;
    const max = maxHp(m);
    m.hp = r.hp <= 0 ? 0 : Math.max(1, Math.min(max, r.hp + (max - r.maxhp)));
    m.status = r.hp <= 0 ? '' : r.status;
    r.pp.forEach((pp, i) => { if (m.moves[i]) m.moves[i].pp = Math.min(maxPP(m.moves[i].id), pp); });
    // Objeto equipado: si lo ha gastado (una baya, una Banda Focus...) desaparece; si se lo han quitado, vuelve.
    if (m.item && r.item !== undefined && !r.item && r.lastItem === Dex.toID(m.item)) {
      lines.push(`${nameOf(m)} ha gastado su ${itemName(m.item)}.`);
      delete m.item;
    }
  }
  for (const p of involved) for (const s of end.foeSpecies) addUnique(p.seen, s);

  // Cooperativo: el salvaje es de los dos. Quien no lo ha capturado recibe uno igual (mismo nivel y
  // zona, con su propia naturaleza y características), y en el Soul Link quedan unidos.
  if (meta.kind === 'wild' && involved.length > 1) {
    for (const c of [...meta.caught]) {
      for (const p of involved) {
        if (meta.caught.some((x) => x.by === p.id)) continue;
        const twin = createMon(c.mon.species, c.mon.level, Math.random, { zone: c.mon.zone ?? meta.zone, shiny: c.mon.shiny });
        meta.caught.push({ by: p.id, mon: twin });
        lines.push(`${p.name} también recibe un ${nameOf(twin)}.`);
      }
    }
  }
  // Capturas.
  for (const c of meta.caught) {
    const p = save.players.find((x) => x.id === c.by);
    if (!p) continue;
    addUnique(p.seen, c.mon.species);
    addUnique(p.caught, c.mon.species);
    if (p.team.length < MAX_TEAM) p.team.push(c.mon);
    else { p.box.push(c.mon); lines.push(`${nameOf(c.mon)} se ha enviado a la Caja.`); }
  }

  // Nuzlocke: el primer encuentro de cada zona, tanto si se captura como si se debilita o se huye
  // (cláusula de duplicados: una especie que ya tenías no cuenta; cláusula shiny: un variocolor tampoco).
  if (save.settings.nuzlocke) {
    const shiny = meta.foes.length > 0 && meta.foes.every((f) => f.shiny);
    if (!meta.legend && meta.kind === 'wild' && !shiny) {
      for (const p of involved) {
        const zones = (save.nuzlockeZones[p.id] ??= []);
        if (zones.includes(meta.zone)) continue;
        const caughtHere = meta.caught.some((c) => c.by === p.id);
        const dupe = end.foeSpecies.every((s) => caughtBefore.get(p.id)?.has(s));
        if (caughtHere || !dupe) {
          zones.push(meta.zone);
          lines.push(caughtHere ? `Nuzlocke: ${p.name} ya ha tenido su encuentro en esta zona.` : `Nuzlocke: ${p.name} ha gastado su encuentro de esta zona.`);
        }
      }
    }
    if (save.settings.soulLink) linkSouls(save, meta, lines);
    const fallen: Mon[] = [];
    for (const p of involved) for (const m of p.team) if (currentHp(m) <= 0 && !m.dead) fallen.push(m);
    for (const m of [...fallen]) {
      if (!m.linked) continue;
      const other = findMonAnywhere(save, m.linked);
      if (other && !other.mon.dead && !fallen.includes(other.mon)) { other.mon.hp = 0; fallen.push(other.mon); lines.push(`Soul Link: ${nameOf(other.mon)} cae junto a ${nameOf(m)}.`); }
    }
    for (const m of fallen) {
      for (const p of save.players) {
        for (const where of ['team', 'box'] as const) {
          const i = p[where].indexOf(m);
          if (i >= 0) { p[where].splice(i, 1); m.dead = true; p.graveyard.push(m); lines.push(`Nuzlocke: ${nameOf(m)} de ${p.name} ha caído. Descanse en paz.`); }
        }
      }
    }
    // Derrota total: en un Nuzlocke, quedarse sin Pokémon en combate es perder el reto.
    if (end.winner === 'wild') nuzlockeLost(save, involved, lines);
  }

  if (end.winner === 'players' && meta.trainer) winAgainstTrainer(save, meta.trainer, involved, lines);
  // Legendario: desaparece al capturarlo; si se le derrota o se huye, sigue esperando.
  if (meta.legend && meta.caught.length) save.flags[meta.legend] = true;
  if (end.winner === 'wild') {
    for (const p of involved) {
      p.team.forEach(healFully);
      p.map = p.lastHeal.map; p.x = p.lastHeal.x; p.y = p.lastHeal.y; p.dir = 'up';
    }
    lines.push('No quedan Pokémon en condiciones de luchar... Volvéis corriendo al último Centro Pokémon.');
  }
  return lines;
}

/** Lo que da ganar a un Entrenador: marca de vencido, dinero, medalla, Pokévial, premios y marcas de historia. */
export function winAgainstTrainer(save: RoomSave, trainer: NonNullable<BattleMeta['trainer']>, involved: SavedPlayer[], lines: string[]) {
  save.flags[trainer.id] = true;
  lines.push(`${trainer.name}: ${trainer.defeat}`);
  for (const p of involved) { p.money += trainer.reward; }
  lines.push(`${involved.length > 1 ? 'Cada uno ha recibido' : 'Has recibido'} ${trainer.reward} ₽ por ganar.`);
  // Moneda Amuleto: si alguien del equipo la lleva, el premio se duplica.
  for (const p of involved) {
    if (!p.team.some((m) => m.item === 'amuletcoin')) continue;
    p.money += trainer.reward;
    lines.push(`¡Gracias a la Moneda Amuleto, ${involved.length > 1 ? `${p.name} recibe` : 'recibes'} ${trainer.reward} ₽ más!`);
  }
  if (trainer.sets) save.flags[trainer.sets] = true;
  const medalWon = trainer.medal !== undefined && save.medals <= trainer.medal;
  if (trainer.medal !== undefined && medalWon) {
    const before = vialUses(save.medals);
    setMedals(save, trainer.medal + 1);
    const who = involved.length > 1 ? 'Habéis conseguido' : 'Has conseguido';
    lines.push(`¡${who} la ${MEDALS[trainer.medal] ?? 'medalla'} y su Carta Origen! El tope de nivel sube a ${levelCap(save.medals)}.`);
    if (vialUses(save.medals) > before) {
      lines.push(`¡Un Pokévial más! Ahora tienes ${vialUses(save.medals)}.`);
      for (const p of involved) p.vial += vialUses(save.medals) - before;
    }
  }
  // Nuzlocke: cada líder da Cenizas Sagradas según la dificultad (3 en Fácil, 1 en Normal, ninguna en Difícil).
  const ashes = save.settings.nuzlocke && medalWon ? nuzlockeLevel(save.settings).ashes : 0;
  if (ashes > 0) {
    for (const p of involved) p.bag.sacredash = (p.bag.sacredash ?? 0) + ashes;
    lines.push(`${involved.length > 1 ? 'Cada uno ha recibido' : 'Has recibido'} [[${ashes > 1 ? `${ashes} × ` : ''}${itemName('sacredash')}]] por el Nuzlocke.`);
  }
  for (const prize of trainer.prizes ?? []) {
    if (prize.nuzlocke && !save.settings.nuzlocke) continue;
    for (const p of involved) p.bag[prize.item] = (p.bag[prize.item] ?? 0) + prize.qty;
    lines.push(`${involved.length > 1 ? 'Cada uno ha recibido' : 'Has recibido'} [[${prize.qty > 1 ? `${prize.qty} × ` : ''}${itemName(prize.item)}]].`);
  }
}

/**
 * Se acaba el reto Nuzlocke (todo el equipo ha caído en un combate). No se borra nada: la partida sigue en
 * modo normal con los Pokémon de la Caja; los caídos se quedan en el cementerio. Si no queda ninguno con vida,
 * vuelven los caídos para poder seguir jugando.
 */
function nuzlockeLost(save: RoomSave, involved: SavedPlayer[], lines: string[]) {
  save.settings.nuzlocke = false;
  save.settings.soulLink = false;
  save.flags['nuzlocke.perdido'] = true;
  lines.push(`¡${involved.length > 1 ? 'Vuestros equipos han caído' : 'Tu equipo ha caído'}! El reto Nuzlocke ha terminado.`);
  lines.push('La aventura sigue en modo normal con los Pokémon de la Caja.');
  for (const p of save.players) {
    while (p.team.length < MAX_TEAM && p.box.length) p.team.push(p.box.shift()!);
    if (!p.team.length && p.graveyard.length) {
      for (const m of p.graveyard.splice(0)) { m.dead = false; m.linked = null; (p.team.length < MAX_TEAM ? p.team : p.box).push(m); }
      lines.push(`Los Pokémon caídos de ${p.name} vuelven con su Entrenador para seguir la aventura.`);
    }
  }
}

/** Pone o quita el mote de un Pokémon del jugador (hasta 12 letras, sin marcas de color). */
export function setNickname(p: SavedPlayer, uid: string, name: string): Result {
  const m = findMon(p, uid)?.mon;
  if (!m) return no('Ese Pokémon no está.');
  const clean = String(name ?? '').replace(/\[\[|\]\]/g, '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);
  if (!clean || clean === speciesName(m.species)) { delete m.nickname; return { ok: true, lines: [] }; }
  m.nickname = clean;
  return { ok: true, lines: [`¡${speciesName(m.species)} ahora se llama ${clean}!`] };
}

/** Soul Link: un Pokémon capturado queda unido al del compañero capturado en la misma zona. */
function linkSouls(save: RoomSave, meta: BattleMeta, lines: string[]) {
  for (const c of meta.caught) {
    if (c.mon.linked) continue;
    for (const p of save.players) {
      if (p.id === c.by) continue;
      const mate = [...p.team, ...p.box].find((m) => m.zone === c.mon.zone && !m.linked && !m.dead && m.uid !== c.mon.uid);
      if (mate) {
        mate.linked = c.mon.uid; c.mon.linked = mate.uid;
        lines.push(`Soul Link: ${nameOf(c.mon)} y ${nameOf(mate)} quedan unidos.`);
        break;
      }
    }
  }
}

/**
 * Don Prodigio: el jugador entrega un Pokémon de su equipo y recibe la especie que elija, al mismo
 * nivel. Una vez por jugador y Don Prodigio. Conserva su identificador (y su vínculo del Soul Link).
 */
export function trade(save: RoomSave, p: SavedPlayer, x: number, y: number, uid: string, species: string, rand = Math.random): Result {
  const map = MAPS[p.map];
  if (!map || !canReach(map, p.x, p.y, x, y, save.flags)) return no('Aquí no hay nadie con quien cambiar.');
  const e = eventAt(map, x, y, save.flags);
  if (!e || e.type !== 'trade') return no('Aquí no hay nadie con quien cambiar.');
  const flag = `${e.id}.${p.id}`;
  if (save.flags[flag]) return no('Ya has hecho tu cambio con Don Prodigio.');
  if (!canTradeFor(species)) return no('Don Prodigio no tiene ese Pokémon (ni legendarios ni singulares).');
  const i = p.team.findIndex((m) => m.uid === uid);
  if (i < 0) return no('Ese Pokémon no está en tu equipo.');
  const old = p.team[i];
  if (old.dead) return no('Ese Pokémon ya no puede luchar.');
  const mon = createMon(species, old.level, rand, { zone: old.zone });
  mon.uid = old.uid;
  mon.linked = old.linked;
  p.team[i] = mon;
  save.flags[flag] = true;
  addUnique(p.seen, species);
  addUnique(p.caught, species);
  return { ok: true, lines: [`¡${p.name} ha entregado a ${nameOf(old)} y ha recibido a [[${nameOf(mon)}]] (nivel ${mon.level})!`, ...e.after.split('\n')] };
}

/** Las reglas del Nuzlocke tal como se juegan en Pokémon Mint (las explica la Profesora al empezar). */
export const NUZLOCKE_RULES = (soulLink: boolean, level: NuzlockeLevel = 'normal') => [
  `Modo Nuzlocke${soulLink ? ' con Soul Link' : ''}, dificultad ${nuzlockeLevel({ nuzlockeLevel: level }).name}. Estas son las reglas:`,
  '1. Solo puedes capturar el primer Pokémon que te encuentres en cada ruta, cueva o pueblo. Si se debilita o huyes, pierdes esa oportunidad.',
  '2. Cláusula de duplicados: si te sale una especie que ya tienes, no cuenta y puedes seguir buscando. Y si sale un Pokémon variocolor, siempre lo puedes capturar.',
  level === 'dificil'
    ? '3. Un Pokémon que se debilita ha caído para siempre: va al cementerio y nada lo puede revivir.'
    : `3. Un Pokémon que se debilita cae y va al cementerio. Solo una Ceniza Sagrada lo devuelve a la vida, y cada líder de gimnasio que venzas te da ${level === 'facil' ? '3' : '1'}.`,
  '4. Ponle un mote a cada Pokémon: así es más tuyo.',
  '5. Si todo tu equipo cae en un combate, el reto se acaba (la aventura sigue en modo normal).',
  ...(soulLink ? ['6. Soul Link: los Pokémon que capturáis en la misma zona quedan unidos. Si cae uno, cae el otro, y si uno va a la Caja, el otro también.'] : []),
  'Los legendarios y los regalos no gastan el encuentro de la zona. ¡Mucha suerte!',
];

/** Iniciales de todas las generaciones: en Nuzlocke, la Profesora da uno de ellos al azar. */
export const RANDOM_STARTERS = [
  'bulbasaur', 'charmander', 'squirtle', 'chikorita', 'cyndaquil', 'totodile', 'treecko', 'torchic', 'mudkip',
  'turtwig', 'chimchar', 'piplup', 'snivy', 'tepig', 'oshawott', 'chespin', 'fennekin', 'froakie',
  'rowlet', 'litten', 'popplio', 'grookey', 'scorbunny', 'sobble', 'sprigatito', 'fuecoco', 'quaxly',
];

/**
 * El primer Pokémon, de manos de la Profesora. Las reglas (Normal, Nuzlocke, Soul Link y su dificultad) ya se
 * eligieron en la pantalla de inicio, así que aquí nadie las pregunta; en Nuzlocke el inicial es al azar.
 * En solitario llega también el compañero.
 */
export function chooseStarter(save: RoomSave, p: SavedPlayer, x: number, y: number, choice: string, rand = Math.random): Result {
  const map = MAPS[p.map];
  if (!map || !canReach(map, p.x, p.y, x, y, save.flags)) return no('Aquí no hay nadie.');
  const e = eventAt(map, x, y, save.flags);
  if (!e || e.type !== 'starter') return no('Aquí no hay nadie.');
  if (p.team.length || p.box.length) return no('Ya tienes tu Pokémon.');
  const lines: string[] = [];
  save.flags['story.reglas'] = true;
  if (save.settings.nuzlocke && !p.team.length && !p.box.length) {
    lines.push(...NUZLOCKE_RULES(save.settings.soulLink, nuzlockeLevel(save.settings).id));
    lines.push('En el Nuzlocke, tu primer Pokémon es una sorpresa: cualquier inicial de cualquier región. ¡A ver cuál te toca!');
  }
  let mon: Mon;
  if (save.settings.nuzlocke) mon = createMon(RANDOM_STARTERS[Math.floor(rand() * RANDOM_STARTERS.length)], STARTERS.level, rand, { shiny: false });
  else {
    const def = STARTERS.starters.find((s) => s.id === choice);
    if (!def) return no('Ese Pokémon no está en la mesa.');
    mon = createMon(def.species, STARTERS.level, rand, { moves: def.moves, shiny: false });
  }
  mon.zone = p.map;
  p.team.push(mon);
  p.starter = choice;
  // Soul Link: los dos iniciales quedan unidos desde el principio.
  if (save.settings.soulLink) {
    const other = save.players.find((o) => o !== p)?.team.find((x) => x.zone === p.map && !x.linked);
    if (other) { other.linked = mon.uid; mon.linked = other.uid; }
  }
  addUnique(p.seen, mon.species); addUnique(p.caught, mon.species);
  lines.push(`¡${p.name} ha recibido a [[${nameOf(mon)}]]!`);
  if (save.mode === 'solo') {
    const mate = createMon(STARTERS.soloPartner.species, STARTERS.level, rand, { moves: STARTERS.soloPartner.moves, shiny: false });
    mate.zone = p.map;
    p.team.push(mate);
    addUnique(p.seen, mate.species); addUnique(p.caught, mate.species);
    lines.push(`Y también a [[${nameOf(mate)}]], para los combates dobles. ¡Cuida de los dos!`);
  }
  p.bag.pokeball = (p.bag.pokeball ?? 0) + 5;
  lines.push(`¡Y [[5 × ${itemName('pokeball')}]] para tu Mochila!`);
  save.flags['story.inicial'] = true;
  lines.push(...e.after.split('\n'));
  return { ok: true, lines };
}

export function hasAble(p: SavedPlayer) {
  return p.team.some(isAble);
}

/** La casilla de delante de un punto en una dirección. */
export function ahead(x: number, y: number, dir: Dir) {
  const [dx, dy] = DELTA[dir];
  return { x: x + dx, y: y + dy };
}

