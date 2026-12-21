# Pokémon Mint

Fan game web de Pokémon, gratuito y sin ánimo de lucro, para PC. Se juega en solitario o en cooperativo para 2 jugadores conectados a la vez. Este repositorio contiene el **prototipo jugable**:

- Pueblo Barajas y la Ruta 1 con entrenadores, objetos en el suelo y un gimnasio provisional que da la primera medalla.
- **Se puede entrar en los edificios**: el Centro Pokémon (enfermera, tienda y PC de la Caja, como en Negro/Blanco) y dos casas. La gente del pueblo **regala objetos y MT** (una vez a cada jugador).
- **MT** reutilizables (como desde Negro/Blanco): se enseñan desde la Mochila, que marca qué Pokémon son APTOS.
- Aspecto de los juegos clásicos: pantalla de 512×384 como Essentials, mundo al doble, letra de los juegos, ventanas blancas, equipo en paneles azules y combate con fichas de datos y menú LUCHA / MOCHILA / POKÉMON / HUIR.
- **Movimiento casilla a casilla** como en los juegos: un toque en otra dirección solo gira, mantener anda sin pararse y mantener X (o Mayús) corre.
- Combates con el motor de Pokémon Showdown ([`@pkmn/sim`](https://npmjs.com/package/@pkmn/sim)): individuales en solitario y dobles en cooperativo (un Pokémon de cada jugador). Luchar, Mochila (Pociones, Poké Balls...), cambiar de Pokémon y huir.
- Estilo Pokémon Añil: menú con Pokédex completa (1025), equipo y datos, Mochila, **Pokévial**, mapa con viaje rápido, Caja, Radar y Opciones; **tope de nivel por medallas**; Recordador de movimientos gratis; experiencia, subidas de nivel y evoluciones (por nivel, piedras y Cordón Unión); mentas y chapas.
- **La región de Naipa**: 16 ciudades (con un barrio nuevo en 13 de ellas, y 9 mucho más grandes con un **distrito** entero de calles, torres, museos, hotel, banco, plazas, mercados y parques) y 14 gimnasios-puzle, 25 rutas de zonas anchas con acantilados y escaleras, bordillos, ríos con puente, lagos, bosques cerrados, rincones con objetos escondidos, casas de descanso y dos **rutas por el mar** (con surf) hasta Isla Comodín, y **39 misiones secundarias** con su diario en *Menú > Misiones*. Por el suelo, Poké Balls de cada clase, MT doradas y **árboles de bayas** que dan fruto cada día. **En cada partida nueva lo que hay en las Poké Balls del suelo es distinto** (del mismo nivel) y las MT cambian de sitio entre rutas parecidas.
- **Combates animados**: cada ataque tiene su animación según su tipo y su clase (llamas, rayos, agua, hojas, golpes, rayos de energía...), la vida baja poco a poco, y el texto sale letra a letra con tiempo para leerlo. En *Opciones* hay una **velocidad de combate** aparte de la del juego (lenta, normal o rápida), el texto puede pasar solo o al pulsar, y las animaciones se pueden quitar.
- Entrenadores con IA (normal, difícil o experta), recompensas en dinero y medallas.
- Modo **Nuzlocke** opcional (un encuentro por zona con cláusula de duplicados, los caídos van al cementerio, Ceniza Sagrada), **Soul Link** en cooperativo y **encuentros aleatorios** sin legendarios, singulares ni pseudolegendarios.
- Día y noche con la hora real, avance rápido (Q), teclas configurables y mando.
- Cooperativo de 2 jugadores en Cloudflare: el creador recibe un **código de sala de 6 dígitos** y su compañero entra con él. Os veis moveros en tiempo real, el compañero se teletransporta al combate y cada uno elige solo por su Pokémon. Si uno se desconecta, la partida se pausa.
- **Varias partidas guardadas**: en *Individual* tienes hasta 10 partidas; sigues la que quieras, empiezas otra o borras una. En *Multijugador*, cada partida es **solo de una pareja**: nadie más puede entrar en ella. Se sigue desde *Seguir con...*: los dos os encontráis en la **sala de espera** de esa partida (sin código) y, cuando estáis listos, entráis juntos (si tu compañero ya está jugando dentro, entras directamente). También se puede en una sala con código, donde el anfitrión elige qué partida de la pareja seguir o si empezáis otra (hasta 10 por pareja). Con otra persona, siempre es otra partida.
- **Autoguardado** cada 5 minutos y al terminar cada combate. Si todos salen, la partida vuelve al último punto de guardado.

## Cómo jugar

1. Abre la web del juego.
2. Escribe tu nombre.
3. **Individual**: elige una de tus partidas para seguirla, o *Nueva partida* (eliges Normal o Nuzlocke y la dificultad). La Profesora te da el primer Pokémon.
   **Multijugador**: para seguir una partida con tu compañero, entrad los dos en *Seguir con...*: os encontráis en su sala de espera, pulsáis *¡Listo!* y empezáis. En la lista verás si tu compañero ya te está esperando. Para jugar con alguien nuevo o empezar otra partida juntos, pulsa *Crear sala* y pasa a tu amigo el código de 6 dígitos; tu amigo lo escribe en *Unirse a una sala*. Cada uno tiene su equipo, su Mochila y su Pokédex; las medallas son de los dos.
5. Controles: flechas o WASD para andar (un toque gira), mantener X o Mayús para correr, Z o Espacio para hablar y aceptar, X o Esc para cancelar, Enter para el menú, Q para el avance rápido. También con mando.
6. Tus partidas se guardan en la nube con tu código de jugador: en *Individual* y en *Multijugador* ves cada una con dónde vas, tus medallas, tu equipo y cuándo se guardó.

## Instalar el juego en el ordenador

- **Desde la web (recomendado, sin avisos)**: abre la web del juego en Edge o Chrome y pulsa *Instalar como app* en el menú principal. Queda como una app con su icono en el menú Inicio y su propia ventana, se actualiza sola y usa las mismas partidas que la web (no hay que copiar el código de jugador). Si no ves el botón, instálala desde el menú del navegador: en Edge, *⋯ → Aplicaciones → Instalar este sitio como aplicación*; en Chrome, *⋮ → Transmitir, guardar y compartir → Instalar página como aplicación*.
- **App de Windows (.exe)**: la última versión está en [Releases](https://github.com/Expositol-crypto/pokemon-mint/releases/latest). Al abrir el `.exe`, Windows enseña «Windows protegió su PC» porque la app no está firmada: firmarla cuesta dinero y no hay forma gratis de quitar ese aviso. Pulsa *Más información* y luego *Ejecutar de todas formas*. Sale otra vez con cada versión nueva.

## App de Windows y guardado en la nube

- La app es el mismo juego empaquetado con [Tauri](https://tauri.app) y se conecta al mismo servidor que la web, así que podéis jugar juntos aunque uno use la app y otro el navegador.
- **Guardado en la nube sin registro**: cada jugador tiene un *código de jugador* secreto. Las partidas se guardan en Cloudflare con ese código. Para seguir en otro dispositivo, copia el código en *Código de jugador* y pégalo en el otro. Los demás jugadores nunca ven tu código, solo un id público derivado de él.
- Cada cambio del juego en `main` publica sola una versión nueva de la app (`.github/workflows/release-app.yml`).

Para compilar la app en tu PC necesitas Rust: `npm run app:build`.

## Estructura

| Carpeta | Qué hay |
| --- | --- |
| `public/assets/bw/` | Gráficos del mapa y de combate estilo Negro/Blanco (créditos en `CREDITOS.md`; se rehacen con `scripts/assets/extract_bw.py`). |
| `content/` | Todo el contenido del juego como datos versionados: mapas (con entrenadores, carteles, objetos y pasos entre mapas), encuentros, iniciales, objetos y tienda (`items.json`), topes de nivel y dificultad (`progression.json`), datos de PokéAPI (`data/`). Cambiar el juego es editar estos archivos. |
| `public/data/dex.json` | Pokédex completa para el menú (se genera con `npx tsx scripts/data/build_dex.ts`). |
| `src/client/` | Cliente en TypeScript + [Phaser 4](https://phaser.io). |
| `src/server/` | Worker de Cloudflare y sus Durable Objects: `Room` (una partida: combates, puntos de guardado, migraciones), `Lobby` (códigos de 6 dígitos y elegir la partida de la pareja) y `PlayerIndex` (lista de partidas de cada jugador, con `games.ts`). |
| `src/shared/` | Protocolo de mensajes y carga del contenido, compartidos por cliente y servidor. |
| `src-tauri/` | App de escritorio (Tauri). Usa el servidor indicado en `.env.app`. |
| `scripts/world/` | Generador del mundo: `story.ts` (ciudades, rutas, gimnasios, la historia), `towns.ts` (planos de las ciudades), `gyms.ts` (planos de los gimnasios), `quests.ts` (misiones secundarias) y `build.ts` (dibuja los mapas). Cómo se hacen las rutas y cómo cambiarlas: [`docs/rutas.md`](docs/rutas.md); las ciudades y los gimnasios: [`docs/ciudades-y-gimnasios.md`](docs/ciudades-y-gimnasios.md); las misiones: [`docs/misiones.md`](docs/misiones.md). |
| `scripts/validate-content.ts` | Comprueba el contenido (especies y movimientos existen, mapas bien formados...). |
| `test/` | Pruebas del combate (capturas, objetos, IA, experiencia), de las reglas (tope, evoluciones, Nuzlocke...) y de los guardados. |

### Reglas para no romper partidas

- Cada cosa tiene un id fijo (`map.pueblo-barajas`, `starter.planta`). El nombre visible se puede cambiar; el id, nunca.
- **Las partidas nunca se pierden con una actualización.** Si cambias el formato del guardado: sube `saveVersion` en `content/game.json`, añade la migración en `src/server/save.ts` y añade una partida de ejemplo de la nueva versión en `test/fixtures/saves/`. La CI comprueba que todas las partidas de ejemplo de todas las versiones se siguen cargando; si falta una migración, falla.
- Las partidas de la versión 1 (salas por código) se pasan solas al sistema actual la primera vez que el jugador abre el juego en el mismo navegador: se conservan posición, nombre e inicial.
- Si cambias los mensajes entre cliente y servidor, sube `PROTOCOL_VERSION` en `src/shared/protocol.ts`: los clientes viejos verán "recarga la página".

## Desarrollo local

```bash
npm install
npm run build        # compila el cliente en dist/client
npx wrangler dev     # juego + salas en http://localhost:8787
npm run check        # valida contenido, tipos, pruebas y compila
```

Para trabajar en el cliente con recarga en caliente: `npx wrangler dev` en una terminal y `npm run dev` en otra (Vite redirige `/api` al puerto 8787).

## Despliegue (gratis)

Todo corre en un solo Worker de Cloudflare en el plan gratuito: sirve los archivos del juego y las salas (Durable Objects con SQLite). Se despliega con **Workers Builds** conectado a este repositorio: cada cambio en `main` se publica solo.

Configuración (una vez): en el panel de Cloudflare, *Workers & Pages → Create → Import a repository*, elige `pokemon-mint` y deja *Build command* `npm run build` y *Deploy command* `npx wrangler deploy`.

## Créditos y aviso legal

Pokémon y todos sus nombres y sprites son propiedad de Nintendo, Game Freak y The Pokémon Company. Este es un proyecto de fans, sin ánimo de lucro y sin relación con ellos. El motor de combate es [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) vía `@pkmn/sim` (MIT). Los gráficos son estilo Pokémon Negro/Blanco: mapa, personajes y fondos de combate del kit Pokémon Essentials BW, y sprites de combate animados de la comunidad (Smogon Sprite Project y otros) servidos por [PokéAPI](https://github.com/PokeAPI/sprites). Todos los créditos están en [CREDITOS.md](CREDITOS.md).
