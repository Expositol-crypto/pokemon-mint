"""Hierba alta de cada estación (tallgrass-winter/autumn/spring.png) a partir de tallgrass.png.

Se lleva al tono de la hierba de esa estación (grass-<estación>.png), con la misma proporción de saturación y
brillo que hay entre la hierba de verano y la de esa estación. Así la hierba alta pega con el suelo de cada ruta
(dorada en otoño, escarchada en invierno). Uso: python3 scripts/assets/season_tallgrass.py
"""
import colorsys
from pathlib import Path

from PIL import Image

BW = Path(__file__).resolve().parents[2] / 'public' / 'assets' / 'bw'


def mean_hsv(path: Path):
    im = Image.open(path).convert('RGBA')
    px = [p for p in im.get_flattened_data() if p[3] > 0]
    r = sum(p[0] for p in px) / len(px) / 255
    g = sum(p[1] for p in px) / len(px) / 255
    b = sum(p[2] for p in px) / len(px) / 255
    return colorsys.rgb_to_hsv(r, g, b)


# Retoque a ojo: el otoño más dorado y el invierno más pálido (escarcha), para que se distinga del suelo.
TWEAK = {'winter': (0.75, 1.12), 'autumn': (1.6, 1.0), 'spring': (1.1, 1.05)}


def main():
    base = mean_hsv(BW / 'grass.png')
    tall_h = mean_hsv(BW / 'tallgrass.png')[0]
    tall = Image.open(BW / 'tallgrass.png').convert('RGBA')
    for season in ('winter', 'autumn', 'spring'):
        h, s, v = mean_hsv(BW / f'grass-{season}.png')
        dh, ks, kv = h - tall_h, s / base[1] * TWEAK[season][0], v / base[2] * TWEAK[season][1]
        out = Image.new('RGBA', tall.size)
        for i, (r, g, b, a) in enumerate(tall.get_flattened_data()):
            if a == 0:
                out.putpixel((i % tall.width, i // tall.width), (0, 0, 0, 0))
                continue
            ph, ps, pv = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            nr, ng, nb = colorsys.hsv_to_rgb((ph + dh) % 1, min(1, ps * ks), min(1, pv * kv))
            out.putpixel((i % tall.width, i // tall.width), (round(nr * 255), round(ng * 255), round(nb * 255), a))
        out.save(BW / f'tallgrass-{season}.png')
        print(f'tallgrass-{season}.png')


if __name__ == '__main__':
    main()
