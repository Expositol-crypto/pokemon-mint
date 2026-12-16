"""Edificios, interiores (gimnasio, cueva, laboratorio), obstáculos y personajes de la historia,
del kit "Pokémon Essentials BW" (Klein Studio). Igual que extract_interiors.py: no se ejecuta en la CI.
Uso: python3 -I scripts/assets/extract_world.py <carpeta del kit Essentials-BW> public/assets/bw
"""
import runpy
import sys
from pathlib import Path

import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
# Reutiliza el lector de mapas de extract_interiors.py (que de paso vuelve a generar sus imágenes, iguales).
sys.argv = [sys.argv[0], str(src), str(out)]
ns = runpy.run_path(str(Path(__file__).with_name('extract_interiors.py')), run_name='lib')
load, attr, text, table, find, half, tilesets, render = (ns[k] for k in ('load', 'attr', 'text', 'table', 'find', 'half', 'tilesets', 'render'))
D, G = src / 'Data', src / 'Graphics'


def building(mapno, x0, y0, x1, y1, name, skip=lambda t: False):
    """Las capas altas de un edificio de un mapa del kit (sin el suelo), a 16 px por casilla."""
    m = load(open(D / ('Map%03d.rxdata' % mapno), 'rb'))
    ts = tilesets[attr(m, 'tileset_id')]
    tiles = Image.open(find(G / 'Tilesets', text(attr(ts, 'tileset_name')))).convert('RGBA')
    xs, ys, zs, data = table(attr(m, 'data'))
    im = Image.new('RGBA', ((x1 - x0 + 1) * 32, (y1 - y0 + 1) * 32), (0, 0, 0, 0))
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            for z in range(1, zs):
                t = data[x + y * xs + z * xs * ys]
                if t < 384 or skip(t):
                    continue
                i = t - 384
                im.alpha_composite(tiles.crop(((i % 8) * 32, (i // 8) * 32, (i % 8) * 32 + 32, (i // 8) * 32 + 32)), ((x - x0) * 32, (y - y0) * 32))
    half(im).save(out / f'{name}.png', optimize=True)


# Gimnasio y Centro Pokémon de Ciudad Lila (mapa 4). Los árboles que tapan las esquinas del gimnasio se quitan.
building(4, 10, 5, 16, 13, 'obj-gym', skip=lambda t: 640 <= t < 672)
building(4, 14, 19, 20, 27, 'obj-center')

# Interiores: gimnasio, cueva y laboratorio.
render(7, (0, 0, 20, 15), 'int-gym')
render(9, (6, 6, 25, 22), 'int-cave')
render(3, (0, 0, 24, 15), 'int-lab')

chars = G / 'Characters'
# Obstáculos (4x4 fotogramas de 32 px -> 16 px): árbol que se corta y roca que se rompe.
for n, name in [('Object tree 1', 'obj-bush'), ('Object rock', 'obj-rock')]:
    half(Image.open(chars / f'{n}.png')).save(out / f'{name}.png', optimize=True)
# Surf: el protagonista sobre su Pokémon (4x4 fotogramas de 64 px -> 32 px).
for n, name in [('boy_surf_offset', 'hero-surf'), ('girl_surf_offset', 'heroine-surf')]:
    half(Image.open(chars / f'{n}.png')).save(out / f'{name}.png', optimize=True)

# Personajes de la historia y entrenadores (4x4 fotogramas).
for n, name in [
    ('BW062', 'npc-abuela'), ('BW058', 'npc-profesora'), ('BW087', 'npc-rival'), ('BW096', 'npc-holo'), ('BW096a', 'npc-holo2'),
    ('BW100', 'npc-tasador'), ('BW117', 'npc-lacre'), ('BW123', 'npc-ambar'), ('BW126', 'npc-ferrea'), ('BW114', 'npc-velo'),
    ('BW124', 'npc-umbria'), ('BW112', 'npc-draco'), ('BW113', 'npc-prodigio'), ('BW065', 'npc-guardia'), ('BW045', 'npc-ejecutivo'),
    ('BW049', 'npc-l1'), ('BW103', 'npc-l2'), ('BW080', 'npc-l3'), ('BW064', 'npc-l4'), ('BW079', 'npc-l5'), ('BW050', 'npc-l6'),
    ('BW055', 'npc-l7'), ('BW057', 'npc-l8'), ('BW039', 'npc-l9'), ('BW037', 'npc-l10'), ('BW085', 'npc-l11'), ('BW111', 'npc-l12'),
    ('BW095', 'npc-l13'), ('BW077', 'npc-l14'),
    ('BW072', 'npc-t1'), ('BW078', 'npc-t2'), ('BW060', 'npc-t3'), ('BW044', 'npc-t4'), ('BW052', 'npc-t5'), ('BW040', 'npc-t6'),
    ('BW102', 'npc-t7'), ('BW048', 'npc-t8'), ('BW098', 'npc-t9'), ('BW066', 'npc-t10'),
]:
    im = Image.open(chars / f'{n}.png')
    assert im.size == (272, 288), (n, im.size)
    half(im).save(out / f'{name}.png', optimize=True)

# Cuevas: casillas sueltas de la cueva del kit (pared, pared con su borde de abajo y suelo) para dibujarlas como las rutas.
cave = Image.open(out / 'int-cave.png').convert('RGBA')
tiles = Image.new('RGBA', (48, 16))
for i, (tx, ty) in enumerate([(4, 0), (4, 2), (1, 14)]):
    tiles.paste(cave.crop((tx * 16, ty * 16, tx * 16 + 16, ty * 16 + 16)), (i * 16, 0))
tiles.save(out / 'cave.png', optimize=True)
for f in ('int-cave.png', 'int-cave-hi.png'):
    (out / f).unlink()
