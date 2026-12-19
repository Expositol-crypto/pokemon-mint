# Misiones secundarias

Desde la versión 9, Naipa tiene misiones secundarias repartidas por el mapa (**39** desde la versión 10), de Ciudad Sobre a Ciudad Ilustre:
en las casas del barrio nuevo de cada ciudad, en los museos y torres de los distritos nuevos, en Isla Comodín, en el muelle
de un lago y en dos casas de descanso.
Las hay de traer algo que se perdió en una ruta, de llevar un paquete o una carta a otra ciudad (y volver a
cobrar), de buscar a alguien, de enseñar un Pokémon de un tipo, de capturar muchas especies o de ganar a los
Entrenadores Guay de varias rutas. Varias cruzan medio mapa: la bombilla del faro de Isla Comodín se fabrica en
Ciudad Voltio, y la carta de Pueblo Brillo es para alguien de Ciudad Folio.

## Cómo se juegan

- Quien encarga una misión lleva un bocadillo encima: **«!»** si aún no te la ha encargado y **«…»** mientras
  está en curso. Al cumplirla, el bocadillo desaparece.
- En **Menú > Misiones** está el diario: las misiones empezadas, quién las encargó y dónde, qué hay que hacer
  (`hint`), la recompensa y cuántas llevas cumplidas.
- Hablar con quien la encarga: la primera vez te la cuenta (y, si toca, te da el paquete o la carta); después te
  recuerda qué falta (por ejemplo, «Tienes 1 de 3 × Pila gastada»); cuando lo tienes, se entrega y se cobra.
- **Los objetos de misión** (gafas, cartas, paquetes, pilas, fragmentos de vasija...) van al bolsillo de Objetos
  clave, no se venden y **solo aparecen en el suelo con la misión empezada**. Se ven con la Ball de misión.
- **En cooperativo**, las misiones son de la partida (las marcas son de los dos) y **la recompensa es para cada
  jugador**: si la cumple uno, los dos reciben el objeto, el dinero o el Pokémon. Lo que se entrega sale de la
  Mochila de quien habla.

## Las 39 misiones

| Misión | Quién (dónde) | Qué pide | Recompensa | id |
| --- | --- | --- | --- | --- |
| Las gafas del abuelo | Abuelo Lupas (Ciudad Sobre) | Mis gafas tienen que estar en la Ruta 2, en algún sitio abierto donde me senté a mirar pájaros. | 5 × Super Ball + 800 ₽ | `quest.sobre.gafas` |
| Bayas para la merienda | Cata (Ciudad Sobre) | Necesito 3 Bayas Aranja para la tarta. Los árboles de bayas dan fruto todos los días. | 1 × Restos | `quest.sobre.oran` |
| El álbum de bichos | Coleccionista Grillo (Pueblo Brillo) | Tráeme un Pokémon de tipo Bicho en el equipo y le hago la foto. | 1 × Polvo Plata + 600 ₽ | `quest.brillo.bicho` |
| Carta para Folio | Violeta (Pueblo Brillo) | Lleva la carta a Bruno, en el barrio nuevo de Ciudad Folio. Cuando se la des, vuelve a contarme qué ha dicho. | 3 × Veloz Ball + 1500 ₽ | `quest.brillo.carta` |
| El cebo del pescador | Pescador del lago (Ruta 3) | Trae 2 Bayas Aranja al pescador del muelle del lago de la Ruta 3. | 5 × Malla Ball | `quest.ruta3.cebo` |
| Papel de lino | Maestra Papelera (Ciudad Folio) | Busca el pliego de papel de lino en la Ruta 4, al este de Ciudad Folio. | 1 × Semilla Milagro + 2500 ₽ | `quest.folio.papel` |
| El ayudante de la Profesora | Ayudante de la Profesora (Ciudad Folio) | Captura 15 especies distintas de Pokémon y vuelve a verme. | 1 × Huevo Suerte | `quest.folio.pokedex` |
| Un paquete para el faro | Aduanero (Puerto Mazo) | Lleva el paquete a la casa del farero, en Isla Comodín (al sur de Puerto Mazo, nadando). Luego vuelve. | 1 × Agua Mística + 3000 ₽ | `quest.mazo.paquete` |
| El pez más feo del mar | Pescador Ramón (Puerto Mazo) | Enséñame un Magikarp, un Feebas o un Wailmer de tu equipo. Salen nadando por el mar. | 1 × Escama Bella + 1000 ₽ | `quest.mazo.pesca` |
| La luz del faro | Farero Lucio (Isla Comodín) | Consigue una bombilla del electricista del barrio nuevo de Ciudad Voltio y tráela al faro. | Chinchou (nivel 35) | `quest.isla.faro` |
| Perlas para el collar | Buscadora de perlas (Isla Comodín) | Trae 3 Perlas. Están escondidas en la arena de los islotes de las rutas del mar. | 1 × Cascabel Concha + 5000 ₽ | `quest.isla.perlas` |
| Mensaje en una botella | Náufrago Simón (Isla Comodín) | Busca la botella con mensaje en la Ruta 25, en algún islote del mar, al oeste de la isla. | Lapras (nivel 45) | `quest.isla.botella` |
| Tinta para la imprenta | Impresor Tipo (Ciudad Calcomanía) | Busca el bote de tinta en la Ruta 6, al norte de la ciudad. | 1 × Carbón + 3000 ₽ | `quest.calco.tinta` |
| Calor de hogar | Abuela Brasa (Ciudad Calcomanía) | Trae un Pokémon de tipo Fuego en el equipo para calentar la casa. | 1 × Roca Calor + 2000 ₽ | `quest.calco.fuego` |
| Correo urgente | Cartera Pía (Altos de Sello) | Lleva la carta urgente a la ingeniera del barrio nuevo de Ciudad Voltio. Luego vuelve. | 1 × Pico Afilado + 4000 ₽ | `quest.sello.carta` |
| Alas para el correo | Palomero (Altos de Sello) | Trae un Pokémon de tipo Volador en el equipo. | 1 × Globo Helio + 2000 ₽ | `quest.sello.volador` |
| Pilas para reciclar | Inventor Watt (Ciudad Voltio) | Busca 3 pilas gastadas en las rutas 7, 16 y 8. | 1 × Imán + 5000 ₽ | `quest.voltio.pila` |
| El reto del streamer | Streamer Chispa (Ciudad Voltio) | Gana al Entrenador Guay del final de la Ruta 7 y vuelve. | 1 × Pañuelo Elección | `quest.voltio.streamer` |
| El martillo perdido | Minero Paco (Cantera Relieve) | Busca el martillo de Paco en la Cueva Relieve. | 1 × Piedra Dura + 5000 ₽ | `quest.relieve.martillo` |
| Racha de victorias | Campeón retirado (Ciudad Torneo) | Gana a los Entrenadores Guay de las rutas 7 y 17 (al final de cada ruta). | 1 × Cinta Experto + 5000 ₽ | `quest.torneo.racha` |
| Compañero de entreno | Karateka (Ciudad Torneo) | Trae un Pokémon de tipo Lucha en el equipo. | 1 × Cinturón Negro + 3000 ₽ | `quest.torneo.lucha` |
| La vasija rota | Arqueóloga Ánfora (Villa Arcilla) | Busca 3 fragmentos de vasija en las rutas 11, 17 y 22. | Aerodactyl (nivel 50) | `quest.arcilla.vasija` |
| Tierra fértil | Agricultor (Villa Arcilla) | Trae un Pokémon de tipo Tierra en el equipo. | 1 × Arena Fina + 4000 ₽ | `quest.arcilla.tierra` |
| El niño perdido | Madre de Tito (Ciénaga Tóner) | Busca a Tito en la Ruta 21, al sur de la ciénaga, y dile que vuelva. | 1 × Cáps. Habilidad + 3000 ₽ | `quest.toner.nino` |
| Muestras de veneno | Alquimista (Ciénaga Tóner) | Trae un Pokémon de tipo Veneno en el equipo. | 1 × Lodo Negro + 4000 ₽ | `quest.toner.veneno` |
| Leche para el camino | Excursionista cansado (Ruta 12) | Trae una Leche Mu-mu al excursionista de la casa de descanso de la Ruta 12. | 3 × Baya Ziuela + 2000 ₽ | `quest.ruta12.leche` |
| La bufanda de la abuela | Abuela Copo (Ciudad Escarcha) | Busca la bufanda de lana en la Ruta 18. | 1 × Hielo Perpetuo + 5000 ₽ | `quest.escarcha.bufanda` |
| Escultura helada | Escultor de hielo (Ciudad Escarcha) | Trae un Pokémon de tipo Hielo en el equipo. | 1 × Piedra Hielo + 5000 ₽ | `quest.escarcha.hielo` |
| El fantasma de la casa | Señora de la casa (Ruta 19) | Trae un Pokémon de tipo Fantasma en el equipo a la casa de descanso de la Ruta 19. | 1 × Hechizo + 5000 ₽ | `quest.ruta19.fantasma` |
| La carta falsificada | Tasador honrado (Ciudad Gradua) | Busca una carta sospechosa en la Ruta 23 (la Senda de la Tinta). | 1 × Parche Habilidad + 6000 ₽ | `quest.gradua.falsa` |
| La gran colección | Coleccionista Mira (Ciudad Gradua) | Captura 60 especies distintas de Pokémon y vuelve. | 1 × Master Ball | `quest.gradua.coleccion` |
| El retrato | Pintora Acuarela (Ciudad Ilustre) | Trae un Pokémon de tipo Hada en el equipo. | 1 × Pluma Feérica + 6000 ₽ | `quest.ilustre.retrato` |
| Una pieza para el museo | Conservador del museo (Ciudad Ilustre) | Trae un Trozo Estrella. Algunos están escondidos por las rutas (mira donde brille algo). | 1 × Chapa Dorada | `quest.ilustre.museo` |
| Un Pokémon del mar | Pescadera Marisa (Lonja del Puerto, Puerto Mazo) | Trae un Pokémon de tipo Agua en el equipo. | 1 × Lupa + 1500 ₽ | `quest.mazo.lonja` |
| La prensa oxidada | Conservador Tipo (Museo de la Imprenta, Ciudad Calcomanía) | Trae un Pokémon de tipo Acero en el equipo. | 1 × Revest. Metálico + 2500 ₽ | `quest.calco.imprenta` |
| Miedo al apagón | Ingeniera Amperia (Torre Voltio, Ciudad Voltio) | Trae un Pokémon de tipo Siniestro en el equipo. | 1 × Gafas de Sol + 3000 ₽ | `quest.voltio.apagon` |
| La ficha del Salón | Archivero Lauro (Salón de la Fama, Ciudad Torneo) | Captura 35 especies distintas de Pokémon y vuelve. | 1 × Vidasfera + 4000 ₽ | `quest.torneo.fama` |
| La sala del dragón | Conservadora Albina (Museo de la Carta, Ciudad Gradua) | Trae un Pokémon de tipo Dragón en el equipo. | 1 × Colmillo de Dragón + 6000 ₽ | `quest.gradua.museo` |
| Retrato con mente | Comisaria Lienzo (Museo de Arte, Ciudad Ilustre) | Trae un Pokémon de tipo Psíquico en el equipo. | 1 × Cuchara Torcida + 6000 ₽ | `quest.ilustre.arte` |

## Cómo se hacen

Todo está en `scripts/world/quests.ts` y lo reparte `scripts/world/story.ts`:

- `BARRIO`: quién vive en cada casa del barrio nuevo de cada ciudad (por orden de casa). Una casa puede tener a
  quien encarga la misión en (9, 6) y a otra persona en (3, 5).
- `HOUSE_QUESTS`: misiones en casas de siempre (Cantera Relieve, que no tiene barrio).
- `ISLA_HOUSES`: las casas de Isla Comodín.
- `ROUTE_FOLK`: lo que se pone en las rutas, en sus zonas amplias: los objetos de misión del suelo (`found`, que
  solo se ven con la misión empezada) y quien hay que encontrar (Tito, en la Ruta 21).
- `ROUTE_PIER` y `ROUTE_REST`: quien pesca en el muelle del lago y la gente de las casas de descanso.

Hay dos clases de evento (`src/shared/content.ts`, `src/server/game.ts`):

- `quest`: quien la encarga. Marcas: `<id>.start` al encargarla y `<id>` al cumplirla. `want` dice lo que pide
  (`item` y `qty`, `type`, `species`, `caught`, `flag`), `give` lo que da al empezar y `reward` la recompensa
  (`item` y `qty`, `money`, `species` y `level`; el Pokémon respeta el tope de nivel).
- `questStep`: un paso en otro sitio (a quien entregar el paquete, el niño perdido...). Solo hace algo con la
  misión empezada y sin cumplir: se lleva `take`, da `give` y pone la marca `<misión>.<paso>`.

`npm run validate` comprueba que cada misión tiene sus textos, que lo que pide y da existe, que cada paso es de una
misión que existe, que cada objeto de misión sale en alguna y que los objetos del suelo dependen de una misión que
existe. `test/quests.test.ts` juega varias de principio a fin (también en cooperativo).

Los ids (`quest.*`, `item.mision.*`) no deben cambiar nunca: las partidas guardan qué misiones están empezadas o
cumplidas y qué objetos se han cogido.
