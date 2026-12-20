import { DurableObject } from 'cloudflare:workers';
import { DIRS, ENCOUNTERS, GAME, ITEMS, MAPS, PROGRESSION, canEnter, ensureInfinite, forcedStep, isBlocked, stranded, switchOf, tileAt, warpAt } from '../shared/content';
import {
  DEFAULT_SETTINGS, PROTOCOL_VERSION, type ClientMsg, type GameSettings, type LobbyView, type PairGame, type PlayerInfo, type RoomMode, type RoomSummary,
  type ServerMsg,
} from '../shared/protocol';
import {
  allyResults, alliesFor, deserialize, growInBattle, drainLog, newlyDefeated, rollEncounter, serialize, startBattle, submitAction, view, type BattleMeta,
} from './battle';
import {
  awardExp, buy, canEscape, canTravel, chooseStarter, finishBattle, hasAble, holdItem, interact, learnMove, playerState, reorder, sell, spottedBy, toggleBox, winAgainstTrainer,
  trade, trainerTeam, setMedals, setNickname, useItem, useRepel, useVial, worldView, type Legend, type Trainer,
} from './game';
import { createMon, isAble } from './pokemon';
import { MAX_PAIR, MAX_SOLO, isPairGame, pairCandidates, pairGame, summarize, upsert } from './games';
import { CODE_RE, KEY_RE, ROOM_RE, indexName, newSlot, pairRoom, publicId, randomCode, soloRoom } from './identity';
import { AUTOSAVE_MS, adoptRedesignedRoutes, cleanSettings, convertLegacyRoom, migrate, newSave, withV4Fields, type RoomSave, type SavedPlayer } from './save';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  PLAYER: DurableObjectNamespace<PlayerIndex>;
  LOBBY: DurableObjectNamespace<Lobby>;
  ASSETS: Fetcher;
  /** Solo en desarrollo local (archivo .dev.vars, que no se sube): permite saltar a cualquier mapa para probar. */
  DEV_TOOLS?: string;
  /** Solo en la versión de prueba (previews.vars de wrangler.jsonc en su rama): sin combates, con todo el mapa a mano. */
  MODO_PRUEBA?: string;
}

// La app de escritorio se sirve desde otro origen, así que la API admite CORS.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'X-Player-Key, Content-Type',
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const COLORS = [0xe0475b, 0x3b7dd8];
const cleanName = (n: unknown) => String(n ?? '').trim().slice(0, 12) || 'Entrenador';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    if (path.startsWith('/api/') && req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // Conexión a una partida (solo los miembros pueden entrar: se comprueba en el saludo).
    const room = path.match(/^\/api\/room\/([a-z0-9-]+)$/);
    if (room) {
      if (!ROOM_RE.test(room[1])) return new Response('Partida no válida', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Se esperaba WebSocket', { status: 426 });
      return env.ROOM.get(env.ROOM.idFromName(room[1])).fetch(req);
    }
    if (path === '/api/health') return json({ ok: true, contentVersion: GAME.contentVersion, ...(env.MODO_PRUEBA === '1' ? { prueba: 'sin-combates' } : {}) });
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);

    // Todo lo demás necesita el código de jugador.
    const key = req.headers.get('X-Player-Key') ?? '';
    if (!KEY_RE.test(key)) return json({ error: 'Código de jugador no válido.' }, 400);
    const me = await publicId(key);
    const body = req.method === 'POST'
      ? ((await req.json().catch(() => ({}))) as { name?: string; settings?: unknown; ready?: unknown; fresh?: unknown; room?: unknown })
      : {};
    const index = env.PLAYER.get(env.PLAYER.idFromName(await indexName(key)));

    if (path === '/api/me/rooms' && req.method === 'GET') {
      // En las partidas cooperativas se dice si el compañero te está esperando en su sala de espera.
      const rooms = await index.list();
      let checked = 0;
      const out = await Promise.all(rooms.map(async (r) => {
        if (r.mode !== 'coop' || !ROOM_RE.test(r.room) || checked++ >= 10) return r;
        const who = await env.LOBBY.get(env.LOBBY.idFromName(waitName(r.room))).waiting(me).catch(() => null);
        return who ? { ...r, waiting: who } : r;
      }));
      return json({ rooms: out });
    }

    // Sala de espera de una partida cooperativa guardada (sin código): solo pueden entrar sus dos jugadores. Cuando
    // están los dos y pulsan «Listo», entran juntos.
    const espera = path.match(/^\/api\/espera\/([a-z0-9-]+)(?:\/(ready|leave))?$/);
    if (espera) {
      const room = espera[1];
      if (!ROOM_RE.test(room) || !room.startsWith('pair-')) return json({ error: 'Partida no válida.' }, 400);
      const stub = env.LOBBY.get(env.LOBBY.idFromName(waitName(room)));
      const action = espera[2];
      if (!action && req.method === 'GET') return json(await stub.view(me, ''));
      if (req.method !== 'POST') return json({ error: 'No encontrado' }, 404);
      if (action === 'ready') return json(await stub.ready(me, !!body.ready, ''));
      if (action === 'leave') { await stub.leave(me); return json({ ok: true }); }
      const game = env.ROOM.get(env.ROOM.idFromName(room));
      const info = await game.about();
      if (!info || info.mode !== 'coop' || !info.members.includes(me)) return json({ error: 'Esta partida es de otra pareja.' }, 403);
      // Si el compañero ya está jugando dentro, se entra directamente con él.
      if ((await game.online()).some((id) => id !== me)) return json({ enter: room });
      const res = await stub.wait(me, cleanName(body.name), room, info.members);
      if ('error' in res) return json(res, 409);
      return json(await stub.view(me, ''));
    }

    // Borrar una partida en solitario (lo pide el jugador desde la lista, tras confirmarlo). No se puede deshacer.
    if (path === '/api/me/rooms/delete' && req.method === 'POST') {
      const room = String(body.room ?? '');
      if (!ROOM_RE.test(room) || !room.startsWith('solo-')) return json({ error: 'Solo se pueden borrar partidas individuales.' }, 400);
      if (!(await env.ROOM.get(env.ROOM.idFromName(room)).wipe(me))) return json({ error: 'Esa partida no es tuya.' }, 403);
      await index.forget(room);
      return json({ ok: true });
    }

    // Partida en solitario. Con `fresh`, una partida nueva (se pueden tener varias); sin él, la primera de siempre.
    if (path === '/api/solo' && req.method === 'POST') {
      if (body.fresh) {
        const mine = (await index.list()).filter((r) => r.mode === 'solo');
        if (mine.length >= MAX_SOLO) return json({ error: `Ya tienes ${MAX_SOLO} partidas. Borra alguna para empezar otra.` }, 409);
      }
      const name = body.fresh ? await soloRoom(me, newSlot()) : await soloRoom(me);
      const stub = env.ROOM.get(env.ROOM.idFromName(name));
      await stub.init(name, 'solo', [me], cleanSettings(body.settings), { [me]: cleanName(body.name) });
      // Se apunta ya en la lista, por si la conexión falla antes de entrar.
      const summary = await stub.summaryFor(me, { [me]: cleanName(body.name) });
      if (summary) await index.record(summary);
      return json({ room: name });
    }

    // Crear una sala con un código de 6 dígitos para que entre un compañero.
    if (path === '/api/lobby' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        if (await env.LOBBY.get(env.LOBBY.idFromName(code)).open(me, cleanName(body.name), await indexName(key))) return json({ code });
      }
      return json({ error: 'No se ha podido crear el código. Prueba otra vez.' }, 503);
    }

    // Partidas de la versión 1 (salas por código): se pasan al sistema actual sin perder nada.
    if (path === '/api/legacy/import' && req.method === 'POST') {
      const code = String((body as { code?: string }).code ?? '').toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ error: 'Código antiguo no válido.' }, 400);
      const old = env.ROOM.get(env.ROOM.idFromName(code));
      const raw = await old.exportLegacy(key);
      if (!raw) return json({ imported: false });
      const converted = await convertLegacyRoom(raw, publicId);
      if (!converted) return json({ imported: false });
      const name = converted.mode === 'solo' ? await soloRoom(converted.members[0]) : await pairRoom(converted.members[0], converted.members[1]);
      const created = await env.ROOM.get(env.ROOM.idFromName(name)).importLegacy(name, converted);
      await old.finishLegacy();
      // Se apunta en la lista de partidas de cada jugador de la sala antigua (sus claves estaban en ella).
      const oldKeys = (raw as { players: { id: string }[] }).players.map((p) => p.id);
      for (const k of oldKeys) {
        const pub = await publicId(k);
        if (!converted.members.includes(pub)) continue;
        const other = converted.players.find((p) => p.id !== pub);
        await env.PLAYER.get(env.PLAYER.idFromName(await indexName(k))).record({
          room: name, mode: converted.mode, players: converted.players.map((p) => p.name),
          partner: other?.name ?? null, lastPlayed: Date.now(), savedAt: converted.savedAt,
        });
      }
      const partner = converted.players.find((p) => p.id !== me);
      return json({ imported: true, created, room: name, mode: converted.mode, partner: partner?.name ?? null });
    }

    // Sala del cooperativo: los dos entran, pulsan «Listo» y el anfitrión elige cómo se juega.
    const lobby = path.match(/^\/api\/lobby\/([0-9]{6})(?:\/(join|ready|start|leave))?$/);
    if (lobby && CODE_RE.test(lobby[1])) {
      const code = lobby[1];
      const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
      const action = lobby[2];
      if (!action && req.method === 'GET') return json(await stub.view(me, code));
      if (req.method !== 'POST') return json({ error: 'No encontrado' }, 404);
      if (action === 'join') {
        const host = await stub.peek(me);
        if (!host) return json({ error: 'Esa sala no existe, está llena o ha caducado.' }, 404);
        if (host.id === me) return json({ error: 'No puedes unirte a tu propia sala.' }, 400);
        // Las partidas son de cada pareja: se buscan las que ya tenéis juntos (en las listas de los dos y la primera
        // de siempre) y se comprueba en cada una que sus miembros sois justo vosotros dos.
        const lists = await Promise.all([host.index, await indexName(key)].filter(Boolean).map((n) => env.PLAYER.get(env.PLAYER.idFromName(n)).list()));
        const rooms = pairCandidates(lists, host.id, me, [await pairRoom(host.id, me)]);
        const games: PairGame[] = [];
        for (const room of rooms) {
          const info = await env.ROOM.get(env.ROOM.idFromName(room)).about();
          if (info && isPairGame(info, host.id, me)) games.push(pairGame(room, info));
        }
        games.sort((a, b) => b.savedAt - a.savedAt);
        const res = await stub.join(me, cleanName(body.name), games);
        if ('error' in res) return json(res, 409);
        return json(await stub.view(me, code));
      }
      if (action === 'ready') return json(await stub.ready(me, !!body.ready, code));
      if (action === 'leave') { await stub.leave(me); return json({ ok: true }); }
      if (action === 'start') {
        const l = await stub.info();
        if (!l || l.host !== me) return json({ error: 'Solo el anfitrión elige cómo se juega.' }, 403);
        if (!l.guest || !l.ready.host || !l.ready.guest) return json({ error: 'Los dos tenéis que estar listos.' }, 409);
        // Seguir una partida que ya tenéis juntos, o empezar una nueva (solo de esta pareja).
        if (body.room) {
          const pick = (l.games ?? []).find((g) => g.room === body.room);
          if (!pick) return json({ error: 'Esa partida no es de esta pareja.' }, 403);
          await stub.start(pick.room);
          return json(await stub.view(me, code));
        }
        if ((l.games ?? []).length >= MAX_PAIR) return json({ error: `Ya tenéis ${MAX_PAIR} partidas juntos. Seguid una de ellas.` }, 409);
        const settings = { ...cleanSettings(body.settings), randomEncounters: true };
        const room = await pairRoom(l.host, l.guest, newSlot());
        await env.ROOM.get(env.ROOM.idFromName(room)).init(room, 'coop', [l.host, l.guest], settings, { [l.host]: l.hostName, [l.guest]: l.guestName ?? 'Compañero' });
        await stub.start(room, settings);
        return json(await stub.view(me, code));
      }
    }
    return json({ error: 'No encontrado' }, 404);
  },
} satisfies ExportedHandler<Env>;

/** Nombre de la sala de espera de una partida cooperativa guardada (no choca con los códigos de 6 dígitos). */
const waitName = (room: string) => 'espera:' + room;

/** Quién es cada conexión. `index`: nombre de su lista de partidas (un hash: nunca la clave), para ponerla al día. */
interface Attachment { playerId: string | null; index?: string }

/**
 * Una partida (en solitario, o de una pareja concreta en cooperativo).
 * - 'live': estado en curso mientras alguien juega.
 * - 'save': último punto de guardado. Se escribe cada 5 minutos, al acabar cada combate y al guardar desde el menú.
 *   Cuando todos se desconectan, la partida vuelve a este punto.
 */
/** Pasos por la hierba sin encuentros después de un combate salvaje. */
const GRACE_STEPS = 4;

export class Room extends DurableObject<Env> {
  private live: RoomSave | null = null;
  private grassSteps = new Map<string, number>();

  /**
   * Crea la partida si no existe (la llaman la API de solitario y la sala). Las reglas (modo y dificultades) se
   * eligen siempre en la pantalla de inicio, antes de crear la partida: dentro del juego nadie las pregunta.
   */
  async init(name: string, mode: RoomMode, members: string[], settings: GameSettings = DEFAULT_SETTINGS, names: Record<string, string> = {}): Promise<void> {
    if (!(await this.ctx.storage.get('name'))) await this.ctx.storage.put('name', name);
    if (Object.keys(names).length) await this.ctx.storage.put('names', { ...(await this.names()), ...names });
    if (await this.ctx.storage.get('save')) return;
    const save = newSave(mode, members, settings);
    save.flags['story.reglas'] = true;
    await this.ctx.storage.put('save', save);
  }
  /** ¿Hay ya una partida guardada aquí? */
  async exists(): Promise<boolean> {
    return !!(await this.ctx.storage.get('save'));
  }
  /** Lo básico de la partida guardada (para la sala del cooperativo: de quién es y cómo va). */
  async about(): Promise<{ mode: RoomMode; members: string[]; savedAt: number; createdAt: number; medals: number; settings: GameSettings } | null> {
    const raw = await this.ctx.storage.get<RoomSave>('save');
    if (!raw || !Array.isArray(raw.members)) return null;
    return { mode: raw.mode, members: raw.members, savedAt: raw.savedAt, createdAt: raw.createdAt, medals: raw.medals ?? 0, settings: raw.settings ?? DEFAULT_SETTINGS };
  }
  /** Quién está jugando ahora mismo dentro de la partida. */
  async online(): Promise<string[]> {
    return [...this.onlineIds()];
  }
  /** Resumen para la lista de un miembro (al crear la partida, antes de que entre nadie). */
  async summaryFor(me: string, names: Record<string, string> = {}): Promise<RoomSummary | null> {
    const save = await this.load();
    const name = await this.ctx.storage.get<string>('name');
    if (!save || !name || !save.members.includes(me)) return null;
    return summarize(save, name, me, { ...(await this.names()), ...names });
  }
  /** Nombres de los miembros (para la lista de partidas, aunque el compañero aún no haya entrado nunca). */
  private async names(): Promise<Record<string, string>> {
    return (await this.ctx.storage.get<Record<string, string>>('names')) ?? {};
  }
  /** Borra la partida si es la partida en solitario de `me` (o si no hay nada guardado). */
  async wipe(me: string): Promise<boolean> {
    const raw = await this.ctx.storage.get<RoomSave>('save');
    if (raw && (raw.mode !== 'solo' || !Array.isArray(raw.members) || raw.members.length !== 1 || raw.members[0] !== me)) return false;
    for (const ws of this.ctx.getWebSockets()) ws.close(4002, 'Partida borrada');
    this.live = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return true;
  }

  /** Versión 1: devuelve el guardado de una sala antigua si quien lo pide jugó en ella. */
  async exportLegacy(key: string): Promise<unknown | null> {
    const raw = await this.ctx.storage.get<{ saveVersion: number; players: { id: string }[] }>('save');
    if (!raw || raw.saveVersion !== 1 || !raw.players.some((p) => p.id === key)) return null;
    return raw;
  }
  /** Versión 1: tras copiarla, se borra la sala antigua (guardaba las claves secretas). */
  async finishLegacy(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, 'Partida actualizada');
    await this.ctx.storage.deleteAll();
  }
  /** Recibe una partida antigua ya convertida. Si ya hay una partida nueva aquí, se conserva la nueva. */
  async importLegacy(name: string, save: RoomSave): Promise<boolean> {
    if (await this.ctx.storage.get('save')) return false;
    await this.ctx.storage.put({ name, save });
    return true;
  }

  async fetch(_req: Request): Promise<Response> {
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // ---- estado persistente ----
  private async load(): Promise<RoomSave | null> {
    if (this.live) return this.live;
    const raw = (await this.ctx.storage.get<RoomSave>('live')) ?? (await this.ctx.storage.get<RoomSave>('save'));
    if (raw) this.live = adoptRedesignedRoutes(migrate(raw));
    return this.live;
  }
  private async persistLive() {
    if (this.live) await this.ctx.storage.put('live', this.live);
  }
  /** Punto de guardado: copia el estado en curso. */
  private async checkpoint(reason: 'auto' | 'battle' | 'manual' | 'join') {
    if (!this.live) return;
    this.live.savedAt = Date.now();
    await this.ctx.storage.put({ save: this.live, live: this.live });
    // Al entrar alguien por primera vez se guarda sin avisar (así su compañero ya lo ve en la partida).
    if (reason !== 'join') this.broadcast({ t: 'saved', at: this.live.savedAt, reason });
    // La lista de partidas de quien está jugando se pone al día (medallas, sitio, equipo, hora del guardado).
    const name = await this.ctx.storage.get<string>('name');
    if (!name) return;
    const names = await this.names();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      if (!a?.playerId || !a.index) continue;
      try { await this.env.PLAYER.get(this.env.PLAYER.idFromName(a.index)).record(summarize(this.live, name, a.playerId, names)); } catch { /* no es crítico */ }
    }
  }
  private async loadBattle() {
    const [b, meta] = await Promise.all([
      this.ctx.storage.get<string>('battle'),
      this.ctx.storage.get<BattleMeta>('battleMeta'),
    ]);
    return b && meta ? { battle: deserialize(b), meta } : null;
  }

  // ---- utilidades de conexión ----
  private onlineIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      if (a?.playerId) ids.add(a.playerId);
    }
    return ids;
  }
  private playersView(): PlayerInfo[] {
    const online = this.onlineIds();
    return (this.live?.players ?? []).map((p) => ({ id: p.id, name: p.name, starter: p.starter, color: p.color, online: online.has(p.id), map: p.map, x: p.x, y: p.y, dir: p.dir }));
  }
  /** Versión de prueba: no hay combates (ni salvajes ni de Entrenadores). */
  private get sinCombates(): boolean {
    return this.env.MODO_PRUEBA === '1';
  }
  /** En cooperativo, la partida solo avanza con los dos dentro. */
  private paused(): boolean {
    if (!this.live || this.live.mode !== 'coop') return false;
    const online = this.onlineIds();
    return this.live.members.some((id) => !online.has(id));
  }
  private send(ws: WebSocket, msg: ServerMsg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* conexión cerrada */ }
  }
  private broadcast(msg: ServerMsg, except?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment() as Attachment;
      if (a?.playerId) try { ws.send(s); } catch { /* */ }
    }
  }
  /** Envía a un jugador concreto (su equipo y su Mochila son solo suyos). */
  private sendTo(playerId: string, msg: ServerMsg) {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      if (a?.playerId === playerId) this.send(ws, msg);
    }
  }
  private sendMe(p: SavedPlayer) {
    this.sendTo(p.id, { t: 'me', me: playerState(this.live!, p) });
  }
  private sendAllState() {
    for (const p of this.live!.players) this.sendMe(p);
    this.broadcast({ t: 'world', world: worldView(this.live!) });
  }
  private dialog(ws: WebSocket, lines: string[], open?: 'shop' | 'pc' | 'trade' | 'starter', shop?: string) {
    if (lines.length || open) this.send(ws, { t: 'dialog', lines, open, ...(shop ? { shop } : {}) });
  }

  // ---- mensajes ----
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    let msg: ClientMsg;
    try { msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    const att = ws.deserializeAttachment() as Attachment;

    if (msg.t === 'ping') return this.send(ws, { t: 'pong' });
    if (msg.t === 'hello') return this.hello(ws, msg);
    if ((msg as { t: string }).t === 'devWarp' && this.env.DEV_TOOLS === '1') return this.devWarp(ws, msg as unknown as Parameters<typeof this.devWarp>[1]);
    if (!att?.playerId) return;
    const save = await this.load();
    if (!save) return;
    const me = save.players.find((p) => p.id === att.playerId);
    if (!me) return;
    const inBattle = !!(await this.ctx.storage.get('battle'));

    switch (msg.t) {
      case 'move': {
        const map = MAPS[me.map];
        if (!map || inBattle) return;
        if (Math.abs(msg.x - me.x) + Math.abs(msg.y - me.y) > 1) return this.send(ws, { t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir });
        if (!canEnter(map, me.x, me.y, msg.x, msg.y, save.flags)) return this.send(ws, { t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir });
        // Hielo y flechas de los gimnasios: mientras el suelo obliga, solo vale seguir hacia donde manda (ni girarse).
        const forced = forcedStep(map, me.x, me.y, me.dir, save.flags);
        if (forced) {
          const [fx, fy] = DIRS[forced];
          if (msg.x !== me.x + fx || msg.y !== me.y + fy) return this.send(ws, { t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir });
          msg.dir = forced;
        }
        const stepped = msg.x !== me.x || msg.y !== me.y;
        me.x = msg.x; me.y = msg.y; me.dir = msg.dir;
        // Interruptores de los gimnasios: abren (o alternan) barreras para todos.
        const sw = switchOf(tileAt(map, me.x, me.y));
        if (sw && stepped && (sw.toggle || !save.flags[sw.flag])) {
          save.flags[sw.flag] = sw.toggle ? !save.flags[sw.flag] : true;
          this.broadcast({ t: 'world', world: worldView(save) });
          if (!sw.toggle) this.dialog(ws, ['¡Clic! Se ha oído cómo se abría algo en la sala.']);
        }
        const warp = warpAt(map, me.x, me.y);
        // (solo al llegar andando: las baldosas de teletransporte dejan sobre otra baldosa, y girarse no la activa)
        if (warp && stepped && MAPS[warp.to]) {
          me.map = warp.to; me.x = warp.tx; me.y = warp.ty;
          if (!me.visited.includes(me.map)) me.visited.push(me.map);
          const fell = tileAt(map, msg.x, msg.y) === 'pit';
          this.broadcast({ t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir });
          this.sendMe(me);
          if (fell) this.dialog(ws, ['¡El suelo agrietado ha cedido!', 'Has caído al principio del gimnasio.']);
        } else {
          this.broadcast({ t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir }, ws);
        }
        // Repelente: cada paso gasta uno; al acabarse, se avisa (como en los juegos).
        if (me.repel && me.repel > 0) {
          me.repel--;
          if (me.repel === 0) { this.sendMe(me); this.dialog(ws, ['El efecto del Repelente se ha terminado.']); }
        }
        await this.persistLive();
        const trainer = this.sinCombates || !this.paused() ? spottedBy(save, me) : null;
        if (trainer && this.sinCombates) await this.skipTrainerBattle(me, trainer);
        else if (trainer && save.players.some(hasAble)) await this.beginTrainerBattle(me, trainer);
        return;
      }
      case 'grass': {
        if (this.sinCombates) return;
        const map = MAPS[me.map];
        if (!map || me.x !== msg.x || me.y !== msg.y || tileAt(map, msg.x, msg.y) !== map.encounterTile) return;
        if (this.paused() || inBattle || !hasAble(me)) return;
        // Tras un combate, unos pasos de respiro antes del siguiente encuentro.
        const steps = (this.grassSteps.get(me.id) ?? GRACE_STEPS) + 1;
        this.grassSteps.set(me.id, steps);
        if (steps <= GRACE_STEPS) return;
        if (Math.random() >= (map.encounterRate ?? GAME.encounterRate)) return;
        // Con Repelente no salen salvajes de menos nivel que el primero del equipo.
        const lead = me.team.find(isAble);
        const minLevel = me.repel && me.repel > 0 && lead ? lead.level : 0;
        if (minLevel && (ENCOUNTERS[map.encounters]?.levels[1] ?? 0) < minLevel) return;
        this.grassSteps.set(me.id, 0);
        return this.beginWildBattle(me, map.encounters, minLevel);
      }
      case 'interact': {
        if (inBattle) return;
        const r = interact(save, me, msg.x, msg.y);
        if (!r) return;
        if (r.trainer && this.sinCombates) return this.skipTrainerBattle(me, r.trainer);
        if (r.legend && this.sinCombates) return this.dialog(ws, [...r.lines, '(Prueba sin combates: este combate está desactivado.)']);
        if (r.trainer || r.legend) {
          if (this.paused()) return this.dialog(ws, ['Tu compañero no está conectado. Los combates esperan.']);
          if (!save.players.some(hasAble)) return this.dialog(ws, ['No tienes Pokémon en condiciones de luchar.']);
          if (r.changed) await this.persistLive();
          return r.trainer ? this.beginTrainerBattle(me, r.trainer) : this.beginLegendBattle(me, r.legend!);
        }
        this.dialog(ws, r.lines, r.open, r.shop);
        if (r.changed) { await this.persistLive(); this.sendAllState(); }
        return;
      }
      case 'action': {
        const cur = await this.loadBattle();
        if (!cur || this.paused()) return;
        const res = submitAction(cur.battle, cur.meta, { id: me.id, name: me.name, bag: me.bag }, msg.slot, msg.action);
        if (!res.ok) return this.dialog(ws, [res.error ?? 'No se puede.']);
        if (!res.played) {
          await this.storeBattle(cur.battle, cur.meta, false);
          return this.broadcast({ t: 'battle', battle: view(cur.battle, cur.meta), log: [] });
        }
        for (const u of cur.meta.usedItems) {
          const p = save.players.find((x) => x.id === u.owner);
          if (!p) continue;
          p.bag[u.item] = (p.bag[u.item] ?? 1) - 1;
          if (p.bag[u.item] <= 0) delete p.bag[u.item];
        }
        return this.afterTurn(cur.battle, cur.meta, res.log);
      }
      case 'run': {
        const cur = await this.loadBattle();
        if (!cur || !Object.values(cur.meta.owners).includes(me.id)) return;
        if (cur.meta.kind === 'trainer') return this.dialog(ws, ['¡No puedes huir de un combate contra un entrenador!']);
        cur.meta.fled = true;
        return this.afterTurn(cur.battle, cur.meta, [`|-message|¡${me.name} ha escapado del combate!`]);
      }
      case 'starter': {
        if (inBattle) return;
        const r = chooseStarter(save, me, msg.x, msg.y, String(msg.choice));
        if (r.ok) { await this.persistLive(); this.sendAllState(); await this.checkpoint('battle'); }
        return this.dialog(ws, r.lines);
      }
      case 'trade': {
        if (inBattle) return;
        const r = trade(save, me, msg.x, msg.y, msg.uid, String(msg.species));
        if (r.ok) { await this.persistLive(); this.sendAllState(); }
        return this.dialog(ws, r.lines);
      }
      case 'useItem': case 'learn': case 'order': case 'box': case 'buy': case 'vial': case 'setting': case 'nickname': case 'sell': case 'hold': {
        if (inBattle) return this.dialog(ws, ['Ahora estás en un combate.']);
        let lines: string[] = [];
        const kind = msg.t === 'useItem' ? ITEMS[msg.item]?.kind : undefined;
        if (msg.t === 'useItem' && kind === 'escape') return this.escapeRope(ws, save, me, msg.item);
        if (msg.t === 'useItem' && kind === 'repel') lines = useRepel(me, msg.item).lines;
        else if (msg.t === 'useItem') {
          lines = useItem(save, me, msg.item, msg.uid, msg.move, msg.count).lines;
          for (const p of save.players) if (p !== me) this.sendMe(p); // Soul Link: la Ceniza también revive a la pareja
        }
        if (msg.t === 'learn') lines = learnMove(me, msg.uid, msg.move, msg.replace).lines;
        if (msg.t === 'order') reorder(me, msg.from, msg.to);
        if (msg.t === 'box') {
          lines = toggleBox(me, msg.uid, save).lines;
          for (const p of save.players) if (p !== me) this.sendMe(p); // Soul Link: la pareja también se mueve
        }
        if (msg.t === 'nickname') lines = setNickname(me, msg.uid, msg.name).lines;
        if (msg.t === 'buy') {
          // Solo se compra en una tienda que esté en el mapa donde estás (y lo que vende depende de las medallas).
          const shop = String(msg.shop ?? 'centro');
          const here = MAPS[me.map]?.events?.some((e) => e.type === 'shop' && (e.shop ?? 'centro') === shop);
          lines = here ? buy(me, msg.item, msg.qty, shop, save.medals).lines : ['Aquí no hay ninguna tienda.'];
        }
        if (msg.t === 'sell') lines = MAPS[me.map]?.events?.some((e) => e.type === 'shop') ? sell(me, msg.item, msg.qty).lines : ['Aquí no hay ninguna tienda.'];
        if (msg.t === 'hold') lines = holdItem(me, msg.uid, msg.item ? String(msg.item) : null).lines;
        if (msg.t === 'vial') lines = useVial(me).lines;
        if (msg.t === 'setting') me.expShare = !!msg.expShare;
        await this.persistLive();
        this.sendMe(me);
        return this.dialog(ws, lines);
      }
      case 'travel': {
        if (inBattle) return;
        if (!canTravel(me, msg.map)) return this.dialog(ws, ['Aún no has visitado ese sitio.']);
        const map = MAPS[msg.map];
        // Viaje rápido: en cooperativo viajáis juntos.
        save.players.forEach((p, i) => { p.map = map.id; p.x = map.flyPoint!.x + i; p.y = map.flyPoint!.y; p.dir = 'down'; });
        await this.persistLive();
        for (const p of save.players) this.broadcast({ t: 'moved', id: p.id, map: p.map, x: p.x, y: p.y, dir: p.dir });
        return this.dialog(ws, [`Viaje rápido a ${map.name}.`]);
      }
      case 'save': {
        if (inBattle) return this.dialog(ws, ['No se puede guardar en mitad de un combate.']);
        return this.checkpoint('manual');
      }
    }
  }

  private async hello(ws: WebSocket, msg: Extract<ClientMsg, { t: 'hello' }>) {
    if (msg.v !== PROTOCOL_VERSION) {
      return this.send(ws, { t: 'error', code: 'version', message: 'Hay una versión nueva del juego. Recarga la página.' });
    }
    const key = String(msg.playerId ?? '');
    if (!KEY_RE.test(key)) return this.send(ws, { t: 'error', code: 'bad', message: 'Código de jugador no válido.' });
    const playerId = await publicId(key);

    const save = await this.load();
    if (!save) return this.send(ws, { t: 'error', code: 'bad', message: 'Esta partida no existe.' });
    if (!save.members.includes(playerId)) {
      return this.send(ws, { t: 'error', code: 'notmember', message: 'Esta partida es de otra pareja.' });
    }
    const name = cleanName(msg.name);
    const names = await this.names();
    if (names[playerId] !== name) await this.ctx.storage.put('names', { ...names, [playerId]: name });
    let me = save.players.find((p) => p.id === playerId);
    const firstTime = !me;
    if (!me) {
      const map = MAPS[GAME.startMap];
      const i = save.members.indexOf(playerId);
      const spawn = map.spawn[i] ?? map.spawn[0];
      // Se empieza sin Pokémon: la Profesora Valeria da el primero (es parte de la historia).
      me = withV4Fields({ id: playerId, name, starter: '', team: [], color: COLORS[i] ?? COLORS[0], x: spawn.x, y: spawn.y, dir: 'down', map: map.id }, save.mode === 'solo');
      save.players.push(me);
      save.players.sort((a, b) => save.members.indexOf(a.id) - save.members.indexOf(b.id));
    } else {
      me.name = name;
      // Si el mapa cambió y la posición guardada quedó dentro de algo sólido (una casa nueva...) o aislada
      // (una ruta rediseñada), el jugador vuelve a su punto de inicio para no quedarse atrapado.
      if (!MAPS[me.map]) me.map = GAME.startMap;
      const map = MAPS[me.map];
      if (isBlocked(map, me.x, me.y, save.flags) || stranded(map, me.x, me.y, save.flags)) {
        const spawn = map.spawn[save.members.indexOf(playerId)] ?? map.spawn[0];
        me.x = spawn.x; me.y = spawn.y;
      }
    }
    ensureInfinite(me.bag); // Caramelo Raro infinito también en partidas antiguas
    // Versión de prueba: todo el mapa cuenta como visitado, así el viaje rápido llega a cualquier pueblo.
    if (this.sinCombates) for (const id of Object.keys(MAPS)) if (!me.visited.includes(id)) me.visited.push(id);
    // Si el mismo jugador abre otra pestaña, cerramos la conexión anterior.
    for (const other of this.ctx.getWebSockets()) {
      const a = other.deserializeAttachment() as Attachment;
      if (other !== ws && a?.playerId === playerId) other.close(4000, 'Conectado en otra pestaña');
    }
    ws.serializeAttachment({ playerId, index: await indexName(key) } satisfies Attachment);
    await this.persistLive();
    if (firstTime && !(await this.ctx.storage.get('battle'))) await this.checkpoint('join');
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + AUTOSAVE_MS);
    await this.recordInIndex(key, playerId);

    const cur = await this.loadBattle();
    this.send(ws, {
      t: 'welcome', you: playerId, mode: save.mode, players: this.playersView(),
      battle: cur ? view(cur.battle, cur.meta) : null, paused: this.paused(), contentVersion: GAME.contentVersion, savedAt: save.savedAt,
      me: playerState(save, me), world: worldView(save),
    });
    this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() }, ws);
  }

  /** Desarrollo local: lleva al jugador a un mapa y pone marcas o medallas (para probar sin jugar horas). */
  /** Solo con DEV_TOOLS (pruebas en local): lleva al jugador a un sitio, con marcas, medallas y, si se pide, un equipo. */
  private async devWarp(ws: WebSocket, m: { map: string; x: number; y: number; flags?: string[]; medals?: number; team?: { species: string; level: number; moves?: string[] }[] }) {
    const att = ws.deserializeAttachment() as Attachment;
    const save = await this.load();
    const me = save?.players.find((p) => p.id === att?.playerId);
    if (!save || !me || !MAPS[m.map]) return;
    for (const f of m.flags ?? []) save.flags[f] = true;
    if (m.medals) setMedals(save, m.medals);
    if (m.team?.length) { me.team = m.team.map((t) => createMon(t.species, t.level, Math.random, { moves: t.moves })); me.starter ||= m.team[0].species; }
    me.map = m.map; me.x = m.x; me.y = m.y;
    if (!me.visited.includes(m.map)) me.visited.push(m.map);
    await this.persistLive();
    this.sendAllState();
    this.broadcast({ t: 'moved', id: me.id, map: me.map, x: me.x, y: me.y, dir: me.dir });
  }

  /** Autoguardado cada 5 minutos mientras alguien juega. */
  async alarm() {
    if (this.onlineIds().size === 0) return;
    await this.load();
    if (!(await this.ctx.storage.get('battle'))) await this.checkpoint('auto');
    await this.ctx.storage.setAlarm(Date.now() + AUTOSAVE_MS);
  }

  /** Apunta esta partida en la lista del jugador (para continuar desde web o app). */
  private async recordInIndex(key: string, me: string) {
    if (!this.live) return;
    const room = (await this.ctx.storage.get<string>('name')) ?? '';
    if (!room) return;
    const summary = summarize(this.live, room, me, await this.names());
    try {
      await this.env.PLAYER.get(this.env.PLAYER.idFromName(await indexName(key))).record(summary);
    } catch { /* el índice no es crítico para jugar */ }
  }

  // ---- combates ----
  /** Cuerda Huida: de una cueva o una ruta al último Centro Pokémon (en cooperativo, los dos). */
  private async escapeRope(ws: WebSocket, save: RoomSave, me: SavedPlayer, item: string) {
    if ((me.bag[item] ?? 0) <= 0) return this.dialog(ws, ['No te quedan.']);
    if (!canEscape(MAPS[me.map])) return this.dialog(ws, ['Aquí no sirve de nada. Úsala dentro de una cueva o en una ruta.']);
    me.bag[item]--;
    if (me.bag[item] <= 0) delete me.bag[item];
    const to = me.lastHeal;
    save.players.forEach((p, i) => { p.map = to.map; p.x = to.x + i; p.y = to.y; p.dir = 'down'; });
    await this.persistLive();
    this.sendMe(me);
    for (const p of save.players) this.broadcast({ t: 'moved', id: p.id, map: p.map, x: p.x, y: p.y, dir: p.dir });
    return this.dialog(ws, [`¡${me.name} ha usado la Cuerda Huida! Volvéis al último Centro Pokémon.`]);
  }

  private async beginWildBattle(by: SavedPlayer, encounterId: string, minLevel = 0) {
    const save = this.live!;
    const table = ENCOUNTERS[encounterId];
    if (!table) return;
    const fighters = save.players.filter(hasAble);
    // Nadando por el mar salen Pokémon de tipo Agua.
    const foes = rollEncounter(table, { count: 1, random: true, zone: by.map, water: MAPS[by.map]?.encounterTile === 'water' });
    if (minLevel && foes.every((f) => f.level < minLevel)) return;
    const noCatch = save.settings.nuzlocke ? fighters.filter((p) => save.nuzlockeZones[p.id]?.includes(by.map)).map((p) => p.id) : [];
    await this.beginBattle(by, fighters, foes, 'wild', null, noCatch, []);
  }

  /** Versión de prueba: el Entrenador cuenta como vencido sin pelear, y la historia sigue igual (medallas, marcas...). */
  private async skipTrainerBattle(by: SavedPlayer, t: Trainer) {
    const save = this.live!;
    const lines = [...t.intro.split('\n').map((l) => `${t.name}: ${l}`), '(Prueba sin combates: cuenta como ganado.)'];
    winAgainstTrainer(save, { id: t.id, name: t.name, reward: t.reward, defeat: t.defeat, medal: t.medal, sets: t.sets, prizes: t.prizes }, save.players, lines);
    await this.persistLive();
    this.sendAllState();
    this.broadcast({ t: 'dialog', lines: lines.flatMap((l) => l.split('\n')) });
    await this.checkpoint('battle');
  }

  private async beginTrainerBattle(by: SavedPlayer, t: Trainer) {
    const save = this.live!;
    const fighters = save.players.filter(hasAble);
    const diff = PROGRESSION.difficulty[save.settings.difficulty] ?? PROGRESSION.difficulty.normal;
    const trainer = { id: t.id, name: t.name, reward: t.reward, defeat: t.defeat, medal: t.medal, sets: t.sets, prizes: t.prizes };
    // Los líderes, el rival, el Sindicato y la Liga piensan siempre con la IA experta.
    const ai = t.doubles && !t.casual ? 'expert' : diff.ai;
    await this.beginBattle(by, fighters, trainerTeam(save, t), 'trainer', trainer, [], t.intro.split('\n').map((l) => `${t.name}: ${l}`), ai, { doubles: t.doubles });
  }

  /** Un legendario del mapa: combate salvaje que se puede capturar (no gasta el encuentro del Nuzlocke). */
  private async beginLegendBattle(by: SavedPlayer, e: Legend) {
    const save = this.live!;
    const fighters = save.players.filter(hasAble);
    const foe = createMon(e.species, e.level, Math.random, { zone: by.map, shiny: false });
    await this.beginBattle(by, fighters, [foe], 'wild', null, [], e.text.split('\n'), 'expert', { legend: e.id });
  }

  private async beginBattle(by: SavedPlayer, fighters: SavedPlayer[], foes: ReturnType<typeof rollEncounter>, kind: 'wild' | 'trainer',
    trainer: BattleMeta['trainer'], noCatch: string[], intro: string[], ai: BattleMeta['ai'] = 'random', extra: { doubles?: boolean; legend?: string } = {}) {
    const save = this.live!;
    if (!fighters.length) return;
    const dex = Object.fromEntries(fighters.map((p) => [p.id, p.caught]));
    const { battle, meta } = startBattle({ id: crypto.randomUUID(), kind, allies: alliesFor(fighters), foes, zone: by.map, trainer, ai, noCatch, dex, ...extra });
    const log = [...intro.map((l) => `|-message|${l}`), ...drainLog(battle, meta)];
    for (const p of fighters) for (const f of foes) if (!p.seen.includes(f.species)) p.seen.push(f.species);
    // Teletransporte del compañero: todos aparecen junto a quien ha empezado el combate.
    for (const p of save.players) if (p.id !== by.id) { p.map = by.map; p.x = by.x; p.y = by.y; }
    await this.persistLive();
    await this.storeBattle(battle, meta, false);
    this.broadcast({ t: 'battleStart', battle: view(battle, meta), at: { map: by.map, x: by.x, y: by.y }, by: by.id, log });
  }

  /** Después de cada turno: experiencia, y si se ha acabado, el resultado y un punto de guardado. */
  private async afterTurn(battle: ReturnType<typeof deserialize>, meta: BattleMeta, log: string[]) {
    const save = this.live!;
    const fainted = new Set(battle.sides[0].pokemon.filter((p) => p.fainted || p.hp <= 0).map((p) => p.set.name));
    const exp = awardExp(save, meta, newlyDefeated(battle, meta), fainted, (uid, level, moves) => growInBattle(battle, uid, level, moves));
    log.push(...exp);
    const v = view(battle, meta);
    if (v.ended) {
      const end = finishBattle(save, meta, { winner: v.winner as 'players', results: allyResults(battle), foeSpecies: meta.foes.map((f) => f.species) });
      log.push(...end.map((l) => `|-message|${l}`));
    }
    await this.storeBattle(battle, meta, v.ended);
    await this.persistLive();
    this.broadcast({ t: 'battle', battle: v, log });
    if (exp.length || v.ended) this.sendAllState();
    if (v.ended) {
      this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() });
      await this.checkpoint('battle');
    }
  }

  private async storeBattle(battle: ReturnType<typeof deserialize>, meta: BattleMeta, ended: boolean) {
    if (ended) await this.ctx.storage.delete(['battle', 'battleMeta']);
    else await this.ctx.storage.put({ battle: serialize(battle), battleMeta: meta });
  }

  async webSocketClose(ws: WebSocket) {
    ws.serializeAttachment({ playerId: null } satisfies Attachment);
    await this.load();
    if (this.onlineIds().size === 0) {
      // Nadie jugando: lo no guardado se descarta y la partida vuelve al último punto de guardado.
      await this.ctx.storage.delete(['live', 'battle', 'battleMeta']);
      await this.ctx.storage.deleteAlarm();
      this.live = null;
      return;
    }
    this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() }, ws);
  }
  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}

interface LobbyState {
  host: string; hostName: string; touchedAt: number;
  guest?: string; guestName?: string; ready: { host: boolean; guest: boolean };
  /** Lista de partidas del anfitrión (para buscar las que la pareja ya tiene). */
  hostIndex?: string;
  /**
   * Sala de espera de una partida que la pareja ya tiene (sin código): no se elige nada, se entra en `room` en cuanto
   * los dos están listos. `members`: los dos únicos que pueden estar en ella.
   */
  direct?: boolean; members?: string[];
  /** Partidas que la pareja ya tiene juntos, y la que se juega al empezar. */
  games?: PairGame[]; room?: string;
  started?: boolean; settings?: GameSettings; seen?: { host?: boolean; guest?: boolean };
}

/**
 * Sala del cooperativo, con un código de 6 dígitos. El anfitrión la crea y su compañero entra con el código;
 * los dos pulsan «Listo» y entonces el anfitrión elige seguir una partida que ya tienen juntos o empezar otra (y
 * cómo se va a jugar: Normal, Nuzlocke o Soul Link, y la dificultad). Solo guarda los ids públicos y el nombre de
 * la lista del anfitrión (un hash): la clave secreta de un jugador nunca llega al otro.
 * Caduca a los 15 minutos sin actividad, y se borra en cuanto los dos han entrado a jugar.
 */
export class Lobby extends DurableObject<Env> {
  static TTL = 15 * 60 * 1000;
  private async get(): Promise<LobbyState | null> {
    const l = await this.ctx.storage.get<LobbyState>('lobby');
    if (!l || !l.ready) return null;
    if (Date.now() - l.touchedAt > Lobby.TTL) { await this.ctx.storage.deleteAll(); return null; }
    return l;
  }
  private async put(l: LobbyState) {
    l.touchedAt = Date.now();
    await this.ctx.storage.put('lobby', l);
  }
  async open(host: string, hostName: string, hostIndex: string): Promise<boolean> {
    if (await this.get()) return false; // código en uso
    await this.put({ host, hostName, hostIndex, touchedAt: Date.now(), ready: { host: false, guest: false } });
    return true;
  }
  /** El anfitrión, si la sala aún tiene sitio (o si quien pregunta ya estaba dentro). */
  async peek(who: string): Promise<{ id: string; name: string; index: string } | null> {
    const l = await this.get();
    if (!l || l.started || (l.guest && l.guest !== who)) return null;
    return { id: l.host, name: l.hostName, index: l.hostIndex ?? '' };
  }
  async info(): Promise<LobbyState | null> {
    return this.get();
  }
  async join(guest: string, guestName: string, games: PairGame[]): Promise<{ ok: true } | { error: string }> {
    const l = await this.get();
    if (!l || l.started) return { error: 'Esa sala ya ha empezado o ha caducado.' };
    if (l.host === guest) return { error: 'No puedes unirte a tu propia sala.' };
    if (l.guest && l.guest !== guest) return { error: 'La sala ya está llena.' };
    await this.put({ ...l, guest, guestName, games, ready: { host: l.ready.host, guest: false } });
    return { ok: true };
  }
  async ready(who: string, ready: boolean, code: string) {
    const l = await this.get();
    if (l && !l.started) {
      if (who === l.host) l.ready.host = ready;
      else if (who === l.guest) l.ready.guest = ready;
      // En la sala de espera de una partida guardada, en cuanto estáis los dos listos se entra.
      if (l.direct && l.guest && l.ready.host && l.ready.guest) l.started = true;
      await this.put(l);
    }
    return this.view(who, code);
  }
  /** Entra en la sala de espera de una partida guardada de la pareja (`members`). */
  async wait(who: string, name: string, room: string, members: string[]): Promise<{ ok: true } | { error: string }> {
    let l = await this.get();
    // Si ya empezó y quien vuelve ya entró aquella vez, es otra espera nueva.
    if (l?.started && (who === l.host ? l.seen?.host : l.seen?.guest)) { await this.ctx.storage.deleteAll(); l = null; }
    if (l?.started) return { ok: true };
    if (!l) {
      await this.put({ host: who, hostName: name, touchedAt: Date.now(), ready: { host: false, guest: false }, room, direct: true, members });
      return { ok: true };
    }
    if (!members.includes(who)) return { error: 'Esta partida es de otra pareja.' };
    if (who === l.host) l.hostName = name;
    else if (!l.guest || l.guest === who) { l.guest = who; l.guestName = name; l.ready.guest = false; }
    else return { error: 'La sala ya está llena.' };
    await this.put(l);
    return { ok: true };
  }
  /** Si alguien (que no es `me`) espera en esta sala de espera, su nombre. */
  async waiting(me: string): Promise<string | null> {
    const l = await this.get();
    if (!l || !l.direct || l.started) return null;
    if (l.host !== me) return l.hostName;
    if (l.guest && l.guest !== me) return l.guestName ?? null;
    return null;
  }
  /** Empieza: `room` es la partida elegida (una que ya tenían o una nueva, creada con `settings`). */
  async start(room: string, settings?: GameSettings): Promise<void> {
    const l = await this.get();
    if (!l) return;
    await this.put({ ...l, started: true, room, ...(settings ? { settings } : {}) });
  }
  /** El invitado sale (la sala vuelve a esperar) o el anfitrión la cierra. */
  async leave(who: string): Promise<void> {
    const l = await this.get();
    if (!l || l.started) return;
    if (l.direct) {
      // En la sala de espera, si sale uno se queda el otro (si queda alguien).
      const stay = who === l.host ? (l.guest ? { id: l.guest, name: l.guestName ?? 'Compañero', ready: l.ready.guest } : null)
        : { id: l.host, name: l.hostName, ready: l.ready.host };
      if (!stay) { await this.ctx.storage.deleteAll(); return; }
      if (who !== l.host && who !== l.guest) return;
      await this.put({ host: stay.id, hostName: stay.name, touchedAt: l.touchedAt, ready: { host: stay.ready, guest: false }, room: l.room, direct: true, members: l.members });
      return;
    }
    if (who === l.host) { await this.ctx.storage.deleteAll(); return; }
    if (who === l.guest) await this.put({ host: l.host, hostName: l.hostName, hostIndex: l.hostIndex, touchedAt: l.touchedAt, ready: { host: false, guest: false } });
  }
  async view(who: string, code: string): Promise<LobbyView> {
    const l = await this.get();
    if (!l || (who !== l.host && who !== l.guest)) return { status: 'expired' };
    const you = who === l.host ? 'host' : 'guest';
    const phase = l.started ? 'start' : !l.direct && l.guest && l.ready.host && l.ready.guest ? 'choose' : 'waiting';
    const out: LobbyView = {
      status: 'open', code, you, phase, games: l.games ?? [], ...(l.direct ? { direct: true } : {}),
      host: { name: l.hostName, ready: l.ready.host },
      guest: l.guest ? { name: l.guestName ?? 'Compañero', ready: l.ready.guest } : null,
      ...(l.settings ? { settings: l.settings } : {}),
    };
    if (l.started && l.room) {
      out.room = l.room;
      // En cuanto los dos lo han visto, el código queda libre.
      const seen = { ...l.seen, [you]: true };
      if (seen.host && seen.guest) await this.ctx.storage.deleteAll();
      else await this.put({ ...l, seen });
    }
    return out;
  }
}

/** Lista de partidas de un jugador. Una instancia por código de jugador. */
export class PlayerIndex extends DurableObject<Env> {
  async record(room: RoomSummary): Promise<void> {
    const rooms = (await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? [];
    await this.ctx.storage.put('rooms', upsert(rooms, room));
  }
  /** Quita una partida de la lista (al borrarla). */
  async forget(room: string): Promise<void> {
    const rooms = (await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? [];
    await this.ctx.storage.put('rooms', rooms.filter((r) => r.room && r.room !== room));
  }
  async list(): Promise<RoomSummary[]> {
    return ((await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? []).filter((r) => r.room);
  }
}
