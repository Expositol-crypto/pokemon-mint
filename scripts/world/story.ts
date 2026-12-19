// La historia de Naipa como datos: ciudades, rutas, gimnasios, la Liga y lo que dice cada persona.
// Lo usa scripts/world/build.ts. Los ids (mapas, entrenadores, marcas) no deben cambiar nunca:
// las partidas guardadas los recuerdan. Los textos y nombres visibles sí se pueden cambiar.
import type { DistrictCfg } from './districts';
import { ENSANCHES } from './ensanches';
import { BARRIO, HOUSE_QUESTS, ISLA_HOUSES, ROUTE_FOLK as QUEST_FOLK, ROUTE_PIER, ROUTE_REST } from './quests';

type Side = 'N' | 'S' | 'E' | 'W';
export type RouteKind = 'sendero' | 'claro' | 'puente' | 'pradera' | 'canal' | 'lago' | 'bosque' | 'descanso' | 'mar' | 'isla';
interface Ev { [k: string]: unknown; type: string; x: number; y: number }
type Cond = { flag?: string | string[]; not?: string | string[] };

export interface CityStory {
  slug: string; name: string; motto: string; exits: Side[]; tallgrass?: boolean; enc?: string; league?: boolean;
  gym?: { medal: number; leader: string; sprite: string; type: string; typeEs: string; tm: string; intro: string; defeat: string; after: string };
  /** Persona delante de la puerta del gimnasio mientras pase algo (p. ej. hasta vencer al Sindicato). */
  gymLock?: Omit<Ev, 'x' | 'y'>;
  /** Casas: `sprite` elige el edificio (si no, uno variado); `shop`: es una tienda (ver content/items.json). */
  houses: { name?: string; lab?: boolean; sprite?: string; shop?: string; clerk?: string; events: Ev[] }[];
  /** Casas del barrio nuevo (scripts/world/towns.ts, barrio): sus vecinos, con misiones. Si faltan, vecinos de ambiente. */
  barrio?: { name?: string; events: Ev[] }[];
  npcs: Ev[];
  centerNpcs: { sprite: string; name: string; text: string }[];
  /**
   * Distritos nuevos de las ciudades grandes (scripts/world/districts.ts): el plano (`cfg`), su lema, sus edificios
   * con puerta (`houses`, por su sprite; los grandes, con interior de laboratorio) y la gente de sus calles.
   */
  distritos?: { cfg: Omit<DistrictCfg, 'seed'>; motto: string; houses?: { name?: string; lab?: boolean; sprite?: string; shop?: string; clerk?: string; events: Ev[] }[]; folk?: [string, string, string][] }[];
}
export interface RouteStory {
  slug: string; name: string; from: string; to: string; side: Side; level: number;
  /**
   * Tramos de la ruta, de la entrada a la salida (ver docs/rutas.md): 'sendero' (camino con hierba alta y un
   * entrenador que lo vigila), 'claro' (zona abierta con objetos), 'puente' (sobre un río, con entrenadores en
   * fila), 'pradera' (hierba alta partida por setos con un hueco vigilado) y 'canal' (agua que se cruza nadando,
   * con pescadores en la orilla). Entre tramo y tramo, un paso estrecho con su entrenador.
   */
  plan: RouteKind[];
  /** Dificultad: 1 (equipos cortos), 2 (normal) o 3 (más Pokémon). `boss`: un Entrenador Guay espera al final. */
  tier: 1 | 2 | 3; boss?: boolean;
  gates?: ('bush' | 'water' | 'rock' | 'climb')[]; pockets?: ('bush' | 'water' | 'rock')[];
  theme?: 'cave'; trainerTypes?: string[]; flavor?: string;
  /** at: 'block0' | 'block1' (en el camino de entrada) | 'side' (al lado de la entrada, para combates de historia). */
  story?: (Omit<Ev, 'x' | 'y'> & { at: 'block0' | 'block1' | 'side' })[];
  /** Lo mismo en el otro extremo de la ruta (para los atajos que se abren más adelante en la historia). */
  storyEnd?: (Omit<Ev, 'x' | 'y'> & { at: 'block0' | 'block1' })[];
  /** Gente de la ruta (misiones, regalos, alguien con algo que contar): en un claro, una pradera o junto a un lago. */
  folk?: Omit<Ev, 'x' | 'y'>[];
  /** Quien pesca al final del embarcadero del lago. */
  pier?: Omit<Ev, 'x' | 'y'>;
  /** Gente de la casa de descanso (tramo 'descanso'), además de quien cura: en las casillas de una casa normal. */
  rest?: Ev[];
  /** Ruta por el mar ('mar': agua con arrecifes y nadadores; 'isla': isla grande con casa de descanso). */
  sea?: boolean;
  /** Sin salida: el último tramo es una isla con lo que haya en `end` (un legendario, un cartel...). */
  deadEnd?: boolean;
  end?: Omit<Ev, 'x' | 'y'>[];
}
interface Boss { id: string; name: string; sprite: string; types: string[]; species?: string[]; intro: string; defeat: string; sign: string; room: string; extra?: Ev[] }

const CAPS = [15, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74, 80, 86, 92, 100];
const m = (n: number) => `medal.${n}`;
const npc = (x: number, y: number, sprite: string, name: string, text: string, cond?: Cond, dir = 'down'): Ev =>
  ({ type: 'npc', x, y, dir, sprite, name, text, ...(cond ? { if: cond } : {}) });
const gift = (id: string, x: number, y: number, sprite: string, name: string, item: string, qty: number, text: string, after: string, dir = 'down'): Ev =>
  ({ type: 'gift', id, x, y, dir, sprite, name, item, qty, text, after });
const prodigio = (n: number, medal: number, x: number, y: number): Ev[] => [
  {
    type: 'trade', id: `trade.prodigio${n}`, x, y, dir: 'down', sprite: 'npc-prodigio', name: 'Don Prodigio', if: { flag: m(medal) },
    text: `¡Saludos! Soy Don Prodigio, comerciante de cartas... y de Pokémon.\nDame un Pokémon de tu equipo y te daré el que tú quieras, de cualquier región y al mismo nivel. Solo uno, ¿eh? Y nada de legendarios.`,
    after: 'Un trato es un trato. Busca a mis hermanos por Naipa: hay cinco Don Prodigio.',
  },
  npc(x, y, 'npc-prodigio', 'Don Prodigio', `Ahora no hago tratos con cualquiera. Vuelve cuando tengas la medalla ${medal}.`, { not: m(medal) }),
];
/** Guardias del Sindicato que cortan el paso hasta conseguir la medalla de la ciudad. */
const blockers = (medal: number, who: 'holo' | 'guardia', city: string): RouteStory['story'] => {
  const text = who === 'holo'
    ? `¡Alto! Este camino es propiedad del Sindicato Holo.\nSolo pasa quien tenga la medalla de ${city}. Y no creo que el Scalper te la dé.`
    : `Lo siento, el camino está cortado. Los entrenadores sin la medalla de ${city} no pueden pasar.`;
  return [
    { at: 'block0', type: 'npc', dir: 'down', sprite: who === 'holo' ? 'npc-holo' : 'npc-guardia', name: who === 'holo' ? 'Recluta Holo' : 'Guardia', text, if: { not: m(medal) } },
    { at: 'block1', type: 'npc', dir: 'down', sprite: who === 'holo' ? 'npc-holo2' : 'npc-guardia', name: who === 'holo' ? 'Recluta Holo' : 'Guardia', text, if: { not: m(medal) } },
  ];
};
/** Atajo cerrado hasta un momento de la historia: dos personas cortan el paso en cada extremo. */
const shortcut = (open: string, who: [string, string], text: string): (Omit<Ev, 'x' | 'y'> & { at: 'block0' | 'block1' })[] => [
  { at: 'block0', type: 'npc', dir: 'down', sprite: who[0], name: who[1], text, if: { not: open } },
  { at: 'block1', type: 'npc', dir: 'down', sprite: who[0], name: who[1], text, if: { not: open } },
];
const rival = (id: string, level: number, intro: string, defeat: string, species: string[]): Omit<Ev, 'x' | 'y'> & { at: 'side' } => ({
  at: 'side', type: 'trainer', id, dir: 'right', sight: 2, sprite: 'npc-rival', name: 'Dani', doubles: true, intro, defeat,
  reward: level * 60, team: species.map((s, i) => ({ species: s, level: level - (species.length - 1 - i) })),
});
const boss = (id: string, name: string, sprite: string, level: number, intro: string, defeat: string, species: string[], extra: Partial<Ev> = {}): Omit<Ev, 'x' | 'y'> & { at: 'side' } => ({
  at: 'side', type: 'trainer', id, dir: 'right', sight: 2, sprite, name, doubles: true, intro, defeat, reward: level * 80,
  team: species.map((s, i) => ({ species: s, level: level - (species.length - 1 - i) % 2 })), ...extra,
});

const cities: CityStory[] = [
  {
    slug: 'ciudad-sobre', name: 'Ciudad Sobre', motto: 'La ciudad de los sobres... que nadie puede comprar.', exits: ['S', 'W'],
    gym: {
      medal: 1, leader: 'Tomás', sprite: 'npc-l1', type: 'Normal', typeEs: 'Normal', tm: 'facade',
      intro: '¿Vienes a comprar sobres? Están agotados. Bueno... para ti cuestan diez veces más.\n¿Que quieres mi medalla? ¡Gánatela, si puedes!',
      defeat: 'Está bien, está bien... Los sobres volverán a las tiendas a su precio.\nToma la Medalla Sobre y la Carta Origen de tipo Normal. No le digas a la Grading Company que te la he dado.',
      after: 'Tomás ha vuelto a poner los sobres en las estanterías. ¡Hasta parece contento!',
    },
    houses: [
      { name: 'Bazar de Tomás', events: [
        npc(2, 4, 'npc-dependiente', 'Dependiente', 'Lo siento, no quedan sobres. El jefe se los lleva todos al almacén.\nSi alguien le ganara en su gimnasio, a lo mejor cambiaba de idea...', { not: m(1) }, 'down'),
        npc(2, 4, 'npc-dependiente', 'Dependiente', '¡Volvemos a tener sobres a su precio! Gracias a ti, el bazar está lleno de niños otra vez.', { flag: m(1) }, 'down'),
        gift('gift.sobre.mt-trabajo', 10, 6, 'npc-chica', 'Coleccionista', 'tm.workup', 1, '¡Eres quien va a por Tomás! Toma, esta MT te ayudará.', 'Avivar sube el Ataque y el Ataque Especial. ¡Perfecto antes de un gimnasio!', 'left'),
      ] },
      { events: [
        npc(3, 5, 'npc-senora', 'Señora', 'Mi hijo ahorró todo el verano para un sobre y no encontró ni uno.\nLos Scalpers compran todo lo que sale y lo revenden a precios imposibles.', undefined, 'right'),
        gift('gift.sobre.pociones', 11, 4, 'npc-abuelo', 'Abuelo', 'superpotion', 2, 'Vas a por el gimnasio, ¿verdad? Llévate estas Superpociones.', 'Tomás usa Pokémon de tipo Normal. Los de tipo Lucha le hacen mucho daño.'),
      ] },
      { name: 'Bazar de Tomás', shop: 'balls', sprite: 'bld-shop-cafe', clerk: 'npc-l1', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-nino', 'Niño', 'He visto a un tipo con uniforme azul y rojo entrar en el bazar de Tomás con un paquete.\n¿Será la carta de tu abuela?'),
      npc(19, 8, 'npc-joven', 'Chica', 'Dicen que el gimnasio de Tomás solo admite combates dobles. ¡Lleva al menos dos Pokémon en forma!'),
      npc(18, 19, 'npc-holo', 'Recluta Holo', 'Je, je... La carta que buscas ya va camino del oeste. ¡Nunca la alcanzarás!', { not: m(1) }),
      npc(18, 19, 'npc-chico', 'Chico', 'El recluta del Sindicato salió corriendo hacia Pueblo Brillo cuando ganaste a Tomás.', { flag: m(1) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'En cada Centro Pokémon hay tienda y PC. ¡Y la enfermera rellena tu Pokévial!' }],
  },
  {
    slug: 'pueblo-brillo', name: 'Pueblo Brillo', motto: 'Donde brillan las cartas holográficas.', exits: ['E', 'N'], tallgrass: true,
    gym: {
      medal: 2, leader: 'Lía', sprite: 'npc-l2', type: 'Bug', typeEs: 'Bicho', tm: 'uturn',
      intro: 'Cada carta holográfica de bichos de este pueblo es mía. ¡Mía!\nSi me ganas, a lo mejor te dejo mirar una.',
      defeat: 'Mis holos... Vale. Las devolveré a la tienda del pueblo.\nLa Medalla Holo y la Carta Origen de tipo Bicho son tuyas.',
      after: 'Lía ha montado una exposición gratuita con sus cartas holográficas. ¡Hay cola para verla!',
    },
    houses: [
      { sprite: 'bld-house-orange', events: [
        ...prodigio(1, 2, 6, 6),
        npc(10, 8, 'npc-chico', 'Chico', 'Don Prodigio te cambia cualquier Pokémon por el que quieras. ¡Hasta uno de otra región!', undefined, 'up'),
      ] },
      { events: [
        gift('gift.brillo.ultraball', 3, 5, 'npc-montanero', 'Coleccionista', 'greatball', 5, 'Me sobran Super Balls. Toma, para tus capturas.', 'Las Super Balls atrapan mejor que las Poké Balls normales.', 'right'),
      ] },
      { name: 'Herbolario Brillo', shop: 'herbolario', sprite: 'bld-shop-flower', clerk: 'npc-senora', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-senora', 'Señora', 'Lía compra todas las cartas de bichos que llegan al pueblo. ¡Hasta las de mi nieto!'),
      npc(19, 8, 'npc-holo2', 'Recluta Holo', 'El jefe dice que la carta de la vieja es la llave de algo muy gordo... Uy, ¡yo no he dicho nada!', { not: m(2) }),
      npc(19, 8, 'npc-joven', 'Chica', 'El recluta del Sindicato se ha ido hacia Ciudad Folio. Dicen que allí tienen un almacén.', { flag: m(2) }),
      npc(13, 17, 'npc-rival', 'Dani', 'Vaya, has ganado a Lía... Yo solo hago recados para los Scalpers, ¿vale?\nMe pagan bien y no hago daño a nadie. ...Creo.', { flag: m(2), not: m(4) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Los Pokémon de tipo Fuego, Volador y Roca vienen genial contra los bichos de Lía.' }],
  },
  {
    slug: 'ciudad-folio', name: 'Ciudad Folio', motto: 'Aquí se fabrica el papel de todas las cartas.', exits: ['S', 'E'],
    gym: {
      medal: 3, leader: 'Hortensia', sprite: 'npc-l3', type: 'Grass', typeEs: 'Planta', tm: 'gigadrain',
      intro: 'Sin mi papel no hay cartas, y sin cartas no hay negocio.\nYo decido cuánto papel sale de Folio. ¿Y tú quién eres para decirme nada?',
      defeat: 'Tus Pokémon han crecido como enredaderas...\nToma la Medalla Folio y la Carta Origen de tipo Planta. Y esto: con unas Tijeras podrás cortar los arbustos del camino.',
      after: 'Las imprentas de Naipa vuelven a recibir papel. ¡Ya no hay excusa para las tiradas cortas!',
    },
    houses: [
      { name: 'Almacén de papel', lab: true, events: [
        npc(8, 10, 'npc-holo', 'Recluta Holo', 'Este almacén lo usamos para esconder lo que robamos. La carta de tu abuela pasó por aquí...\nPero ya se la ha llevado el Tasador Esquina hacia el este.', { not: m(3) }, 'up'),
        npc(8, 10, 'npc-ejecutivo', 'Empleado', 'El Sindicato ha abandonado el almacén. Se dejaron una caja de Revivir, ¡quédatela!', { flag: m(3) }, 'up'),
        { type: 'item', id: 'item.folio.almacen', x: 15, y: 9, item: 'revive', qty: 2 },
        gift('gift.folio.tijeras', 6, 5, 'npc-montanero', 'Jardinero', 'tm.bulletseed', 1, 'Soy el jardinero de Hortensia. Toma esta MT de Recurrente.', 'Con la medalla de Hortensia tendrás las Tijeras: los arbustos pequeños se cortan con solo caminar hacia ellos.', 'down'),
      ] },
      { name: 'Papelería Folio', shop: 'mt', sprite: 'bld-shop-cafe', clerk: 'npc-ejecutivo', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-abuelo', 'Anciano', 'Hortensia controla el papel con el que se imprimen las cartas. Si no le pagan, no imprime.'),
      npc(19, 8, 'npc-joven', 'Chica', 'Al este, camino de Puerto Mazo, hay arbustos que cortan el paso. ¡Hace falta la medalla de Hortensia para cortarlos!'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Planta: Fuego, Hielo, Volador, Veneno y Bicho.' }],
  },
  {
    slug: 'puerto-mazo', name: 'Puerto Mazo', motto: 'Puerto y aduana de Naipa.', exits: ['W', 'E', 'S'],
    gym: {
      medal: 4, leader: 'Bruno', sprite: 'npc-l4', type: 'Water', typeEs: 'Agua', tm: 'scald',
      intro: 'Soy el jefe de aduanas. Por mi puerto pasa todo... y el Sindicato me obliga a mirar hacia otro lado.\nSi de verdad puedes con ellos, demuéstramelo.',
      defeat: 'Por fin alguien con agallas. Toma la Medalla Aduana y la Carta Origen de tipo Agua.\nCon ella, tu Pokémon te llevará nadando por el mar. Y te diré algo: el Tasador Brillo descarga cartas robadas en la ruta del este.',
      after: 'Bruno ha cerrado el muelle del Sindicato. Dice que ya no le dan miedo.',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-montanero', 'Marinero', 'Por las noches llegan barcas sin bandera. Descargan cajas con el logo azul y rojo.', undefined, 'right'),
        gift('gift.mazo.mt-hidropulso', 11, 4, 'npc-joven', 'Chica', 'tm.waterpulse', 1, '¡Hola! A mí también me encanta el agua. Toma esta MT.', 'Hidropulso a veces confunde al rival.'),
      ] },
      { events: [
        npc(5, 8, 'npc-senora', 'Señora', 'Dicen que la familia de Bruno está amenazada por el Sindicato. Por eso hace lo que le mandan.', undefined, 'up'),
      ] },
      { name: 'Mercado del Puerto', shop: 'puerto', sprite: 'bld-shop-cafe', clerk: 'npc-montanero', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-montanero', 'Pescador', 'El mar del este solo se cruza nadando. ¡Consigue la medalla de Bruno!'),
      npc(19, 8, 'npc-rival', 'Dani', 'Ganaste a Esquina... El Sindicato está furioso.\nYo... sigo trabajando para ellos. Necesito el dinero. No me mires así.', { flag: m(3), not: m(5) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Agua: Planta y Eléctrico. ¡Bruno no perdona!' }],
  },
  {
    slug: 'ciudad-calcomania', name: 'Ciudad Calcomanía', motto: 'La gran imprenta de Naipa.', exits: ['W', 'N'],
    gym: {
      medal: 5, leader: 'Carmen', sprite: 'npc-l5', type: 'Fire', typeEs: 'Fuego', tm: 'flamethrower',
      intro: '¿Sabes qué pasa cuando quemas la mitad de una tirada? Que la otra mitad vale el doble.\n¡Y tú vas a arder como esas cartas!',
      defeat: 'No... mis llamas se apagan. Toma la Medalla Tinta y la Carta Origen de tipo Fuego.\nNo volveré a quemar ni una carta. Te lo prometo.',
      after: 'Carmen ahora imprime tiradas enteras. Los sobres de Naipa vuelven a estar llenos.',
    },
    gymLock: { type: 'npc', dir: 'down', sprite: 'npc-holo', name: 'Recluta Holo', if: { not: 'trainer.historia.pliego' },
      text: 'El gimnasio está cerrado. Órdenes del Tasador Pliego.\nSi quieres entrar, ve a hablar con él a la imprenta clandestina... si te atreves.' },
    houses: [
      { name: 'Imprenta clandestina', lab: true, events: [
        { type: 'trainer', id: 'trainer.historia.pliego', x: 12, y: 8, dir: 'down', sight: 0, sprite: 'npc-tasador', name: 'Tasador Pliego', doubles: true,
          intro: 'Así que tú eres quien va desmontando nuestro negocio. Soy Pliego, el falsificador del Sindicato Holo.\nAquí imprimimos cartas falsas que la Grading Company certifica como auténticas. ¿Sorprendido?',
          defeat: 'Imposible... Está bien, la imprenta es tuya.\nPero esto no acaba aquí. El Sindicato solo obedece a la Grading Company. Y la Grading Company es dueña de la Liga.',
          reward: 3500, prizes: [{ item: 'goldbottlecap', qty: 1 }],
          team: [{ species: 'mrmime', level: 40 }, { species: 'ditto', level: 40 }, { species: 'zoroark', level: 41 }, { species: 'smeargle', level: 41 }] },
        npc(8, 10, 'npc-holo2', 'Recluta Holo', 'Estas máquinas imprimen cartas falsas día y noche. ¡Nadie distingue una falsa de una auténtica!', { not: 'trainer.historia.pliego' }, 'up'),
        npc(8, 10, 'npc-ejecutivo', 'Impresor', 'Hemos parado las máquinas. Las cartas falsas van a la basura.', { flag: 'trainer.historia.pliego' }, 'up'),
      ] },
      { events: [
        ...prodigio(2, 5, 6, 6),
      ] },
      { name: 'Boutique Calcomanía', shop: 'boutique', sprite: 'bld-shop-flower', clerk: 'npc-chica', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-abuelo', 'Impresor jubilado', 'Carmen quema tiradas enteras para que las cartas valgan más. ¡Qué desperdicio!'),
      npc(19, 8, 'npc-joven', 'Chica', 'Dicen que en la casa del medio imprimen cartas falsas. ¡El Sindicato Holo tiene la llave!'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: '¿Sabías que el Pokévial se recarga en cualquier Centro? Y con más medallas tendrás más.' }],
  },
  {
    slug: 'altos-de-sello', name: 'Altos de Sello', motto: 'Correo aéreo de toda la región.', exits: ['S', 'E'], tallgrass: true,
    gym: {
      medal: 6, leader: 'Aitor', sprite: 'npc-l6', type: 'Flying', typeEs: 'Volador', tm: 'airslash',
      intro: 'Mis Pokémon voladores llevan las cartas de Naipa de un lado a otro... y algunas se pierden por el camino. ¡Qué casualidad!',
      defeat: 'Me has dejado sin viento. La Medalla Sello y la Carta Origen de tipo Volador son tuyas.\nLos envíos llegarán completos a partir de hoy.',
      after: 'Aitor ha devuelto todos los envíos perdidos. ¡Algunos llevaban años desaparecidos!',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-senora', 'Señora', 'Pedí una carta por correo hace un año. Aitor dice que se perdió... ¡y la vi a la venta en su tienda!', undefined, 'right'),
        gift('gift.sello.mt-golpe-aereo', 11, 4, 'npc-nino', 'Niño', 'tm.aerialace', 1, '¡Los Pokémon voladores molan! Toma esta MT.', 'Golpe Aéreo nunca falla.'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-rival', 'Dani', 'Me han mandado vigilarte. Pero... ¿sabes qué he visto en la imprenta? Pokémon encerrados en jaulas, trabajando sin parar.\nNo sé si quiero seguir con esto.', { flag: m(5), not: 'trainer.historia.dani3' }),
      npc(19, 8, 'npc-montanero', 'Montañero', 'Desde aquí arriba se ve la Meseta Baraja, la sede de la Grading Company. Dicen que allí está la Liga.'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Volador: Eléctrico, Hielo y Roca.' }],
  },
  {
    slug: 'ciudad-voltio', name: 'Ciudad Voltio', motto: 'La ciudad que nunca se desconecta.', exits: ['W', 'S'],
    gym: {
      medal: 7, leader: 'Nerea', sprite: 'npc-l7', type: 'Electric', typeEs: 'Eléctrico', tm: 'thunderbolt',
      intro: '¡Hola, chat! Hoy abrimos sobres en directo... y luego los vendemos al triple.\nOh, ¿un retador? ¡Esto va a dar muchas visitas!',
      defeat: 'Mis seguidores están flipando... Vale, toma la Medalla Directo y la Carta Origen de tipo Eléctrico.\nA partir de hoy, los sobres que abra serán para sortearlos gratis.',
      after: 'Nerea ahora sortea sus sobres en directo. ¡Tiene más seguidores que nunca!',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-chico', 'Chico', 'Vi el directo de Nerea: abrió cien sobres y se quedó con todas las cartas buenas.', undefined, 'right'),
        gift('gift.voltio.mt-onda-voltio', 11, 4, 'npc-joven', 'Chica', 'tm.shockwave', 1, 'Soy fan de Nerea... bueno, era. Toma esta MT.', 'Onda Voltio nunca falla.'),
      ] },
      { name: 'Electrónica Voltio', shop: 'voltio', sprite: 'bld-shop-cafe', clerk: 'npc-chico', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-ejecutivo', 'Empleado de la Grading Company', 'Cada carta que Nerea abre la certificamos nosotros. Una nota alta, un precio alto. Así funciona el negocio.'),
      npc(19, 8, 'npc-joven', 'Chica', 'Al sur está la Cueva Relieve. Hay que cruzarla para llegar a Cantera Relieve.'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Eléctrico, los de tipo Tierra son inmunes. ¡Llévate uno!' }],
  },
  {
    slug: 'cantera-relieve', name: 'Cantera Relieve', motto: 'Piedra, sellos y polvo.', exits: ['N', 'S', 'W'],
    gym: {
      medal: 8, leader: 'Gonzalo', sprite: 'npc-l8', type: 'Rock', typeEs: 'Roca', tm: 'rockslide',
      intro: 'Vendo sellos de autenticidad a quien pague más. Un sello mío convierte una falsa en auténtica.\n¿No te gusta? Pues rómpelo, si puedes.',
      defeat: 'Has roto mis rocas... y mis sellos. Toma la Medalla Relieve y la Carta Origen de tipo Roca.\nCon ella podrás romper las rocas que cortan los caminos.',
      after: 'Gonzalo ha destruido todos sus sellos falsos. Ahora talla estatuas de Pokémon.',
    },
    houses: [
      { events: [
        ...prodigio(3, 8, 6, 6),
      ] },
      { events: [
        gift('gift.cantera.mt-tumba-rocas', 3, 5, 'npc-montanero', 'Minero', 'tm.rocktomb', 1, 'Toma esta MT, chaval. La roca es más dura de lo que parece.', 'Tumba Rocas baja la Velocidad del rival.', 'right'),
        gift('gift.cantera.dani', 11, 4, 'npc-rival', 'Dani', 'revive', 3, '...Lo he dejado. Ya no trabajo para el Sindicato.\nToma, unos Revivir. Considéralo una disculpa. Y ahora vamos a por ellos, juntos.', 'El Sindicato Holo responde ante la Grading Company. Y la Grading Company es la Liga. Tenemos que llegar hasta arriba.'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-abuelo', 'Anciano', 'En la cantera se encontraron fragmentos de unas tablas antiguas. Dicen que con ellos se hizo la tinta de las Cartas Origen.'),
      npc(19, 8, 'npc-joven', 'Chica', 'Al sur, el camino a Ciudad Torneo está cortado por rocas. ¡Hace falta la medalla de Gonzalo!'),
      { ...gift('gift.cantera.tabla', 9, 13, 'npc-l8', 'Gonzalo', 'masterball', 1,
        '¡Por fin llegas! Tallando una estatua encontré esto enterrado: un trozo de la Tabla Origen.\nDice: «Arceus solo acude a quien gana las cartas, nunca a quien las compra». Lacre no lo sabe... y no debe saberlo.\nY toma esto: el Sindicato lo escondía en la cantera. Úsala bien.',
        'Con la Master Ball atraparás a cualquier Pokémon. Guárdala para alguien muy especial.'), sets: 'story.tabla', if: { flag: m(11) } },
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Roca: Agua, Planta, Lucha, Tierra y Acero.' }],
  },
  {
    slug: 'ciudad-torneo', name: 'Ciudad Torneo', motto: 'Sede de los torneos de Naipa.', exits: ['N', 'W'],
    gym: {
      medal: 9, leader: 'Kira', sprite: 'npc-l9', type: 'Fighting', typeEs: 'Lucha', tm: 'brickbreak',
      intro: 'Soy jueza de torneos. Los premios siempre acaban en manos de quien yo quiero.\nHoy el premio es mi medalla... y no pienso perderla.',
      defeat: 'Un combate limpio... hacía años que no veía uno. Toma la Medalla Torneo y la Carta Origen de tipo Lucha.\nTe diré un secreto: Marco Lacre, el presidente de la Grading Company, va a celebrar una gran subasta en Ciudad Gradua.',
      after: 'Kira ha devuelto los premios a los verdaderos ganadores de sus torneos.',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-chico', 'Chico', 'Gané un torneo y Kira me descalificó por llevar los cordones desatados. ¡Se quedó mi premio!', undefined, 'right'),
        gift('gift.torneo.mt-demolicion', 11, 4, 'npc-montanero', 'Karateka', 'tm.brickbreak', 1, '¡Hu-ha! Toma esta MT y entrena duro.', 'Demolición rompe Reflejo y Pantalla Luz.'),
      ] },
      { name: 'Tienda del Torneo', shop: 'torneo', sprite: 'bld-shop-cafe', clerk: 'npc-guardia', events: [] },
    ],
    npcs: [
      npc(12, 6, 'npc-rival', 'Dani', '¡Te estaba esperando! Los Scalpers que has vencido están de nuestro lado. Tomás, Lía, Bruno...\nDicen que la Grading Company quiere las 18 Cartas Origen. ¡Y la de tu abuela es la clave para leerlas!', { flag: m(8) }),
      npc(19, 8, 'npc-ejecutivo', 'Ejecutivo de la Grading Company', 'La subasta de Ciudad Gradua será histórica. El presidente Lacre pujará por algo muy especial.'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Lucha: Volador, Psíquico y Hada.' }],
  },
  {
    slug: 'villa-arcilla', name: 'Villa Arcilla', motto: 'Excavaciones y ruinas antiguas.', exits: ['E', 'N', 'W'], tallgrass: true,
    gym: {
      medal: 10, leader: 'Ramiro', sprite: 'npc-l10', type: 'Ground', typeEs: 'Tierra', tm: 'earthquake',
      intro: 'Desentierro cartas de hace siglos y las vendo a coleccionistas millonarios.\nLa historia tiene un precio, chaval. ¡Y es muy alto!',
      defeat: 'Me has enterrado... Toma la Medalla Arcilla y la Carta Origen de tipo Tierra.\nCon ella podrás escalar las paredes de roca. Y donaré las cartas antiguas al museo.',
      after: 'Ramiro ha abierto un pequeño museo con las cartas que desenterró.',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-abuelo', 'Arqueólogo', 'En las ruinas encontramos un grabado: dieciocho cartas alrededor de un Pokémon enorme. Arceus...', undefined, 'right'),
        gift('gift.arcilla.mt-excavar', 11, 4, 'npc-nino', 'Niño', 'tm.dig', 1, '¡He encontrado esta MT excavando! Para ti.', 'Excavar esquiva un turno y ataca al siguiente.'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-montanero', 'Escalador', 'Al norte hay una pared de roca. Con la medalla de Ramiro tu Pokémon podrá escalarla.'),
      npc(19, 8, 'npc-rival', 'Dani', '¡Has ganado a Ramiro! Pero el arqueólogo del norte no deja pasar a nadie: tiene un grabado que nadie sabe leer.\nTu abuela Remedios sí sabe. ¡Han abierto el Paso Arcilla, al oeste del pueblo: llega directo a Pueblo Barajas!', { flag: m(10), not: 'story.calco' }),
      npc(19, 8, 'npc-joven', 'Chica', 'El Paso Arcilla, al oeste, lleva directo a Pueblo Barajas. ¡Qué atajo!', { flag: 'story.calco' }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Tierra: Agua, Planta y Hielo. ¡Y los voladores no reciben daño de Terremoto!' }],
  },
  {
    slug: 'cienaga-toner', name: 'Ciénaga Tóner', motto: 'Tinta, barro y secretos.', exits: ['S', 'W', 'E'], tallgrass: true,
    gym: {
      medal: 11, leader: 'Olga', sprite: 'npc-l11', type: 'Poison', typeEs: 'Veneno', tm: 'sludgebomb',
      intro: 'Yo hice la tinta de las falsificaciones del Sindicato. Veneno puro, como mis Pokémon.\nPero... a veces me pregunto si vale la pena.',
      defeat: 'Ya está. Lo dejo. Toma la Medalla Tóner y la Carta Origen de tipo Veneno.\nEl Sindicato me obligaba a todo. A partir de hoy, la tinta de Ciénaga Tóner será para cartas de verdad.',
      after: 'Olga ha confesado todo a la policía y ahora ayuda a detectar cartas falsas.',
    },
    houses: [
      { events: [
        ...prodigio(4, 11, 6, 6),
      ] },
      { events: [
        gift('gift.toner.mt-bomba-lodo', 3, 5, 'npc-senora', 'Señora', 'tm.sludgebomb', 1, 'Olga era mi vecina. Antes de irse me dio esta MT. Toma, a ti te servirá más.', 'Bomba Lodo puede envenenar al rival.', 'right'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-holo', 'Recluta Holo', 'Olga es nuestra mejor falsificadora. ¡No dejaremos que la convenzas de nada!', { not: m(11) }),
      npc(12, 6, 'npc-joven', 'Chica', 'Olga se ha reformado. ¡Dicen que hasta ha llorado al despedirse de sus reclutas!', { flag: m(11) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Veneno: Tierra y Psíquico.' }],
  },
  {
    slug: 'ciudad-escarcha', name: 'Ciudad Escarcha', motto: 'La ciudad más fría de Naipa.', exits: ['E', 'N'],
    gym: {
      medal: 12, leader: 'Iván', sprite: 'npc-l12', type: 'Ice', typeEs: 'Hielo', tm: 'icebeam',
      intro: 'En mi cámara fría guardo las cartas que retiro del mercado. Cuantas menos hay, más valen.\nY tú te vas a quedar congelado aquí.',
      defeat: 'El hielo se rompe... Toma la Medalla Escarcha y la Carta Origen de tipo Hielo.\nAbriré la cámara fría. Las cartas volverán a las tiendas.',
      after: 'Iván ha vaciado su cámara fría. ¡Ha sido como una lluvia de sobres!',
    },
    houses: [
      { events: [
        npc(3, 5, 'npc-senora', 'Señora', 'Mi nieta busca una carta de Snorunt desde hace años. Iván tiene cien en su cámara.', undefined, 'right'),
        gift('gift.escarcha.cura', 11, 4, 'npc-abuelo', 'Abuelo', 'fullrestore', 2, 'Hace un frío que pela. Toma, para que tus Pokémon entren en calor.', 'Contra Hielo: Fuego, Lucha, Roca y Acero.'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-rival', 'Dani', 'Los antiguos Scalpers nos están ayudando: Kira y Gonzalo vigilan Ciudad Gradua.\nLacre ha comprado ya casi todas las Cartas Origen... salvo las que tú has ganado.', { flag: m(11) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Hielo: Fuego, Lucha, Roca y Acero.' }],
  },
  {
    slug: 'ciudad-gradua', name: 'Ciudad Gradua', motto: 'Sede de tasación de la Grading Company.', exits: ['S', 'W'],
    gym: {
      medal: 13, leader: 'Sabina', sprite: 'npc-l13', type: 'Psychic', typeEs: 'Psíquico', tm: 'psychic',
      intro: 'Pongo las notas a las cartas. Un 10 o un 3, según lo que me pague la Grading Company.\nYa sé lo que vas a hacer antes de que lo hagas. ¡Es inútil!',
      defeat: 'No lo vi venir... Toma la Medalla Gradua y la Carta Origen de tipo Psíquico.\nVolveré a tasar las cartas con honradez. Lacre ha ido a la Meseta Baraja: allí te espera.',
      after: 'Sabina vuelve a tasar las cartas con honradez. ¡Algunas han bajado de un 10 a un 4!',
    },
    gymLock: { type: 'npc', dir: 'down', sprite: 'npc-ejecutivo', name: 'Ejecutivo', if: { not: 'trainer.historia.subasta' },
      text: 'El gimnasio está cerrado durante la subasta del presidente Lacre.\nLa casa de subastas está en el centro de la ciudad.' },
    houses: [
      { name: 'Casa de subastas', lab: true, events: [
        npc(17, 5, 'npc-lacre', 'Marco Lacre', 'Bienvenido a mi subasta. Soy Marco Lacre, presidente de la Grading Company.\nSí, el Sindicato es mío. Y la carta de tu abuela también: con ella puedo leer las Cartas Origen.\nEn la Meseta Baraja reuniré las 18 y Arceus me obedecerá. ¡Mis Tasadores se encargarán de ti!', { not: 'trainer.historia.subasta' }, 'down'),
        { type: 'trainer', id: 'trainer.historia.subasta', x: 10, y: 9, dir: 'left', sight: 4, sprite: 'npc-tasador', name: 'Tasadores Esquina y Brillo', doubles: true,
          intro: 'Nos volvemos a ver. Esta vez somos dos... y el presidente nos mira.',
          defeat: 'Hemos perdido otra vez... El presidente ya se ha ido a la Meseta Baraja.\nNo podrás detenerlo: la Liga entera trabaja para él.',
          reward: 9000, prizes: [{ item: 'goldbottlecap', qty: 1 }],
          team: [{ species: 'honchkrow', level: 84 }, { species: 'gyarados', level: 84 }, { species: 'weavile', level: 85 }, { species: 'kingdra', level: 85 }, { species: 'sableye', level: 84 }, { species: 'pelipper', level: 85 }] },
        npc(17, 5, 'npc-rival', 'Dani', '¡Lacre ha huido a la Meseta Baraja! Necesitas las 14 medallas para entrar en la Liga.\nYo iré avisando a todos los antiguos Scalpers. ¡Nos vemos allí!', { flag: 'trainer.historia.subasta' }, 'down'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-ejecutivo', 'Ejecutivo', 'La subasta del presidente está a punto de empezar. Solo para invitados importantes.', { not: 'trainer.historia.subasta' }),
      npc(12, 6, 'npc-joven', 'Chica', '¡El presidente de la Grading Company era el jefe del Sindicato! Todo Naipa habla de ello.', { flag: 'trainer.historia.subasta' }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Psíquico: Bicho, Fantasma y Siniestro.' }],
  },
  {
    slug: 'ciudad-ilustre', name: 'Ciudad Ilustre', motto: 'Arte, firmas y ediciones de lujo.', exits: ['E', 'N'], tallgrass: true,
    gym: {
      medal: 14, leader: 'Celeste', sprite: 'npc-l14', type: 'Fairy', typeEs: 'Hada', tm: 'dazzlinggleam',
      intro: 'Una firma mía multiplica por cien el precio de una carta. ¿Arte? No, negocio.\nPero si eres quien va a derribar a Lacre, quiero verlo con mis propios ojos.',
      defeat: 'Precioso... Toma la Medalla Ilustre y la última Carta Origen de los gimnasios.\nCon las 14 medallas puedes entrar en la Liga. El Alto Mando tiene las otras cuatro cartas. Ve y acaba con esto.',
      after: 'Celeste ha prometido firmar cartas gratis para todos los niños de Naipa.',
    },
    houses: [
      { sprite: 'bld-house-orange', events: [
        ...prodigio(5, 14, 6, 6),
      ] },
      { events: [
        gift('gift.ilustre.caps', 3, 5, 'npc-senora', 'Pintora', 'goldbottlecap', 1, 'Una Chapa de Oro, ¡pintada por mí! Hace a un Pokémon más fuerte.', 'Al norte está la Calle Victoria: una cueva con rocas, agua y paredes. Necesitarás todas tus herramientas.', 'right'),
      ] },
    ],
    npcs: [
      npc(12, 6, 'npc-rival', 'Dani', 'Todos los antiguos Scalpers están contigo. Ahora te toca a ti: cruza la Calle Victoria y llega a la Meseta Baraja.\n¡Yo cuidaré de la abuela Remedios!', { flag: m(13) }),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra Hada: Veneno y Acero. ¡Los dragones no le hacen nada!' }],
  },
  {
    slug: 'meseta-baraja', name: 'Meseta Baraja', motto: 'Sede de la Grading Company y de la Liga Pokémon.', exits: ['S'], league: true,
    houses: [],
    npcs: [
      npc(12, 6, 'npc-ejecutivo', 'Empleado de la Grading Company', 'Bienvenido a la sede. Aquí se decide cuánto vale cada carta de Naipa... y quién manda en la región.'),
      npc(19, 8, 'npc-guardia', 'Guardia', 'La Liga es una sucesión de salas. No hay vuelta atrás: ¡prepara bien a tu equipo!'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Contra el Alto Mando: Acero, Fantasma, Siniestro y Dragón. ¡Y luego la Campeona y el presidente!' }],
  },
  // Isla Comodín (desde la versión 9): al sur de Puerto Mazo, solo se llega nadando (medalla de Bruno). Sin gimnasio:
  // un Centro Pokémon, el faro y gente con encargos.
  {
    slug: 'isla-comodin', name: 'Isla Comodín', motto: 'La isla que vale por cualquier carta.', exits: ['N', 'W'], tallgrass: true,
    houses: ISLA_HOUSES,
    npcs: [
      npc(12, 6, 'npc-montanero', 'Pescador', 'En la arena de los islotes a veces brilla algo. ¡Son perlas enterradas! Acércate y mira.'),
      npc(19, 8, 'npc-joven', 'Turista', 'He venido nadando desde Puerto Mazo con mi Wailmer. ¡La próxima vez vengo en barco!'),
      npc(14, 9, 'npc-abuelo', 'Isleño', 'Al oeste está el Remolino del Comodín. Mi abuelo decía que ahí duerme el guardián del mar.\nSolo despierta ante quien ha ganado ocho medallas.'),
    ],
    centerNpcs: [{ sprite: 'npc-chica', name: 'Chica', text: 'Nadando por el mar salen Pokémon de tipo Agua. ¡Lleva Pokémon Eléctrico o Planta!' }],
  },
];

const routes: RouteStory[] = [
  { slug: 'ruta-2', name: 'Ruta 2', from: 'ciudad-sobre', to: 'pueblo-brillo', side: 'W', plan: ['sendero', 'bosque', 'claro'], tier: 1, level: CAPS[1] - 1, trainerTypes: ['Normal', 'Bug', 'Flying'],
    story: [...blockers(1, 'holo', 'Ciudad Sobre')!, rival('trainer.historia.dani1', 17, '¡Eh! ¿Así que vas detrás del Sindicato? Pues yo trabajo para los Scalpers.\nVeamos si eres tan fuerte como dicen. ¡Combate doble!', 'Vale, vale... eres fuerte. Pero esto es un negocio, no es personal.', ['pidove', 'patrat', 'lillipup'])] },
  { slug: 'ruta-3', name: 'Ruta 3', from: 'pueblo-brillo', to: 'ciudad-folio', side: 'N', plan: ['sendero', 'pradera', 'lago', 'sendero'], tier: 1, level: CAPS[2] - 1, trainerTypes: ['Bug', 'Grass', 'Normal'],
    story: blockers(2, 'guardia', 'Pueblo Brillo') },
  { slug: 'ruta-4', name: 'Ruta 4', from: 'ciudad-folio', to: 'ruta-15', side: 'E', plan: ['sendero', 'bosque', 'claro', 'puente', 'descanso', 'sendero'], tier: 2, boss: true, level: CAPS[3] - 1, gates: ['bush'], pockets: ['bush'], trainerTypes: ['Grass', 'Water', 'Flying'],
    story: [...blockers(3, 'holo', 'Ciudad Folio')!, boss('trainer.historia.esquina', 'Tasador Esquina', 'npc-tasador', 29, 'Soy Esquina, el ladrón del Sindicato Holo. Yo me llevé la carta de tu abuela.\nPero ya no la tengo: la tiene alguien mucho más importante que yo. ¿Quieres saber quién? ¡Gánate la respuesta!', 'Grr... Te lo diré: la carta está en manos de la Grading Company. Y esa gente no pierde nunca.', ['murkrow', 'sneasel', 'purrloin', 'scraggy'])] },
  { slug: 'ruta-5', name: 'Ruta 5', from: 'puerto-mazo', to: 'ciudad-calcomania', side: 'E', plan: ['canal', 'claro', 'lago', 'canal'], tier: 2, level: CAPS[4] - 1, gates: ['water'], pockets: ['water'], trainerTypes: ['Water', 'Flying'],
    flavor: 'Puerto Mazo · Ciudad Calcomanía (por mar)',
    story: [...blockers(4, 'guardia', 'Puerto Mazo')!, boss('trainer.historia.brillo', 'Tasador Brillo', 'npc-tasador', 36, 'Soy Brillo, el contrabandista. Por este mar pasan todas las cartas robadas de Naipa.\nY tú no vas a cruzarlo.', 'El mar es tuyo... por ahora. El Sindicato tiene amigos muy arriba.', ['pelipper', 'sharpedo', 'golbat', 'crawdaunt'])] },
  { slug: 'ruta-6', name: 'Ruta 6', from: 'ciudad-calcomania', to: 'altos-de-sello', side: 'N', plan: ['sendero', 'bosque', 'pradera'], tier: 2, level: CAPS[5] - 1, trainerTypes: ['Flying', 'Fire', 'Rock'],
    story: [...blockers(5, 'holo', 'Ciudad Calcomanía')!, rival('trainer.historia.dani2', 43, 'Has cerrado la imprenta... El Sindicato me ha mandado detenerte.\nNo quiero hacerlo, pero... ¡no tengo elección!', 'Has ganado otra vez. ¿Por qué no paras nunca? ...Quizá tengas razón.', ['unfezant', 'watchog', 'herdier', 'liepard'])] },
  { slug: 'ruta-7', name: 'Ruta 7', from: 'altos-de-sello', to: 'ruta-16', side: 'E', plan: ['sendero', 'puente', 'claro', 'descanso', 'pradera'], tier: 2, boss: true, level: CAPS[6] - 1, pockets: ['bush', 'water'], trainerTypes: ['Electric', 'Flying', 'Steel'],
    story: blockers(6, 'guardia', 'Altos de Sello') },
  { slug: 'cueva-relieve', name: 'Cueva Relieve', from: 'ruta-8', to: 'cantera-relieve', side: 'S', plan: ['sendero', 'puente', 'claro'], tier: 2, level: CAPS[7] - 1, theme: 'cave', trainerTypes: ['Rock', 'Ground', 'Steel'],
    flavor: 'Ciudad Voltio · Cantera Relieve',
    story: [rival('trainer.historia.dani3', 54, 'Una última vez. Si me ganas... lo dejo. Dejo el Sindicato.\n¡Dame todo lo que tengas!', 'Se acabó. Ya no trabajo para ellos.\nTe espero en Cantera Relieve. Tengo algo para ti.', ['unfezant', 'stoutland', 'liepard', 'watchog', 'braviary'])] },
  { slug: 'ruta-9', name: 'Ruta 9', from: 'cantera-relieve', to: 'ciudad-torneo', side: 'S', plan: ['sendero', 'pradera', 'lago', 'sendero'], tier: 3, level: CAPS[8] - 1, gates: ['rock'], pockets: ['rock'], trainerTypes: ['Fighting', 'Rock', 'Normal'],
    story: blockers(8, 'guardia', 'Cantera Relieve') },
  { slug: 'ruta-10', name: 'Ruta 10', from: 'ciudad-torneo', to: 'ruta-17', side: 'W', plan: ['claro', 'bosque', 'sendero'], tier: 2, level: CAPS[9] - 1, trainerTypes: ['Ground', 'Fighting'],
    story: [...blockers(9, 'holo', 'Ciudad Torneo')!, boss('trainer.historia.ejecutivo', 'Ejecutivo Holo', 'npc-ejecutivo', 65, 'La Grading Company no tolera a los entrometidos. Soy ejecutivo del Sindicato Holo y tengo órdenes de pararte aquí.', 'Informaré al presidente... Esto no le va a gustar.', ['houndoom', 'tyranitar', 'crobat', 'bisharp'])] },
  { slug: 'ruta-11', name: 'Ruta 11', from: 'villa-arcilla', to: 'ruta-21', side: 'N', plan: ['sendero', 'claro', 'bosque', 'sendero'], tier: 2, level: CAPS[10] - 1, gates: ['climb'], pockets: ['rock'], trainerTypes: ['Poison', 'Ground', 'Rock'],
    story: [...blockers(10, 'guardia', 'Villa Arcilla')!,
      { at: 'block0', type: 'npc', dir: 'down', sprite: 'npc-abuelo', name: 'Arqueólogo', if: { flag: m(10), not: 'story.calco' },
        text: 'Al otro lado de esta pared están las ruinas de las Cartas Origen. Y nadie entra sin saber qué busca.\nTengo un grabado que nadie sabe leer... pero dicen que tu abuela Remedios entiende la escritura antigua.\nEl Paso Arcilla, al oeste del pueblo, ya está abierto: lleva directo a Pueblo Barajas. Vuelve cuando ella lo haya leído.' },
      { at: 'block1', type: 'npc', dir: 'down', sprite: 'npc-montanero', name: 'Ayudante', if: { flag: m(10), not: 'story.calco' },
        text: 'El profesor no deja pasar a nadie hasta que alguien traduzca el grabado. ¡Ve a ver a tu abuela!' }] },
  { slug: 'ruta-12', name: 'Ruta 12', from: 'cienaga-toner', to: 'ruta-18', side: 'W', plan: ['sendero', 'puente', 'descanso', 'pradera', 'claro'], tier: 3, boss: true, level: CAPS[11] - 1, pockets: ['rock', 'water'], trainerTypes: ['Ice', 'Water', 'Poison'],
    story: [...blockers(11, 'holo', 'Ciénaga Tóner')!,
      { at: 'block0', type: 'npc', dir: 'down', sprite: 'npc-rival', name: 'Dani', if: { flag: m(11), not: 'story.tabla' },
        text: '¡Espera! Gonzalo ha llamado desde Cantera Relieve: ha encontrado algo enterrado en la cantera.\nDice que es importante para parar a Lacre. Ve por la Ruta 23, al este de la ciénaga: ¡ahora que Olga ha cerrado el grifo de tinta, ya se puede pasar!' },
      { at: 'block1', type: 'npc', dir: 'down', sprite: 'npc-joven', name: 'Chica', if: { flag: m(11), not: 'story.tabla' },
        text: 'Dani dice que primero vayas a ver a Gonzalo a Cantera Relieve. ¡Por la Ruta 23, al este!' }] },
  { slug: 'ruta-13', name: 'Ruta 13', from: 'ciudad-escarcha', to: 'ruta-19', side: 'N', plan: ['pradera', 'sendero', 'lago', 'claro'], tier: 3, level: CAPS[12] - 1, pockets: ['bush', 'rock'], trainerTypes: ['Psychic', 'Ice', 'Steel'],
    story: blockers(12, 'guardia', 'Ciudad Escarcha') },
  { slug: 'ruta-14', name: 'Ruta 14', from: 'ciudad-gradua', to: 'ruta-20', side: 'W', plan: ['sendero', 'bosque', 'puente'], tier: 3, level: CAPS[13] - 1, trainerTypes: ['Fairy', 'Psychic', 'Dragon'],
    story: blockers(13, 'holo', 'Ciudad Gradua') },
  // Rutas que siguen a otra ruta (sin ciudad en medio): alargan los viajes de la segunda mitad.
  { slug: 'ruta-15', name: 'Ruta 15', from: 'ruta-4', to: 'puerto-mazo', side: 'E', plan: ['claro', 'lago', 'puente'], tier: 2, level: CAPS[3], pockets: ['bush'], trainerTypes: ['Water', 'Normal', 'Bug'],
    flavor: 'Ruta 4 · Puerto Mazo (camino de la costa)' },
  { slug: 'ruta-16', name: 'Ruta 16', from: 'ruta-7', to: 'ciudad-voltio', side: 'E', plan: ['sendero', 'claro', 'bosque', 'sendero'], tier: 2, level: CAPS[6], pockets: ['bush'], trainerTypes: ['Electric', 'Steel', 'Normal'],
    flavor: 'Ruta 7 · Ciudad Voltio (la línea de alta tensión)' },
  { slug: 'ruta-8', name: 'Ruta 8', from: 'ciudad-voltio', to: 'cueva-relieve', side: 'S', plan: ['sendero', 'lago', 'puente'], tier: 2, level: CAPS[7] - 2, pockets: ['water'], trainerTypes: ['Rock', 'Electric', 'Ground'],
    flavor: 'Ciudad Voltio · Cueva Relieve',
    story: blockers(7, 'holo', 'Ciudad Voltio') },
  { slug: 'ruta-17', name: 'Ruta 17', from: 'ruta-10', to: 'villa-arcilla', side: 'W', plan: ['sendero', 'pradera', 'descanso', 'claro', 'sendero'], tier: 3, boss: true, level: CAPS[9], pockets: ['rock', 'bush'], trainerTypes: ['Ground', 'Rock', 'Fire'],
    flavor: 'Ruta 10 · Villa Arcilla (el desierto de barro)' },
  { slug: 'ruta-21', name: 'Ruta 21', from: 'ruta-11', to: 'cienaga-toner', side: 'N', plan: ['pradera', 'bosque', 'puente'], tier: 2, level: CAPS[10], pockets: ['water'], trainerTypes: ['Poison', 'Bug', 'Grass'],
    flavor: 'Ruta 11 · Ciénaga Tóner (el pantano)' },
  { slug: 'ruta-18', name: 'Ruta 18', from: 'ruta-12', to: 'ciudad-escarcha', side: 'W', plan: ['sendero', 'canal', 'lago', 'puente'], tier: 2, level: CAPS[11], gates: ['water'], pockets: ['water', 'rock'], trainerTypes: ['Ice', 'Water', 'Dark'],
    flavor: 'Ruta 12 · Ciudad Escarcha (el puerto helado)' },
  { slug: 'ruta-19', name: 'Ruta 19', from: 'ruta-13', to: 'ciudad-gradua', side: 'N', plan: ['sendero', 'pradera', 'descanso', 'puente', 'sendero'], tier: 3, boss: true, level: CAPS[12], pockets: ['rock', 'bush'], trainerTypes: ['Psychic', 'Steel', 'Ghost'],
    flavor: 'Ruta 13 · Ciudad Gradua (el camino de los examinadores)' },
  { slug: 'ruta-20', name: 'Ruta 20', from: 'ruta-14', to: 'ciudad-ilustre', side: 'W', plan: ['claro', 'lago', 'pradera', 'sendero'], tier: 3, level: CAPS[13], pockets: ['water', 'rock'], trainerTypes: ['Dragon', 'Fairy', 'Flying'],
    flavor: 'Ruta 14 · Ciudad Ilustre (el paseo de los artistas)' },
  { slug: 'calle-victoria', name: 'Calle Victoria', from: 'ciudad-ilustre', to: 'meseta-baraja', side: 'N', plan: ['sendero', 'puente', 'canal', 'claro', 'sendero'], tier: 3, boss: true, level: 98, gates: ['rock', 'water', 'climb'], theme: 'cave', trainerTypes: ['Dragon', 'Steel', 'Dark', 'Ghost'],
    flavor: 'Solo para quien tenga las 14 medallas.',
    story: blockers(14, 'guardia', 'Ciudad Ilustre') },
  // Atajos: unen sitios lejanos en la historia y se abren justo cuando la historia te manda volver atrás.
  { slug: 'ruta-22', name: 'Ruta 22', from: 'villa-arcilla', to: 'pueblo-barajas', side: 'W', plan: ['sendero', 'bosque', 'claro', 'sendero'], tier: 2, level: CAPS[10] - 1, pockets: ['rock'], trainerTypes: ['Ground', 'Normal', 'Grass'], flavor: 'Paso Arcilla · Villa Arcilla y Pueblo Barajas',
    story: shortcut(m(10), ['npc-montanero', 'Obrero'], 'Lo siento, el Paso Arcilla está cerrado por obras.\nDicen que lo abrirán cuando alguien gane a Ramiro, el líder de Villa Arcilla.'),
    storyEnd: shortcut(m(10), ['npc-montanero', 'Obrero'], 'Lo siento, el Paso Arcilla está cerrado por obras. Lleva hasta Villa Arcilla, muy lejos de aquí.\nDicen que lo abrirán cuando alguien gane a Ramiro, el líder de allí.') },
  { slug: 'ruta-23', name: 'Ruta 23', from: 'cienaga-toner', to: 'cantera-relieve', side: 'E', plan: ['puente', 'sendero', 'lago', 'pradera'], tier: 3, level: CAPS[11] - 1, pockets: ['water'], trainerTypes: ['Poison', 'Rock', 'Ground'], flavor: 'Senda de la Tinta · Ciénaga Tóner y Cantera Relieve',
    story: shortcut(m(11), ['npc-holo', 'Recluta Holo'], 'Esta senda está inundada de tinta: la usamos para las falsificaciones.\nY Olga, la líder de la ciénaga, nunca cerrará el grifo. ¡Ja!'),
    storyEnd: shortcut(m(11), ['npc-guardia', 'Guardia'], 'La senda está inundada de tinta de Ciénaga Tóner. No se puede pasar.\nHasta que Olga, la líder de la ciénaga, no cierre el grifo, nada.') },
  // Rutas del mar (desde la versión 9): se recorren nadando, así que se abren con la medalla de Bruno. Islotes con
  // objetos y perlas, arrecifes con un hueco vigilado por nadadores, islas con casa de descanso y, al final de la
  // Ruta 25, el Remolino del Comodín: ahí espera Lugia (con 8 medallas).
  { slug: 'ruta-24', name: 'Ruta 24', from: 'puerto-mazo', to: 'isla-comodin', side: 'S', plan: ['mar', 'mar', 'isla', 'mar'], tier: 2, level: CAPS[4] - 1, sea: true,
    trainerTypes: ['Water', 'Flying'], flavor: 'Mar del Comodín · Puerto Mazo e Isla Comodín' },
  { slug: 'ruta-25', name: 'Ruta 25', from: 'isla-comodin', to: '', side: 'W', plan: ['mar', 'isla', 'mar', 'mar', 'isla'], tier: 3, level: CAPS[6], sea: true, deadEnd: true,
    trainerTypes: ['Water', 'Ice', 'Psychic'], flavor: 'Remolino del Comodín',
    end: [
      { type: 'legend', id: 'legend.lugia', species: 'lugia', level: 60, if: { flag: m(8) },
        text: 'El agua del remolino se abre de golpe...\n¡Lugia, el guardián del mar, ha salido del fondo!' },
      { type: 'sign', text: 'REMOLINO DEL COMODÍN\nAquí duerme el guardián del mar.\nDicen que despierta ante quien tiene ocho medallas.' },
    ] },
];

const league: Boss[] = [
  { id: 'trainer.liga.ferrea', name: 'Directora Férrea', sprite: 'npc-ferrea', types: ['Steel'], room: 'Liga: sala de Férrea',
    species: ['metagross', 'scizor', 'aegislash', 'corviknight', 'skarmory', 'excadrill'],
    intro: 'Soy Férrea, directora de Certificación de la Grading Company. Cada carta pasa por mis manos de acero.\nLa Carta Origen de tipo Acero es mía. ¡Inténtalo!',
    defeat: 'Mi acero se ha doblado... La Carta Origen de tipo Acero es tuya. Sigue adelante.', sign: 'SALA DE FÉRREA\nDirectora de Certificación · Tipo Acero' },
  { id: 'trainer.liga.velo', name: 'Director Velo', sprite: 'npc-velo', types: ['Ghost'], room: 'Liga: sala de Velo',
    species: ['gengar', 'dragapult', 'mimikyu', 'chandelure', 'gholdengo', 'froslass'],
    intro: 'Soy Velo. Hago desaparecer las cartas que no le convienen a la empresa.\nTú también vas a desaparecer...',
    defeat: 'Me has visto a través del velo... La Carta Origen de tipo Fantasma es tuya.', sign: 'SALA DE VELO\nDirector de Archivo · Tipo Fantasma' },
  { id: 'trainer.liga.umbria', name: 'Directora Umbría', sprite: 'npc-umbria', types: ['Dark'], room: 'Liga: sala de Umbría',
    species: ['tyranitar', 'kingambit', 'hydreigon', 'weavile', 'umbreon', 'krookodile'],
    intro: 'Soy Umbría. Dirijo el Sindicato Holo en las sombras. Cada robo, cada falsificación... los ordené yo.',
    defeat: 'Has sacado mis secretos a la luz. La Carta Origen de tipo Siniestro es tuya.', sign: 'SALA DE UMBRÍA\nDirectora de Operaciones · Tipo Siniestro' },
  { id: 'trainer.liga.draco', name: 'Director Draco', sprite: 'npc-draco', types: ['Dragon'], room: 'Liga: sala de Draco',
    species: ['dragonite', 'garchomp', 'salamence', 'baxcalibur', 'haxorus', 'goodra'],
    intro: 'Soy Draco, director financiero. El dinero de la Grading Company es tan poderoso como un dragón.\n¡Y yo los tengo a los dos!',
    defeat: 'Mis dragones... han caído. La Carta Origen de tipo Dragón es tuya. Solo quedan Ámbar y el presidente.', sign: 'SALA DE DRACO\nDirector Financiero · Tipo Dragón' },
  { id: 'trainer.liga.ambar', name: 'Campeona Ámbar', sprite: 'npc-ambar', types: [], room: 'Liga: sala de la Campeona',
    species: ['garchomp', 'gardevoir', 'volcarona', 'lucario', 'milotic', 'togekiss'],
    intro: 'Soy Ámbar, vicepresidenta de la Grading Company y Campeona de la Liga.\nHas llegado más lejos que nadie. Pero aquí termina tu viaje.',
    defeat: 'Increíble... Eres más fuerte que la Campeona. Pero el presidente ya tiene casi todo listo.\nCorre. Lacre está intentando llamar a Arceus.', sign: 'SALA DE LA CAMPEONA\nVicepresidenta Ámbar' },
  { id: 'trainer.liga.lacre', name: 'Presidente Lacre', sprite: 'npc-lacre', types: [], room: 'Liga: despacho del presidente',
    species: ['kingambit', 'gholdengo', 'hydreigon', 'metagross', 'dragonite', 'hippowdon'],
    intro: 'Así que has llegado hasta aquí. Soy Marco Lacre, presidente de la Grading Company.\nCon la carta de tu abuela he leído las Cartas Origen. Solo me faltan las tuyas para llamar a Arceus.\n¡Dámelas!',
    defeat: 'No... ¡NO! Las cartas... ¡están brillando!\nArceus ha respondido a la llamada, pero no a la mía... La Grading Company ha caído.', sign: 'DESPACHO DEL PRESIDENTE\nMarco Lacre',
    extra: [
      { type: 'legend', id: 'legend.arceus', x: 10, y: 4, species: 'arceus', level: 80, if: { flag: 'trainer.liga.lacre' },
        text: 'Las 18 Cartas Origen brillan a la vez...\n¡Arceus ha aparecido!' },
      npc(7, 8, 'npc-abuela', 'Abuela Remedios', 'Has vencido a Lacre. Y mira: ¡mi carta! La tenía en su escritorio.\nLas Cartas Origen vuelven a estar a salvo, y la Grading Company ya no decide lo que vale cada carta.\nLos Scalpers serán líderes honrados a partir de hoy. ¡Gracias, de corazón! (FIN... de momento.)', { flag: 'trainer.liga.lacre' }, 'right'),
    ] },
];

// Mapa de la región: posición de cada sitio en la pantalla del mapa (512 x 330) y caminos.
const node = (x: number, y: number, name: string, map: string, town = true) => ({ x, y, name, map, town, fly: town });
// Ciudades en el mapa; las rutas de cada tramo se reparten en línea recta entre las dos ciudades.
// El quinto valor 'v' obliga a ir primero en vertical (para que dos caminos no se pisen).
const TOWN_AT: [string, string, number, number, ('v' | 'h')?][] = [
  ['pueblo-barajas', 'Pueblo Barajas', 256, 308], ['ciudad-sobre', 'Ciudad Sobre', 256, 262], ['pueblo-brillo', 'Pueblo Brillo', 110, 262],
  ['ciudad-folio', 'Ciudad Folio', 110, 160], ['puerto-mazo', 'Puerto Mazo', 170, 80], ['ciudad-calcomania', 'Ciudad Calcomanía', 270, 50],
  ['altos-de-sello', 'Altos de Sello', 370, 50], ['ciudad-voltio', 'Ciudad Voltio', 460, 84], ['cantera-relieve', 'Cantera Relieve', 460, 172],
  ['ciudad-torneo', 'Ciudad Torneo', 460, 262, 'v'], ['villa-arcilla', 'Villa Arcilla', 380, 302], ['cienaga-toner', 'Ciénaga Tóner', 380, 220],
  ['ciudad-escarcha', 'Ciudad Escarcha', 300, 220], ['ciudad-gradua', 'Ciudad Gradua', 300, 140], ['ciudad-ilustre', 'Ciudad Ilustre', 200, 140],
  ['meseta-baraja', 'Meseta Baraja', 200, 206],
];
const region = { name: 'Región de Naipa', nodes: [] as ReturnType<typeof node>[], roads: [] as [number, number][], lines: [] as [number, number][][], seaLines: [] as [number, number][][] };
{
  // Caminos en ángulo recto (como en los mapas de los juegos): de cada ciudad a la siguiente, primero en la
  // dirección más larga y luego en la otra. Las rutas del tramo se reparten a lo largo del camino.
  const towns = new Set(TOWN_AT.map((t) => t[0]));
  const chainFrom = (start: string) => {
    const out: { slug: string; name: string }[] = [];
    let r = routes.find((x) => x.from === start);
    while (r) { out.push(r); r = towns.has(r.to) ? undefined : routes.find((x) => x.slug === r!.to); }
    return out;
  };
  const along = (pts: [number, number][], f: number): [number, number] => {
    const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    let d = f * seg.reduce((a, b) => a + b, 0);
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) { const t = seg[i] ? d / seg[i] : 0; return [Math.round(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t), Math.round(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t)]; }
      d -= seg[i];
    }
    return pts[pts.length - 1];
  };
  TOWN_AT.forEach(([slug, name, x, y], i) => {
    region.nodes.push(node(x, y, name, `map.${slug}`));
    const next = TOWN_AT[i + 1];
    if (!next) return;
    const [nx, ny] = [next[2], next[3]];
    const corner: [number, number] = TOWN_AT[i][4] !== 'v' && Math.abs(nx - x) >= Math.abs(ny - y) ? [nx, y] : [x, ny];
    const path: [number, number][] = x === nx || y === ny ? [[x, y], [nx, ny]] : [[x, y], corner, [nx, ny]];
    region.lines.push(path);
    const chain = slug === 'pueblo-barajas' ? [{ slug: 'ruta-1', name: 'Ruta 1' }] : chainFrom(slug);
    chain.forEach((r, k) => {
      const [px, py] = along(path, (k + 1) / (chain.length + 1));
      region.nodes.push(node(px, py, r.name, `map.${r.slug}`, false));
    });
  });
  for (let i = 0; i < region.nodes.length - 1; i++) region.roads.push([i, i + 1]);
  // Atajos (se dibujan aparte, sin unirse a la cadena de la historia).
  const at = (slug: string) => TOWN_AT.find((t) => t[0] === slug)!;
  const extra: [string, string, [number, number][]][] = [
    ['ruta-22', 'Ruta 22', [[at('villa-arcilla')[2], at('villa-arcilla')[3]], [at('villa-arcilla')[2], 314], [at('pueblo-barajas')[2], 314], [at('pueblo-barajas')[2], at('pueblo-barajas')[3]]]],
    ['ruta-23', 'Ruta 23', [[at('cienaga-toner')[2], at('cienaga-toner')[3]], [at('cienaga-toner')[2], at('cantera-relieve')[3]], [at('cantera-relieve')[2], at('cantera-relieve')[3]]]],
  ];
  for (const [slug, name, path] of extra) {
    region.lines.push(path);
    const [px, py] = along(path, 0.5);
    region.nodes.push(node(px, py, name, `map.${slug}`, false));
  }
  // Rutas del mar: un golfo al sur de Puerto Mazo con Isla Comodín en medio y el Remolino al oeste.
  const mazo = at('puerto-mazo');
  const isla: [number, number] = [mazo[2], mazo[3] + 44];
  region.seaLines.push([[mazo[2], mazo[3] + 10], isla], [isla, [isla[0] - 40, isla[1]]]);
  region.nodes.push(node(mazo[2], mazo[3] + 22, 'Ruta 24', 'map.ruta-24', false));
  region.nodes.push(node(isla[0], isla[1], 'Isla Comodín', 'map.isla-comodin'));
  region.nodes.push(node(isla[0] - 34, isla[1], 'Ruta 25', 'map.ruta-25', false));
}

// Misiones secundarias (scripts/world/quests.ts): a las casas del barrio nuevo, a las rutas y a los muelles.
for (const c of cities) {
  if (BARRIO[c.slug]) c.barrio = BARRIO[c.slug];
  if (ENSANCHES[c.slug]) c.distritos = ENSANCHES[c.slug];
  for (const h of HOUSE_QUESTS[c.slug] ?? []) c.houses[h.house].events.push(...h.events);
}
for (const r of routes) {
  if (QUEST_FOLK[r.slug]) r.folk = [...(r.folk ?? []), ...QUEST_FOLK[r.slug]];
  if (ROUTE_PIER[r.slug]) r.pier = ROUTE_PIER[r.slug];
  if (ROUTE_REST[r.slug]) r.rest = ROUTE_REST[r.slug];
}

export const STORY = {
  cities,
  routes,
  league,
  region,
  leagueLock: { type: 'npc', dir: 'down', sprite: 'npc-guardia', name: 'Guardia de la Liga', if: { not: m(14) }, text: 'Solo los entrenadores con las 14 medallas pueden entrar en la Liga.' } as Omit<Ev, 'x' | 'y'>,
  /** Retoques sobre mapas ya generados. */
  patches: [] as { map: string; apply: (map: { events: Ev[] }) => void }[],
};
