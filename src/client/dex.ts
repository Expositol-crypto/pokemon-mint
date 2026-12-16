// Pokédex completa (public/data/dex.json, generada con scripts/data/build_dex.ts). Se descarga al empezar a jugar.
export interface DexSpecies {
  num: number; name: string; types: string[]; stats: Record<string, number>; abilities: string[];
  prevo: string | null; evos: { id: string; type: string; level: number | null; item: string | null; cond: string | null }[];
  level: [number, string][]; tm: string[]; flavor: string; capture: number; height: number; weight: number;
}
export interface DexMove { name: string; type: string; cat: 'Physical' | 'Special' | 'Status'; power: number; acc: number; pp: number; target: string; desc: string }
export interface DexData { species: Record<string, DexSpecies>; moves: Record<string, DexMove> }

let data: DexData | null = null;
let loading: Promise<DexData> | null = null;

export function loadDex(): Promise<DexData> {
  if (data) return Promise.resolve(data);
  loading ??= fetch(`${import.meta.env.BASE_URL}data/dex.json`).then((r) => r.json()).then((d: DexData) => (data = d));
  return loading;
}
export const dex = () => data;

/** Ids de especie ordenados por número de Pokédex. */
export function dexOrder(d: DexData): string[] {
  return Object.keys(d.species).sort((a, b) => d.species[a].num - d.species[b].num);
}

// Tabla de tipos (multiplicador del atacante contra el defensor) para las pistas de eficacia.
const CHART: Record<string, Record<string, number>> = {
  Normal: { Rock: 0.5, Ghost: 0, Steel: 0.5 },
  Fire: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 2, Bug: 2, Rock: 0.5, Dragon: 0.5, Steel: 2 },
  Water: { Fire: 2, Water: 0.5, Grass: 0.5, Ground: 2, Rock: 2, Dragon: 0.5 },
  Electric: { Water: 2, Electric: 0.5, Grass: 0.5, Ground: 0, Flying: 2, Dragon: 0.5 },
  Grass: { Fire: 0.5, Water: 2, Grass: 0.5, Poison: 0.5, Ground: 2, Flying: 0.5, Bug: 0.5, Rock: 2, Dragon: 0.5, Steel: 0.5 },
  Ice: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 0.5, Ground: 2, Flying: 2, Dragon: 2, Steel: 0.5 },
  Fighting: { Normal: 2, Ice: 2, Poison: 0.5, Flying: 0.5, Psychic: 0.5, Bug: 0.5, Rock: 2, Ghost: 0, Dark: 2, Steel: 2, Fairy: 0.5 },
  Poison: { Grass: 2, Poison: 0.5, Ground: 0.5, Rock: 0.5, Ghost: 0.5, Steel: 0, Fairy: 2 },
  Ground: { Fire: 2, Electric: 2, Grass: 0.5, Poison: 2, Flying: 0, Bug: 0.5, Rock: 2, Steel: 2 },
  Flying: { Electric: 0.5, Grass: 2, Fighting: 2, Bug: 2, Rock: 0.5, Steel: 0.5 },
  Psychic: { Fighting: 2, Poison: 2, Psychic: 0.5, Dark: 0, Steel: 0.5 },
  Bug: { Fire: 0.5, Grass: 2, Fighting: 0.5, Poison: 0.5, Flying: 0.5, Psychic: 2, Ghost: 0.5, Dark: 2, Steel: 0.5, Fairy: 0.5 },
  Rock: { Fire: 2, Ice: 2, Fighting: 0.5, Ground: 0.5, Flying: 2, Bug: 2, Steel: 0.5 },
  Ghost: { Normal: 0, Psychic: 2, Ghost: 2, Dark: 0.5 },
  Dragon: { Dragon: 2, Steel: 0.5, Fairy: 0 },
  Dark: { Fighting: 0.5, Psychic: 2, Ghost: 2, Dark: 0.5, Fairy: 0.5 },
  Steel: { Fire: 0.5, Water: 0.5, Electric: 0.5, Ice: 2, Rock: 2, Steel: 0.5, Fairy: 2 },
  Fairy: { Fire: 0.5, Fighting: 2, Poison: 0.5, Dragon: 2, Dark: 2, Steel: 0.5 },
};
export function effectiveness(moveType: string, defTypes: string[]): number {
  return defTypes.reduce((m, t) => m * (CHART[moveType]?.[t] ?? 1), 1);
}
export const TYPE_COLORS: Record<string, number> = {
  Normal: 0xa8a878, Fire: 0xf08030, Water: 0x6890f0, Electric: 0xf8d030, Grass: 0x78c850, Ice: 0x98d8d8, Fighting: 0xc03028,
  Poison: 0xa040a0, Ground: 0xe0c068, Flying: 0xa890f0, Psychic: 0xf85888, Bug: 0xa8b820, Rock: 0xb8a038, Ghost: 0x705898,
  Dragon: 0x7038f8, Dark: 0x705848, Steel: 0xb8b8d0, Fairy: 0xee99ac,
};
