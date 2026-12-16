# Créditos

Pokémon Mint es un fan game **gratuito y sin ánimo de lucro**. Pokémon y todos sus personajes, nombres y gráficos originales son © Nintendo, Creatures Inc. y GAME FREAK inc. / The Pokémon Company. Este proyecto no está afiliado a ellos ni tiene su aprobación.

Los gráficos vienen de recursos que la comunidad de fan games comparte gratis pidiendo que se den créditos. No tienen una licencia formal (son ediciones y recopilaciones de gráficos de los juegos oficiales), así que **no se pueden vender ni usar en nada de pago**.

## Mapa, personajes y fondos de combate (estilo Pokémon Negro/Blanco)

Carpeta `public/assets/bw/`, sacados del kit **Pokémon Essentials BW V3** con `scripts/assets/extract_bw.py` (reducidos a la resolución original de DS, sin otros cambios).

- **KleinStudio**: autor de Pokémon Essentials BW.
- Créditos de recursos que da el propio kit: **LilaTraube** (deviantArt), **PSP DS GEN 5**, **FohlenETech**, **Zenionith**, **shiney570** (deviantArt), y todos los que ayudaron con los rips.
- Basado en **Pokémon Essentials** (Poccil, Maruno y colaboradores).
- Copia usada: [github.com/Eronan/Essentials-BW](https://github.com/Eronan/Essentials-BW).

Archivos: `grass.png`, `tallgrass.png`, `path.png`, `water.png`, `flowers.png`, `tree.png`, `house-small.png`, `hero.png`, `heroine.png`, `battle-bg-field.png`, `battle-base-foe-field.png`, `battle-base-ally-field.png`.

Interiores y personajes, sacados del mismo kit con `scripts/assets/extract_interiors.py`: el Centro Pokémon (`int-centro.png`, con su capa alta `int-centro-hi.png`) y la casa (`int-casa.png`, `int-casa-hi.png`) son los mapas de ejemplo del kit dibujados con sus tilesets; los personajes `npc-*.png` son sus hojas `BW003`, `BW009`, `BW015`, `BW017`, `BW021`, `BW053`, `BW063`, `BW070` y `BW071`.

## Letra

`public/fonts/power-clear.ttf`: letra **Power Clear** (archivo `pkmndp.ttf`) que incluye Pokémon Essentials, imitación fan-made de la letra de los juegos de Pokémon de DS. Se distribuye gratis con el kit para fan games.

## Sprites de combate animados

Se cargan durante el juego desde el repositorio público [PokeAPI/sprites](https://github.com/PokeAPI/sprites) (carpeta `sprites/pokemon/other/showdown`), que reúne:

- **Smogon Sprite Project** ([Smogon](https://www.smogon.com/)): sprites animados estilo Negro/Blanco de los Pokémon de 6.ª generación en adelante.
- **Animated Pokémon Sprites pack** de **Caruban**, **Lucidious89** y todos sus colaboradores ([Eevee Expo](https://eeveeexpo.com/resources/1544/)): sprites animados estilo 5.ª generación de las generaciones 6 a 9.
- Para los pocos Pokémon de 9.ª generación sin sprite animado se usa la imagen fija de PokéAPI: frontales de **KingOfThe-X-Roads** y traseros de **DoveKyle** (kyledovey).

## Datos de Pokémon

- **[PokéAPI](https://github.com/PokeAPI/pokeapi)** (licencia BSD-3): nombres en español de Pokémon, movimientos, habilidades, objetos y naturalezas; descripciones de la Pokédex; ratios de captura, experiencia base y curvas de experiencia. Importados con `scripts/data/import_pokeapi.py` a `content/data/` y combinados con los datos del motor en `public/data/dex.json` (`scripts/data/build_dex.ts`).
- Iconos de menú de los Pokémon: repositorio [PokeAPI/sprites](https://github.com/PokeAPI/sprites) (`versions/generation-vii/icons`), cargados durante el juego.

## Ideas de diseño

- Menú, Pokévial, tope de nivel por medallas, Recordador de movimientos gratuito y opciones de Nuzlocke inspirados en el fan game **Pokémon Añil** (no se usa ningún archivo suyo).

## Código de terceros

- [Phaser](https://phaser.io) (MIT), [@pkmn/sim](https://github.com/pkmn/ps) (MIT), [gifuct-js](https://github.com/matt-way/gifuct-js) (MIT) para animar los sprites GIF.
