import { PROTOCOL_VERSION, type ClientMsg, type RoomMode, type ServerMsg } from '../shared/protocol';

type Handler = (msg: ServerMsg) => void;

/** Conexión con la sala. Se reconecta sola si se corta. */
export class Net {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private closedByUser = false;
  private pingTimer = 0;
  status: 'connecting' | 'online' | 'offline' = 'connecting';

  constructor(public code: string, private hello: { playerId: string; name: string; starter: string; mode: RoomMode }) {}

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = (this.ws = new WebSocket(`${proto}://${location.host}/api/room/${this.code}`));
    this.status = 'connecting';
    ws.onopen = () => {
      this.status = 'online';
      this.send({ t: 'hello', v: PROTOCOL_VERSION, ...this.hello });
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping' }), 25000);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data) as ServerMsg;
      this.handlers.forEach((h) => h(msg));
    };
    ws.onclose = (e) => {
      this.status = 'offline';
      clearInterval(this.pingTimer);
      if (!this.closedByUser && e.code !== 4000) setTimeout(() => this.connect(), 1500);
    };
  }

  on(h: Handler) { this.handlers.add(h); return () => this.handlers.delete(h); }
  send(msg: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }
  close() { this.closedByUser = true; this.ws?.close(); }
}
