// Interiores de los 14 gimnasios de Naipa: cada uno con su ambiente y su puzle, como en los juegos.
// Los planos son de casillas (sin imagen): el cliente los dibuja con los colores del gimnasio (GYM_PALETTES en
// src/client/textures.ts). Mecánicas (src/shared/content.ts): interruptores y barreras, hielo, flechas, cristal,
// agujeros y baldosas que teletransportan (warps al mismo mapa), bordillos y sala a oscuras.
//
// Leyenda común de los planos:
//   # pared · . suelo · = alfombra · S escenario · E salida · i hielo · ^ v < > flechas · g cristal · o agujero
//   p baldosa de teletransporte · L lava · w piscina · b pasarela · z cielo · R roca · k estantería · h seto
//   f flores · c mostrador · a butacas · _ bordillo · H debajo de un adorno (sólido)
// Marcas (se cambian por el suelo de debajo): @ líder · K su ayudante · 1-5 entrenadores · G guía
//   O estatua (con H debajo) · P maceta (con H debajo)
// Cada gimnasio puede añadir letras a la leyenda (interruptores y barreras: «switch:marca», «gate:marca»...).

type Dir = 'up' | 'down' | 'left' | 'right';

export const GYM_TILES: Record<string, string> = {
  '#': 'wall', '.': 'floor', '=': 'carpet', S: 'stage', E: 'mat', i: 'ice', '^': 'arrow-up', v: 'arrow-down', '<': 'arrow-left',
  '>': 'arrow-right', g: 'glass', o: 'pit', p: 'pad', L: 'lava', w: 'pool', b: 'walk', z: 'sky', R: 'boulder', k: 'shelf',
  h: 'hedge', f: 'flowers', c: 'counter', a: 'seat', _: 'ledge', H: 'house', s: 'sand',
};
export const GYM_SOLID = ['wall', 'glass', 'lava', 'pool', 'sky', 'boulder', 'shelf', 'hedge', 'counter', 'seat', 'house'];

export interface GymTrainer { dir: Dir; sight: number; under?: string; sets?: string }
export interface GymLayout {
  palette: string;
  rows: string[];
  legend?: Record<string, string>;
  trainers: GymTrainer[];
  /** Hacia dónde mira el líder (por defecto, abajo). */
  leaderDir?: Dir;
  /** Baldosas de teletransporte: parejas (x1, y1) <-> (x2, y2). */
  pads?: [number, number, number, number][];
  dark?: boolean;
  /** Lo que cuenta el guía de la entrada (la pista del puzle). */
  guide: string;
  /** Clase de los entrenadores del gimnasio: [nombre, sprite, chico o chica] (se van alternando). */
  crew: [string, string, 'm' | 'f'][];
  quotes: [string, string][];
}

// ------------------------------------------------------------------ laberintos (Folio y Tóner)
/**
 * Laberinto perfecto entre las filas 6 y 14 (de x = 2 a 16), con la entrada abajo y la salida arriba en x = 9.
 * Se prueban varias semillas y se queda el de camino más largo. Devuelve las filas y dónde van los
 * entrenadores: en un hueco del muro junto al camino, mirándolo (nadie puede pasar sin que le vean).
 */
function maze(wall: string, seed: number, n: number): { rows: string[]; trainers: { x: number; y: number; dir: Dir }[] } {
  const NX = 7, NY = 4; // nodos en x = 3 + 2i, y = 7 + 2j
  let best: { g: string[][]; path: [number, number][] } | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    let s = seed + attempt * 7919;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const g = Array.from({ length: 9 }, () => Array.from({ length: 15 }, () => wall));
    const seen = new Set<string>();
    const cell = (i: number, j: number) => [1 + 2 * i, 1 + 2 * j] as const; // dentro de la rejilla 15x9
    const stack: [number, number][] = [[3, NY - 1]];
    seen.add(`3,${NY - 1}`);
    { const [cx, cy] = cell(3, NY - 1); g[cy][cx] = '.'; }
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        .map(([di, dj]) => [i + di, j + dj] as [number, number])
        .filter(([a, b]) => a >= 0 && b >= 0 && a < NX && b < NY && !seen.has(`${a},${b}`));
      if (!next.length) { stack.pop(); continue; }
      const [a, b] = next[Math.floor(rnd() * next.length)];
      seen.add(`${a},${b}`);
      const [x0, y0] = cell(i, j), [x1, y1] = cell(a, b);
      g[(y0 + y1) / 2][(x0 + x1) / 2] = '.';
      g[y1][x1] = '.';
      stack.push([a, b]);
    }
    g[0][7] = '.'; g[8][7] = '.'; // salida (arriba) y entrada (abajo), en x = 9
    // Camino de la entrada a la salida.
    const prev = new Map<string, string>();
    const q: [number, number][] = [[7, 8]];
    prev.set('7,8', '');
    for (let k = 0; k < q.length; k++) {
      const [x, y] = q[k];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= 15 || ny >= 9 || g[ny][nx] !== '.' || prev.has(`${nx},${ny}`)) continue;
        prev.set(`${nx},${ny}`, `${x},${y}`);
        q.push([nx, ny]);
      }
    }
    const path: [number, number][] = [];
    for (let k = '7,0'; k; k = prev.get(k)!) path.unshift(k.split(',').map(Number) as [number, number]);
    if (!best || path.length > best.path.length) best = { g, path };
  }
  const { g, path } = best!;
  const onPath = new Set(path.map(([x, y]) => `${x},${y}`));
  const trainers: { x: number; y: number; dir: Dir }[] = [];
  const DIRV: [Dir, number, number][] = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
  for (let k = 1; k <= n; k++) {
    // Repartidos por el camino; en cada tramo, el primer hueco de muro que lo mire y (mejor) no toque otro camino.
    const from = Math.floor((path.length * k) / (n + 1));
    for (let d = 0; d < path.length * 2; d++) {
      const loose = d >= path.length;
      const [px, py] = path[(from + d) % path.length];
      const spot = DIRV.map(([, dx, dy]) => [px - dx, py - dy] as [number, number]).find(([wx, wy], idx) => {
        if (wx < 1 || wy < 1 || wx > 13 || wy > 7 || g[wy][wx] !== wall) return false;
        // Que no esté al lado de otro trozo de camino (solo ve el suyo) ni de otro entrenador.
        const around = DIRV.filter(([, dx, dy]) => g[wy + dy]?.[wx + dx] === '.').length;
        void idx;
        return (around === 1 || (loose && around === 2)) && !trainers.some((t) => Math.abs(t.x - (wx + 2)) + Math.abs(t.y - (wy + 6)) < 3);
      });
      if (!spot) continue;
      const [wx, wy] = spot;
      const dir = DIRV.find(([, dx, dy]) => wx + dx === px && wy + dy === py)![0];
      g[wy][wx] = String(k);
      trainers.push({ x: wx + 2, y: wy + 6, dir });
      break;
    }
  }
  void onPath;
  g[0][6] = '.'; // un hueco junto a la salida para hablar con el ayudante del líder
  return { rows: g.map((r) => r.join('')), trainers };
}

const HEAD = ['###################', '###################', '###################'];
const EXIT = '########EEE########';

const folio = maze('h', 1301, 3);
const toner = maze('g', 7717, 3);

// ------------------------------------------------------------------ los gimnasios
export const GYM_LAYOUTS: Record<string, GymLayout> = {
  // 1 · Normal · Almacén de sobres: pasillos de estanterías en zigzag; en cada hueco, un reponedor vigilando.
  'ciudad-sobre': {
    palette: 'sobre',
    rows: [
      ...HEAD,
      '##P....SSSSS....P##',
      '##H....SK@SS....H##',
      '##......===......##',
      '##.c..c.===.c..c.##',
      '##kkkkkk===3kkkkk##',
      '##...............##',
      '##.c...........c.##',
      '##..2kkkkkkkkkkkk##',
      '##...............##',
      '##...............##',
      '##kkkkkkkkkkkk1..##',
      '##.....=====.....##',
      '##O....=====....O##',
      '##H...G=====....H##',
      EXIT,
    ],
    trainers: [{ dir: 'right', sight: 2 }, { dir: 'left', sight: 2 }, { dir: 'left', sight: 3 }],
    guide: '¡Eh, aspirante! Esto era el almacén de sobres de Tomás.\nLas estanterías hacen de pasillo: en cada hueco hay un reponedor vigilando. ¡No se puede pasar sin combatir!',
    crew: [['Reponedor', 'npc-t2', 'm'], ['Reponedora', 'npc-t1', 'f']],
    quotes: [
      ['¡Alto! Este pasillo es solo para personal autorizado... ¡y para quien me gane!', 'Vale, vale... Pasa, pero no toques los sobres.'],
      ['¿Vienes a por un sobre? ¡Primero, un combate!', 'Me has dejado más vacío que un sobre abierto.'],
      ['El jefe dice que todo tiene un precio. ¡El de este pasillo es ganarme!', 'Pagado... y con creces.'],
    ],
  },
  // 2 · Bicho · Invernadero: setos con flores; los interruptores en forma de flor abren los setos.
  'pueblo-brillo': {
    palette: 'brillo',
    rows: [
      ...HEAD,
      '##ff...SSSSS...ff##',
      '##f....SK@SS....f##',
      '##.......=.......##',
      '##hhhhxxhhhhhhhhh##',
      '##m......h......n##',
      '##.f..f..h..f..f.##',
      '##.......h.......##',
      '##hhh..3hhh2..hhh##',
      '##.......h.......##',
      '##.......h.......##',
      '##hyyhhhhhhhh1..h##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    legend: { m: 'switch:gym2.flor1', n: 'switch:gym2.flor2', x: 'gate:gym2.flor1', y: 'gate:gym2.flor2' },
    trainers: [{ dir: 'right', sight: 2 }, { dir: 'right', sight: 2 }, { dir: 'left', sight: 2 }],
    guide: '¡Bienvenido al invernadero! Los setos se abren pisando las flores de los rincones.\nPrimero la de la derecha... y luego ya verás.',
    crew: [['Cazabichos', 'npc-t8', 'm'], ['Cazabichos', 'npc-chico', 'm']],
    quotes: [
      ['¡Shhh! Estaba mirando cómo brilla un Volbeat... ¡Ahora te toca a ti!', 'Me vuelvo a mirar bichos.'],
      ['¡Mis bichos han crecido en este invernadero! ¡Son fortísimos!', 'Necesitan más sol, creo.'],
      ['¿Has pisado la flor? ¡Pues ahora pisa la derrota!', 'La derrota me ha pisado a mí...'],
    ],
  },
  // 3 · Planta · Jardín laberinto: setos altos y caminos de un solo carril; los jardineros esperan en los recodos.
  'ciudad-folio': {
    palette: 'folio',
    rows: [
      ...HEAD,
      '##f.f..SSSSS..f.f##',
      '##.....SK@SS.....##',
      ...folio.rows.map((r) => `##${r}##`),
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: folio.trainers.map((t) => ({ dir: t.dir, sight: 1 })),
    guide: 'Este jardín es un laberinto de setos. Solo hay un camino hasta Ofelia...\nY los jardineros se esconden en los recodos: ¡no te los saltarás!',
    crew: [['Jardinera', 'npc-t4', 'f'], ['Jardinero', 'npc-t8', 'm']],
    quotes: [
      ['¡Te has perdido? Yo te enseño la salida... después de combatir.', 'Por ahí, por ahí. Bueno, o por allá.'],
      ['¡Estaba podando! Y ahora voy a podar tu equipo.', 'Me he podado yo solito...'],
      ['Las plantas crecen despacio, pero golpean fuerte.', 'Hoy no ha sido mi temporada.'],
    ],
  },
  // 4 · Agua · Piscina: pasarelas, compuertas e interruptores; el puente central se abre al final.
  'puerto-mazo': {
    palette: 'mazo',
    rows: [
      ...HEAD,
      '##...wwSSSSSww...##',
      '##.m.wwSK@SSww.n.##',
      '##...wwSS=SSww...##',
      '##...wwwwbwwww...##',
      '##...wwwwbwwww...##',
      '##...wwwwb3www...##',
      '##2..wwwwbwwww..1##',
      '##...wwwwbwwww...##',
      '##...wwwwbwwww...##',
      '##yyywwwwxwwww...##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    legend: { m: 'switch:gym4.puente', n: 'switch:gym4.compuerta', x: 'gate:gym4.puente', y: 'gate:gym4.compuerta' },
    trainers: [{ dir: 'left', sight: 2 }, { dir: 'right', sight: 2 }, { dir: 'left', sight: 1, under: 'b' }],
    guide: '¡Cuidado, que resbala! La compuerta de la izquierda se abre desde el otro lado de la piscina.\nY el puente del centro... desde la izquierda. ¡Mucha suerte!',
    crew: [['Nadador', 'npc-t2', 'm'], ['Nadadora', 'npc-t6', 'f']],
    quotes: [
      ['¡Hago cien largos al día! ¡Y un combate!', '¡Glub! Me he quedado sin aire.'],
      ['¿Vienes en bañador? ¡Pues a nadar!', 'Me voy a la ducha...'],
      ['Desde este puente no pasa nadie. ¡Bueno, nadie que no me gane!', 'Pasa, pasa. Y no salpiques.'],
    ],
  },
  // 5 · Fuego · Imprenta: cintas transportadoras sobre tinta hirviendo; hay que encontrar las que llevan arriba.
  'ciudad-calcomania': {
    palette: 'calcomania',
    rows: [
      ...HEAD,
      '##LL...SSSSS...LL##',
      '##L....SK@SS....L##',
      '##.......=.......##',
      '##........<<3....##',
      '##LLLLLLLLL^LLLvL##',
      '##LLLL>>>>>.>vLvL##',
      '##LLLL^LLLL2LvLvL##',
      '##L>>>.>>>vLLvLvL##',
      '##L^LL1LLLvLLvLvL##',
      '##L^LLLLLLvLLvLvL##',
      '##L^LLLLLLvLLvLvL##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: [{ dir: 'up', sight: 1 }, { dir: 'up', sight: 1 }, { dir: 'left', sight: 3 }],
    guide: 'Esto es la gran imprenta: las cintas te llevan solas por encima de la tinta hirviendo.\nAlgunas te devuelven a la entrada. ¡Fíjate bien hacia dónde van las flechas!\nLa cinta de la derecha baja del escenario a la entrada.',
    crew: [['Impresor', 'npc-t5', 'm'], ['Impresora', 'npc-t9', 'f']],
    quotes: [
      ['¡Recién salido de la imprenta! ¡Y caliente!', 'Me he quemado con mi propia tinta.'],
      ['¡Cada calcomanía sale perfecta! Como mis combates.', 'Esta ha salido torcida...'],
      ['¡Has llegado hasta arriba! Pero de aquí no pasas.', 'Bueno... sí que pasas.'],
    ],
  },
  // 6 · Volador · Correo aéreo: plataformas en el cielo y corrientes de aire que te llevan de una a otra.
  'altos-de-sello': {
    palette: 'sello',
    rows: [
      ...HEAD,
      '##zz...SSSSS...zz##',
      '##z....SK@SS....z##',
      '##z...3..=......z##',
      '##z^zzzzzzzzzzzvz##',
      '##z^zzzzzzzzzzzvz##',
      '##z^zzzzzzzzzzzvz##',
      '##....zzzzzzzzzvz##',
      '##2...<<<<<<<....##',
      '##zvzz>>>>>>v...1##',
      '##zvzz^zzzzzvzz^z##',
      '##zvzz^zzzzzvzz^z##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: [{ dir: 'left', sight: 3 }, { dir: 'right', sight: 3 }, { dir: 'left', sight: 3 }],
    guide: '¡Agárrate! Las corrientes de aire te llevan de una plataforma a otra.\nLa de abajo a la derecha sube; la de en medio da una vuelta y te devuelve aquí.\nY desde arriba, la corriente de la derecha te baja.',
    crew: [['Cartera aérea', 'npc-t3', 'f'], ['Cartero aéreo', 'npc-t2', 'm']],
    quotes: [
      ['¡Correo urgente! Contiene... ¡un combate!', 'Devuelto al remitente.'],
      ['¡Aquí arriba el viento sopla a mi favor!', 'Hoy sopla del otro lado.'],
      ['¡Has llegado volando! Pero aterrizas aquí.', 'Me has dejado por los suelos... y eso que estamos en el cielo.'],
    ],
  },
  // 7 · Eléctrico · Central: los interruptores cambian qué barreras tienen corriente (azules o rojas).
  'ciudad-voltio': {
    palette: 'voltio',
    rows: [
      ...HEAD,
      '##c.c..SSSSS..c.c##',
      '##.....SK@SS.....##',
      '##.......=.......##',
      '########rrr########',
      '##.....3.........##',
      '##........t...2..##',
      '#############uu####',
      '##...............##',
      '##.t.........1...##',
      '##...............##',
      '####uu#######rr####',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    legend: { t: 'toggle:gym7.carga', u: 'gateon:gym7.carga', r: 'gateoff:gym7.carga' },
    trainers: [{ dir: 'right', sight: 2 }, { dir: 'right', sight: 2 }, { dir: 'right', sight: 3 }],
    guide: 'Las barreras rojas tienen corriente cuando las azules no, y al revés.\nCada interruptor del suelo lo cambia todo. ¡Piensa antes de pisar!',
    crew: [['Técnico', 'npc-t10', 'm'], ['Técnica', 'npc-t9', 'f']],
    quotes: [
      ['¡Zzzt! ¿Notas el chispazo? ¡Es mi espíritu de combate!', 'Se me han fundido los plomos.'],
      ['Esta barrera la controlo yo. ¡Gánate el paso!', 'Cortocircuito total...'],
      ['¡Has cambiado la corriente! Muy listo. ¡Pero no más fuerte!', 'Vale, también más fuerte.'],
    ],
  },
  // 8 · Roca · Cantera: el líder espera en el foso; solo se baja saltando bordillos desde arriba.
  'cantera-relieve': {
    palette: 'relieve',
    rows: [
      ...HEAD,
      '##..........2....##',
      '##...............##',
      '##..........R....##',
      '##..RRR_____RRR..##',
      '##..RR3......RR..##',
      '##..RR.......RR.1##',
      '##__RR.......RR..##',
      '##..RR..S@KS.RR..##',
      '##..RR..SSSS.RR..##',
      '##..RRRRR_RRRRR..##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    leaderDir: 'up',
    trainers: [{ dir: 'left', sight: 1 }, { dir: 'down', sight: 1 }, { dir: 'right', sight: 5 }],
    guide: 'El foso de la cantera solo tiene una entrada: saltando desde arriba.\nSube por la derecha. Por la izquierda solo se baja.',
    crew: [['Cantero', 'npc-montanero', 'm'], ['Montañero', 'npc-t5', 'm']],
    quotes: [
      ['¡Esta cantera es mía! Bueno, del jefe. ¡Combate!', 'Me has dejado hecho polvo.'],
      ['¡Duro como la piedra! Así son mis Pokémon.', 'Bueno, como la piedra pómez...'],
      ['¡Has bajado al foso! Ya no hay vuelta atrás.', 'Ni para mí, por lo visto.'],
    ],
  },
  // 9 · Lucha · Dojo: tres rondas; cada karateka abre la puerta de la siguiente al perder.
  'ciudad-torneo': {
    palette: 'torneo',
    rows: [
      ...HEAD,
      '##P....SSSSS....P##',
      '##H....SK@SS....H##',
      '##.......=.......##',
      '########zzz########',
      '##.=====.3.=====.##',
      '##.=====...=====.##',
      '########yyy########',
      '##.=====.2.=====.##',
      '##.=====...=====.##',
      '########xxx########',
      '##.......1.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    legend: { x: 'gate:gym9.ronda1', y: 'gate:gym9.ronda2', z: 'gate:gym9.ronda3' },
    trainers: [{ dir: 'down', sight: 1, sets: 'gym9.ronda1' }, { dir: 'down', sight: 1, sets: 'gym9.ronda2' }, { dir: 'down', sight: 1, sets: 'gym9.ronda3' }],
    guide: 'Esto es un torneo: tres rondas antes de la final contra Bruno.\nCada karateka abre la puerta de la siguiente ronda cuando pierde. ¡Sin atajos!',
    crew: [['Karateka', 'npc-t7', 'm'], ['Cinturón Negro', 'npc-t7', 'm']],
    quotes: [
      ['¡Primera ronda! ¡Hu-ah!', '¡Uf! Pasas a la segunda ronda.'],
      ['¡Segunda ronda! ¡Mis puños no perdonan!', 'Pasas a las semifinales...'],
      ['¡Semifinal! ¡Nadie llega a la final sin pasar por mí!', 'La final es tuya. ¡Suerte!'],
    ],
  },
  // 10 · Tierra · Excavación: el suelo agrietado cede y te devuelve a la entrada. Solo hay un camino firme.
  'villa-arcilla': {
    palette: 'arcilla',
    rows: [
      ...HEAD,
      '##s.s..SSSSS..s.s##',
      '##.....SK@SS.....##',
      '##.......=.......##',
      '##oooooo3.ooooooo##',
      '##ooooooo....oooo##',
      '##oooooooooo.2ooo##',
      '##ooo........oooo##',
      '##ooo.ooooooooooo##',
      '##oo1.ooooooooooo##',
      '##ooo.....ooooooo##',
      '##ooooooo.ooooooo##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: [{ dir: 'right', sight: 1 }, { dir: 'left', sight: 1 }, { dir: 'right', sight: 1 }],
    guide: 'Cuidado: donde la tierra está agrietada, el suelo cede y te caes a la entrada.\nBusca la tierra lisa... y a los excavadores, que vigilan el camino firme.',
    crew: [['Arqueólogo', 'npc-t8', 'm'], ['Excavador', 'npc-montanero', 'm']],
    quotes: [
      ['¡He encontrado un fósil! Bueno, era una piedra. ¡Combate!', 'Otra piedra más...'],
      ['¿Has visto dónde pisas? Yo sí. ¡Y tú pisas mal!', 'Al final he pisado mal yo.'],
      ['Llevo tres días cavando aquí. ¡Necesito descansar con un combate!', 'Necesito descansar más...'],
    ],
  },
  // 11 · Veneno · Laboratorio: un laberinto de paredes de cristal que casi no se ven.
  'cienaga-toner': {
    palette: 'toner',
    rows: [
      ...HEAD,
      '##c.c..SSSSS..c.c##',
      '##.....SK@SS.....##',
      ...toner.rows.map((r) => `##${r}##`),
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: toner.trainers.map((t) => ({ dir: t.dir, sight: 1 })),
    guide: 'El laboratorio está lleno de paredes de cristal. ¡No se ven, pero están!\nFíjate en los brillos del suelo... y en quién te espera en cada recodo.',
    crew: [['Científica', 'npc-t9', 'f'], ['Científico', 'npc-t10', 'm']],
    quotes: [
      ['¡Pum! ¿Te has dado con el cristal? Ahora, con mi equipo.', 'Hipótesis refutada.'],
      ['Mi experimento necesita un rival. ¡Tú!', 'Experimento fallido.'],
      ['Esta pared es invisible. Mi victoria no.', 'Pues también era invisible...'],
    ],
  },
  // 12 · Hielo · Pista: se resbala hasta chocar con algo. Hay que encontrar las paradas buenas.
  'ciudad-escarcha': {
    palette: 'escarcha',
    rows: [
      ...HEAD,
      '##.....SK@SS.....##',
      '##.......=3......##',
      '#########.#########',
      '##iiRiiiiiiiiiiRi##',
      '##iiRiiiiiiiRiiiR##',
      '##iiiiiiiiiiRiiii##',
      '##iiRiiii.i.iiiii##',
      '##iiiiiii1i2iiiii##',
      '##iiiiRiiiiiRRiii##',
      '##iiRiiiiiiiiiiii##',
      '##iiiiiiiiRiiiiii##',
      '##.......=.......##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    trainers: [{ dir: 'up', sight: 1 }, { dir: 'up', sight: 1 }, { dir: 'left', sight: 1 }],
    guide: 'En el hielo no se frena: resbalas hasta chocar con una roca o una pared.\nLas casillas sin hielo sirven para parar. ¡Ánimo!',
    crew: [['Patinadora', 'npc-t1', 'f'], ['Patinador', 'npc-t2', 'm']],
    quotes: [
      ['¡Triple salto y combate!', 'Me he caído de culo...'],
      ['¡Brrr! ¡Un combate para entrar en calor!', '¡Me he quedado helada!'],
      ['¿Resbalas? Yo no. ¡Nunca!', 'Vale, a veces sí.'],
    ],
  },
  // 13 · Psíquico · Aulas de tasación: salas cerradas unidas por baldosas que teletransportan.
  'ciudad-gradua': {
    palette: 'gradua',
    rows: [
      ...HEAD,
      '##P....SSSSS....P##',
      '##H....SK@SS....H##',
      '##.......=.......##',
      '#########.#########',
      '##...p#.....#p...##',
      '##2p..#..p3.#..p.##',
      '##....#.....#....##',
      '###################',
      '##...p#.....#p...##',
      '##.p..#..p4.#..p1##',
      '##....#.....#....##',
      '###################',
      '##O.p....=....p.O##',
      '##H....G.=......H##',
      EXIT,
    ],
    pads: [[4, 15, 3, 12], [14, 15, 15, 12], [5, 11, 15, 8], [13, 11, 3, 8], [5, 7, 9, 8], [13, 7, 9, 12]],
    trainers: [{ dir: 'left', sight: 1 }, { dir: 'right', sight: 1 }, { dir: 'left', sight: 1 }, { dir: 'left', sight: 1 }],
    guide: 'Cada aula está cerrada: solo se sale por las baldosas que teletransportan.\nApunta adónde lleva cada una. Hay alguna que no lleva a ningún sitio...',
    crew: [['Médium', 'npc-senora', 'f'], ['Tasador', 'npc-t10', 'm']],
    quotes: [
      ['Ya sabía que aparecerías justo aquí.', 'Eso no lo había previsto.'],
      ['Tu carta vale... ¡un combate!', 'Tasación revisada: vales mucho.'],
      ['Mis Pokémon leen tu mente. ¡Ya saben qué vas a hacer!', 'Pues no lo sabían...'],
      ['Has elegido la baldosa equivocada. ¿O no?', 'Era la buena. Para ti.'],
    ],
  },
  // 14 · Hada · Teatro a oscuras: filas de butacas; solo se ve a tu alrededor. Los actores salen de la nada.
  'ciudad-ilustre': {
    palette: 'ilustre',
    rows: [
      ...HEAD,
      '##P....SSSSS....P##',
      '##H....SK@SS....H##',
      '##.......=.......##',
      '##aaaaaaa.aaaaaaa##',
      '##..............4##',
      '##..aaaaaaaaaaaaa##',
      '##3..............##',
      '##aaaaaaaaaaaaa..##',
      '##..............2##',
      '##..aaaaaaaaaaaaa##',
      '##1..............##',
      '##aaaaaaaaaaaaa..##',
      '##O......=......O##',
      '##H....G.=......H##',
      EXIT,
    ],
    dark: true,
    trainers: [{ dir: 'right', sight: 14 }, { dir: 'left', sight: 14 }, { dir: 'right', sight: 14 }, { dir: 'left', sight: 14 }],
    guide: '¡Se ha ido la luz del teatro! Bueno, en realidad es parte de la función.\nRecorre los pasillos entre las butacas. Los actores te esperan en la oscuridad...',
    crew: [['Actriz', 'npc-t6', 'f'], ['Actor', 'npc-t2', 'm']],
    quotes: [
      ['¡Tachán! ¿Te he asustado? ¡Es mi entrada en escena!', 'Fin del primer acto...'],
      ['¡Silencio, que empieza la función!', 'Telón.'],
      ['En la oscuridad, mis hadas brillan más.', 'Pues hoy no han brillado.'],
      ['¡Último acto! Después, la estrella de la obra.', 'Aplausos para ti.'],
    ],
  },
};
