// Misiones secundarias de Naipa (desde la versión 9): quién las encarga, qué pide, dónde está lo que pide y la
// recompensa. Las usa story.ts, que las reparte por las casas del barrio nuevo de cada ciudad, las casas de la isla,
// los muelles y casas de descanso de las rutas y la gente de las rutas (los objetos de misión del suelo solo se
// ven con la misión empezada). Los ids (misiones, pasos, objetos del suelo) no deben cambiar nunca: las partidas
// guardadas los recuerdan.
interface Ev { [k: string]: unknown; type: string; x: number; y: number }
type Loose = Omit<Ev, 'x' | 'y'>;

// Los objetos de misión (gafas, cartas, paquetes...) están en content/items.json: kind 'quest', bolsillo de Objetos
// clave, precio 0 (no se venden) y con su propio nombre y descripción.

const quest = (id: string, sprite: string, name: string, title: string, text: string, hint: string, done: string, after: string,
  want: Record<string, unknown>, reward: Record<string, unknown>, extra: Record<string, unknown> = {}): Ev =>
  ({ type: 'quest', id, x: 9, y: 6, dir: 'down', sprite, name, title, text, hint, done, after, want, reward, ...extra });
const step = (quest: string, stepId: string, x: number, y: number, sprite: string, name: string, text: string, after: string, extra: Record<string, unknown> = {}): Ev =>
  ({ type: 'questStep', quest, step: stepId, x, y, dir: 'down', sprite, name, text, after, ...extra });
const npc = (x: number, y: number, sprite: string, name: string, text: string, dir = 'down'): Ev => ({ type: 'npc', x, y, dir, sprite, name, text });
/** Objeto de misión en el suelo: solo se ve con la misión empezada. */
const found = (id: string, item: string, quest: string, qty = 1): Loose => ({ type: 'item', id: `item.mision.${id}`, item, qty, if: { flag: `${quest}.start` } });

/** Casas del barrio nuevo de cada ciudad: quien vive en ellas (por orden de casa). */
export const BARRIO: Record<string, { name?: string; events: Ev[] }[]> = {
  'ciudad-sobre': [
    { name: 'Casa del abuelo Lupas', events: [
      quest('quest.sobre.gafas', 'npc-abuelo', 'Abuelo Lupas', 'Las gafas del abuelo',
        '¡Ay, ay, ay! He perdido mis gafas. Ayer fui a la Ruta 2 a ver Pokémon pájaro y volví sin ellas.\nSin gafas no distingo un Pidove de una piedra... ¿Me las buscarías? Estarán por algún claro de la ruta.',
        'Mis gafas tienen que estar en la Ruta 2, en algún sitio abierto donde me senté a mirar pájaros.',
        '¡Mis gafas! ¡Ya te veo! Eres más joven de lo que pensaba.\nToma, para tus viajes. Y algo de dinero para un refresco.',
        'Desde que tengo mis gafas he visto un Pidgey rarísimo... ¿o era un Pidove?',
        { item: 'gafas-lupas' }, { item: 'greatball', qty: 5, money: 800 }),
      npc(3, 5, 'npc-abuela', 'Abuela Lupas', 'Mi marido pierde las gafas tres veces al día. Y las lleva colgadas del cuello...', 'right'),
    ] },
    { name: 'Casa de Cata', events: [
      quest('quest.sobre.oran', 'npc-nino', 'Cata', 'Bayas para la merienda',
        '¡Hola! Quiero hacer tarta de bayas para mi Lillipup, pero no me dejan salir sola de la ciudad.\n¿Me traes 3 Bayas Aranja? Salen en los árboles de bayas de las rutas... ¡y del barrio, una vez al día!',
        'Necesito 3 Bayas Aranja para la tarta. Los árboles de bayas dan fruto todos los días.',
        '¡Bien! ¡Tarta de Aranja! Toma, mi abuelo dice que esto lo hacía su Snorlax. ¡Te lo regalo!',
        'Mi Lillipup se ha comido la tarta entera. Ahora duerme como un tronco.',
        { item: 'oranberry', qty: 3 }, { item: 'leftovers', qty: 1 }),
    ] },
  ],
  'pueblo-brillo': [
    { name: 'Casa del coleccionista', events: [
      quest('quest.brillo.bicho', 'npc-chico', 'Coleccionista Grillo', 'El álbum de bichos',
        '¡Colecciono fotos de Pokémon Bicho! Me falta una de un Pokémon que haya viajado con alguien.\n¿Me enseñas un Pokémon de tipo Bicho de tu equipo?',
        'Tráeme un Pokémon de tipo Bicho en el equipo y le hago la foto.',
        '¡Qué bonito! ¡Clic! Ya está en el álbum. Toma, es lo que les doy a los mejores bichos.',
        'Mi álbum ya tiene 151 fotos. Bueno, 150 y un dedo.',
        { type: 'Bug' }, { item: 'silverpowder', qty: 1, money: 600 }),
    ] },
    { name: 'Casa de Violeta', events: [
      quest('quest.brillo.carta', 'npc-joven', 'Violeta', 'Carta para Folio',
        '¿Vas hacia Ciudad Folio? Tengo una carta para Bruno el papelero... No, no ese Bruno: otro Bruno.\nVive en el barrio nuevo de Folio. ¿Se la llevas? Me da vergüenza dársela yo.',
        'Lleva la carta a Bruno, en el barrio nuevo de Ciudad Folio. Cuando se la des, vuelve a contarme qué ha dicho.',
        '¿Le ha gustado? ¿De verdad? ¡Ay! Gracias, gracias. Toma, para que no te falten Poké Balls.',
        'Bruno me ha contestado. ¡Me escribe en papel de lino! Qué romántico...',
        { flag: 'quest.brillo.carta.entregada' }, { item: 'quickball', qty: 3, money: 1500 },
        { give: { item: 'carta-brillo', qty: 1 } }),
    ] },
  ],
  'ciudad-folio': [
    { name: 'Casa de Bruno el papelero', events: [
      step('quest.brillo.carta', 'entregada', 9, 6, 'npc-montanero', 'Bruno el papelero',
        '¿Una carta? ¿Para mí? ¿De Violeta, de Pueblo Brillo?\n...Dile que sí. Que sí a todo. ¡Corre, díselo!',
        'Voy a contestarle en papel de lino. Es lo más bonito que tengo.',
        { take: { item: 'carta-brillo', qty: 1 }, need: 'Hola. ¿Me buscabas? No sé de qué me hablas...',
          before: 'Soy Bruno, papelero. No, el líder de Puerto Mazo no: otro Bruno. Siempre igual.' }),
      quest('quest.folio.papel', 'npc-senora', 'Maestra Papelera', 'Papel de lino',
        'Soy la maestra papelera de Folio: hago el papel de las cartas más caras de Naipa.\nMi aprendiz perdió un pliego de papel de lino en la Ruta 4. ¿Me lo traes? Vale una fortuna.',
        'Busca el pliego de papel de lino en la Ruta 4, al este de Ciudad Folio.',
        '¡Mi papel de lino! Intacto. Toma: con esto, los Pokémon de tipo Planta pegan más fuerte.',
        'Con este pliego haré la carta más bonita del año.',
        { item: 'papel-lino' }, { item: 'miracleseed', qty: 1, money: 2500 }, { x: 3, y: 5, dir: 'right' }),
    ] },
    { name: 'Casa del ayudante', events: [
      quest('quest.folio.pokedex', 'npc-chico', 'Ayudante de la Profesora', 'El ayudante de la Profesora',
        '¡Soy ayudante de la Profesora! Estoy contando cuántos Pokémon distintos ha capturado cada entrenador.\nSi llegas a 15 especies capturadas, vuelve: tengo un regalo de la Profesora.',
        'Captura 15 especies distintas de Pokémon y vuelve a verme.',
        '¡15 especies! La Profesora estará orgullosa. Toma, con esto tus Pokémon aprenderán el doble.',
        'La Profesora dice que la Pokédex de Naipa es la más grande del mundo. ¡Hay de todas las regiones!',
        { caught: 15 }, { item: 'luckyegg', qty: 1 }),
    ] },
  ],
  'puerto-mazo': [
    { name: 'Casa del aduanero', events: [
      quest('quest.mazo.paquete', 'npc-guardia', 'Aduanero', 'Un paquete para el faro',
        'Tú nadas, ¿no? Necesito que alguien lleve este paquete al faro de Isla Comodín, al sur, cruzando el mar.\nEl barco correo no sale hasta que se vaya el Sindicato. Dáselo a la mujer del farero.',
        'Lleva el paquete a la casa del farero, en Isla Comodín (al sur de Puerto Mazo, nadando). Luego vuelve.',
        '¿Ya lo has entregado? ¡Qué rapidez! Toma, te lo has ganado.',
        'Gracias a ti, el faro tiene repuestos para todo el invierno.',
        { flag: 'quest.mazo.paquete.faro' }, { item: 'mysticwater', qty: 1, money: 3000 },
        { give: { item: 'paquete-aduana', qty: 1 } }),
    ] },
    { name: 'Casa del pescador', events: [
      quest('quest.mazo.pesca', 'npc-montanero', 'Pescador Ramón', 'El pez más feo del mar',
        'Llevo cuarenta años pescando y nunca he visto un Feebas. Dicen que es el Pokémon más feo del mar...\n...y que se convierte en el más bonito. Si me enseñas un Magikarp, un Feebas o un Wailmer, te doy algo especial.',
        'Enséñame un Magikarp, un Feebas o un Wailmer de tu equipo. Salen nadando por el mar.',
        '¡Qué maravilla! Toma esta escama: con ella, un Feebas se convierte en Milotic si se la equipas y lo intercambias.\nBueno, aquí basta con que suba de nivel con ella. ¡Cosas de Naipa!',
        'Algún día pescaré un Feebas. Algún día.',
        { species: ['magikarp', 'gyarados', 'feebas', 'milotic', 'wailmer', 'wailord'] }, { item: 'prismscale', qty: 1, money: 1000 }),
    ] },
  ],
  'ciudad-calcomania': [
    { name: 'Casa del impresor', events: [
      quest('quest.calco.tinta', 'npc-ejecutivo', 'Impresor Tipo', 'Tinta para la imprenta',
        'Desde que cerraron la imprenta del Sindicato no queda tinta buena en la ciudad.\nSe me cayó un bote por la Ruta 6, huyendo de un Fearow. ¿Me lo traes?',
        'Busca el bote de tinta en la Ruta 6, al norte de la ciudad.',
        '¡Mi tinta! Con esto imprimo carteles para todo un año. Toma, es lo que usamos para secar la tinta.',
        'Ahora imprimo carteles de los gimnasios. El tuyo saldrá pronto, ya verás.',
        { item: 'bote-tinta' }, { item: 'charcoal', qty: 1, money: 3000 }),
    ] },
    { name: 'Casa de la abuela Brasa', events: [
      quest('quest.calco.fuego', 'npc-abuela', 'Abuela Brasa', 'Calor de hogar',
        'Brrr... Se me ha roto la estufa y en esta casa hace un frío que pela.\nSi traes un Pokémon de tipo Fuego, que caliente un poco la casa, te doy algo que guardaba mi marido.',
        'Trae un Pokémon de tipo Fuego en el equipo para calentar la casa.',
        '¡Ay, qué gustito! Esto es mejor que la estufa. Toma, una piedra que siempre está caliente.',
        'Ya no tengo frío. Y mi gato tampoco.',
        { type: 'Fire' }, { item: 'heatrock', qty: 1, money: 2000 }),
    ] },
  ],
  'altos-de-sello': [
    { name: 'Casa de la cartera', events: [
      quest('quest.sello.carta', 'npc-chica', 'Cartera Pía', 'Correo urgente',
        '¡Es urgente! Esta carta tiene que llegar a Ciudad Voltio hoy mismo y mi Pidgeot está resfriado.\nEs para la ingeniera del barrio nuevo. ¿Me haces el favor?',
        'Lleva la carta urgente a la ingeniera del barrio nuevo de Ciudad Voltio. Luego vuelve.',
        '¡Entregada a tiempo! Eres más rápido que el correo aéreo. Toma, para tu Pokémon volador.',
        'Mi Pidgeot ya está mejor. Mañana volvemos a volar.',
        { flag: 'quest.sello.carta.voltio' }, { item: 'sharpbeak', qty: 1, money: 4000 },
        { give: { item: 'carta-urgente', qty: 1 } }),
    ] },
    { name: 'Casa del palomero', events: [
      quest('quest.sello.volador', 'npc-abuelo', 'Palomero', 'Alas para el correo',
        'Entreno Pokémon para el correo aéreo, pero ya estoy mayor. ¿Me enseñas un Pokémon de tipo Volador?\nQuiero ver si vale para llevar cartas.',
        'Trae un Pokémon de tipo Volador en el equipo.',
        '¡Buenas alas! Valdría para el correo, sí señor. Toma, para que no tenga miedo a los ataques de tierra.',
        'Las mejores cartas de Naipa viajan en Pokémon como el tuyo.',
        { type: 'Flying' }, { item: 'airballoon', qty: 1, money: 2000 }),
    ] },
  ],
  'ciudad-voltio': [
    { name: 'Casa de la ingeniera', events: [
      step('quest.sello.carta', 'voltio', 9, 6, 'npc-joven', 'Ingeniera Ohm',
        '¿Correo urgente de Altos de Sello? ¡Por fin! Son los planos del nuevo generador.\nGracias. Dile a Pía que ha llegado a tiempo.',
        'Con estos planos, Ciudad Voltio tendrá luz para cien años.',
        { take: { item: 'carta-urgente', qty: 1 }, need: '¿Una carta para mí? No veo ninguna...' }),
      step('quest.isla.faro', 'bombilla', 3, 5, 'npc-montanero', 'Electricista',
        '¿Para el faro de Isla Comodín? ¡Claro! Tengo una bombilla de las gordas.\nTen cuidado, que pesa. Y no la mires encendida.',
        'Esa bombilla se verá desde Puerto Mazo. ¡Ya lo verás!',
        { give: { item: 'bombilla', qty: 1 }, before: 'Soy electricista. Arreglo de todo: bombillas, cables, Magnemites...', dir: 'right' }),
    ] },
    { name: 'Casa del inventor', events: [
      quest('quest.voltio.pila', 'npc-ejecutivo', 'Inventor Watt', 'Pilas para reciclar',
        'Estoy construyendo una máquina que recarga pilas con Pokémon eléctricos. Me faltan pilas viejas.\nLa gente las tira por las rutas de alrededor: la 7, la 16 y la 8. ¿Me traes 3?',
        'Busca 3 pilas gastadas en las rutas 7, 16 y 8.',
        '¡Tres pilas! Mira, mira: ¡bzzzt! ¡Funciona! Toma, un imán de los buenos.',
        'Mi máquina ya recarga 100 pilas al día. Y mi Pikachu está encantado.',
        { item: 'pila', qty: 3 }, { item: 'magnet', qty: 1, money: 5000 }),
    ] },
    { name: 'Casa del streamer', events: [
      quest('quest.voltio.streamer', 'npc-chico', 'Streamer Chispa', 'El reto del streamer',
        '¡Hola, chat! Tenemos invitado. Reto: ganar al Entrenador Guay de la Ruta 7 sin rendirse.\nSi lo consigues, te doy algo de mi colección. ¿Aceptas? ¡Claro que aceptas!',
        'Gana al Entrenador Guay del final de la Ruta 7 y vuelve.',
        '¡LO HA HECHO! ¡Chat, lo ha hecho! Toma, te lo has ganado: un pañuelo para ser el más rápido.',
        'Tu combate tiene ya un millón de visitas. ¡Bueno, mil!',
        { flag: 'trainer.ruta-7.jefe' }, { item: 'choicescarf', qty: 1 }),
    ] },
  ],
  'ciudad-torneo': [
    { name: 'Casa del entrenador retirado', events: [
      quest('quest.torneo.racha', 'npc-abuelo', 'Campeón retirado', 'Racha de victorias',
        'Fui campeón del torneo hace cuarenta años. Hoy los entrenadores no saben ganar seguido.\nDemuéstrame que tú sí: gana a los Entrenadores Guay de las rutas 7 y 17.',
        'Gana a los Entrenadores Guay de las rutas 7 y 17 (al final de cada ruta).',
        '¡Eso es una racha! Me recuerdas a mí de joven. Toma mi cinturón de la suerte.',
        'Si algún día entras en el torneo, iré a verte.',
        { flag: ['trainer.ruta-7.jefe', 'trainer.ruta-17.jefe'] }, { item: 'expertbelt', qty: 1, money: 5000 }),
    ] },
    { name: 'Casa del sparring', events: [
      quest('quest.torneo.lucha', 'npc-montanero', 'Karateka', 'Compañero de entreno',
        '¡Uf, uf! Necesito un compañero para entrenar y mi Machop está de vacaciones.\n¿Tienes un Pokémon de tipo Lucha? Tráelo, que hacemos unos golpes.',
        'Trae un Pokémon de tipo Lucha en el equipo.',
        '¡Uf! ¡Qué golpes! Me rindo. Toma, un cinturón negro. Mi maestro me daría uno, pero el tuyo se lo merece más.',
        'Mañana entreno otra vez. ¡Ven cuando quieras!',
        { type: 'Fighting' }, { item: 'blackbelt', qty: 1, money: 3000 }),
    ] },
  ],
  'villa-arcilla': [
    { name: 'Casa de la arqueóloga', events: [
      quest('quest.arcilla.vasija', 'npc-senora', 'Arqueóloga Ánfora', 'La vasija rota',
        'Encontré una vasija antiquísima... rota en mil pedazos. Me faltan 3 fragmentos.\nUn Diglett los esparció por las rutas de alrededor: la 11, la 17 y la 22. ¿Me ayudas?',
        'Busca 3 fragmentos de vasija en las rutas 11, 17 y 22.',
        '¡Ya está entera! Y dentro había... ¡un fósil vivo! Bueno, ahora vivo. Cuídalo tú: aquí no hay sitio para volar.',
        'La vasija está en el museo de Ciudad Ilustre. Pone tu nombre debajo.',
        { item: 'fragmento-vasija', qty: 3 }, { species: 'aerodactyl', level: 50 }),
    ] },
    { name: 'Casa del agricultor', events: [
      quest('quest.arcilla.tierra', 'npc-montanero', 'Agricultor', 'Tierra fértil',
        'La tierra de la villa es dura como el ladrillo. Un Pokémon de tipo Tierra la removería en un momento.\n¿Tienes uno?',
        'Trae un Pokémon de tipo Tierra en el equipo.',
        '¡Mira qué surcos! Esto ya es otra cosa. Toma, arena del río: a tu Pokémon le sentará bien.',
        'Este año la cosecha será la mejor de Naipa.',
        { type: 'Ground' }, { item: 'softsand', qty: 1, money: 4000 }),
    ] },
  ],
  'cienaga-toner': [
    { name: 'Casa de la familia de Tito', events: [
      quest('quest.toner.nino', 'npc-senora', 'Madre de Tito', 'El niño perdido',
        '¿Has visto a mi hijo Tito? Salió a buscar Pokémon Veneno por la Ruta 21 y no ha vuelto.\n¡Por favor, encuéntralo y dile que vuelva a casa!',
        'Busca a Tito en la Ruta 21, al sur de la ciénaga, y dile que vuelva.',
        '¡Tito ha vuelto! Estaba lleno de barro, pero entero. Gracias, de verdad. Toma, era de mi padre.',
        'Tito está castigado sin salir. Pero ya está planeando otra excursión.',
        { flag: 'quest.toner.nino.encontrado' }, { item: 'abilitycapsule', qty: 1, money: 3000 }),
      { ...npc(3, 5, 'npc-nino', 'Tito', '¡Ya estoy en casa! Mamá dice que no salga hasta tener 18 medallas.', 'right'), if: { flag: 'quest.toner.nino.encontrado' } },
    ] },
    { name: 'Casa del alquimista', events: [
      quest('quest.toner.veneno', 'npc-ejecutivo', 'Alquimista', 'Muestras de veneno',
        'Estudio el veneno de los Pokémon de la ciénaga para hacer medicinas.\nSi me traes un Pokémon de tipo Veneno, le saco una muestra. Sin dolor, prometido.',
        'Trae un Pokémon de tipo Veneno en el equipo.',
        '¡Una muestra perfecta! Toma, un lodo que cura a los Pokémon Veneno... y daña a los demás. Úsalo bien.',
        'Con tu muestra he hecho 50 Antídotos. ¡Gracias!',
        { type: 'Poison' }, { item: 'blacksludge', qty: 1, money: 4000 }),
    ] },
  ],
  'ciudad-escarcha': [
    { name: 'Casa de la abuela Copo', events: [
      quest('quest.escarcha.bufanda', 'npc-abuela', 'Abuela Copo', 'La bufanda de la abuela',
        'Tejí una bufanda larguísima para mi nieto y el viento se la llevó por la Ruta 18.\n¡Con el frío que hace! ¿Me la traes?',
        'Busca la bufanda de lana en la Ruta 18.',
        '¡Mi bufanda! Toma, un hielo que nunca se derrite. Con el frío que hace aquí, ¡no se derrite nada!',
        'Mi nieto ya no pasa frío. Le llega la bufanda hasta los pies.',
        { item: 'bufanda-lana' }, { item: 'nevermeltice', qty: 1, money: 5000 }),
    ] },
    { name: 'Casa del escultor de hielo', events: [
      quest('quest.escarcha.hielo', 'npc-chico', 'Escultor de hielo', 'Escultura helada',
        'Hago esculturas de hielo, pero este año no hiela lo suficiente.\n¿Me enseñas un Pokémon de tipo Hielo? Con un Rayo Hielo bastaría.',
        'Trae un Pokémon de tipo Hielo en el equipo.',
        '¡Perfecto! ¡Mira qué Lapras de hielo! Toma, una piedra helada: algunos Pokémon evolucionan con ella.',
        'Mi escultura ha ganado el concurso. ¡La mitad del premio es tuyo! ...Bueno, ya te di la piedra.',
        { type: 'Ice' }, { item: 'icestone', qty: 1, money: 5000 }),
    ] },
  ],
  'ciudad-gradua': [
    { name: 'Casa del tasador honrado', events: [
      quest('quest.gradua.falsa', 'npc-tasador', 'Tasador honrado', 'La carta falsificada',
        'Trabajo en la Grading Company... pero no como los de arriba. Sé que alguien falsifica cartas en la Senda de la Tinta.\nTráeme una prueba: una carta falsa de la Ruta 23.',
        'Busca una carta sospechosa en la Ruta 23 (la Senda de la Tinta).',
        '¡Lo sabía! El holograma está al revés. Con esto los denuncio. Toma, por ayudarme.',
        'Han cerrado el taller de falsificaciones. ¡Gracias a ti!',
        { item: 'carta-falsa' }, { item: 'abilitypatch', qty: 1, money: 6000 }),
    ] },
    { name: 'Casa de la coleccionista', events: [
      quest('quest.gradua.coleccion', 'npc-chica', 'Coleccionista Mira', 'La gran colección',
        'Colecciono datos de la Pokédex. Si has capturado 60 especies distintas, eres de los míos.\nVuelve cuando las tengas: te daré mi mayor tesoro.',
        'Captura 60 especies distintas de Pokémon y vuelve.',
        '¡60 especies! Eres una leyenda. Toma mi mayor tesoro: una Master Ball. Úsala con cabeza.',
        '¿Ya tienes 100? Yo tengo 99. Me falta un Ditto.',
        { caught: 60 }, { item: 'masterball', qty: 1 }),
    ] },
  ],
  'ciudad-ilustre': [
    { name: 'Casa de la pintora', events: [
      quest('quest.ilustre.retrato', 'npc-joven', 'Pintora Acuarela', 'El retrato',
        'Quiero pintar el retrato de un Pokémon de tipo Hada para la exposición. Los de aquí ya los he pintado todos.\n¿Me dejas pintar al tuyo?',
        'Trae un Pokémon de tipo Hada en el equipo.',
        '¡Quieto, quieto...! ¡Listo! Es mi mejor cuadro. Toma, una pluma mágica, como pago.',
        'Tu Pokémon está colgado en el museo. ¡Le han puesto un marco de oro!',
        { type: 'Fairy' }, { item: 'fairyfeather', qty: 1, money: 6000 }),
    ] },
    { name: 'Casa del conservador', events: [
      quest('quest.ilustre.museo', 'npc-ejecutivo', 'Conservador del museo', 'Una pieza para el museo',
        'El museo busca una pieza que brille como las estrellas. Dicen que hay trozos de estrella escondidos por las rutas.\nSi me traes un Trozo Estrella, te pago con algo que no se vende en ninguna tienda.',
        'Trae un Trozo Estrella. Algunos están escondidos por las rutas (mira donde brille algo).',
        '¡Precioso! Brilla de verdad. Toma, una chapa de oro: deja a tu Pokémon en su mejor forma.',
        'El Trozo Estrella está en la vitrina principal. Con tu nombre.',
        { item: 'starpiece' }, { item: 'goldbottlecap', qty: 1 }),
    ] },
  ],
};

/** La misión de Cantera Relieve va en una de sus casas (no tiene barrio nuevo). */
export const HOUSE_QUESTS: Record<string, { house: number; events: Ev[] }[]> = {
  'cantera-relieve': [{ house: 0, events: [
    quest('quest.relieve.martillo', 'npc-montanero', 'Minero Paco', 'El martillo perdido',
      'He perdido mi martillo en la Cueva Relieve. Treinta años con él...\nSin mi martillo no soy nadie. ¿Lo buscarías? Estará en algún sitio abierto de la cueva.',
      'Busca el martillo de Paco en la Cueva Relieve.',
      '¡Mi martillo! ¡Paco vuelve a picar! Toma, una piedra durísima que saqué el primer día.',
      'Pico, pico y pico. ¡Qué feliz soy!',
      { item: 'martillo-minero' }, { item: 'hardstone', qty: 1, money: 5000 }),
  ] }],
};

/** Isla Comodín: sus casas (por orden de casa del plano). */
export const ISLA_HOUSES: { name?: string; sprite: string; events: Ev[] }[] = [
  { name: 'Casa del farero', sprite: 'bld-house-teal', events: [
    quest('quest.isla.faro', 'npc-abuelo', 'Farero Lucio', 'La luz del faro',
      'El faro lleva un mes apagado: se fundió la bombilla y aquí no hay repuestos.\nEn Ciudad Voltio hay un electricista que las fabrica. ¿Me traes una? Los barcos se pierden de noche.',
      'Consigue una bombilla del electricista del barrio nuevo de Ciudad Voltio y tráela al faro.',
      '¡Una bombilla de Voltio! ...¡Y se enciende! Mira cómo brilla el mar.\nToma, este Pokémon vive junto al faro y siempre busca la luz. Quiere ir contigo.',
      'Desde que el faro brilla, ningún barco se ha perdido. Gracias a ti.',
      { item: 'bombilla' }, { species: 'chinchou', level: 35 }),
    step('quest.mazo.paquete', 'faro', 3, 5, 'npc-abuela', 'Mujer del farero',
      '¿Un paquete de la aduana? ¡Por fin! Son las piezas del faro y los turrones de mi hermana.\nGracias, joven. Dile al aduanero que ha llegado bien.',
      'Mi hermana vive en Puerto Mazo. Le mando recuerdos con cada barco.',
      { take: { item: 'paquete-aduana', qty: 1 }, need: '¿Un paquete? No me ha llegado nada todavía...', before: 'Mi marido se pasa el día mirando el faro apagado. Me tiene preocupada.', dir: 'right' }),
  ] },
  { name: 'Casa de la buscadora de perlas', sprite: 'house-small', events: [
    quest('quest.isla.perlas', 'npc-chica', 'Buscadora de perlas', 'Perlas para el collar',
      'Busco perlas en las islas del mar. Quiero hacer un collar para la fiesta de la isla y me faltan 3 Perlas.\nSalen enterradas en la arena de los islotes. ¡Mira bien donde brille algo!',
      'Trae 3 Perlas. Están escondidas en la arena de los islotes de las rutas del mar.',
      '¡Tres perlas preciosas! El collar va a quedar de cine. Toma, una campana de concha: a tus Pokémon les curará un poco al atacar.',
      'El collar quedó precioso. Lo llevaré en la fiesta de la isla.',
      { item: 'pearl', qty: 3 }, { item: 'shellbell', qty: 1, money: 5000 }),
  ] },
  { name: 'Cabaña del náufrago', sprite: 'bld-house-small2', events: [
    quest('quest.isla.botella', 'npc-montanero', 'Náufrago Simón', 'Mensaje en una botella',
      'Llegué a esta isla hace veinte años, en una balsa. Escribí un mensaje para mi familia y lo tiré al mar.\nDicen que las corrientes lo llevan hacia el Remolino, al oeste. ¿Lo buscarías? Necesito saber si llegó.',
      'Busca la botella con mensaje en la Ruta 25, en algún islote del mar, al oeste de la isla.',
      '...Es mi botella. Nunca llegó. Pero, mira: alguien escribió debajo. «Te esperamos. Siempre.»\nVolveré a casa. Toma: este Pokémon me trajo hasta aquí. Ahora te llevará a ti.',
      'Mañana sale mi barco a casa. ¡Gracias, de verdad!',
      { item: 'botella-mensaje' }, { species: 'lapras', level: 45 }),
  ] },
  { sprite: 'bld-house-dark', events: [
    npc(9, 6, 'npc-senora', 'Isleña', 'En Isla Comodín vivimos del mar. Y de las perlas. Y de los turistas que llegan nadando, como tú.'),
    npc(3, 5, 'npc-nino', 'Niño isleño', 'Al oeste está el Remolino del Comodín. Dicen que ahí vive un Pokémon gigante que duerme bajo el agua.', 'right'),
  ] },
];

/** Gente y objetos de misión de las rutas: van con la gente de la ruta (`folk`). */
export const ROUTE_FOLK: Record<string, Loose[]> = {
  'ruta-2': [found('gafas', 'gafas-lupas', 'quest.sobre.gafas')],
  'ruta-4': [found('papel', 'papel-lino', 'quest.folio.papel')],
  'ruta-6': [found('tinta', 'bote-tinta', 'quest.calco.tinta')],
  'ruta-7': [found('pila1', 'pila', 'quest.voltio.pila')],
  'ruta-16': [found('pila2', 'pila', 'quest.voltio.pila')],
  'ruta-8': [found('pila3', 'pila', 'quest.voltio.pila')],
  'cueva-relieve': [found('martillo', 'martillo-minero', 'quest.relieve.martillo')],
  'ruta-11': [found('vasija1', 'fragmento-vasija', 'quest.arcilla.vasija')],
  'ruta-17': [found('vasija2', 'fragmento-vasija', 'quest.arcilla.vasija')],
  'ruta-22': [found('vasija3', 'fragmento-vasija', 'quest.arcilla.vasija')],
  'ruta-18': [found('bufanda', 'bufanda-lana', 'quest.escarcha.bufanda')],
  'ruta-23': [found('carta', 'carta-falsa', 'quest.gradua.falsa')],
  'ruta-25': [found('botella', 'botella-mensaje', 'quest.isla.botella')],
  'ruta-21': [{
    type: 'questStep', quest: 'quest.toner.nino', step: 'encontrado', dir: 'down', sprite: 'npc-nino', name: 'Tito',
    text: '¿Mi madre me busca? ¡Uy! Es que he visto un Grimer gigante y lo he seguido...\nVale, vale, ya vuelvo a casa. ¡Gracias por venir a buscarme!',
    after: '...', if: { flag: 'quest.toner.nino.start', not: 'quest.toner.nino.encontrado' },
  }],
};

/** Misiones en los muelles de los lagos (quien pesca al final) y en las casas de descanso. */
export const ROUTE_PIER: Record<string, Loose> = {
  'ruta-3': {
    type: 'quest', id: 'quest.ruta3.cebo', dir: 'up', sprite: 'npc-montanero', name: 'Pescador del lago', title: 'El cebo del pescador',
    text: 'Aquí no pican ni los Magikarp. Me he quedado sin cebo...\nCon 2 Bayas Aranja bastaría. ¿Me las traes? Los árboles de bayas están por las rutas.',
    hint: 'Trae 2 Bayas Aranja al pescador del muelle del lago de la Ruta 3.',
    done: '¡Ya pican! ¡Mira, mira! Toma, unas Poké Balls para los Pokémon de agua. Funcionan mejor con ellos.',
    after: 'Con buen cebo, hasta los Goldeen se dejan pescar.', want: { item: 'oranberry', qty: 2 }, reward: { item: 'netball', qty: 5 },
  },
};
export const ROUTE_REST: Record<string, Ev[]> = {
  'ruta-19': [
    quest('quest.ruta19.fantasma', 'npc-abuela', 'Señora de la casa', 'El fantasma de la casa',
      'Por las noches algo hace ruido en el desván. Mi marido dice que es el viento... pero el viento no se ríe.\nSi tienes un Pokémon de tipo Fantasma, ¿podría hablar con él? Entre fantasmas se entienden.',
      'Trae un Pokémon de tipo Fantasma en el equipo a la casa de descanso de la Ruta 19.',
      '...¿Era un Gastly jugando al escondite? ¡Qué susto! Ya se ha ido a dormir. Toma, una etiqueta que dejó en el desván.',
      'Ya no hay ruidos. Bueno, mi marido ronca, pero eso no cuenta.',
      { type: 'Ghost' }, { item: 'spelltag', qty: 1, money: 5000 }, { x: 3, y: 5, dir: 'right' }),
  ],
  'ruta-12': [
    quest('quest.ruta12.leche', 'npc-montanero', 'Excursionista cansado', 'Leche para el camino',
      'Llevo tres días andando y me he quedado sin provisiones. Daría lo que fuera por una Leche Mu-mu.\n¿No tendrás una? Se compran en algunas tiendas.',
      'Trae una Leche Mu-mu al excursionista de la casa de descanso de la Ruta 12.',
      '¡Leche Mu-mu! ¡Gracias! Toma, unas bayas de las que me sobraban. Te curan cualquier problema.',
      'Ya tengo fuerzas para seguir. ¡Hasta la próxima ruta!',
      { item: 'moomoomilk' }, { item: 'lumberry', qty: 3, money: 2000 }, { x: 3, y: 5, dir: 'right' }),
  ],
};

/**
 * Edificios con puerta de los distritos nuevos (scripts/world/ensanches.ts) con su gente: cada uno va al edificio de
 * su `sprite` (los grandes: museo, torre, hotel, banco) o, sin sprite, a una casa del distrito.
 */
export const DISTRICT_HOUSES: Record<string, { name?: string; lab?: boolean; sprite?: string; shop?: string; clerk?: string; events: Ev[] }[]> = {
  // Dentro de los edificios grandes (interior de laboratorio) hay sitio en (12,9), (17,5), (6,5), (16,10) y (19,9);
  // en las casas, en (9,6), (2,5), (10,8) y (5,8).
  'ciudad-gradua': [
    { name: 'Museo de la Carta', sprite: 'bld-museum', events: [
      quest('quest.gradua.museo', 'npc-senora', 'Conservadora Albina', 'La sala del dragón',
        'Bienvenido al Museo de la Carta. Preparamos una sala nueva con las cartas de Pokémon Dragón más antiguas de Naipa.\nEl problema es que nadie del museo ha visto un Dragón de verdad. ¿Me enseñas uno de tu equipo? Así los dibujantes lo pintan bien.',
        'Tráeme un Pokémon de tipo Dragón en el equipo. Los dibujantes esperan con el lápiz en la mano.',
        '¡Qué escamas! ¡Qué porte! Los dibujantes ya están tomando notas.\nToma, esto lo encontramos en una vitrina vieja. Es tuyo: un Dragón lo aprovechará mejor que una estantería.',
        'La sala del dragón abre la semana que viene. Tu Pokémon sale en el cartel, ¿sabes?',
        { type: 'Dragon' }, { item: 'dragonfang', qty: 1, money: 6000 }, { x: 12, y: 9 }),
      npc(17, 5, 'npc-abuelo', 'Guía del museo', 'En esta vitrina está la primera carta que se imprimió en Naipa. Una tasadora la valoró en mil Pokédólares...\nAl día siguiente, la Grading Company ofreció un millón. Desde entonces nadie sabe lo que vale de verdad.'),
      npc(6, 5, 'npc-nino', 'Niño', '¡Una carta de Mew hecha de cristal! Mi madre dice que no se toca. Ni se respira cerca.', 'up'),
      npc(16, 10, 'npc-joven', 'Estudiante de arte', 'Vengo a copiar las ilustraciones antiguas. Antes las cartas se dibujaban a mano, una a una. ¡Ahora las imprimen por millones!'),
    ] },
    { name: 'Banco de Naipa', sprite: 'bld-dome', events: [
      npc(12, 9, 'npc-guardia', 'Guardia del banco', 'Esto es el Banco de Naipa. Aquí se guarda el dinero... y alguna carta que vale más que este edificio.'),
      { type: 'gift', id: 'gift.gradua.banco', x: 17, y: 5, dir: 'down', sprite: 'npc-ejecutivo', name: 'Director del banco', item: 'amuletcoin', qty: 1,
        text: 'Abrimos una cuenta a cada Entrenador que pasa por Gradua. Como regalo de bienvenida, una Moneda Amuleto.\nSi la lleva un Pokémon que combate, ganarás el doble de dinero en los combates.',
        after: 'Gastar con cabeza también es una forma de ganar combates. Y de tener siempre Hiperpociones.' },
      npc(16, 10, 'npc-senora', 'Clienta', 'Vengo a guardar mis cartas en la caja fuerte. Con lo que cuestan ahora, ¡ni en casa me fío!', 'up'),
    ] },
    { name: 'Torre de Tasación', sprite: 'bld-tower', events: [
      { type: 'trainer', id: 'trainer.gradua.torre', x: 12, y: 9, dir: 'down', sight: 0, sprite: 'npc-tasador', name: 'Tasadora Escala', doubles: true,
        intro: 'En esta torre tasamos cartas desde que sale el sol hasta que se pone. ¿Y tus Pokémon?\nA ver cuánto valen en un combate de verdad.',
        defeat: 'Tasación final: incalculable. Me guardo la lupa.',
        reward: 8500, prizes: [{ item: 'goldbottlecap', qty: 1 }],
        team: [{ species: 'bronzong', level: 82 }, { species: 'alakazam', level: 82 }, { species: 'metagross', level: 83 }, { species: 'gardevoir', level: 83 }] },
      npc(17, 5, 'npc-ejecutivo', 'Oficinista', 'Trabajo en la planta 14 y taso trescientas cartas al día. Todas «casi perfectas». Si fueran perfectas, cobraríamos el triple.'),
      npc(6, 5, 'npc-chica', 'Becaria', 'Me han dicho que la lupa de la jefa tiene más años que el edificio. Y que la limpia con un Pokémon de Agua.', 'right'),
    ] },
    { name: 'Hotel Gran Gradua', sprite: 'bld-hotel', events: [
      npc(12, 9, 'npc-dependiente', 'Recepcionista', 'Bienvenido al Hotel Gran Gradua. Lo siento, no quedan habitaciones: media región ha venido a tasar sus cartas.'),
      npc(17, 5, 'npc-montanero', 'Turista', 'He venido desde muy lejos para tasar la carta de mi abuelo. Dicen que vale... ¡tres Poké Balls! Me vuelvo a casa.'),
      npc(16, 10, 'npc-abuela', 'Señora', 'Mi nieto juega la Liga este año. Yo vengo a animar... y a probar los pasteles del desayuno.', 'up'),
    ] },
    { name: 'Casa del grabador', events: [
      npc(9, 6, 'npc-abuelo', 'Grabador', 'Grabo a mano los marcos de las cartas de edición limitada. Un marco me lleva una semana.\nLa Grading Company dice que una máquina lo hace en un segundo. Ya, pero sin alma.'),
    ] },
  ],
  'ciudad-voltio': [
    { name: 'Torre Voltio', sprite: 'bld-tower', events: [
      quest('quest.voltio.apagon', 'npc-chica', 'Ingeniera Amperia', 'Miedo al apagón',
        'Soy la ingeniera de la Torre Voltio. Esta ciudad nunca se desconecta... y los niños ya no saben lo que es la oscuridad.\nPara una charla en el colegio quiero enseñarles un Pokémon de tipo Siniestro. ¿Me traes uno en tu equipo?',
        'Necesito un Pokémon de tipo Siniestro en tu equipo para la charla del colegio.',
        '¡Perfecto! Míralo: es de lo más simpático. Los niños van a perder el miedo a la noche.\nToma, unas Gafas de Sol. A los Pokémon Siniestro les sientan de maravilla.',
        'La charla fue un éxito. Ahora los niños piden apagar la luz para ver las estrellas.',
        { type: 'Dark' }, { item: 'blackglasses', qty: 1, money: 3000 }, { x: 12, y: 9 }),
      { type: 'trainer', id: 'trainer.voltio.torre', x: 17, y: 5, dir: 'down', sight: 0, sprite: 'npc-chico', name: 'Técnico Ohm', doubles: true,
        intro: 'Esta torre reparte la luz a toda la ciudad. Si quieres subir a ver el panel, primero pasa una prueba de carga.',
        defeat: '¡Sobrecarga! Vale, vale, el panel es todo tuyo. No toques el botón rojo.',
        reward: 3600, team: [{ species: 'magneton', level: 45 }, { species: 'klinklang', level: 45 }, { species: 'ampharos', level: 46 }] },
      npc(6, 5, 'npc-ejecutivo', 'Operario', 'Desde aquí arriba se ven las luces de toda Naipa. Bueno, de Voltio. Las demás ciudades se van a dormir pronto.', 'right'),
    ] },
    { name: 'Hotel Dínamo', sprite: 'bld-hotel', events: [
      npc(12, 9, 'npc-dependiente', 'Recepcionista', 'Bienvenido al Hotel Dínamo. Todas las habitaciones tienen enchufe para el móvil... y para el Pikachu.'),
      npc(17, 5, 'npc-joven', 'Streamer', '¡Hola, chat! Estoy en directo desde Voltio. Saluda, que nos están viendo... tres personas. Y mi madre.'),
      npc(16, 10, 'npc-nino', 'Niño', 'Mi Rotom se ha metido en la tele de la habitación. Ahora solo pone dibujos animados. ¡Es el mejor hotel del mundo!', 'up'),
    ] },
    { name: 'Casa del electricista', events: [
      npc(9, 6, 'npc-montanero', 'Electricista', 'Arreglo enchufes por toda la ciudad. Cuando un Pikachu se come un cable, me llaman a mí.\nEl truco es darle una Baya antes. Con la boca llena no muerde.'),
    ] },
  ],
  'ciudad-torneo': [
    { name: 'Salón de la Fama', sprite: 'bld-museum', events: [
      quest('quest.torneo.fama', 'npc-abuelo', 'Archivero Lauro', 'La ficha del Salón',
        'Este es el Salón de la Fama de Ciudad Torneo. Guardamos la ficha de cada gran Entrenador... y de cada Pokémon que ha capturado.\n¿Me dejas ver tu Pokédex? Si has capturado 35 especies distintas, te abro una ficha con tu nombre.',
        'Cuando hayas capturado 35 especies distintas, vuelve y te abro la ficha.',
        '¡35 especies! Ya tienes ficha en el Salón de la Fama, justo al lado de la de una antigua campeona.\nToma, esto lo dejó aquí un campeón que ya no lo necesita.',
        'Tu ficha está en la estantería de la izquierda. La he puesto a la altura de los ojos.',
        { caught: 35 }, { item: 'lifeorb', qty: 1, money: 4000 }, { x: 17, y: 5 }),
      { type: 'trainer', id: 'trainer.torneo.fama', x: 12, y: 9, dir: 'down', sight: 0, sprite: 'npc-joven', name: 'Excampeona Brisa', doubles: true,
        intro: 'Hace veinte años gané el gran torneo de esta ciudad. Ahora vengo cada tarde a mirar mi foto.\n¿Un combate amistoso? Te advierto que todavía no he perdido las buenas costumbres.',
        defeat: '¡Qué combate! Me has recordado por qué me enamoré de esto. Vuelve a verme cuando seas campeón.',
        reward: 6000, prizes: [{ item: 'goldbottlecap', qty: 1 }],
        team: [{ species: 'togekiss', level: 58 }, { species: 'lucario', level: 58 }, { species: 'gyarados', level: 59 }, { species: 'garchomp', level: 60 }] },
      npc(6, 5, 'npc-nino', 'Niño', 'Cuando sea mayor, mi foto estará en esta pared. ¡Justo encima de la de mi padre, para que la vea siempre!', 'right'),
    ] },
    { name: 'Casa de la árbitra', events: [
      npc(9, 6, 'npc-senora', 'Árbitra', 'Soy árbitra del torneo. En los combates dobles hay que mirar a los cuatro Pokémon a la vez. ¡Acabo con tortícolis!'),
    ] },
    { name: 'Casa del aficionado', events: [
      npc(9, 6, 'npc-chico', 'Aficionado', 'Tengo entradas para todas las finales desde hace diez años. ¡Y la gorra firmada por Kira!'),
      npc(2, 5, 'npc-abuela', 'Abuela', 'Mi nieto no sale de casa sin la gorra. Ni para dormir.', 'right'),
    ] },
  ],
  'ciudad-calcomania': [
    { name: 'Museo de la Imprenta', sprite: 'bld-museum', events: [
      quest('quest.calco.imprenta', 'npc-abuelo', 'Conservador Tipo', 'La prensa oxidada',
        'Bienvenido al Museo de la Imprenta. Esta prensa imprimió las primeras pegatinas de Naipa... pero lleva cien años sin moverse.\nDicen que un Pokémon de tipo Acero sabe cómo tratar el hierro viejo. ¿Me traes uno en tu equipo?',
        'Hace falta un Pokémon de tipo Acero en el equipo para revisar la prensa.',
        '¡Se mueve! ¡La prensa se mueve! Cien años parada y tu Pokémon la ha arreglado en un momento.\nToma, este Revestimiento Metálico estaba en el cajón de las herramientas.',
        'Los sábados imprimimos pegatinas con la prensa antigua. Las primeras, para ti.',
        { type: 'Steel' }, { item: 'metalcoat', qty: 1, money: 2500 }, { x: 12, y: 9 }),
      npc(17, 5, 'npc-chica', 'Visitante', 'Esta máquina hacía las letras una a una, de plomo. ¡Imagínate escribir una carta entera así!'),
      npc(6, 5, 'npc-ejecutivo', 'Impresor jubilado', 'Trabajé cuarenta años en la imprenta grande. Las cartas buenas se huelen: tinta fresca y papel de Folio.', 'right'),
    ] },
    { name: 'Casa del rotulista', events: [
      npc(9, 6, 'npc-joven', 'Rotulista', 'Pinto los carteles de las tiendas de la ciudad. El de la Boutique me salió torcido, pero dicen que es «estilo».'),
    ] },
  ],
  'puerto-mazo': [
    { name: 'Lonja del Puerto', sprite: 'bld-dome', events: [
      quest('quest.mazo.lonja', 'npc-senora', 'Pescadera Marisa', 'Un Pokémon del mar',
        'Esto es la Lonja del Puerto: aquí se subasta todo lo que traen los barcos. Bueno, todo lo que se puede subastar.\nMi hija quiere ver un Pokémon de Agua que no sea de los que se escapan de las redes. ¿Le enseñas uno de los tuyos?',
        'Trae un Pokémon de tipo Agua en el equipo y se lo enseñamos a mi hija.',
        '¡Mira, cariño, qué bonito! Y no huele a pescado. Toma, esto lo dejó un pescador que ya no veía bien. Ayuda a acertar.',
        'Ahora mi hija dice que de mayor será Entrenadora de Agua. Y que nunca más comerá pescado.',
        { type: 'Water' }, { item: 'widelens', qty: 1, money: 1500 }, { x: 12, y: 9 }),
      npc(17, 5, 'npc-montanero', 'Subastador', '¡Lote de algas frescas! ¿Quién da más? ¿Nadie? ¡Vendido a la gaviota del fondo!'),
      npc(16, 10, 'npc-nino', 'Hija de Marisa', 'Mi madre se levanta a las cuatro de la mañana. Yo me levanto a las ocho y ya estoy cansada.', 'up'),
    ] },
    { name: 'Casa de la estibadora', events: [
      npc(9, 6, 'npc-chica', 'Estibadora', 'Cargo y descargo los contenedores del muelle. Mi Machoke hace el trabajo duro y yo apunto los números.'),
    ] },
    { name: 'Casa del farero', events: [
      npc(9, 6, 'npc-abuelo', 'Farero', 'Cuido del faro desde hace treinta años. Con niebla, un Chinchou en la ventana se ve desde alta mar.'),
    ] },
  ],
  'ciudad-ilustre': [
    { name: 'Museo de Arte de Ilustre', sprite: 'bld-museum', events: [
      quest('quest.ilustre.arte', 'npc-joven', 'Comisaria Lienzo', 'Retrato con mente',
        'Bienvenido al Museo de Arte. Preparo una exposición sobre los Pokémon que inspiraron a los grandes ilustradores de cartas.\nFalta el retrato de un Pokémon de tipo Psíquico, y el pintor dice que no sabe imaginarse lo que piensa. ¿Le enseñas uno?',
        'Trae un Pokémon de tipo Psíquico en el equipo para que el pintor pueda retratarlo.',
        '¡Qué mirada! El pintor dice que tu Pokémon le ha leído el pensamiento. Y que le ha gustado el cuadro.\nToma, una Cuchara Torcida. Era del modelo del último retrato, que se fue sin ella.',
        'El retrato ya está colgado en la sala grande. Hay cola para verlo.',
        { type: 'Psychic' }, { item: 'twistedspoon', qty: 1, money: 6000 }, { x: 12, y: 9 }),
      npc(17, 5, 'npc-chico', 'Pintor', 'Llevo tres días pintando un Smeargle. Él lleva tres días pintándome a mí. El suyo es mejor.'),
      npc(6, 5, 'npc-senora', 'Visitante', 'Las cartas firmadas por los ilustradores valen una fortuna. Pero la que me firmó mi nieto vale más.', 'right'),
    ] },
    { name: 'Taller de enmarcado', events: [
      npc(9, 6, 'npc-montanero', 'Enmarcador', 'Enmarco cartas, cuadros y diplomas. El otro día vino uno a enmarcar una medalla de gimnasio. ¡Qué orgullo!'),
    ] },
  ],
  'ciudad-sobre': [
    { name: 'Casa de la cartera', events: [
      npc(9, 6, 'npc-senora', 'Cartera', 'Reparto el correo por toda Ciudad Sobre. Desde que creció el barrio nuevo, ¡ando el doble cada mañana!'),
    ] },
  ],
  'ciudad-folio': [
    { name: 'Casa del encuadernador', events: [
      npc(9, 6, 'npc-abuelo', 'Encuadernador', 'Encuaderno los álbumes de cartas de media región. Con cola de Pokémon Planta: pega y huele a bosque.'),
    ] },
  ],
  'ciudad-escarcha': [
    { name: 'Casa del quitanieves', events: [
      npc(9, 6, 'npc-montanero', 'Quitanieves', 'Cada mañana limpio de nieve las calles del barrio del Abeto. Mi Mamoswine empuja y yo le doy ánimos.'),
    ] },
  ],
};
