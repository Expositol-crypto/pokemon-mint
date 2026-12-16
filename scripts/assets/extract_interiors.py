"""Interiores (Centro Pokémon y casa) y personajes del kit "Pokémon Essentials BW" (Klein Studio).

No se ejecuta en la CI: sirve para rehacer los gráficos de public/assets/bw si cambia algo.
Uso: pip install rubymarshal pillow numpy
     python3 -I scripts/assets/extract_interiors.py <carpeta del kit Essentials-BW> public/assets/bw

Lee los mapas de ejemplo del kit (Data/MapNNN.rxdata) y los dibuja con su tileset, separando
la capa que va por encima de los personajes. Se reducen a la mitad (casillas de 16 px), como el resto.
Las colisiones del juego están escritas a mano en content/maps/*.json.
"""
import os
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from rubymarshal.reader import load

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
D, G = src / 'Data', src / 'Graphics'


def attr(o, k):
    return o.attributes.get('@' + k)


def text(b):
    return b.decode() if isinstance(b, bytes) else str(b)


def table(t):
    raw = t._private_data
    _, xs, ys, zs, n = struct.unpack('<5i', raw[:20])
    return xs, ys, zs, struct.unpack('<%dh' % n, raw[20:20 + 2 * n])


def find(folder: Path, name: str):
    for f in os.listdir(folder):
        if name and f.lower().startswith(name.lower() + '.'):
            return folder / f
    return None


def half(im: Image.Image) -> Image.Image:
    return Image.fromarray(np.array(im.convert('RGBA'))[::2, ::2])


# Autotiles de RPG Maker XP: las 4 piezas de 16 px de cada uno de los 48 patrones.
AUTO = [[27, 28, 33, 34], [5, 28, 33, 34], [27, 6, 33, 34], [5, 6, 33, 34], [27, 28, 33, 12], [5, 28, 33, 12], [27, 6, 33, 12], [5, 6, 33, 12],
        [27, 28, 11, 34], [5, 28, 11, 34], [27, 6, 11, 34], [5, 6, 11, 34], [27, 28, 11, 12], [5, 28, 11, 12], [27, 6, 11, 12], [5, 6, 11, 12],
        [25, 26, 31, 32], [25, 6, 31, 32], [25, 26, 31, 12], [25, 6, 31, 12], [15, 16, 21, 22], [15, 16, 21, 12], [15, 16, 11, 22], [15, 16, 11, 12],
        [29, 30, 35, 36], [29, 30, 11, 36], [5, 30, 35, 36], [5, 30, 11, 36], [39, 40, 45, 46], [5, 40, 45, 46], [39, 6, 45, 46], [5, 6, 45, 46],
        [25, 30, 31, 36], [15, 16, 45, 46], [13, 14, 19, 20], [13, 14, 19, 12], [17, 18, 23, 24], [17, 18, 11, 24], [41, 42, 47, 48], [5, 42, 47, 48],
        [37, 38, 43, 44], [37, 6, 43, 44], [13, 18, 19, 24], [13, 14, 43, 44], [37, 42, 43, 48], [17, 18, 47, 48], [13, 18, 43, 48], [1, 2, 7, 8]]

tilesets = load(open(D / 'Tilesets.rxdata', 'rb'))


def render(mapno: int, crop: tuple[int, int, int, int], name: str):
    m = load(open(D / ('Map%03d.rxdata' % mapno), 'rb'))
    ts = tilesets[attr(m, 'tileset_id')]
    tiles = Image.open(find(G / 'Tilesets', text(attr(ts, 'tileset_name')))).convert('RGBA')
    autos = [find(G / 'Autotiles', text(a)) for a in attr(ts, 'autotile_names')]
    autos = [Image.open(a).convert('RGBA') if a else None for a in autos]
    xs, ys, zs, data = table(attr(m, 'data'))
    prio = table(attr(ts, 'priorities'))[3]
    low = Image.new('RGBA', (xs * 32, ys * 32), (0, 0, 0, 255))
    high = Image.new('RGBA', (xs * 32, ys * 32), (0, 0, 0, 0))
    for y in range(ys):
        for x in range(xs):
            for z in range(zs):
                t = data[x + y * xs + z * xs * ys]
                if t == 0:
                    continue
                dst = high if prio[t] > 0 else low
                if t >= 384:
                    i = t - 384
                    dst.alpha_composite(tiles.crop(((i % 8) * 32, (i // 8) * 32, (i % 8) * 32 + 32, (i // 8) * 32 + 32)), (x * 32, y * 32))
                elif t >= 48 and autos[t // 48 - 1] is not None:
                    a = autos[t // 48 - 1]
                    for q, p in enumerate(AUTO[(t - 48) % 48]):
                        sx, sy = ((p - 1) % 6) * 16, ((p - 1) // 6) * 16
                        if a.height <= 32:
                            sx, sy = (q % 2) * 16, (q // 2) * 16
                        dst.alpha_composite(a.crop((sx, sy, sx + 16, sy + 16)), (x * 32 + (q % 2) * 16, y * 32 + (q // 2) * 16))
    x0, y0, x1, y1 = crop
    box = (x0 * 32, y0 * 32, x1 * 32, y1 * 32)
    half(low.crop(box)).save(out / f'{name}.png', optimize=True)
    half(high.crop(box)).save(out / f'{name}-hi.png', optimize=True)


render(6, (3, 8, 16, 26), 'int-centro')  # Centro Pokémon de ejemplo del kit (con mostrador de tienda)
render(5, (3, 3, 16, 14), 'int-casa')    # casa de ejemplo del kit (dos habitaciones)

# Personajes: hojas de 4x4 fotogramas (abajo, izquierda, derecha, arriba).
chars = G / 'Characters'
for n, name in [('BW071', 'npc-enfermera'), ('BW070', 'npc-dependiente'), ('BW053', 'npc-chica'), ('BW063', 'npc-montanero'),
                ('BW015', 'npc-senora'), ('BW021', 'npc-abuelo'), ('BW017', 'npc-chico'), ('BW009', 'npc-joven'), ('BW003', 'npc-nino')]:
    half(Image.open(chars / f'{n}.png')).save(out / f'{name}.png', optimize=True)
