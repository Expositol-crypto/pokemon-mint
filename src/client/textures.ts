import Phaser from 'phaser';

// Gráficos provisionales dibujados en código (originales del proyecto).
// Se sustituirán por tilesets libres con créditos, cargados desde /content.
function canvas(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, w, h)!;
  draw(tex.getContext());
  tex.refresh();
}

function px(g: CanvasRenderingContext2D, color: string, x: number, y: number, w = 1, h = 1) {
  g.fillStyle = color; g.fillRect(x, y, w, h);
}

export function makeTiles(scene: Phaser.Scene) {
  canvas(scene, 'tile.grass', 16, 16, (g) => {
    px(g, '#78c850', 0, 0, 16, 16);
    for (const [x, y] of [[2, 3], [9, 5], [5, 11], [13, 12], [12, 2]]) px(g, '#5aa83a', x, y, 1, 2);
  });
  canvas(scene, 'tile.path', 16, 16, (g) => {
    px(g, '#e0c080', 0, 0, 16, 16);
    for (const [x, y] of [[3, 4], [10, 9], [6, 13]]) px(g, '#c8a868', x, y, 2, 1);
  });
  canvas(scene, 'tile.tallgrass', 16, 16, (g) => {
    px(g, '#78c850', 0, 0, 16, 16);
    for (let i = 0; i < 4; i++) {
      const ox = (i % 2) * 8, oy = Math.floor(i / 2) * 8;
      px(g, '#3f8f2a', ox + 1, oy + 2, 2, 6); px(g, '#3f8f2a', ox + 4, oy + 1, 2, 7);
      px(g, '#58b040', ox + 2, oy + 1, 1, 4); px(g, '#58b040', ox + 5, oy, 1, 4);
    }
  });
  canvas(scene, 'tile.tree', 16, 16, (g) => {
    px(g, '#78c850', 0, 0, 16, 16);
    g.fillStyle = '#2f7a2f'; g.beginPath(); g.arc(8, 7, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3f9a3f'; g.beginPath(); g.arc(6, 5, 3, 0, Math.PI * 2); g.fill();
    px(g, '#7a4a20', 7, 12, 2, 4);
  });
  canvas(scene, 'tile.water', 16, 16, (g) => {
    px(g, '#4890e0', 0, 0, 16, 16);
    px(g, '#90c8f8', 2, 4, 4, 1); px(g, '#90c8f8', 9, 10, 4, 1);
  });
  canvas(scene, 'tile.roof', 16, 16, (g) => {
    px(g, '#d04848', 0, 0, 16, 16);
    for (let y = 3; y < 16; y += 4) px(g, '#b03838', 0, y, 16, 1);
  });
  canvas(scene, 'tile.house', 16, 16, (g) => {
    px(g, '#a83030', 0, 0, 16, 2);
    px(g, '#f0e0c0', 0, 2, 16, 14); px(g, '#6890c8', 4, 6, 8, 5); px(g, '#a8c8f0', 5, 7, 2, 2);
  });
  canvas(scene, 'tile.door', 16, 16, (g) => {
    px(g, '#f0e0c0', 0, 0, 16, 16); px(g, '#7a4a20', 4, 3, 8, 13); px(g, '#f0c040', 10, 9, 1, 1);
  });
  canvas(scene, 'tile.flowers', 16, 16, (g) => {
    px(g, '#78c850', 0, 0, 16, 16);
    for (const [x, y, c] of [[3, 3, '#f8f8f8'], [11, 5, '#f85888'], [6, 11, '#f8d030'], [13, 13, '#f8f8f8']] as const) {
      px(g, c, x - 1, y, 3, 1); px(g, c, x, y - 1, 1, 3); px(g, '#f0a000', x, y, 1, 1);
    }
  });
}

/** Personaje de 16x16 con 4 orientaciones (frames 0-3: abajo, arriba, izquierda, derecha). */
export function makeCharacter(scene: Phaser.Scene, key: string, color: number) {
  if (scene.textures.exists(key)) return;
  const c = '#' + color.toString(16).padStart(6, '0');
  const tex = scene.textures.createCanvas(key, 64, 16)!;
  const g = tex.getContext();
  for (let f = 0; f < 4; f++) {
    const o = f * 16;
    px(g, '#00000033', o + 4, 14, 8, 2);           // sombra
    px(g, c, o + 4, 1, 8, 3);                      // gorra
    px(g, '#f8d0a8', o + 5, 4, 6, 4);              // cara
    px(g, c, o + 4, 8, 8, 5);                      // ropa
    px(g, '#303040', o + 5, 13, 2, 2); px(g, '#303040', o + 9, 13, 2, 2); // pies
    if (f === 0) { px(g, '#202020', o + 6, 5, 1, 1); px(g, '#202020', o + 9, 5, 1, 1); }
    if (f === 1) { px(g, c, o + 5, 4, 6, 3); }
    if (f === 2) { px(g, '#202020', o + 5, 5, 1, 1); px(g, c, o + 2, 2, 3, 2); }
    if (f === 3) { px(g, '#202020', o + 10, 5, 1, 1); px(g, c, o + 11, 2, 3, 2); }
  }
  tex.refresh();
  for (let f = 0; f < 4; f++) tex.add(f, 0, f * 16, 0, 16, 16);
}

export const DIR_FRAME = { down: 0, up: 1, left: 2, right: 3 } as const;
