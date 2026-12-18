"""Decoración de ciudades y rutas, suelos de ciudad y árboles de cada estación, del kit "Pokémon Essentials BW"
(Klein Studio), igual que extract_buildings.py. No se ejecuta en la CI.
Uso: python3 -I scripts/assets/extract_decor.py <carpeta del kit Essentials-BW> public/assets/bw

Cada recorte se da en píxeles del kit (casillas de 32 px) y se deja a 16 px por casilla, como el resto.
Lo que ocupa cada objeto en el mapa (casillas y cuántas filas de abajo no se pueden pisar, `base`) está en OBJECT_SPRITES de
src/shared/content.ts.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]) / 'Graphics' / 'Tilesets', Path(sys.argv[2])
TILESETS = {'bw': 'PkmnBlackWhiteSet.png', 'od': 'Outdoor.png', 'gym': 'Gyms interior.png'}
cache = {}


def tileset(name):
    if name not in cache:
        cache[name] = Image.open(src / TILESETS[name]).convert('RGBA')
    return cache[name]


def half(im):
    return im.resize((im.width // 2, im.height // 2), Image.NEAREST)


def crop(name, ts, x, y, w, h, clear_top=0, pad_top=0):
    """Recorta (x, y, w, h) en píxeles del kit. clear_top: píxeles de arriba que se borran (lo que asoma
    de otro objeto del tileset). pad_top: espacio vacío que se añade arriba (para que mida casillas enteras)."""
    im = tileset(ts).crop((x, y, x + w, y + h)).copy()
    if clear_top:
        a = np.array(im)
        a[:clear_top, :, 3] = 0
        im = Image.fromarray(a)
    if pad_top:
        big = Image.new('RGBA', (w, h + pad_top), (0, 0, 0, 0))
        big.alpha_composite(im, (0, pad_top))
        im = big
    half(im).save(out / f'{name}.png', optimize=True)
    print(name, w // 32, 'x', h // 32)


# Objetos de la calle (en casillas del juego: ancho x alto).
crop('deco-lamp', 'bw', 224, 608, 32, 96)            # farola (1x3)
crop('deco-bench', 'bw', 32, 1024, 64, 32)           # banco de madera (2x1)
crop('deco-crates', 'bw', 96, 1056, 96, 64)          # cajas de madera (3x2)
crop('deco-table', 'od', 176, 2056, 64, 80, pad_top=16)  # mesa con sombrilla (2x3)
crop('deco-stall', 'od', 0, 2656, 128, 192)          # puesto del mercado (4x6)
crop('deco-tree', 'bw', 96, 832, 64, 128, 16)        # árbol redondo de parque (2x4)
crop('deco-statue', 'gym', 32, 0, 32, 64)            # estatua de gimnasio (1x2)
crop('deco-fountain', 'bw', 0, 11136, 128, 224)      # fuente (4x7)
crop('deco-board', 'bw', 176, 2944, 64, 64)          # tablón de anuncios (2x2)
crop('deco-bust', 'bw', 128, 12992, 32, 64)          # busto sobre pedestal (1x2)
crop('deco-plant', 'bw', 192, 12992, 64, 64)         # planta en maceta (2x2)
crop('deco-pot', 'bw', 192, 21248, 32, 64)           # macetero con flores (1x2)
crop('deco-hydrant', 'bw', 192, 21312, 32, 64)       # boca de riego (1x2)
crop('deco-monument', 'bw', 32, 27168, 128, 192)     # monumento de la vela dorada (4x6)
crop('deco-container', 'bw', 64, 27520, 160, 96)     # contenedores del puerto (5x3)
crop('deco-kiosk', 'bw', 0, 26944, 96, 160)          # quiosco redondo (3x5)
crop('deco-lighthouse', 'bw', 32, 29440, 128, 256)   # faro (4x8)

# Edificios nuevos (con puerta): ayuntamiento y casa naranja pequeña.
crop('bld-hall', 'bw', 0, 29728, 224, 224)           # 7x7, puerta en la columna 3
crop('bld-house-small2', 'bw', 96, 26944, 160, 160, 32)  # 5x5, puerta en la columna 2

# Piezas de valla blanca (3x4) y de seto con flores (5x4): el juego elige la pieza según las vecinas.
crop('fence', 'bw', 0, 800, 96, 128)
crop('hedge', 'bw', 0, 4288, 160, 128)

# Suelos de ciudad (se repiten): adoquín gris, baldosas claras, plaza de octógonos y losas de piedra.
crop('ground-road', 'od', 32, 2208, 32, 32)
crop('ground-plaza', 'od', 0, 2304, 64, 64)
crop('ground-tiles', 'bw', 32, 11968, 64, 64)
crop('ground-stone', 'bw', 32, 19840, 64, 64)
crop('ground-cobble', 'bw', 32, 20288, 64, 64)

# Estaciones: hierba (3x2 casillas) y árbol de cada una (el kit trae el tileset de exterior en cuatro estaciones).
for season in ['winter', 'autumn', 'spring']:
    TILESETS[season] = f'Outdoor_{season}.png'
    crop(f'grass-{season}', season, 0, 0, 96, 64)
    im = np.array(tileset(season).crop((128, 1064, 192, 1182)))
    for y in range(28):  # quita lo que asoma del árbol de arriba (la copa se ensancha hacia abajo)
        w = 6 + y
        im[y, :max(0, 32 - w), 3] = 0
        im[y, 32 + w:, 3] = 0
    half(Image.fromarray(im)).save(out / f'tree-{season}.png', optimize=True)
    print('tree', season)
