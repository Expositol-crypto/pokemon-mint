import { DurableObject } from 'cloudflare:workers';
import { ENCOUNTERS, GAME, MAPS, isSolid, tileAt } from '../shared/content';
import { PROTOCOL_VERSION, type ClientMsg, type PlayerInfo, type RoomMode, type RoomSummary, type ServerMsg } from '../shared/protocol';
import { alliesFor, deserialize, drainLog, rollEncounter, serialize, startBattle, submitChoice, view, type BattleMeta } from './battle';
import { CODE_RE, KEY_RE, ROOM_RE, indexName, pairRoom, publicId, randomCode, soloRoom } from './identity';
import { AUTOSAVE_MS, convertLegacyRoom, migrate, newSave, type RoomSave } from './save';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  PLAYER: DurableObjectNamespace<PlayerIndex>;
  LOBBY: DurableObjectNamespace<Lobby>;
  ASSETS: Fetcher;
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
    if (path === '/api/health') return json({ ok: true, contentVersion: GAME.contentVersion });
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);

    // Todo lo demás necesita el código de jugador.
    const key = req.headers.get('X-Player-Key') ?? '';
    if (!KEY_RE.test(key)) return json({ error: 'Código de jugador no válido.' }, 400);
    const me = await publicId(key);
    const body = req.method === 'POST' ? ((await req.json().catch(() => ({}))) as { name?: string }) : {};

    if (path === '/api/me/rooms' && req.method === 'GET') {
      return json({ rooms: await env.PLAYER.get(env.PLAYER.idFromName(await indexName(key))).list() });
    }

    // Partida en solitario: una por jugador.
    if (path === '/api/solo' && req.method === 'POST') {
      const name = await soloRoom(me);
      await env.ROOM.get(env.ROOM.idFromName(name)).init(name, 'solo', [me]);
      return json({ room: name });
    }

    // Crear un código de 6 dígitos para que entre un compañero.
    if (path === '/api/lobby' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        if (await env.LOBBY.get(env.LOBBY.idFromName(code)).open(me, cleanName(body.name))) return json({ code });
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

    const lobby = path.match(/^\/api\/lobby\/([0-9]{6})(\/join)?$/);
    if (lobby && CODE_RE.test(lobby[1])) {
      const stub = env.LOBBY.get(env.LOBBY.idFromName(lobby[1]));
      if (!lobby[2] && req.method === 'GET') return json(await stub.status(me)); // el creador espera a su compañero
      if (lobby[2] && req.method === 'POST') {
        const host = await stub.peek();
        if (!host) return json({ error: 'Ese código no existe o ha caducado.' }, 404);
        if (host.id === me) return json({ error: 'No puedes unirte a tu propio código.' }, 400);
        // La partida es de la pareja: si ya habíais jugado juntos, se retoma la misma.
        const name = await pairRoom(host.id, me);
        await env.ROOM.get(env.ROOM.idFromName(name)).init(name, 'coop', [host.id, me]);
        const res = await stub.join(me, cleanName(body.name), name);
        if ('error' in res) return json(res, 409);
        return json({ room: name, partner: host.name });
      }
    }
    return json({ error: 'No encontrado' }, 404);
  },
} satisfies ExportedHandler<Env>;

interface Attachment { playerId: string | null }

/**
 * Una partida (en solitario, o de una pareja concreta en cooperativo).
 * - 'live': estado en curso mientras alguien juega.
 * - 'save': último punto de guardado. Se escribe cada 5 minutos y al acabar cada combate.
 *   Cuando todos se desconectan, la partida vuelve a este punto.
 */
export class Room extends DurableObject<Env> {
  private live: RoomSave | null = null;

  /** Crea la partida si no existe (la llaman la API de solitario y la de códigos). */
  async init(name: string, mode: RoomMode, members: string[]): Promise<void> {
    if (!(await this.ctx.storage.get('name'))) await this.ctx.storage.put('name', name);
    if (await this.ctx.storage.get('save')) return;
    const save = newSave(mode, members);
    await this.ctx.storage.put('save', save);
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
    if (raw) this.live = migrate(raw);
    return this.live;
  }
  private async persistLive() {
    if (this.live) await this.ctx.storage.put('live', this.live);
  }
  /** Punto de guardado: copia el estado en curso. */
  private async checkpoint(reason: 'auto' | 'battle') {
    if (!this.live) return;
    this.live.savedAt = Date.now();
    await this.ctx.storage.put({ save: this.live, live: this.live });
    this.broadcast({ t: 'saved', at: this.live.savedAt, reason });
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
    return (this.live?.players ?? []).map((p) => ({ id: p.id, name: p.name, starter: p.starter, color: p.color, online: online.has(p.id), x: p.x, y: p.y, dir: p.dir }));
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

  // ---- mensajes ----
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    let msg: ClientMsg;
    try { msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    const att = ws.deserializeAttachment() as Attachment;

    if (msg.t === 'ping') return this.send(ws, { t: 'pong' });
    if (msg.t === 'hello') return this.hello(ws, msg);
    if (!att?.playerId) return;
    const save = await this.load();
    if (!save) return;
    const me = save.players.find((p) => p.id === att.playerId);
    if (!me) return;

    switch (msg.t) {
      case 'move': {
        const map = MAPS[me.map];
        if (!map || isSolid(map, msg.x, msg.y)) return;
        me.x = msg.x; me.y = msg.y; me.dir = msg.dir;
        this.broadcast({ t: 'moved', id: me.id, x: me.x, y: me.y, dir: me.dir }, ws);
        await this.persistLive();
        return;
      }
      case 'grass': {
        const map = MAPS[me.map];
        if (!map || tileAt(map, msg.x, msg.y) !== map.encounterTile) return;
        if (this.paused()) return;
        if (await this.ctx.storage.get('battle')) return;
        if (Math.random() >= GAME.encounterRate) return;
        return this.beginWildBattle(me.id, map.encounters, msg.x, msg.y);
      }
      case 'choice': {
        const cur = await this.loadBattle();
        if (!cur || this.paused()) return;
        if (cur.meta.allyOwners[msg.slot] !== me.id) return; // cada uno elige solo por su Pokémon
        const played = submitChoice(cur.battle, cur.meta, msg.slot, msg.move, msg.target);
        const log = played ? drainLog(cur.battle, cur.meta) : [];
        const v = view(cur.battle, cur.meta);
        await this.storeBattle(cur.battle, cur.meta, v.ended);
        this.broadcast({ t: 'battle', battle: v, log });
        if (v.ended) await this.checkpoint('battle');
        return;
      }
      case 'run': {
        const cur = await this.loadBattle();
        if (!cur || !cur.meta.allyOwners.includes(me.id)) return;
        cur.meta.fled = true;
        const v = view(cur.battle, cur.meta);
        await this.storeBattle(cur.battle, cur.meta, true);
        this.broadcast({ t: 'battle', battle: v, log: [`|-message|¡${me.name} ha escapado del combate!`] });
        await this.checkpoint('battle');
        return;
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
    let me = save.players.find((p) => p.id === playerId);
    if (!me) {
      const map = MAPS[GAME.startMap];
      const i = save.members.indexOf(playerId);
      const spawn = map.spawn[i] ?? map.spawn[0];
      me = { id: playerId, name, starter: msg.starter, color: COLORS[i] ?? COLORS[0], x: spawn.x, y: spawn.y, dir: 'down', map: map.id };
      save.players.push(me);
      save.players.sort((a, b) => save.members.indexOf(a.id) - save.members.indexOf(b.id));
    } else {
      me.name = name;
      // Si el mapa cambió y la posición guardada quedó dentro de algo sólido (una casa nueva...),
      // el jugador vuelve a su punto de inicio para no quedarse atrapado.
      const map = MAPS[me.map] ?? MAPS[GAME.startMap];
      if (isSolid(map, me.x, me.y)) {
        const spawn = map.spawn[save.members.indexOf(playerId)] ?? map.spawn[0];
        me.x = spawn.x; me.y = spawn.y;
      }
    }
    // Si el mismo jugador abre otra pestaña, cerramos la conexión anterior.
    for (const other of this.ctx.getWebSockets()) {
      const a = other.deserializeAttachment() as Attachment;
      if (other !== ws && a?.playerId === playerId) other.close(4000, 'Conectado en otra pestaña');
    }
    ws.serializeAttachment({ playerId } satisfies Attachment);
    await this.persistLive();
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + AUTOSAVE_MS);
    await this.recordInIndex(key, playerId);

    const cur = await this.loadBattle();
    this.send(ws, {
      t: 'welcome', you: playerId, mode: save.mode, players: this.playersView(),
      battle: cur ? view(cur.battle, cur.meta) : null, paused: this.paused(), contentVersion: GAME.contentVersion, savedAt: save.savedAt,
    });
    this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() }, ws);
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
    const partner = this.live.players.find((p) => p.id !== me);
    const summary: RoomSummary = {
      room: (await this.ctx.storage.get<string>('name')) ?? '',
      mode: this.live.mode,
      players: this.live.players.map((p) => p.name),
      partner: partner?.name ?? null,
      lastPlayed: Date.now(),
      savedAt: this.live.savedAt,
    };
    if (!summary.room) return;
    try {
      await this.env.PLAYER.get(this.env.PLAYER.idFromName(await indexName(key))).record(summary);
    } catch { /* el índice no es crítico para jugar */ }
  }

  private async beginWildBattle(by: string, encounterId: string, x: number, y: number) {
    const save = this.live!;
    const table = ENCOUNTERS[encounterId];
    if (!table) return;
    const allies = alliesFor(save.players);
    const { battle, meta } = startBattle(crypto.randomUUID(), allies, rollEncounter(table));
    const log = drainLog(battle, meta);
    // Teletransporte del compañero: todos aparecen junto a quien ha empezado el combate.
    for (const p of save.players) if (p.id !== by) { p.x = x; p.y = y; }
    await this.persistLive();
    await this.storeBattle(battle, meta, false);
    this.broadcast({ t: 'battleStart', battle: view(battle, meta), at: { x, y }, by, log });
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

/** Código de 6 dígitos para entrar en cooperativo. Caduca a los 15 minutos o al usarse. */
export class Lobby extends DurableObject<Env> {
  static TTL = 15 * 60 * 1000;
  private async get() {
    const l = await this.ctx.storage.get<{ host: string; hostName: string; createdAt: number; guestName?: string; room?: string }>('lobby');
    if (!l) return null;
    if (Date.now() - l.createdAt > Lobby.TTL) { await this.ctx.storage.deleteAll(); return null; }
    return l;
  }
  async open(host: string, hostName: string): Promise<boolean> {
    if (await this.get()) return false; // código en uso
    await this.ctx.storage.put('lobby', { host, hostName, createdAt: Date.now() });
    return true;
  }
  async peek(): Promise<{ id: string; name: string } | null> {
    const l = await this.get();
    return l && !l.room ? { id: l.host, name: l.hostName } : null;
  }
  async join(guest: string, guestName: string, room: string): Promise<{ ok: true } | { error: string }> {
    const l = await this.get();
    if (!l || l.room) return { error: 'Ese código ya se ha usado.' };
    if (l.host === guest) return { error: 'No puedes unirte a tu propio código.' };
    await this.ctx.storage.put('lobby', { ...l, guestName, room });
    return { ok: true };
  }
  /** Solo el creador ve el estado; al ver que ya hay compañero, el código se libera. */
  async status(who: string): Promise<{ status: 'waiting' } | { status: 'ready'; room: string; partner: string } | { status: 'expired' }> {
    const l = await this.get();
    if (!l || l.host !== who) return { status: 'expired' };
    if (!l.room) return { status: 'waiting' };
    await this.ctx.storage.deleteAll();
    return { status: 'ready', room: l.room, partner: l.guestName ?? 'Compañero' };
  }
}

/** Lista de partidas de un jugador. Una instancia por código de jugador. */
export class PlayerIndex extends DurableObject<Env> {
  async record(room: RoomSummary): Promise<void> {
    const rooms = ((await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? []).filter((r) => r.room);
    const next = [room, ...rooms.filter((r) => r.room !== room.room)].slice(0, 20);
    await this.ctx.storage.put('rooms', next);
  }
  async list(): Promise<RoomSummary[]> {
    return ((await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? []).filter((r) => r.room);
  }
}
