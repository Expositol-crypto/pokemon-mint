# Cómo se hacen las rutas

Las rutas del juego (contando la Cueva Relieve y la Calle Victoria) no se dibujan a mano. Las genera
`scripts/world/build.ts` a partir de lo que dice cada ruta en `scripts/world/story.ts`. Aquí se explica cómo
están hechas, por qué y cómo cambiarlas sin romper nada.

La única excepción es la **Ruta 1**, que está hecha a mano en `content/maps/ruta-1.json` (el generador no la
toca). Cumple las mismas reglas: sus 4 entrenadores cierran el paso, uno detrás de otro (la entrada, el bordillo
del sur, el bordillo del centro y el pasillo norte), y a la vuelta los bordillos dejan bajar sin pelear. Si la
cambias, el test de rutas de `test/world.test.ts` también la comprueba.

## Lo que cumple toda ruta

- **No se cruza sin pelear.** De la entrada a la salida siempre hay combates que no se pueden esquivar, ni
  siquiera con todas las medallas (surf, arbustos, rocas...) y con los atajos de la historia ya abiertos.
- **Casi todos los combates son obligatorios.** Como mínimo 3 por ruta y el 75 % de los de cada ruta; en total,
  al menos el 85 %. Ahora mismo son 196 de 222 (88 %), contando la Ruta 1.
- **Hay pocos opcionales, y guardan algo:** un objeto en un rincón apartado o en un claro.
- **Cambian de largo y de dificultad:** de 30 a 225 pasos de punta a punta, y dificultad de ★ a ★★★ (sale en el
  cartel de la entrada).

`test/world.test.ts` lo comprueba todo con la misma regla de vista que usa el servidor (`spottedBy`): si una ruta
deja de cumplirlo, la CI falla.

> Para comparar: en los juegos oficiales de tercera generación solo una parte pequeña de los entrenadores de ruta
> es obligatoria (un 12 % en Rojo Fuego y un 13 % en Esmeralda, medido sobre sus mapas). En Pokémon Mint las rutas
> se plantean al revés, a propósito: se pelea para avanzar.

## Cómo es una ruta por dentro

Desde la versión 11 (diciembre de 2026) las rutas ya no son un camino con curvas entre árboles. Se rehicieron
mirando cómo están hechas las rutas de los juegos oficiales (sobre todo los de Teselia, Hoenn y Kanto) y de
fangames conocidos: **zonas anchas** por las que se anda libremente, separadas por **barreras** que solo dejan
pasar por un sitio, y cada zona con algo que la distingue (un río, un lago, un bosque cerrado, una terraza...).

Una ruta es una cadena: **entrada → zona → barrera → zona → barrera → … → salida**.

- Las **zonas** son campos de 20 a 30 casillas de ancho (la ruta mide 40), con bordes irregulares de árboles que
  entran y salen, como en un mapa dibujado a mano. Dentro hay caminos de tierra de 2 de ancho que giran en ángulo
  o en diagonal (no siguen una línea), manchas de hierba alta (algunas cortan el camino), flores, grupos de
  árboles, charcas y rocas.
- Las **barreras** cruzan la ruta de lado a lado y tienen un solo hueco de 2. Junto al hueco, o en la fila a la
  que se llega, espera un entrenador que lo vigila: quien pasa, pelea. Hay varias clases y se mezclan:

| Barrera | Cómo es | Por dónde se pasa |
| --- | --- | --- |
| Acantilado | Pared de roca de 2 filas (`Y`, casilla `cliff`), dibujada con las piezas de acantilado del kit. Solo en rutas de norte a sur y fuera de las cuevas. | Unas escaleras de 2 × 2 (`S`, casilla `stairs`). El entrenador espera arriba. |
| Bordillo | Fila de saltos (`_`). Solo en rutas que van hacia el norte, porque se bajan hacia la entrada. | Un hueco de camino. Al volver, se salta por cualquier sitio: es un atajo. |
| Seto o valla | Seto (`h`) en rutas tranquilas o valla de madera (`|`) en las de granja y pueblo. | Un hueco con el entrenador metido en la propia fila. |
| Rocas | Hilera de peñas (`H`) con alguna suelta delante o detrás, en rutas de montaña y cuevas. | Un hueco entre las rocas. |
| Árboles | Franja de 2 o 3 filas de árboles con bultos a los dos lados, para que no parezca una regla. | Un claro de 2 en la franja, con el entrenador entre los árboles. |

Cada ruta dice sus tramos en `plan`, en orden, y cada tramo es una o varias zonas:

| Tramo | Cómo es | Por qué no se esquiva |
| --- | --- | --- |
| `sendero` | Dos zonas separadas por un acantilado (norte-sur) o por otra barrera. En las rutas de este a oeste, a veces hay una **terraza**: un tramo alto a un lado, con su propio acantilado, escaleras y un bordillo para bajar. | El entrenador del paso de la barrera. |
| `claro` | Una zona con algo en el centro (un estanque, un bosquecillo, un círculo de rocas o un jardín con baya) y el camino que lo rodea por los dos lados. | Es el respiro de la ruta: su entrenador, si lo hay, se puede rodear. |
| `puente` | Una zona, una orilla de árboles, un río ondulado de 7 a 10 filas y un puente de 3 de ancho, y otra zona. | 2 o 3 entrenadores en el puente, en lados alternos, cubren su anchura. |
| `pradera` | Varias franjas de hierba alta y flores separadas por barreras de clases distintas, con los huecos en zigzag. | Al lado de cada hueco espera alguien que lo vigila. |
| `canal` | Una orilla, un lago de lado a lado partido por 1 o 2 hileras de arrecife con un hueco de agua, islotes con objetos y bayas, y otra orilla. Hace falta la Montura de surf. | En cada hilera de arrecife pesca alguien junto al hueco. |
| `lago` | Un lago a un lado de la zona, con playa de flores, un embarcadero donde alguien pesca y un islote de 2 × 2 con la MT de la ruta. Antes, una barrera de seto, valla o rocas. | El entrenador de esa barrera. |
| `bosque` | Bosque cerrado de verdad: los árboles lo llenan todo y los senderos se abren paso entre ellos, con un camino principal, 1 o 2 ramales y 2 o 3 claros. Una franja de árboles lo parte en dos. | El entrenador del claro de la franja. |
| `descanso` | Una casa de descanso con su parcela: la señora de la casa cura al equipo, y en el huerto vallado hay 3 árboles de bayas; al otro lado, una charca o árboles. | Es un respiro: no hay combate. En las rutas con casa de descanso no hay excursionista que cure. |
| `mar` | (Rutas del mar.) Mar abierto con islotes (objetos, perlas enterradas, bayas) y rocas sueltas, partido por un arrecife de lado a lado con un hueco de 2, en zigzag. | Al lado del hueco nada alguien que lo vigila; a veces son dos nadadoras (combate doble). |
| `isla` | (Rutas del mar.) Isla que se cruza a pie, de lado a lado: playa, bosque a los lados, casa de descanso y huerto arriba, flores y árboles abajo. | Una hilera de árboles la parte en dos y su hueco lo vigila un pescador o una campista. |

Entre un tramo y el siguiente hay otra barrera (a menudo una franja de árboles) con su entrenador. Las rutas del
mar siguen como antes: cuellos de 2 entre arrecifes, vigilados por un nadador.

Algunos pasos tienen un papel especial:

- **Jefe** (`boss: true`): el último paso sin obstáculo lo guarda un Entrenador o Entrenadora Guay, con 3 a 6
  Pokémon al nivel de la ruta y mejor recompensa.
- **Gemelas**: en las rutas de dificultad ★★ o ★★★, a veces un paso lo guardan dos gemelas (combate doble).
- **Obstáculos** (`gates`): `bush` (arbusto, Tijeras, medalla 3), `rock` (roca, Mazo, medalla 8) y `climb` (pared,
  Montura de escalada, medalla 10; solo en rutas de norte a sur) van en las barreras entre tramos. El arbusto o la
  roca tapan el hueco de la franja de árboles, justo antes de quien lo vigila; la pared de escalada es un
  acantilado (en las cuevas, roca de cueva) que solo se sube por su pared. `water` (Montura de surf, medalla 4) necesita un tramo `canal`.
- **Historia** (`story`, `storyEnd`): los combates de la historia (Dani, el Sindicato...) esperan al lado del camino
  de entrada, mirándolo, así que tampoco se esquivan. Los bloqueos con condición (`blockers`, `shortcut`) cortan
  el paso de entrada o de salida hasta el momento de la historia que toque.

## Rutas del mar

Desde la versión 9 hay dos rutas que se recorren nadando, así que solo se abren con la medalla de Bruno (Montura de
surf, medalla 4): se sale de Puerto Mazo por el agua del puerto, hacia el sur.

- **Ruta 24** (Puerto Mazo → Isla Comodín): `mar > mar > isla > mar`.
- **Ruta 25** (Isla Comodín → Remolino del Comodín): `mar > isla > mar > mar > isla`. Es una ruta **sin salida**
  (`deadEnd`): el último tramo es una isla con lo que diga `end`. Ahí espera **Lugia** (nivel 60), que solo
  aparece con 8 medallas, y un cartel que lo cuenta.

En el mar, los arrecifes son rocas (`K`, casilla `reef`: agua que no se cruza), dibujadas con las rocas del kit
(grandes de 2 × 2 y pequeñas). Nadando salen Pokémon de tipo Agua (la lista al azar, solo los de agua). Los
nadadores se ven nadando, de cintura para arriba y con una onda. En el mapa de la región, las rutas del mar van por
un golfo al sur de Puerto Mazo, con una línea de puntos blancos.

## Dificultad y equipos

`tier` vale 1, 2 o 3 y cambia:

- **El tamaño de los equipos.** Se parte de lo avanzado que va el juego (1 Pokémon antes del nivel 25, 2 hasta el
  75 y 3 después), se suma `tier − 2`, uno más en la segunda mitad de la ruta, a veces (40 %) otro más, y dos más
  el jefe. Siempre entre 1 y 6 (el jefe, al menos 3). Así se pasa de equipos de 1 o 2 al principio a equipos
  de 6 al final.
- **El largo.** Las rutas de 3 tramos o menos son algo más cortas y las de 5 o más, más largas; además, en ★ las
  zonas son un 10 % más cortas y en ★★★ un 8 % más largas.
- **Las gemelas**, que solo salen en ★★ y ★★★.

Niveles: los entrenadores van 2 niveles por debajo del de la ruta (1 por debajo en la segunda mitad) y el jefe,
al nivel de la ruta.

## Objetos y rincones

- Las zonas anchas tienen **rincones** apartados del camino (1, o 2 en las rutas de 4 tramos o más) con un objeto
  (a veces un tesoro) y a menudo un árbol de bayas, a veces con un entrenador opcional delante.
- `pockets` esconde objetos raros (`item.<ruta>.escondidoN`) detrás de un obstáculo: dentro de un **círculo de
  seto o de rocas** de 5 × 5 cuya única entrada tapa un arbusto (Tijeras) o una roca (Mazo), o en una islita del
  río o de una charca (agua, Montura de surf).
- Además: objetos sueltos en claros y praderas, 1 o 2 objetos ocultos (se delatan con un destello), un cartel con
  un consejo en el primer claro de las rutas de 3 tramos o más, y una excursionista que cura al equipo en las de
  4 tramos o más (fuera de las cuevas y de las rutas con casa de descanso).
- **Poké Balls del suelo**: cada objeto se ve en el suelo con la Ball de su clase, como en los juegos: Poké Ball
  para lo normal, Super Ball, Ultra Ball, Malla, Nido, Ocaso... (las Balls que se cogen salen de 2 en 2 o de 3 en 3).
  Las **MT** van en una Ball dorada: hay una por ruta, en el islote del lago o del mar (o escondida), y van de menos a
  más potentes según el nivel de la ruta (`ROUTE_TMS`). Son MT que no se venden en ninguna tienda.
- **Cada partida, otras cosas en el suelo** (`src/shared/loot.ts`): cada partida nueva tiene su semilla y con ella
  cada Poké Ball del suelo (también las escondidas) lleva algo distinto del mismo nivel que lo que pone el mapa (a
  veces, del nivel siguiente), de `LOOT_TIERS`. Las MT doradas se barajan en grupos de 5 rutas de nivel parecido:
  siguen estando todas, una vez cada una, pero en otros sitios. Los objetos de misión no cambian. El cliente y el
  servidor usan la misma función, así que la Ball que se ve es la que se coge. Las partidas de antes no tienen
  semilla y conservan lo de siempre.
- **Árboles de bayas** en claros, praderas, huertos de las casas de descanso, islotes y al fondo de algunos
  desvíos. Dan fruto una vez al día (en cooperativo, para los dos). Las bayas mejoran con el nivel de la ruta.
- **Rocas** sueltas por las zonas, como adorno (no se rompen: solo estorban); más en las rutas de montaña y en las
  cuevas.
- **Objetos de misión** (gafas, cartas, pilas, fragmentos de vasija...): solo se ven con su misión empezada. Ver
  `docs/misiones.md`.

## Reglas de movimiento que usan las rutas

Están en `canEnter` (`src/shared/content.ts`), que comparten el cliente y el servidor:

- **Bordillos:** solo se bajan (hacia abajo en pantalla). Se dibujan como un escalón de roca pequeño. Solo los hay
  donde bajar lleva hacia la entrada (rutas que van hacia el norte, y la bajada de las terrazas), así que son
  atajos para la vuelta y nunca sirven para esquivar a nadie a la ida. Si un salto fuera a caer sobre algo sólido
  o sobre otro bordillo, el generador pone un árbol en su lugar.
- **Acantilados y escaleras:** el acantilado no se cruza; las escaleras se andan como el suelo, en cualquier
  dirección.
- **Paredes de escalada:** solo se suben y bajan en vertical.
- **Puentes:** tienen barandillas. No se puede saltar del puente al agua ni subir al puente desde el agua; sin esta
  regla, con la Montura de surf se podría rodear a los entrenadores del puente nadando.
- **Nadie se queda atrapado:** si al cargar una partida el jugador está en una casilla desde la que ya no se llega
  a ninguna salida del mapa (por ejemplo, en una isla sin surf después de que una ruta cambie), vuelve a la entrada
  (`stranded`, en `src/shared/content.ts`, que usa el servidor al entrar).

## Estaciones

Las rutas que llevan a una ciudad con estación la comparten: primavera junto a Pueblo Brillo y Ciudad Ilustre
(rutas 2, 3 y 20), otoño en los altos de Sello y alrededor de Villa Arcilla (rutas 6, 7, 11, 17 y 22) y nieve
cerca de Ciudad Escarcha (rutas 13, 18 y 19). Está en `ROUTE_SEASON` (`scripts/world/build.ts`) y solo cambia el
dibujo del suelo, los árboles y la hierba alta: el plano y los entrenadores son los mismos.

## Comprobación automática

Al acabar cada ruta, el generador la recorre con una búsqueda por todo el mapa, con todas las medallas y sin los
bloqueos de la historia (lo más fácil para esquivar), y comprueba que:

1. se llega a la salida;
2. ningún bordillo deja al jugador sin vuelta atrás;
3. cada combate obligatorio tiene la vista despejada y **todos** los caminos a la salida pasan por ella;
4. se llega a todos los objetos, carteles y personas.

Si algo falla, prueba con otra semilla (hasta 80 veces). Cada ruta tiene su propia semilla, que sale de su nombre:
cambiar una ruta no cambia las demás. El generador es determinista: ejecutarlo dos veces da los mismos mapas.

## Cómo cambiar una ruta

1. Edita la ruta en `scripts/world/story.ts`: `plan` (los tramos, en orden), `tier`, `boss`, `gates`, `pockets`,
   `trainerTypes`, `level`, `flavor`...
2. Regenera el mundo y mira el resumen de cada ruta (pasos, combates obligatorios y opcionales, tamaño y tramos):

   ```bash
   npx tsx scripts/world/build.ts --rutas
   ```

3. Comprueba que todo sigue bien con `npm run check`.

Cuidado con los ids: los de los entrenadores (`trainer.<ruta>.paso1`, `trainer.<ruta>.puente2`,
`trainer.<ruta>.seto1`, `trainer.<ruta>.jefe`...) y los de los objetos (`item.<ruta>.3`,
`item.<ruta>.escondido1`...) salen del orden de los tramos. Las partidas guardan qué entrenadores se han vencido y
qué objetos se han cogido por su id, así que cambiar el `plan` de una ruta puede hacer que un combate ya ganado
vuelva a aparecer, o que un objeto ya cogido vuelva a estar. No rompe ninguna partida, pero conviene saberlo.

## Partidas de antes de la versión 11

Al rehacer las rutas cambiaron sus casillas y sus entrenadores. Para que ninguna partida se rompa, al cargar una
partida guardada antes de la versión 11 (`saveVersion` 8, `src/server/save.ts`, lista `REDONE_V11`):

- quien estaba dentro de una ruta rehecha (o se curó por última vez allí) vuelve a la entrada de esa ruta;
- si ya había vencido a algún entrenador de una ruta rehecha, cuentan como vencidos todos los de la ruta nueva,
  para que no tenga que repetir combates por un camino que ya hizo.
