import { DurableObject } from 'cloudflare:workers';
import { ENCOUNTERS, GAME, MAPS, isSolid, tileAt } from '../shared/content';
import { PROTOCOL_VERSION, type ClientMsg, type PlayerInfo, type ServerMsg } from '../shared/protocol';
import { alliesFor, deserialize, drainLog, rollEncounter, serialize, startBattle, submitChoice, view, type BattleMeta } from './battle';
import { migrate, newSave, type RoomSave } from './save';
import { KEY_RE, indexName, publicId } from './identity';
import type { RoomSummary } from '../shared/protocol';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  PLAYER: DurableObjectNamespace<PlayerIndex>;
  ASSETS: Fetcher;
}

// La app de escritorio se sirve desde otro origen, así que la API admite CORS.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'X-Player-Key',
};

const COLORS = [0xe0475b, 0x3b7dd8];
const CODE_RE = /^[A-Z0-9]{4,8}$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/') && req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const m = url.pathname.match(/^\/api\/room\/([A-Za-z0-9]+)$/);
    if (m) {
      const code = m[1].toUpperCase();
      if (!CODE_RE.test(code)) return new Response('Código no válido', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Se esperaba WebSocket', { status: 426 });
      const fwd = new Request(req);
      fwd.headers.set('X-Room-Code', code);
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(fwd);
    }
    if (url.pathname === '/api/me/rooms' && req.method === 'GET') {
      const key = req.headers.get('X-Player-Key') ?? '';
      if (!KEY_RE.test(key)) return Response.json({ error: 'Código de jugador no válido' }, { status: 400, headers: CORS });
      const idx = env.PLAYER.get(env.PLAYER.idFromName(await indexName(key)));
      return Response.json({ rooms: await idx.list() }, { headers: CORS });
    }
    if (url.pathname === '/api/health') return Response.json({ ok: true, contentVersion: GAME.contentVersion }, { headers: CORS });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

interface Attachment { playerId: string | null }

/** Una sala = una partida. Usa WebSockets con hibernación y guarda todo en su SQLite. */
export class Room extends DurableObject<Env> {
  private save: RoomSave | null = null;

  async fetch(req: Request): Promise<Response> {
    const code = req.headers.get('X-Room-Code');
    if (code && !(await this.ctx.storage.get('code'))) await this.ctx.storage.put('code', code);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // ---- estado persistente ----
  private async load(): Promise<RoomSave | null> {
    if (this.save) return this.save;
    const raw = await this.ctx.storage.get<RoomSave>('save');
    if (raw) {
      this.save = migrate(raw);
      if (this.save !== raw) await this.ctx.storage.put('save', this.save);
    }
    return this.save;
  }
  private async persist() {
    if (this.save) await this.ctx.storage.put('save', this.save);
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
    return (this.save?.players ?? []).map((p) => ({ id: p.id, name: p.name, starter: p.starter, color: p.color, online: online.has(p.id), x: p.x, y: p.y, dir: p.dir }));
  }
  /** En cooperativo, la partida solo avanza con los dos dentro. */
  private paused(): boolean {
    if (!this.save || this.save.mode !== 'coop') return false;
    const online = this.onlineIds();
    return this.save.players.length < 2 || this.save.players.some((p) => !online.has(p.id));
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
        await this.persist();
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
        return;
      }
      case 'run': {
        const cur = await this.loadBattle();
        if (!cur || !cur.meta.allyOwners.includes(me.id)) return;
        cur.meta.fled = true;
        const v = view(cur.battle, cur.meta);
        await this.storeBattle(cur.battle, cur.meta, true);
        this.broadcast({ t: 'battle', battle: v, log: [`|-message|¡${me.name} ha escapado del combate!`] });
        return;
      }
    }
  }

  private async hello(ws: WebSocket, msg: Extract<ClientMsg, { t: 'hello' }>) {
    if (msg.v !== PROTOCOL_VERSION) {
      return this.send(ws, { t: 'error', code: 'version', message: 'Hay una versión nueva del juego. Recarga la página.' });
    }
    const name = String(msg.name ?? '').trim().slice(0, 12) || 'Entrenador';
    const key = String(msg.playerId ?? '');
    if (!KEY_RE.test(key)) return this.send(ws, { t: 'error', code: 'bad', message: 'Código de jugador no válido.' });
    const playerId = await publicId(key);

    let save = await this.load();
    if (!save) {
      save = this.save = newSave(msg.mode === 'coop' ? 'coop' : 'solo');
    }
    // Guardados v1 usaban la clave secreta como id: se sustituye por el id público al volver a entrar.
    let me = save.players.find((p) => p.id === playerId || p.id === key);
    if (me) me.id = playerId;
    if (!me) {
      const max = save.mode === 'coop' ? 2 : 1;
      if (save.players.length >= max) {
        return this.send(ws, { t: 'error', code: 'full', message: save.mode === 'coop' ? 'La sala ya tiene 2 jugadores.' : 'Esta partida es para un jugador.' });
      }
      const map = MAPS[GAME.startMap];
      const spawn = map.spawn[save.players.length] ?? map.spawn[0];
      me = { id: playerId, name, starter: msg.starter, color: COLORS[save.players.length], x: spawn.x, y: spawn.y, dir: 'down', map: map.id };
      save.players.push(me);
    } else {
      me.name = name;
    }
    // Si el mismo jugador abre otra pestaña, cerramos la conexión anterior.
    for (const other of this.ctx.getWebSockets()) {
      const a = other.deserializeAttachment() as Attachment;
      if (other !== ws && a?.playerId === playerId) other.close(4000, 'Conectado en otra pestaña');
    }
    ws.serializeAttachment({ playerId } satisfies Attachment);
    await this.persist();

    await this.recordInIndex(key);

    const cur = await this.loadBattle();
    this.send(ws, {
      t: 'welcome', you: playerId, mode: save.mode, players: this.playersView(),
      battle: cur ? view(cur.battle, cur.meta) : null, paused: this.paused(), contentVersion: GAME.contentVersion,
    });
    this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() }, ws);
  }

  /** Apunta esta sala en la lista de partidas del jugador (para continuar desde web o app). */
  private async recordInIndex(key: string) {
    const code = await this.ctx.storage.get<string>('code');
    if (!code || !this.save) return;
    const summary: RoomSummary = {
      code,
      mode: this.save.mode,
      players: this.save.players.map((p) => p.name),
      lastPlayed: Date.now(),
    };
    try {
      await this.env.PLAYER.get(this.env.PLAYER.idFromName(await indexName(key))).record(summary);
    } catch { /* el índice no es crítico para jugar */ }
  }

  private async beginWildBattle(by: string, encounterId: string, x: number, y: number) {
    const save = this.save!;
    const table = ENCOUNTERS[encounterId];
    if (!table) return;
    const allies = alliesFor(save.players);
    const { battle, meta } = startBattle(crypto.randomUUID(), allies, rollEncounter(table));
    const log = drainLog(battle, meta);
    // Teletransporte del compañero: todos aparecen junto a quien ha empezado el combate.
    for (const p of save.players) if (p.id !== by) { p.x = x; p.y = y; }
    await this.persist();
    await this.storeBattle(battle, meta, false);
    this.broadcast({ t: 'battleStart', battle: view(battle, meta), at: { x, y }, by, log });
  }

  private async storeBattle(battle: ReturnType<typeof deserialize>, meta: BattleMeta, ended: boolean) {
    if (ended) {
      await this.ctx.storage.delete(['battle', 'battleMeta']);
    } else {
      await this.ctx.storage.put({ battle: serialize(battle), battleMeta: meta });
    }
  }

  async webSocketClose(ws: WebSocket) {
    ws.serializeAttachment({ playerId: null } satisfies Attachment);
    await this.load();
    this.broadcast({ t: 'players', players: this.playersView(), paused: this.paused() }, ws);
  }
  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}

/** Lista de partidas de un jugador. Una instancia por código de jugador. */
export class PlayerIndex extends DurableObject<Env> {
  async record(room: RoomSummary): Promise<void> {
    const rooms = (await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? [];
    const next = [room, ...rooms.filter((r) => r.code !== room.code)].slice(0, 20);
    await this.ctx.storage.put('rooms', next);
  }
  async list(): Promise<RoomSummary[]> {
    return (await this.ctx.storage.get<RoomSummary[]>('rooms')) ?? [];
  }
}
