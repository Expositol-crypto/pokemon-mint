# Cómo se hacen las ciudades y los gimnasios

Las 15 ciudades y los 14 gimnasios de Naipa salen de `scripts/world/build.ts`, como las rutas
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

## Las 15 ciudades

| Ciudad | Tamaño | Cómo es |
| --- | --- | --- |
| Ciudad Sobre | 36×30 | Avenida de adoquín desde la Ruta 1 hasta una plaza con fuente; gimnasio con jardín vallado. |
| Pueblo Brillo | 30×26 | Primavera. Flores, caminos de tierra y el gimnasio-invernadero entre setos. |
| Ciudad Folio | 34×30 | Plaza de losas, almacén de papel con cajas e hileras de árboles. |
| Puerto Mazo | 40×30 | Calle mayor, muelle empedrado con contenedores, embarcaderos y un faro. |
| Ciudad Calcomanía | 36×30 | La gran imprenta: plaza de baldosas, quiosco de prensa, carteles. |
| Altos de Sello | 30×28 | Otoño. Pueblo de montaña en dos terrazas (se baja saltando y se sube por la escalera). |
| Ciudad Voltio | 38×30 | Cuadrícula de calles con farolas, bocas de riego y quiosco. |
| Cantera Relieve | 34×30 | Patio de losa con la estatua que tallan y bordillos de roca. |
| Ciudad Torneo | 38×30 | Gran plaza con el trofeo, gradas de bancos y la taquilla. |
| Villa Arcilla | 32×28 | Otoño. Las ruinas valladas con bustos y estatuas antiguas. |
| Ciénaga Tóner | 34×30 | Charcas, pasarelas de madera y hierba alta por todas partes. |
| Ciudad Escarcha | 34×28 | Invierno. Plaza de losas con el gran abeto, bancos y farolas. |
| Ciudad Gradua | 38×30 | Avenidas de baldosa, jardines de setos, bustos y la casa de subastas. |
| Ciudad Ilustre | 34×30 | Primavera. Galería al aire libre, esculturas y terrazas de café. |
| Meseta Baraja | 32×30 | La explanada de la Liga con estatuas y el monumento. |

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
