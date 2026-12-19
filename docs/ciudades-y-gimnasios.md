# Cómo se hacen las ciudades y los gimnasios

Las 16 ciudades y los 14 gimnasios de Naipa salen de `scripts/world/build.ts`, como las rutas
([`docs/rutas.md`](rutas.md)). Cada ciudad tiene su plano en `scripts/world/towns.ts` y cada gimnasio el suyo en
`scripts/world/gyms.ts`. Después de cambiar algo:

```
npx tsx scripts/world/build.ts   # vuelve a generar content/maps/
npm run check                    # valida el contenido, tipos, pruebas y build
```

Pueblo Barajas, la Ruta 1 y sus casas siguen hechos a mano (el generador no los toca).

## Lo que se ha tomado de los juegos y de los fangames

No se copia ningún mapa: solo las ideas que hacen que una ciudad o un gimnasio se sientan "de verdad".

- **Cada ciudad tiene su forma y su tema.** Nada de cuadrados iguales con las casas en fila: un puerto con
  muelle y faro, un pueblo de montaña en terrazas, una ciénaga con pasarelas, una ciudad nevada...
- **El Centro Pokémon se ve nada más llegar** y el gimnasio destaca (con valla, jardín o plaza delante).
- **Calles y plazas con suelos distintos** (adoquín, baldosa, losa, tierra) y **adornos** para que no estén
  vacías: farolas, bancos, fuentes, puestos, cajas, contenedores, carteles, estatuas.
- **Edificios sin puerta** de relleno, además de las casas en las que se puede entrar.
- **Gente con vida:** unos pasean por la calle, otros miran alrededor; nadie se queda encima de una casa.
- **Bordes de árboles irregulares** y salidas claras en el borde del mapa.
- **Estaciones por zona:** primavera en Pueblo Brillo y Ciudad Ilustre, otoño en Altos de Sello y Villa Arcilla,
  invierno en Ciudad Escarcha. Las rutas de alrededor comparten la estación (ver más abajo).
- **Los gimnasios son un puzle con su tema**, con el líder al fondo sobre un escenario, su ayudante al lado, el
  guía junto a la puerta y dos estatuas a la entrada (cambian de texto al ganar).

## Las 16 ciudades

| Ciudad | Tamaño | Casas | Cómo es |
| --- | --- | --- | --- |
| Ciudad Sobre | 60×42 | 13 | Avenida de adoquín desde la Ruta 1 hasta una plaza con fuente; gimnasio con jardín vallado. **Ensanche de Sobre** (versión 10). |
| Pueblo Brillo | 30×39 | 6 | Primavera. Flores, caminos de tierra y el gimnasio-invernadero entre setos. |
| Ciudad Folio | 58×42 | 13 | Plaza de losas, almacén de papel con cajas e hileras de árboles. **Barrio del Papel** (versión 10). |
| Puerto Mazo | 72×42 | 14 | Calle mayor, muelle empedrado con contenedores, embarcaderos y un faro. Al sur, el mar (Ruta 24). **Barrio del Muelle** (versión 10): Lonja del Puerto, almacenes y la calle del muelle. |
| Ciudad Calcomanía | 68×43 | 11 | La gran imprenta: plaza de baldosas, quiosco de prensa, carteles. **Barrio de las Imprentas** (versión 10): Museo de la Imprenta, bloques y talleres. |
| Altos de Sello | 30×40 | 6 | Otoño. Pueblo de montaña en dos terrazas (se baja saltando y se sube por la escalera). |
| Ciudad Voltio | 74×42 | 15 | Cuadrícula de calles con farolas, bocas de riego y quiosco. **Distrito Voltio** (versión 10): Torre Voltio, Hotel Dínamo, bloques de pisos y avenidas. |
| Cantera Relieve | 34×30 | 4 | Patio de losa con la estatua que tallan y bordillos de roca. |
| Ciudad Torneo | 72×43 | 15 | Gran plaza con el trofeo, gradas de bancos y la taquilla. **Barrio del Estadio** (versión 10): Salón de la Fama, plazas y casas de aficionados. |
| Villa Arcilla | 32×41 | 6 | Otoño. Las ruinas valladas con bustos y estatuas antiguas. |
| Ciénaga Tóner | 34×42 | 7 | Charcas, pasarelas de madera y hierba alta por todas partes. |
| Ciudad Escarcha | 58×41 | 12 | Invierno. Plaza de losas con el gran abeto, bancos y farolas. **Barrio del Abeto** (versión 10). |
| Ciudad Gradua | 74×42 | 15 | Avenidas de baldosa, jardines de setos, bustos y la casa de subastas. **Distrito de la Tasación** (versión 10): torres, Museo de la Carta, Banco de Naipa, Hotel Gran Gradua, plaza y mercado. |
| Ciudad Ilustre | 60×43 | 12 | Primavera. Galería al aire libre, esculturas y terrazas de café. **Barrio de las Artes** (versión 10): Museo de Arte. |
| Meseta Baraja | 32×30 | 4 | La explanada de la Liga con estatuas y el monumento. |
| Isla Comodín | 38×32 | 4 | Isla en medio del mar (solo se llega nadando): playa, faro en las rocas, plaza con la estatua del Comodín y muelle. |

(Casas: en las que se puede entrar, sin contar el Centro ni el gimnasio.)

### El barrio nuevo

Desde la versión 9, 13 ciudades tienen un **barrio nuevo** en el lado sin salida (norte o sur): una calle de tierra
con 3 o 4 casas más, flores entre casa y casa, un árbol de bayas y alguien paseando. Lo hace `barrio()` en
`scripts/world/towns.ts`, que agranda el plano (`TB.grow`: mueve todo lo que ya había) y une la calle con el
pueblo por un camino de 2 hasta una casilla a la que se llega desde el Centro. En sus casas vive la gente de las
misiones secundarias (`BARRIO` en `scripts/world/quests.ts`; ver [`docs/misiones.md`](misiones.md)); si faltan,
vecinos con algo que contar. Las casas del barrio van después de las de siempre, así que sus interiores tienen
números nuevos (`map.casa-<ciudad>-5`...) y los de antes no cambian.

### Los distritos nuevos (versión 10)

Desde la versión 10, las 9 ciudades que más pesan en la historia crecen con un **distrito** entero a un lado
(`district()` en `scripts/world/districts.ts`, configurado en `scripts/world/ensanches.ts`). Las que más:
Gradua (sede de la tasación, +36 columnas), Voltio (+36), Torneo (+34), Calcomanía y Puerto Mazo (+32). Sobre,
Folio, Escarcha e Ilustre crecen algo menos (+24 a +26) y los pueblos pequeños se quedan como estaban.

- El distrito sigue la calle principal de la ciudad (o su salida por ese lado) y la cruza con calles cada 11 a 13
  casillas y una o dos avenidas; entre calles quedan manzanas.
- Cada manzana es de un tipo, según el orden de `blocks` y lo que cabe: **torres** (oficinas, hotel, bloques de
  pisos), un **hito** (museo, banco), **plaza** (fuente o monumento, bancos y farolas), **mercado** (puestos, cajas y
  quiosco), **muelle** (contenedores), **casas** con jardín o **parque** (estanque, árboles, un árbol de bayas y un
  rincón con un objeto escondido).
- Edificios nuevos del kit: `bld-tower`, `bld-office`, `bld-museum`, `bld-hotel`, `bld-flat`, `bld-house-terra`,
  `bld-house-terra2`, `bld-dome`, `bld-tower-round` y `bld-block` (los que no tienen puerta son solo fachada).
- Quién vive en cada edificio: `DISTRICT_HOUSES` en `scripts/world/quests.ts` (por el sprite del edificio). Hay 6
  misiones nuevas (museos, Torre Voltio, Salón de la Fama y Lonja), 3 combates opcionales (Tasadora Escala, Técnico
  Ohm y Excampeona Brisa) y el Director del Banco de Naipa regala una Moneda Amuleto. Los edificios sin nadie de la
  historia tienen oficinistas, porteras o recepcionistas de ambiente.
- Nadie se planta ni pasea delante de una puerta, y las ciudades que crecen por el oeste (Folio, Escarcha e
  Ilustre) mueven todo su plano: las partidas guardadas allí se corren lo mismo al cargar (migración v6 a v7 en
  `src/server/save.ts`).

### Cómo se dibuja una ciudad

Cada entrada de `TOWNS` tiene `w`, `h` y una función `draw(b, c)` que pinta sobre un constructor `TB`:

- `b.rect(...)` pinta un rectángulo de suelo; `b.paint(...)` igual pero **sin pisar casas ni puertas** (úsalo
  para la hierba alta o las flores que lleguen a una casa).
- `b.building(sprite, x, y)` pone el Centro o el gimnasio; `b.lot(sprite, x, y)` pone una casa con interior (el
  número de `lot` tiene que ser el de casas que pide la historia).
- `b.deco(sprite, x, y)` pone un adorno. Cuántas filas de abajo no se pueden pisar lo dice `base` en
  `OBJECT_SPRITES` (`src/shared/content.ts`): por la parte de arriba de una farola o un faro se pasa por detrás.
- `b.exit(lado, pos, suelo, ancho)` abre una salida; `b.fence(...)` pone una valla con huecos.
- `b.spot(...)`, `b.walker(...)` y `b.storySpot(...)`: dónde va la gente (quieta, paseando o de la historia).

## Los 14 gimnasios

| N.º | Ciudad | Tipo | Puzle |
| --- | --- | --- | --- |
| 1 | Sobre | Normal | Almacén: pasillos de estanterías en zigzag; en cada hueco, un reponedor. |
| 2 | Brillo | Bicho | Invernadero: interruptores con forma de flor que abren los setos. |
| 3 | Folio | Planta | Laberinto de setos; los jardineros esperan en los recodos. |
| 4 | Mazo | Agua | Piscina con pasarelas, compuertas e interruptores. |
| 5 | Calcomanía | Fuego | Cintas transportadoras sobre tinta hirviendo. |
| 6 | Sello | Volador | Plataformas en el cielo unidas por corrientes de aire. |
| 7 | Voltio | Eléctrico | Un interruptor alterna qué barreras tienen corriente (azules o rojas). |
| 8 | Relieve | Roca | El líder espera en el foso; se baja saltando bordillos. |
| 9 | Torneo | Lucha | Dojo de tres rondas: cada karateka abre la puerta siguiente al perder. |
| 10 | Arcilla | Tierra | El suelo agrietado cede y devuelve a la entrada. |
| 11 | Tóner | Veneno | Laberinto de paredes de cristal. |
| 12 | Escarcha | Hielo | Pista de hielo: se resbala hasta chocar. |
| 13 | Gradua | Psíquico | Salas cerradas unidas por baldosas que teletransportan. |
| 14 | Ilustre | Hada | Teatro a oscuras: solo se ve alrededor del jugador. |

En todos, **los entrenadores cierran el paso**: no se llega al líder sin pelear con ellos (en Gradua hay un
cuarto entrenador opcional en una sala aparte). `test/gyms.test.ts` lo comprueba para cada gimnasio.

### Las casillas de los gimnasios

Se escriben en el plano (`rows`) con un carácter y se definen en `GYM_TILES` (`scripts/world/gyms.ts`). El
servidor y el cliente las entienden igual (`src/shared/content.ts`):

| Casilla | Qué hace |
| --- | --- |
| `ice` | Se sigue resbalando en la misma dirección hasta chocar. |
| `arrow-up/down/left/right` | Te lleva en esa dirección (cintas, corrientes de aire). |
| `switch:F` | Al pisarlo pone la marca `F` (una vez) y suena un clic. |
| `toggle:F` | Al pisarlo cambia la marca `F` (sí/no) cada vez. |
| `gate:F`, `gateon:F` | Barrera abierta cuando la marca `F` está puesta. |
| `gateoff:F` | Barrera abierta cuando la marca `F` **no** está puesta. |
| `pad` | Baldosa de teletransporte a otra del mismo gimnasio (al llegar no se activa la de destino). |
| `pit` | Suelo agrietado: cae y vuelve a la entrada, con un aviso. |
| `ledge` | Bordillo: solo se salta hacia abajo. |

Además, el mapa puede ser `dark` (a oscuras, con un círculo de luz alrededor del jugador) y cada gimnasio tiene
su `palette` de colores.

Un entrenador puede tener `sets: 'marca'`: al vencerle se pone esa marca (así se abren las puertas del dojo).

### Comprobaciones

- `npm run validate` recorre cada mapa como lo mueve el servidor (hielo, cintas, interruptores, baldosas) y
  comprueba que se llega a todos los pasos y personas y que desde cualquier sitio se puede volver.
- `test/gyms.test.ts`: cada gimnasio se puede superar, sus entrenadores son obligatorios y las casillas
  especiales hacen lo que deben.
- Partidas guardadas: si ya se había ganado un gimnasio con el diseño anterior, al cargar la partida sus
  entrenadores cuentan como vencidos y sus barreras quedan abiertas (`adoptRedesignedRoutes` en
  `src/server/save.ts`).
