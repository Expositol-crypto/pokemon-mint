"""Objetos del suelo y árboles de bayas, sacados del kit "Pokémon Essentials BW" (Klein Studio).

No se ejecuta en la CI: sirve para rehacer los gráficos de public/assets/bw si cambia algo.
Uso: python3 -I scripts/assets/extract_items.py <carpeta del kit Essentials-BW> public/assets/bw

- item-balls.png: la Poké Ball del suelo del kit ("Object ball"), repintada para cada tipo de Ball, la de las MT
  (dorada, como en los juegos desde la 6.ª generación) y la de los objetos de misión (menta). Fotogramas de 16 x 16
  en el orden de BALL_FRAMES (src/shared/content.ts).
- berrytrees.png: árboles de bayas ("berrytree<BAYA>"), dos filas por baya (sin bayas y con bayas) de 4 fotogramas
  de 16 x 32, en el orden de BERRY_TREES (src/shared/content.ts).
- deco-boulder.png: roca redonda de adorno para las rutas ("Object boulder"), de 1 x 1.
- deco-searock.png, deco-searock2.png (2 x 2) y deco-searock-s.png (1 x 1): rocas en el mar (tileset "Outdoor").
Como el resto de gráficos del kit, se reducen a la mitad (casillas de 16 px).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
chars = src / 'Graphics' / 'Characters'


def half(im: Image.Image) -> np.ndarray:
    return np.array(im.convert('RGBA'))[::2, ::2].copy()


# ---------------------------------------------------------------- Balls
ball = half(Image.open(chars / 'Object ball.png'))[:16, :16]
# Colores de la Poké Ball del kit: borde de arriba, rojo, sombra roja, banda negra, borde de abajo, gris claro, blanco.
TOP_EDGE, RED, RED_DARK, BAND, LOW_EDGE, LOW, WHITE = (82, 16, 0), (230, 107, 74), (148, 58, 41), (0, 0, 0), (74, 74, 90), (197, 197, 214), (255, 255, 255)


def recolor(top, shade, edge, low=None, band=None, marks=()):
    """top/shade/edge: colores de la mitad de arriba; low: mitad de abajo; marks: [(fila, col, color)]."""
    a = ball.copy()
    swap = {TOP_EDGE: edge, RED: top, RED_DARK: shade}
    if low:
        swap[LOW] = low
    if band:
        swap[BAND] = band
    for y in range(16):
        for x in range(16):
            p = tuple(int(c) for c in a[y, x, :3])
            if a[y, x, 3] and p in swap:
                a[y, x, :3] = swap[p]
    for (y, x, c) in marks:
        a[y, x, :3] = c
        a[y, x, 3] = 255
    return a


Y, R, W = (248, 208, 48), (224, 48, 48), (255, 255, 255)
BALLS = [
    ('pokeball', recolor(RED, RED_DARK, TOP_EDGE)),
    ('greatball', recolor((72, 120, 232), (40, 72, 160), (16, 32, 88), marks=[(7, 5, R), (8, 4, R), (7, 10, R), (8, 11, R)])),
    ('ultraball', recolor((64, 64, 72), (36, 36, 44), (16, 16, 20), marks=[(6, 6, Y), (7, 5, Y), (8, 5, Y), (6, 9, Y), (7, 10, Y), (8, 10, Y)])),
    ('masterball', recolor((150, 72, 200), (96, 40, 140), (48, 16, 72), marks=[(7, 5, (248, 112, 200)), (7, 10, (248, 112, 200)), (7, 7, W), (7, 8, W)])),
    ('premierball', recolor((236, 236, 244), (196, 196, 212), (96, 96, 112), band=(208, 40, 40))),
    ('netball', recolor((72, 192, 208), (32, 120, 144), (16, 56, 72), marks=[(6, 7, (16, 56, 72)), (8, 5, (16, 56, 72)), (8, 9, (16, 56, 72)), (7, 10, (16, 56, 72))])),
    ('nestball', recolor((144, 200, 64), (88, 140, 32), (40, 72, 16), low=(232, 216, 152))),
    ('duskball', recolor((48, 112, 64), (24, 64, 32), (8, 32, 16), marks=[(8, 4, (240, 120, 48)), (8, 11, (240, 120, 48)), (6, 7, (240, 120, 48))])),
    ('quickball', recolor((64, 112, 224), (32, 64, 160), (16, 24, 88), marks=[(6, 7, Y), (6, 8, Y), (7, 5, Y), (7, 10, Y), (8, 7, Y), (8, 8, Y)])),
    ('timerball', recolor((236, 236, 244), (196, 196, 212), (96, 96, 112), marks=[(6, 6, R), (6, 7, R), (6, 8, R), (6, 9, R), (8, 4, R), (8, 5, R), (8, 10, R), (8, 11, R)])),
    ('repeatball', recolor((248, 160, 48), (192, 104, 24), (96, 48, 8), marks=[(7, 5, R), (7, 10, R), (8, 7, R), (8, 8, R)])),
    ('healball', recolor((248, 152, 192), (200, 96, 144), (112, 40, 72), marks=[(7, 7, W)])),
    ('fastball', recolor((248, 200, 64), (200, 144, 32), (104, 64, 8), marks=[(7, 5, R), (7, 10, R), (6, 7, R), (6, 8, R)])),
    ('levelball', recolor((224, 64, 48), (152, 32, 24), (72, 8, 8), marks=[(8, 4, Y), (8, 5, Y), (8, 10, Y), (8, 11, Y)])),
    ('moonball', recolor((64, 88, 152), (40, 56, 104), (16, 24, 56), marks=[(7, 5, Y), (6, 6, Y), (7, 9, Y)])),
    ('heavyball', recolor((112, 128, 152), (72, 84, 104), (32, 40, 56), marks=[(6, 6, (56, 120, 200)), (6, 9, (56, 120, 200))])),
    ('loveball', recolor((248, 120, 176), (200, 72, 128), (112, 24, 64), marks=[(7, 7, R), (7, 8, R), (8, 7, R)])),
    # MT: Ball dorada; objeto de misión: Ball menta con un destello.
    ('tm', recolor((248, 200, 40), (200, 144, 16), (104, 64, 0), marks=[(7, 7, W)])),
    ('quest', recolor((96, 224, 176), (40, 160, 120), (16, 80, 56), marks=[(7, 7, W), (6, 9, W)])),
]
sheet = np.zeros((16, 16 * len(BALLS), 4), np.uint8)
for i, (_, a) in enumerate(BALLS):
    sheet[:, i * 16:(i + 1) * 16] = a
Image.fromarray(sheet).save(out / 'item-balls.png', optimize=True)
print('item-balls.png:', ', '.join(n for n, _ in BALLS))

# ---------------------------------------------------------------- árboles de bayas
BERRIES = ['ORAN', 'SITRUS', 'PECHA', 'CHERI', 'CHESTO', 'RAWST', 'ASPEAR', 'PERSIM', 'LUM', 'LEPPA', 'LIECHI', 'SALAC', 'PETAYA', 'OCCA', 'PASSHO', 'YACHE']
rows = []
for b in BERRIES:
    a = half(Image.open(chars / f'berrytree{b}BERRY.png'))  # 64 x 128: 4 filas (brote, árbol, flor, bayas) de 4 fotogramas
    rows.append(a[32:64])   # árbol sin bayas
    rows.append(a[96:128])  # con bayas
Image.fromarray(np.concatenate(rows)).save(out / 'berrytrees.png', optimize=True)
print('berrytrees.png:', ', '.join(b.lower() + 'berry' for b in BERRIES))

# ---------------------------------------------------------------- rocas de adorno (rutas y mar)
Image.fromarray(half(Image.open(chars / 'Object boulder.png'))[:16, :16]).save(out / 'deco-boulder.png', optimize=True)
od = Image.open(src / 'Graphics' / 'Tilesets' / 'Outdoor.png')
for name, box in [('deco-searock', (128, 6304, 192, 6368)), ('deco-searock2', (192, 6304, 256, 6368)), ('deco-searock-s', (128, 6368, 160, 6400))]:
    Image.fromarray(half(od.crop(box))).save(out / f'{name}.png', optimize=True)
print('deco-boulder.png, deco-searock.png, deco-searock2.png, deco-searock-s.png')
