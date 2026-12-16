// Todo el contenido del juego vive en /content como datos versionados.
// Este módulo es el único punto de entrada: cliente y servidor leen de aquí.
import game from '../../content/game.json';
import pueblo from '../../content/maps/pueblo-barajas.json';
import rutaPrueba from '../../content/encounters/ruta-prueba.json';
import starters from '../../content/species/starters.json';
import es from '../../content/i18n-es.json';

export interface MapData {
  id: string;
  name: string;
  tileSize: number;
  legend: Record<string, string>;
  solid: string[];
  encounterTile: string;
  encounters: string;
  spawn: { x: number; y: number }[];
  rows: string[];
}

export interface EncounterSlot { species: string; weight: number; moves: string[] }
export interface EncounterTable { id: string; name: string; count: number; levels: [number, number]; slots: EncounterSlot[] }
export interface StarterDef { id: string; species: string; moves: string[] }

export const GAME = game;
export const MAPS: Record<string, MapData> = { [pueblo.id]: pueblo as MapData };
export const ENCOUNTERS: Record<string, EncounterTable> = {
  [rutaPrueba.id]: rutaPrueba as EncounterTable,
};
export const STARTERS = starters as { level: number; starters: StarterDef[]; soloPartner: { species: string; moves: string[] } };
export const ES = es as { species: Record<string, string>; moves: Record<string, string>; types: Record<string, string> };

export function tileAt(map: MapData, x: number, y: number): string {
  const row = map.rows[y];
  if (!row || x < 0 || x >= row.length) return 'tree';
  return map.legend[row[x]] ?? 'grass';
}

export function isSolid(map: MapData, x: number, y: number): boolean {
  return map.solid.includes(tileAt(map, x, y));
}

export const speciesName = (id: string) => ES.species[id] ?? id;
export const moveName = (id: string) => ES.moves[id] ?? id;
