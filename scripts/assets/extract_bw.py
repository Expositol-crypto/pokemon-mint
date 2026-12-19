"""Extrae los gráficos de mapa estilo Negro/Blanco del kit "Pokémon Essentials BW" (Klein Studio).

No se ejecuta en la CI: sirve para poder rehacer public/assets/bw/ si cambia algo.
Uso: python3 -I scripts/assets/extract_bw.py <carpeta del kit Essentials-BW> public/assets/bw

El kit trae los gráficos al doble de tamaño (casillas de 32 px). Mint dibuja el mundo a la
resolución original de DS (casillas de 16 px), así que aquí se reducen a la mitad, píxel a píxel.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
G = src / 'Graphics'


def half(im: Image.Image) -> Image.Image:
    a = np.array(im.convert('RGBA'))
    return Image.fromarray(a[::2, ::2])


def save(im: Image.Image, name: str):
    half(im).save(out / name, optimize=True)


tiles = Image.open(G / 'Tilesets/PkmnBlackWhiteSet.png').convert('RGBA')
T = 32
tile = lambda c, r, w=1, h=1: tiles.crop((c * T, r * T, (c + w) * T, (r + h) * T))

save(tile(0, 0, 3, 2), 'grass.png')          # hierba: patrón de 3x2 casillas
save(tile(4, 11), 'tallgrass.png')           # hierba alta
tree = np.array(half(tiles.crop((14, 2128, 78, 2238))))  # árbol (2 casillas de ancho)
for y in range(14):  # quita las ramas del árbol de detrás que asoman por arriba
    w = 4 + y        # la copa se ensancha hacia abajo desde la punta
    tree[y, :max(0, 16 - w)] = 0
    tree[y, 16 + w:] = 0
Image.fromarray(tree).save(out / 'tree.png', optimize=True)
save(tiles.crop((54, 5702, 214, 5952)), 'house-small.png')  # casa azul pequeña

auto = G / 'Autotiles'
save(Image.open(auto / 'Sand.png'), 'path.png')       # autotile de RPG Maker XP (3x4 casillas)
save(Image.open(auto / 'Sea.png'), 'water.png')       # autotile animado, 8 fotogramas
# 4 fotogramas. El fondo (hierba de verano) se quita: así las flores van sobre la hierba de cada estación.
fl = np.array(Image.open(auto / 'Flowers1.png').convert('RGBA'))
fl[(fl[:, :, 0] == 112) & (fl[:, :, 1] == 200) & (fl[:, :, 2] == 160)] = 0
save(Image.fromarray(fl), 'flowers.png')

chars = G / 'Characters'
save(Image.open(chars / 'trchar000.png'), 'hero.png')     # 4x4 fotogramas: abajo, izquierda, derecha, arriba
save(Image.open(chars / 'trchar001.png'), 'heroine.png')

backs = G / 'Battlebacks'
save(Image.open(backs / 'battlebgField.png'), 'battle-bg-field.png')
save(Image.open(backs / 'enemybaseField.png'), 'battle-base-foe-field.png')
save(Image.open(backs / 'playerbaseField.png'), 'battle-base-ally-field.png')
