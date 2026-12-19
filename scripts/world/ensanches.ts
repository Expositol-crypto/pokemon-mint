// Distritos nuevos de las ciudades (desde la versión 10): cuánto crece cada una según lo que pesa en la historia.
// - Mucho más grandes (un distrito de 30-36 casillas con calles, avenidas y manzanas): Ciudad Gradua (la sede de la
//   Grading Company), Ciudad Voltio (la gran ciudad tecnológica), Ciudad Torneo (la de los torneos), Ciudad
//   Calcomanía (la imprenta de Naipa) y Puerto Mazo (el puerto y la aduana).
// - Algo más grandes (un ensanche de 22-24 casillas): Ciudad Sobre (la primera ciudad), Ciudad Folio, Ciudad
//   Escarcha y Ciudad Ilustre (la última antes de la Liga).
// - Igual que estaban: los pueblos (Brillo, Altos de Sello, Villa Arcilla, Ciénaga Tóner), la cantera, la isla y la
//   Meseta Baraja.
// Lo que hay dentro de sus edificios y lo que cuenta su gente está aquí; el plano lo hace districts.ts.
import type { CityStory } from './story';
import { DISTRICT_HOUSES } from './quests';

type D = NonNullable<CityStory['distritos']>[number];

const big = (slug: string): D['houses'] => DISTRICT_HOUSES[slug] ?? [];

export const ENSANCHES: Record<string, D[]> = {
  'ciudad-gradua': [{
    cfg: {
      side: 'E', width: 36, name: 'Distrito de la Tasación', ground: ':', plaza: '+', urban: true,
      blocks: ['torres', 'hito:bld-museum', 'torres', 'plaza', 'hito:bld-dome', 'mercado', 'torres'],
      houses: ['bld-house-terra', 'bld-flat', 'bld-house-terra2'], towers: ['bld-tower', 'bld-hotel'], fillers: ['bld-office', 'bld-block'],
    },
    motto: 'Oficinas, bancos y el Museo de la Carta.',
    houses: big('ciudad-gradua'),
    folk: [
      ['npc-ejecutivo', 'Tasador', 'En este distrito se decide cuánto vale cada carta de Naipa. Antes lo decidía la Grading Company... y siempre salía carísimo.'],
      ['npc-chica', 'Turista', '¡Qué ciudad tan grande! Me he perdido tres veces buscando el Museo de la Carta.'],
      ['npc-senora', 'Señora', 'Desde que se supo lo del presidente Lacre, el banco está lleno de gente sacando sus cartas.'],
      ['npc-chico', 'Repartidor', 'Llevo sobres de cartas a todas las oficinas. ¡Las torres no tienen ascensor para repartidores!'],
      ['npc-abuelo', 'Coleccionista', 'Yo tasé mi primera carta aquí hace cincuenta años. Me dieron un 7. Para mí siempre fue un 10.'],
      ['npc-joven', 'Estudiante', 'En el mercado venden fundas, carpetas y cajas para cartas. ¡De todo menos sobres!'],
    ],
  }],
  'ciudad-voltio': [{
    cfg: {
      side: 'E', width: 36, name: 'Distrito Voltio', ground: '-', plaza: ':', urban: true,
      blocks: ['torres', 'hito:bld-tower', 'mercado', 'plaza', 'casas', 'torres'],
      houses: ['bld-flat', 'bld-house-terra2', 'bld-house-teal'], towers: ['bld-hotel', 'bld-flat'], fillers: ['bld-office', 'bld-block', 'bld-tower-round'],
    },
    motto: 'Torres, laboratorios y la feria de la electrónica.',
    houses: big('ciudad-voltio'),
    folk: [
      ['npc-chico', 'Técnico', 'Todas las farolas de Voltio se encienden con la electricidad de los Pokémon. Bueno, de los que quieren ayudar.'],
      ['npc-joven', 'Programadora', 'Estoy haciendo un juego de cartas para la consola. Se llama... ¡todavía no tiene nombre!'],
      ['npc-ejecutivo', 'Ejecutivo', 'Las oficinas de la Torre Voltio no cierran nunca. Yo llevo aquí desde el martes.'],
      ['npc-senora', 'Vecina', 'Por la noche el distrito brilla tanto que los Pokémon pájaro creen que es de día.'],
      ['npc-nino', 'Niño', '¡En la feria venden pilas para Pokémon Eléctrico! Bueno, en realidad son para la linterna.'],
      ['npc-montanero', 'Electricista', 'Si ves un cable suelto, no lo toques. Avisa a un Pokémon de tipo Tierra.'],
    ],
  }],
  'ciudad-torneo': [{
    cfg: {
      side: 'E', width: 34, name: 'Barrio del Estadio', ground: ':', plaza: '+', urban: true,
      blocks: ['hito:bld-museum', 'plaza', 'torres', 'casas', 'mercado', 'casas'],
      houses: ['bld-house-terra2', 'bld-house-blue', 'bld-house-terra'], towers: ['bld-hotel'], fillers: ['bld-block', 'bld-office'],
    },
    motto: 'El Salón de la Fama y el hotel de los campeones.',
    houses: big('ciudad-torneo'),
    folk: [
      ['npc-chico', 'Aficionado', '¡He visto todos los torneos de Ciudad Torneo desde la grada! Bueno, desde la grada de atrás.'],
      ['npc-guardia', 'Árbitro', 'En los torneos oficiales no vale usar objetos. Pero aquí, en la calle, puedes comer lo que quieras.'],
      ['npc-joven', 'Entrenadora', 'Mañana tengo la final juvenil. Llevo una semana entrenando a mi Riolu. ¡Y una semana sin dormir!'],
      ['npc-abuelo', 'Excampeón', 'Gané el Torneo de Naipa hace cuarenta años. Mi foto sigue en el Salón de la Fama. Muy al fondo.'],
      ['npc-chica', 'Vendedora', '¡Bufandas del torneo! ¡Gorras del torneo! ¡Sobres del torneo! ...Ah, no, sobres no quedan.'],
    ],
  }],
  'ciudad-calcomania': [{
    cfg: {
      side: 'E', width: 32, name: 'Barrio de las Imprentas', ground: ':', plaza: ';', urban: true,
      blocks: ['torres', 'hito:bld-museum', 'casas', 'mercado', 'plaza', 'casas'],
      houses: ['bld-house-terra', 'bld-house-dark2', 'bld-flat'], towers: ['bld-flat'], fillers: ['bld-block', 'bld-office'],
    },
    motto: 'Talleres, papel y el Museo de la Imprenta.',
    houses: big('ciudad-calcomania'),
    folk: [
      ['npc-montanero', 'Impresor', 'Esta imprenta hace las cartas de verdad. Las falsas las hacían al otro lado de la ciudad... y ya no.'],
      ['npc-chica', 'Diseñadora', 'Dibujo las ilustraciones de las cartas. Mi favorita es la de un Ditto disfrazado de Ditto.'],
      ['npc-senora', 'Vecina', 'Huele a tinta todo el día. Al principio molesta; ahora no puedo dormir sin ese olor.'],
      ['npc-chico', 'Aprendiz', 'Mi trabajo es contar las cartas de cada sobre. Siempre hay diez. Siempre. Lo he contado.'],
      ['npc-abuela', 'Abuela', 'Mi abuelo imprimió la primera carta de Naipa. Era un Pikachu. Lo imprimió del revés.'],
    ],
  }],
  'puerto-mazo': [{
    cfg: {
      side: 'E', width: 32, name: 'Barrio del Muelle', ground: '-', plaza: '%', urban: true,
      blocks: ['muelle', 'hito:bld-dome', 'casas', 'mercado', 'torres', 'casas'],
      houses: ['bld-house-terra2', 'bld-house-dark', 'bld-house-blue'], towers: ['bld-hotel'], fillers: ['bld-block', 'bld-office'],
    },
    motto: 'La lonja, los almacenes y el hotel del puerto.',
    houses: big('puerto-mazo'),
    folk: [
      ['npc-montanero', 'Estibador', 'Cada día llegan barcos de otras regiones con sobres, cajas y algún Wingull despistado.'],
      ['npc-abuelo', 'Marinero', 'He navegado por todos los mares. El más bonito, el de la Isla Comodín, al sur.'],
      ['npc-senora', 'Pescadera', '¡Pescado fresco! Bueno, solo para mirar: los Pokémon de agua no se venden.'],
      ['npc-chico', 'Grumete', 'El capitán dice que algún día me dejará llevar el timón. Llevo tres años esperando.'],
      ['npc-guardia', 'Aduanero', 'Desde que Bruno cerró el muelle del Sindicato, aquí no entra ni una carta falsa.'],
    ],
  }],
  'ciudad-sobre': [{
    cfg: {
      side: 'E', width: 24, name: 'Ensanche de Sobre', ground: '-', plaza: '+',
      blocks: ['casas', 'plaza', 'casas', 'casas'],
      houses: ['bld-house-terra2', 'bld-house-blue', 'bld-house-terra', 'house-small'],
    },
    motto: 'Casas nuevas para una ciudad que no para de crecer.',
    houses: big('ciudad-sobre'),
    folk: [
      ['npc-senora', 'Vecina', 'Este barrio lo han construido hace nada. ¡Todavía huele a pintura!'],
      ['npc-nino', 'Niño', '¡En la plaza nueva hay una fuente! Mi Lillipup se mete dentro cada tarde.'],
      ['npc-chico', 'Chico', 'Dicen que en el Bazar de Tomás venden Balls raras. Yo solo tengo dinero para una normal.'],
    ],
  }],
  'ciudad-folio': [{
    cfg: {
      side: 'W', width: 24, name: 'Barrio del Papel', ground: ';', plaza: ';',
      blocks: ['casas', 'mercado', 'casas', 'casas'],
      houses: ['bld-house-terra', 'bld-house-dark2', 'bld-house-terra2', 'bld-house-teal'],
    },
    motto: 'Talleres de papel y el mercado de los sábados.',
    houses: big('ciudad-folio'),
    folk: [
      ['npc-senora', 'Papelera', 'El mejor papel se hace con fibras de Pokémon Planta... que se les caen solas, ¡eh!'],
      ['npc-abuelo', 'Abuelo', 'El mercado de los sábados es el mejor de Naipa. Hoy es martes, pero da igual: aquí siempre es sábado.'],
      ['npc-chica', 'Chica', 'Compro sobres vacíos. Los colecciono. Las cartas no me interesan nada.'],
    ],
  }],
  'ciudad-escarcha': [{
    cfg: {
      side: 'W', width: 24, name: 'Barrio del Abeto', ground: ';', plaza: '+',
      blocks: ['casas', 'plaza', 'casas', 'casas'],
      houses: ['bld-house-terra2', 'bld-house-blue', 'bld-house-dark', 'bld-house-terra'],
    },
    motto: 'Chimeneas, chocolate caliente y nieve hasta las rodillas.',
    houses: big('ciudad-escarcha'),
    folk: [
      ['npc-abuela', 'Abuela', 'En invierno todo el barrio se junta en la plaza a tomar chocolate. ¡Y aquí siempre es invierno!'],
      ['npc-nino', 'Niño', '¡He hecho un muñeco de nieve con forma de Snorunt! Bueno, es una bola.'],
      ['npc-montanero', 'Leñador', 'Cada casa tiene su chimenea. Si ves humo, es que dentro hay chocolate.'],
    ],
  }],
  'ciudad-ilustre': [{
    cfg: {
      side: 'W', width: 26, name: 'Barrio de las Artes', ground: '%', plaza: ':',
      blocks: ['hito:bld-museum', 'casas', 'plaza', 'casas'],
      houses: ['bld-house-terra', 'bld-house-teal', 'bld-house-terra2', 'bld-house-blue'],
    },
    motto: 'Talleres de artistas y el Museo de Arte de Naipa.',
    houses: big('ciudad-ilustre'),
    folk: [
      ['npc-chica', 'Pintora', 'Pinto Pokémon al óleo. El que mejor posa es Smeargle... porque se pinta él solo.'],
      ['npc-abuelo', 'Escultor', 'La estatua de la plaza la hice yo. Es un Arceus. O un caballo. Depende de cómo la mires.'],
      ['npc-joven', 'Estudiante de arte', 'Las firmas de los ilustradores hacen que una carta valga el doble. ¡Yo firmo todas las mías!'],
    ],
  }],
};
