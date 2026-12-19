"""Edificios de los pueblos: casas de varios tamaños (algunas de dos y tres pisos), gimnasios grandes y el
Centro Pokémon de tejado rojo. Se recortan de los tilesets del kit "Pokémon Essentials BW" (Klein Studio),
igual que extract_world.py, y se dejan a 16 px por casilla. No se ejecuta en la CI.
Uso: python3 -I scripts/assets/extract_buildings.py <carpeta del kit Essentials-BW> public/assets/bw

Cada edificio: tileset, filas, columnas (en casillas de 32 px del kit; una columna se puede repetir para
ensanchar el edificio) y casillas que se borran (marcas del editor o adornos que no son del edificio).
Lo que hay debajo de la última fila del edificio es su sombra.
"""
import sys
from pathlib import Path

from PIL import Image

src, out = Path(sys.argv[1]) / 'Graphics' / 'Tilesets', Path(sys.argv[2])
TILESETS = {'bw': 'PkmnBlackWhiteSet.png', 'od': 'Outdoor.png', 'gba': 'Outside.png'}
cache = {}


def tileset(name):
    if name not in cache:
        cache[name] = Image.open(src / TILESETS[name]).convert('RGBA')
    return cache[name]


def half(im):
    return im.resize((im.width // 2, im.height // 2), Image.NEAREST)


def building(name, ts, rows, cols, clear=()):
    """rows: lista de filas del tileset (en orden; se pueden repetir); cols: igual con las columnas."""
    t = tileset(ts)
    im = Image.new('RGBA', (len(cols) * 32, len(rows) * 32), (0, 0, 0, 0))
    for j, r in enumerate(rows):
        for i, c in enumerate(cols):
            if (r, c) in clear:
                continue
            im.alpha_composite(t.crop((c * 32, r * 32, c * 32 + 32, r * 32 + 32)), (i * 32, j * 32))
    half(im).save(out / f'{name}.png', optimize=True)
    print(name, len(cols), 'x', len(rows))


def cells(name, ts, x0, y0, xs, ys):
    """Como building, pero en trozos de 16 px del kit (8 px en el juego): para ensanchar el Centro Pokémon
    repitiendo ventanas y tejado sin repetir el cartel."""
    t = tileset(ts)
    im = Image.new('RGBA', (len(xs) * 16, len(ys) * 16), (0, 0, 0, 0))
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            im.alpha_composite(t.crop((x0 + x * 16, y0 + y * 16, x0 + x * 16 + 16, y0 + y * 16 + 16)), (i * 16, j * 16))
    half(im).save(out / f'{name}.png', optimize=True)
    print(name, len(xs) / 2, 'x', len(ys) / 2)


# Centro Pokémon de tejado rojo con el cartel "P.C" (el clásico): 5x4 en el kit, ensanchado a 7x5
# (dos pares de ventanas más y una fila más de tejado).
cells('bld-center', 'gba', 0, 327 * 32,
      [0, 1, 2, 7, 8, 3, 4, 5, 6, 7, 8, 7, 8, 9],
      [0, 1, 2, 1, 2, 3, 4, 5, 6, 7])

# Gimnasios grandes: la catedral y el edificio del emblema, ensanchados a 9 casillas (alas repetidas).
building('bld-gym-a', 'bw', list(range(381, 391)), [0, 1, 1, 2, 3, 4, 5, 5, 6, 7])
building('bld-gym-b', 'od', list(range(37, 48)), [0, 1, 1, 2, 3, 4, 5, 5, 6, 7],
         clear={(37, c) for c in range(8) if c != 3})

# Casas.
building('bld-house-blue', 'od', list(range(12, 20)), [0, 1, 2, 3, 4, 5], clear={(12, 0), (19, 5)} | {(r, 5) for r in range(12, 18)})
building('bld-house-orange', 'od', list(range(21, 30)), list(range(8)), clear={(21, c) for c in range(2, 8)} | {(29, c) for c in range(8)})
building('bld-apartment', 'bw', list(range(235, 245)), [0, 1, 2, 3, 4, 5])
building('bld-house-teal', 'bw', list(range(246, 252)), [0, 1, 2, 3, 4, 5, 6])
building('bld-house-dark', 'bw', list(range(680, 689)), [0, 1, 2, 3, 4, 5])
building('bld-house-dark2', 'bw', list(range(689, 698)), [0, 1, 2, 3, 4, 5])
# Tiendas: la floristería (bayas) y el local de dos pisos con toldo (una fila de tejado menos).
building('bld-shop-flower', 'od', list(range(83, 91)), [0, 1, 2, 3, 4, 5])
building('bld-shop-cafe', 'bw', [669, 670, 672, 673, 674, 675, 676, 677, 678, 679], [1, 2, 3, 4, 5, 6],
         clear={(675, 6), (676, 6), (679, 1), (679, 2), (679, 3)})

# Ciudades grandes (versión 10): torres de oficinas (con y sin puerta), museo, hotel, bloque de pisos, casas de
# tejado naranja, edificio con cúpula, torre redonda y bloque de viviendas sin puerta.
building('bld-tower', 'bw', list(range(740, 751)), [0, 1, 2, 3, 4, 5, 6, 7])
building('bld-office', 'bw', list(range(729, 740)), [0, 1, 2, 3, 4, 5, 6, 7], clear={(739, c) for c in range(8)})
building('bld-museum', 'bw', list(range(709, 719)), [0, 1, 2, 3, 4, 5, 6, 7])
building('bld-hotel', 'bw', list(range(315, 326)), [0, 1, 2, 3, 4, 5])
building('bld-flat', 'bw', list(range(296, 305)), [0, 1, 2, 3, 4, 5])
building('bld-house-terra', 'bw', list(range(880, 888)), [0, 1, 2, 3, 4, 5, 6])
building('bld-house-terra2', 'bw', list(range(888, 896)), [0, 1, 2, 3, 4, 5, 6])
cells('bld-dome', 'bw', 16, 929 * 32, list(range(0, 14)), list(range(0, 14)))
building('bld-tower-round', 'bw', list(range(920, 929)), [1, 2, 3, 4])
building('bld-block', 'bw', list(range(252, 262)), [0, 1, 2, 3, 4])

# Acantilados de las rutas (versión 11): la cara de roca de una meseta del kit, en una hoja de 5 x 3 casillas.
# Fila 0: el borde de arriba (hierba con su orilla); filas 1 y 2: la pared de roca (arriba y abajo).
# Columnas: 0 y 4, la roca que sobresale por los lados; 1 y 3, los extremos; 2, el tramo que se repite.
building('cliff', 'od', [169, 170, 171], [0, 1, 2, 3, 4])
