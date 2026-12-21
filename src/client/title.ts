/**
 * Pantalla de inicio: fondo oscuro con una Poké Ball y líneas de televisor, y botones grandes uno debajo de
 * otro (Individual, Multijugador, Opciones). Se maneja con flechas + Enter/Z (Esc/X para volver), con el ratón o
 * con el dedo. En Individual hay varias partidas guardadas: se sigue la que quieras o se empieza otra. En
 * Multijugador, cada partida es de una pareja: se sigue desde la lista (la partida espera a que estéis los dos) o
 * en una sala con código, donde el anfitrión elige seguir una partida de la pareja o empezar otra.
 */
import { ES } from '../shared/content';
import { canInstall, install, onInstallChange } from './install';
import {
  NUZLOCKE_LEVELS, nuzlockeLevel, type Difficulty, type GameSettings, type LobbyView, type NuzlockeLevel, type PairGame, type RoomSummary,
} from '../shared/protocol';

export interface TitleDeps {
  api: <T>(path: string, method?: 'GET' | 'POST', body?: Record<string, unknown>) => Promise<T>;
  enter: (room: string) => void;
  playerId: () => string;
  setPlayerId: (key: string) => boolean;
  importLegacy: () => Promise<string | null>;
}

interface Opt {
  label: string;
  sub?: string;
  go?: () => void;
  /** Valores que se cambian con ◀ ▶ (o pulsando). */
  cycle?: { values: string[]; index: number; set: (i: number) => void };
  /** Campo de texto dentro del botón. */
  input?: { value: string; placeholder: string; max: number; numeric?: boolean; secret?: boolean; set: (v: string) => void; submit?: () => void };
  disabled?: boolean;
  /** Se explica debajo de los botones al ponerse encima (para ver en qué se diferencia cada opción). */
  hint?: string;
}
/**
 * Una pantalla se crea una vez al abrirla (así guarda lo que se escribe) y se vuelve a dibujar cuando cambia
 * algo: por eso el título y los botones son funciones.
 */
interface Screen {
  id?: 'sala' | 'rules';
  title: () => string;
  opts: () => Opt[];
  /** Contenido extra encima de los botones (la sala, un texto...). */
  info?: () => HTMLElement | null;
  back?: () => void;
  /** Se llama cada poco mientras la pantalla está abierta (la sala). */
  poll?: () => Promise<void>;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const fmt = (t: number) => new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });

/** Cómo se juega una partida, en pocas palabras. */
const rulesText = (s?: GameSettings) => (!s ? '' : s.soulLink ? `Soul Link ${nuzlockeLevel(s).name}` : s.nuzlocke ? `Nuzlocke ${nuzlockeLevel(s).name}` : 'Normal');
const medalsText = (n?: number) => (n == null ? '' : `${n} medalla${n === 1 ? '' : 's'}`);
/** Línea pequeña debajo de cada partida guardada: dónde va, medallas y cuándo se guardó. */
const gameSub = (g: { place?: string; medals?: number; savedAt: number }) => [g.place, medalsText(g.medals), `guardada ${fmt(g.savedAt)}`].filter(Boolean).join(' · ');
/** Detalle al ponerse encima: reglas y equipo. */
function gameHint(r: RoomSummary, extra = ''): string {
  const team = (r.team ?? []).map((m) => `${ES.species[m.species] ?? m.species} Nv. ${m.level}`).join(', ');
  return [rulesText(r.settings) && `Modo: ${rulesText(r.settings)}.`, team ? `Equipo: ${team}.` : r.team ? 'Aún sin Pokémon.' : '', extra]
    .filter(Boolean).join(' ');
}
/** Las partidas en solitario se numeran por orden de creación (Partida 1 es la más antigua). */
const soloNumber = (list: RoomSummary[], r: RoomSummary) =>
  [...list].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)).findIndex((x) => x.room === r.room) + 1;

export const NAME_KEY = 'mint.name';
export const myName = () => (localStorage.getItem(NAME_KEY) ?? '').trim().slice(0, 12) || 'Entrenador';

const DIFFS: [Difficulty, string, string][] = [
  ['normal', 'Normal', 'Rivales como en los juegos de siempre.'],
  ['dificil', 'Difícil', 'Rivales más fuertes y con mejor estrategia.'],
  ['experta', 'Experta', 'Aún más fuertes y con más Pokémon.'],
];
const MODES: [string, string][] = [
  ['Normal', 'La aventura de siempre: si un Pokémon se debilita, se cura en el Centro Pokémon y puedes capturar todos los que quieras.'],
  ['Nuzlocke', 'Solo se captura el primer Pokémon de cada zona y el que se debilita cae para siempre. El primer Pokémon que da la Profesora es al azar. Después eliges la dificultad del Nuzlocke.'],
  ['Soul Link', 'Nuzlocke en pareja: los Pokémon capturados en la misma zona quedan unidos. Si cae uno, cae también el de tu compañero. Después eliges la dificultad del Nuzlocke.'],
];
const ashesText = (n: number) => (n ? `${n} Ceniza${n > 1 ? 's' : ''} Sagrada${n > 1 ? 's' : ''} por líder` : 'Sin Cenizas Sagradas');

export function initTitle(deps: TitleDeps) {
  const root = $('title');
  const list = $('t-list');
  const infoBox = $('t-info');
  const head = $('t-head');
  const err = $('t-error');
  const hintBox = $('t-hint');
  let stack: Screen[] = [];
  let screen: Screen = { title: () => '', opts: () => [] };
  let opts: Opt[] = [];
  let sel = 0;
  let pollTimer = 0;
  let rooms: RoomSummary[] | null = null;
  let difficulty: Difficulty = 'normal';

  const say = (msg: string) => { err.textContent = msg; };

  function badge() {
    $('t-initial').textContent = myName().slice(0, 1).toUpperCase();
    $('t-name').textContent = myName();
  }

  /** Abre una pantalla (se apila para poder volver). */
  function open(make: () => Screen, replace = false) {
    if (replace) stack.pop();
    stack.push(make());
    sel = 0;
    show();
  }
  const top = () => stack[stack.length - 1];
  const dropRoom = () => { stack = stack.filter((x) => !x.id); };
  function back() {
    if (screen.back) return screen.back();
    if (stack.length > 1) { stack.pop(); sel = 0; show(); }
  }
  /** Vuelve a dibujar la pantalla de arriba (p. ej. al cambiar algo). */
  function show() {
    clearInterval(pollTimer);
    if (!stack.length) stack.push(mainScreen());
    screen = top();
    head.textContent = screen.title();
    infoBox.replaceChildren();
    const info = screen.info?.();
    if (info) infoBox.append(info);
    infoBox.hidden = !info;
    opts = screen.opts();
    list.replaceChildren(...opts.map((o, i) => button(o, i)));
    sel = Math.max(0, Math.min(sel, opts.length - 1));
    if (opts[sel]?.disabled) sel = Math.max(0, opts.findIndex((o) => !o.disabled));
    highlight(!document.activeElement || document.activeElement === document.body || !root.contains(document.activeElement));
    if (screen.poll) {
      const p = screen.poll;
      pollTimer = window.setInterval(() => { void p(); }, 1500);
    }
  }

  function button(o: Opt, i: number) {
    const b = el('div', 'opt' + (o.disabled ? ' off' : ''));
    b.dataset.i = String(i);
    const txt = el('span', 'lab', o.label);
    b.append(txt);
    if (o.cycle) {
      const c = o.cycle;
      const v = el('span', 'cyc');
      const l = el('i', 'arrow', '◀'), r = el('i', 'arrow', '▶');
      l.onclick = (ev) => { ev.stopPropagation(); turn(o, -1); };
      r.onclick = (ev) => { ev.stopPropagation(); turn(o, 1); };
      v.append(l, el('b', '', c.values[c.index]), r);
      b.append(v);
    }
    if (o.input) {
      const inp = el('input', 'field') as HTMLInputElement;
      const f = o.input;
      inp.value = f.value; inp.placeholder = f.placeholder; inp.maxLength = f.max;
      if (f.numeric) inp.inputMode = 'numeric';
      if (f.secret) inp.spellcheck = false;
      inp.oninput = () => {
        if (f.numeric) inp.value = inp.value.replace(/\D/g, '').slice(0, 6);
        f.set(inp.value);
      };
      inp.onfocus = () => { sel = i; highlight(false); };
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); f.submit?.(); }
        else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); move(ev.key === 'ArrowDown' ? 1 : -1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); back(); }
        ev.stopPropagation();
      };
      b.append(inp);
    }
    if (o.sub) b.append(el('span', 'sub', o.sub));
    b.onmouseenter = () => { if (!o.disabled) { sel = i; highlight(false); } };
    b.onclick = () => { if (!o.disabled) { sel = i; activate(); } };
    return b;
  }

  function highlight(focus = true) {
    list.querySelectorAll<HTMLElement>('.opt').forEach((b, i) => b.classList.toggle('sel', i === sel));
    const cur = list.querySelector<HTMLElement>(`.opt[data-i="${sel}"]`);
    const inp = cur?.querySelector('input');
    if (focus) {
      if (inp) inp.focus();
      else (document.activeElement as HTMLElement | null)?.blur?.();
    }
    cur?.scrollIntoView({ block: 'nearest' });
    const o = opts[sel];
    hintBox.replaceChildren();
    if (o?.hint) hintBox.append(el('b', '', o.cycle ? `${o.label}: ${o.cycle.values[o.cycle.index]}` : o.label), el('p', '', o.hint));
    hintBox.hidden = !o?.hint;
  }
  function move(d: number) {
    const n = opts.length;
    if (!n) return;
    for (let k = 0; k < n; k++) {
      sel = (sel + d + n) % n;
      if (!opts[sel].disabled) break;
    }
    highlight();
  }
  function turn(o: Opt, d: number) {
    const c = o.cycle!;
    c.set((c.index + d + c.values.length) % c.values.length);
    show();
  }
  function activate() {
    const o = opts[sel];
    if (!o || o.disabled) return;
    say('');
    if (o.cycle && !o.go) return turn(o, 1);
    if (o.input && !o.go) return o.input.submit?.();
    o.go?.();
  }

  document.addEventListener('keydown', (ev) => {
    if (root.hidden) return;
    const k = ev.key;
    if (k === 'ArrowDown' || k === 's' || k === 'S') { ev.preventDefault(); move(1); }
    else if (k === 'ArrowUp' || k === 'w' || k === 'W') { ev.preventDefault(); move(-1); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'a' || k === 'd' || k === 'A' || k === 'D') {
      const o = opts[sel];
      if (o?.cycle) { ev.preventDefault(); turn(o, k === 'ArrowLeft' || k === 'a' || k === 'A' ? -1 : 1); }
    } else if (k === 'Enter' || k === ' ' || k === 'z' || k === 'Z') { ev.preventDefault(); activate(); }
    else if (k === 'Escape' || k === 'x' || k === 'X' || k === 'Backspace') { ev.preventDefault(); back(); }
  });
  $('t-badge').onclick = () => open(nameScreen);

  // ------------------------------------------------------------------ pantallas
  let menu: Screen | null = null;
  function mainScreen(): Screen {
    return menu = {
      title: () => 'Pokémon Mint',
      opts: () => [
        { label: 'Individual', go: () => open(soloScreen), hint: 'Tu aventura tú solo, con dos Pokémon desde el principio para los combates dobles.' },
        { label: 'Multijugador', go: () => open(multiScreen), hint: 'Juega en cooperativo con un amigo, cada uno desde su ordenador o su móvil, en el mismo mundo.' },
        { label: 'Opciones', go: () => open(optionsScreen), hint: 'Tu nombre, tu código de jugador para seguir en otro dispositivo y los controles.' },
        ...(canInstall() ? [{ label: 'Instalar como app', go: installApp, hint: 'Pon el juego en tu ordenador como una app, con su icono y su propia ventana. No hay que descargar nada, no sale el aviso de Windows y sigues con las mismas partidas.' }] : []),
      ],
    };
  }

  function installApp() {
    void install().then((ok) => {
      show();
      if (ok) say('¡Instalado! Se abre en su propia ventana y lo tienes en el menú Inicio.');
    });
  }
  // El navegador avisa de que se puede instalar un poco después de cargar: si estás en el menú, aparece el botón.
  onInstallChange(() => { if (top() === menu && !root.hidden) show(); });

  function nameScreen(): Screen {
    let v = localStorage.getItem(NAME_KEY) ?? '';
    const first = !stack.length;
    const ok = () => {
      const n = v.trim().slice(0, 12);
      if (!n) return say('Escribe un nombre.');
      localStorage.setItem(NAME_KEY, n);
      badge();
      if (first) open(mainScreen, true);
      else { stack.pop(); show(); }
    };
    return {
      title: () => '¿Cómo te llamas?',
      info: () => el('p', 'note', 'Es el nombre que verá tu compañero en el modo cooperativo.'),
      opts: () => [
        { label: 'Nombre', input: { value: v, placeholder: 'Escribe tu nombre', max: 12, set: (x) => { v = x; }, submit: ok } },
        { label: 'Aceptar', go: ok },
      ],
      back: first ? () => undefined : undefined,
    };
  }

  const soloGames = () => (rooms ?? []).filter((r) => r.mode === 'solo');

  function soloScreen(): Screen {
    if (!rooms) void loadRooms().then(() => show());
    return {
      title: () => 'Individual',
      info: () => el('p', 'note', !rooms ? 'Cargando tus partidas...'
        : soloGames().length ? 'Elige una partida para seguirla o empieza otra. En cada partida nueva, lo que hay en las Poké Balls del suelo y las MT cambia.'
          : 'Una partida nueva. Primero eliges cómo quieres jugar: el modo no se puede cambiar después.'),
      opts: () => [
        ...soloGames().map((r) => {
          const n = soloNumber(soloGames(), r);
          return { label: `Partida ${n}`, sub: gameSub(r), hint: gameHint(r), go: () => open(() => soloGameScreen(r, n)) };
        }),
        { label: rooms ? 'Nueva partida' : 'Cargando...', go: () => open(() => rulesScreen(false)), disabled: !rooms },
        { label: 'Volver', go: back },
      ],
    };
  }

  /** Una partida guardada: seguirla o borrarla. */
  function soloGameScreen(r: RoomSummary, n: number): Screen {
    return {
      title: () => `Partida ${n}`,
      info: () => {
        const box = el('div', 'note');
        box.append(el('p', '', gameSub(r)));
        const hint = gameHint(r);
        if (hint) box.append(el('p', '', hint));
        return box;
      },
      opts: () => [
        { label: 'Continuar', go: () => deps.enter(r.room) },
        { label: 'Borrar partida', hint: 'Se borra para siempre. Antes te lo preguntamos otra vez.', go: () => open(() => deleteScreen(r, n)) },
        { label: 'Volver', go: back },
      ],
    };
  }

  function deleteScreen(r: RoomSummary, n: number): Screen {
    const del = async () => {
      try {
        await deps.api('/me/rooms/delete', 'POST', { room: r.room });
        rooms = (rooms ?? []).filter((x) => x.room !== r.room);
        stack.splice(-2, 2);
        sel = 0;
        show();
        say(`Partida ${n} borrada.`);
      } catch (e) { say((e as Error).message); }
    };
    return {
      title: () => `¿Borrar la Partida ${n}?`,
      info: () => el('p', 'note', 'Se borra para siempre, con su equipo, su Mochila y sus medallas. No se puede recuperar.'),
      opts: () => [
        { label: 'No, volver', go: back },
        { label: 'Sí, borrar para siempre', go: () => void del() },
      ],
    };
  }

  /** Empieza una partida en solitario nueva con las reglas elegidas. */
  async function enterSolo(over: Partial<GameSettings> = {}) {
    try {
      const { room } = await deps.api<{ room: string }>('/solo', 'POST', { name: myName(), settings: settings(over), fresh: true });
      rooms = null;
      deps.enter(room);
    } catch (e) { say((e as Error).message); }
  }

  function multiScreen(): Screen {
    if (!rooms) void loadRooms().then(() => show());
    return {
      title: () => 'Multijugador',
      info: () => el('p', 'note', 'Cada partida es solo vuestra: nadie más puede entrar en ella. Para seguir una, entrad los dos desde «Seguir con...»: os encontráis en su sala de espera. Para jugar con alguien nuevo o empezar otra partida juntos, crea una sala.'),
      opts: () => [
        ...(rooms ?? []).filter((r) => r.mode === 'coop').map((r) => ({
          label: `Seguir con ${r.partner ?? 'tu compañero'}`,
          sub: r.waiting ? `¡${r.waiting} te está esperando! · ${gameSub(r)}` : gameSub(r),
          hint: gameHint(r, `Entras en la sala de espera de esta partida; ${r.partner ?? 'tu compañero'} entra desde su lista y, cuando estéis los dos listos, empezáis.`),
          go: () => void waitForGame(r),
        })),
        { label: 'Crear sala', hint: 'Te da un código para tu compañero. En la sala, si ya tenéis partidas juntos, eliges cuál seguir o empezáis otra.', go: () => void createRoom() },
        { label: 'Unirse a una sala', go: () => open(() => joinScreen()) },
        { label: 'Volver', go: back },
      ],
      // Cada poco se mira si tu compañero te está esperando.
      poll: async () => {
        if (++listTick % 4) return;
        const before = JSON.stringify(rooms);
        await loadRooms();
        if (JSON.stringify(rooms) !== before && top().title() === 'Multijugador') show();
      },
    };
  }
  let listTick = 0;

  function joinScreen(prefill = ''): Screen {
    let code = prefill;
    const go = async () => {
      const c = code.replace(/\D/g, '');
      if (!/^[0-9]{6}$/.test(c)) return say('El código de la sala tiene 6 dígitos.');
      try {
        lobby = await deps.api<LobbyView>(`/lobby/${c}/join`, 'POST', { name: myName() });
        lobbyBase = `/lobby/${c}`;
        open(salaScreen, true);
      } catch (e) { say((e as Error).message); }
    };
    return {
      title: () => 'Unirse a una sala',
      info: () => el('p', 'note', 'Escribe el código de 6 dígitos que te ha pasado tu compañero.'),
      opts: () => [
        { label: 'Código', input: { value: code, placeholder: '000000', max: 7, numeric: true, set: (x) => { code = x; }, submit: () => void go() } },
        { label: 'Entrar', go: () => void go() },
        { label: 'Volver', go: back },
      ],
    };
  }

  // ---- la sala del cooperativo ----
  let lobby: LobbyView | null = null;
  /** Dirección de la sala en la API: `/lobby/<código>` o `/espera/<partida>` (sala de espera de una partida guardada). */
  let lobbyBase = '';
  /** En la sala de espera de una partida guardada: con quién es. */
  let waitPartner = '';
  let entering = false;

  async function createRoom() {
    try {
      const { code } = await deps.api<{ code: string }>('/lobby', 'POST', { name: myName() });
      lobby = await deps.api<LobbyView>(`/lobby/${code}`);
      lobbyBase = `/lobby/${code}`;
      open(salaScreen);
    } catch (e) { say((e as Error).message); }
  }

  /** Seguir una partida cooperativa: a su sala de espera (o dentro, si tu compañero ya está jugando). */
  async function waitForGame(r: RoomSummary) {
    try {
      const res = await deps.api<LobbyView & { enter?: string }>(`/espera/${r.room}`, 'POST', { name: myName() });
      if (res.enter) { entering = true; deps.enter(res.enter); return; }
      lobby = res;
      lobbyBase = `/espera/${r.room}`;
      waitPartner = r.partner ?? '';
      open(salaScreen);
      void refreshLobby();
    } catch (e) { say((e as Error).message); }
  }

  async function refreshLobby() {
    if (!lobby || !lobbyBase) return;
    try {
      const v = await deps.api<LobbyView>(lobbyBase);
      const before = JSON.stringify(lobby);
      lobby = v;
      if (v.status !== 'open') {
        lobby = null;
        dropRoom();
        show();
        say('La sala se ha cerrado o ha caducado.');
        return;
      }
      if (v.phase === 'start' && v.room && !entering) { entering = true; clearInterval(pollTimer); deps.enter(v.room); return; }
      // El anfitrión pasa a elegir en cuanto estáis los dos listos: qué partida seguís (si ya tenéis) o cómo se juega.
      if (v.you === 'host' && v.phase === 'choose' && top().id !== 'rules') return open(() => (v.games?.length ? pairChoiceScreen() : rulesScreen(true)));
      if (v.phase !== 'choose' && top().id === 'rules') { stack = stack.filter((x) => x.id !== 'rules'); return show(); }
      if (JSON.stringify(v) !== before) show();
    } catch { /* se reintenta en el siguiente ciclo */ }
  }

  async function leaveRoom() {
    const base = lobbyBase;
    lobby = null;
    lobbyBase = '';
    dropRoom();
    show();
    if (base) await deps.api(`${base}/leave`, 'POST').catch(() => undefined);
  }

  async function setReady(ready: boolean) {
    if (!lobby || !lobbyBase) return;
    try {
      lobby = await deps.api<LobbyView>(`${lobbyBase}/ready`, 'POST', { ready });
      if (!ready) stack = stack.filter((x) => x.id !== 'rules');
      show();
      void refreshLobby();
    } catch (e) { say((e as Error).message); }
  }

  const spaced = (c = '') => `${c.slice(0, 3)} ${c.slice(3)}`;

  function salaScreen(): Screen {
    return {
      id: 'sala',
      title: () => (lobby?.direct ? `Partida con ${waitPartner || 'tu compañero'}` : `Sala ${spaced(lobby?.code)}`),
      info: () => {
        const v = lobby;
        if (!v) return null;
        const other = v.you === 'host' ? v.guest : v.host;
        const box = el('div', 'sala');
        if (!v.direct) {
          const code = el('div', 'code');
          code.append(el('span', '', 'Código de la sala'), el('b', '', spaced(v.code)));
          box.append(code);
        }
        const cards = el('div', 'cards');
        const mine = v.you === 'host' ? v.host : v.guest;
        // En la sala de espera de una partida guardada: tú y tu compañero. En una sala con código: anfitrión e invitado.
        const seats = v.direct
          ? ([['Tú', mine, true], ['Tu compañero', other, false]] as const)
          : ([['Anfitrión', v.host, v.you === 'host'], ['Invitado', v.guest, v.you === 'guest']] as const);
        for (const [who, p, you] of seats) {
          const c = el('div', 'card' + (p?.ready ? ' ready' : '') + (p && you ? ' you' : ''));
          c.append(el('span', 'role', who), el('b', '', p?.name ?? (v.direct && !you && waitPartner ? waitPartner : '· · ·')),
            el('span', 'state', !p ? 'Esperando a tu compañero...' : p.ready ? '✓ ¡Listo!' : 'Preparándose...'));
          cards.append(c);
        }
        box.append(cards);
        if (v.direct) {
          const partner = waitPartner || 'tu compañero';
          box.append(el('p', 'note', v.phase === 'start' ? '¡A jugar!'
            : !other ? `Esperando a ${partner}. Dile que entre en Multijugador > «Seguir con ${myName()}».`
              : 'Cuando estéis los dos listos, entráis juntos a la partida.'));
          return box;
        }
        const games = v.games?.length ?? 0;
        const together = games ? `Ya tenéis ${games === 1 ? 'una partida' : `${games} partidas`} juntos. ` : '';
        let note = !other ? 'Pásale el código a tu compañero para que entre en la sala.'
          : v.you === 'host' ? `${together}Cuando estéis los dos listos, elegirás ${games ? 'cuál seguís o si empezáis otra' : 'cómo se va a jugar'}.`
            : `${together}Cuando estéis los dos listos, ${v.host!.name} elegirá ${games ? 'cuál seguís o si empezáis otra' : 'cómo se va a jugar'}.`;
        if (v.phase === 'choose' && v.you === 'guest') note = `${v.host!.name} está eligiendo ${games ? 'partida' : 'cómo vais a jugar'}...`;
        if (v.phase === 'start') note = '¡A jugar!';
        box.append(el('p', 'note', note));
        return box;
      },
      opts: () => {
        const v = lobby;
        if (!v) return [];
        const me = v.you === 'host' ? v.host! : v.guest!;
        return [
          me.ready
            ? { label: 'Ya no estoy listo', go: () => void setReady(false) }
            : { label: '¡Listo!', go: () => void setReady(true) },
          { label: 'Salir de la sala', go: () => void leaveRoom() },
        ];
      },
      back: () => void leaveRoom(),
      poll: refreshLobby,
    };
  }

  // ---- cómo se juega: modo → (Nuzlocke) dificultad del Nuzlocke → rivales. Se elige aquí y solo aquí: dentro del
  // juego nadie lo pregunta. En cooperativo lo elige el anfitrión cuando los dos están listos.
  let mode = 0;
  let level: NuzlockeLevel = 'normal';
  let coop = false;
  const wizard = () => (coop ? { id: 'rules' as const, poll: refreshLobby } : {});
  const chosen = () => (mode ? `${MODES[mode][0]} · ${NUZLOCKE_LEVELS.find((l) => l.id === level)!.name}` : 'Normal');

  async function startGame() {
    const rules = settings({ difficulty, nuzlocke: mode > 0, soulLink: mode === 2, ...(mode ? { nuzlockeLevel: level } : {}) });
    if (!coop) return enterSolo(rules);
    if (!lobby?.code) return;
    try {
      lobby = await deps.api<LobbyView>(`/lobby/${lobby.code}/start`, 'POST', { name: myName(), settings: rules });
      void refreshLobby();
    } catch (e) { say((e as Error).message); }
  }

  /** Seguir una partida que la pareja ya tiene. */
  async function continuePair(room: string) {
    if (!lobby?.code) return;
    try {
      lobby = await deps.api<LobbyView>(`/lobby/${lobby.code}/start`, 'POST', { room });
      void refreshLobby();
    } catch (e) { say((e as Error).message); }
  }

  /** El anfitrión elige: seguir una de las partidas de la pareja o empezar otra. */
  function pairChoiceScreen(): Screen {
    coop = true;
    const pairSub = (g: PairGame) => [rulesText(g.settings), gameSub(g)].filter(Boolean).join(' · ');
    return {
      ...wizard(),
      title: () => '¿Qué partida jugáis?',
      info: () => el('p', 'note', 'Seguid una de vuestras partidas o empezad otra nueva. Cada una es solo de los dos.'),
      opts: () => [
        ...(lobby?.games ?? []).map((g, i) => ({ label: `Seguir ${i === 0 ? 'la última' : `la partida ${i + 1}`}`, sub: pairSub(g), go: () => void continuePair(g.room) })),
        { label: 'Nueva partida', hint: 'Una partida nueva para los dos, con otros objetos en el suelo. Las otras siguen guardadas.', go: () => open(() => rulesScreen(true)) },
        { label: 'Volver a la sala', go: () => void setReady(false) },
      ],
      back: () => void setReady(false),
    };
  }

  function rulesScreen(inCoop = true): Screen {
    coop = inCoop;
    mode = 0;
    return {
      ...wizard(),
      title: () => (coop ? '¿Cómo vais a jugar?' : '¿Cómo quieres jugar?'),
      info: () => el('p', 'note', 'Ponte sobre cada modo para ver en qué se diferencia.'),
      opts: () => [
        ...MODES.filter((_, i) => coop || i < 2).map(([n, d], i) => ({ label: n, hint: d, go: () => { mode = i; open(i ? levelScreen : rivalsScreen); } })),
        coop ? { label: 'Volver a la sala', go: () => void setReady(false) } : { label: 'Volver', go: back },
      ],
      ...(coop ? { back: () => void setReady(false) } : {}),
    };
  }

  function levelScreen(): Screen {
    return {
      ...wizard(),
      title: () => 'Dificultad del Nuzlocke',
      info: () => el('p', 'note', 'Las reglas son las mismas en las tres: solo cambian las Cenizas Sagradas que da cada líder de gimnasio. Una Ceniza devuelve a la vida a un Pokémon caído.'),
      opts: () => [
        ...NUZLOCKE_LEVELS.map((l) => ({ label: l.name, sub: ashesText(l.ashes), hint: l.info, go: () => { level = l.id; open(rivalsScreen); } })),
        { label: 'Volver', go: back },
      ],
    };
  }

  function rivalsScreen(): Screen {
    return {
      ...wizard(),
      title: () => 'Dificultad de los rivales',
      info: () => el('p', 'note', `Modo: ${chosen()}. Ahora elige cómo de fuertes serán los Entrenadores y los líderes. Al elegir, ${coop ? 'empezáis' : 'empieza la aventura'}.`),
      opts: () => [
        ...DIFFS.map(([id, n, d]) => ({ label: n, hint: d, go: () => { difficulty = id; void startGame(); } })),
        { label: 'Volver', go: back },
      ],
    };
  }

  function optionsScreen(): Screen {
    return {
      title: () => 'Opciones',
      info: () => el('p', 'note', 'Las opciones del juego (velocidad del texto, cámara, sonido...) están en el menú dentro de la partida.'),
      opts: () => [
        { label: 'Nombre', sub: myName(), go: () => open(nameScreen) },
        { label: 'Código de jugador', sub: 'Para seguir tus partidas en otro dispositivo', go: () => open(keyScreen) },
        { label: 'Controles', go: () => open(controlsScreen) },
        { label: 'Volver', go: back },
      ],
    };
  }

  function keyScreen(): Screen {
    let other = '';
    let shown = false;
    const use = () => {
      const k = other.trim();
      if (!deps.setPlayerId(k)) return say('Ese código de jugador no es válido.');
      rooms = null;
      other = '';
      void loadRooms().then(() => show());
      show();
      say('Código cambiado: ahora ves las partidas de ese código.');
    };
    return {
      title: () => 'Código de jugador',
      info: () => {
        const box = el('div', 'keybox');
        box.append(el('p', 'note', 'Tus partidas se guardan en la nube con este código. Cópialo en la app o en otro navegador para seguir jugando. No se lo pases a nadie: quien lo tenga puede usar tus partidas.'));
        box.append(el('code', 'key', shown ? deps.playerId() : '•'.repeat(24)));
        return box;
      },
      opts: () => [
        { label: shown ? 'Ocultar el código' : 'Mostrar el código', go: () => { shown = !shown; show(); } },
        {
          label: 'Copiar el código', go: async () => {
            try { await navigator.clipboard.writeText(deps.playerId()); say('¡Copiado!'); } catch { say('No se ha podido copiar: pulsa «Mostrar el código» y cópialo a mano.'); }
          },
        },
        { label: 'Usar otro código', input: { value: other, placeholder: 'Pega aquí un código de jugador', max: 64, secret: true, set: (x) => { other = x; }, submit: use } },
        { label: 'Volver', go: back },
      ],
    };
  }

  function controlsScreen(): Screen {
    return {
      title: () => 'Controles',
      info: () => {
        const ul = el('ul', 'controls');
        for (const [k, v] of [
          ['Flechas o WASD', 'moverte'], ['Mayús', 'correr'], ['Z o Espacio', 'hablar y aceptar'],
          ['X o Esc', 'cancelar'], ['Enter', 'abrir el menú'], ['Q', 'avance rápido'], ['Mando', 'también funciona'],
        ]) { const li = el('li'); li.append(el('b', '', k), el('span', '', v)); ul.append(li); }
        return ul;
      },
      opts: () => [{ label: 'Volver', go: back }],
    };
  }

  function settings(over: Partial<GameSettings>): GameSettings {
    return { nuzlocke: false, randomEncounters: true, difficulty: 'normal', soulLink: false, ...over };
  }

  async function loadRooms() {
    try {
      const { rooms: r } = await deps.api<{ rooms: RoomSummary[] }>('/me/rooms');
      rooms = r ?? [];
    } catch {
      rooms = [];
      say('No se ha podido conectar con el servidor.');
    }
  }

  badge();
  open(localStorage.getItem(NAME_KEY) ? mainScreen : nameScreen);
  const fromUrl = new URLSearchParams(location.search).get('codigo');
  if (fromUrl && localStorage.getItem(NAME_KEY)) { open(multiScreen); open(() => joinScreen(fromUrl)); }
  void deps.importLegacy().then((msg) => { if (msg) say(msg); }).finally(() => loadRooms().then(() => show()));

  return {
    /** Vuelve a la pantalla de inicio (por ejemplo, tras un error de conexión). */
    showAgain(message?: string) {
      entering = false;
      lobby = null;
      lobbyBase = '';
      dropRoom();
      root.hidden = false;
      rooms = null;
      show();
      void loadRooms().then(() => show());
      if (message) say(message);
    },
    hide() { clearInterval(pollTimer); root.hidden = true; },
  };
}
