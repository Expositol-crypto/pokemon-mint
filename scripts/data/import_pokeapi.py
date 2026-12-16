#!/usr/bin/env python3
"""Importa de PokéAPI (BSD-3) los datos que no trae Pokémon Showdown:
nombres en español, ratio de captura, experiencia base, curva de crecimiento,
descripción de la Pokédex y tabla de experiencia.

Uso: python3 scripts/data/import_pokeapi.py <carpeta con los CSV de PokéAPI>
Los CSV están en https://github.com/PokeAPI/pokeapi/tree/master/data/v2/csv
Escribe content/data/*.json (se versionan en el repositorio).
"""
import csv, json, os, re, sys

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', '..', 'content', 'data')
ES = '7'

def rows(name):
    with open(os.path.join(src, name + '.csv'), encoding='utf-8') as f:
        yield from csv.DictReader(f)

def sid(identifier):  # identificador de PokéAPI -> id de Showdown
    return re.sub(r'[^a-z0-9]', '', identifier.lower())

def names(table, key):
    d = {}
    for r in rows(table):
        if r['local_language_id'] == ES:
            d[r[key]] = r['name']
    return d

species_names = names('pokemon_species_names', 'pokemon_species_id')
base_exp = {}
for r in rows('pokemon'):
    if r['is_default'] == '1':
        base_exp[r['species_id']] = int(r['base_experience'] or 0)

flavor = {}
for r in rows('pokemon_species_flavor_text'):
    if r['language_id'] == ES:
        # nos quedamos con la versión más reciente
        if r['species_id'] not in flavor or int(r['version_id']) > flavor[r['species_id']][0]:
            flavor[r['species_id']] = (int(r['version_id']), ' '.join(r['flavor_text'].split()))

species = {}
for r in rows('pokemon_species'):
    i = r['id']
    species[int(i)] = {
        'id': sid(r['identifier']),
        'name': species_names.get(i, r['identifier'].capitalize()),
        'capture': int(r['capture_rate']),
        'baseExp': base_exp.get(i, 64),
        'growth': int(r['growth_rate_id']),
        'genderRate': int(r['gender_rate']),
        'legendary': r['is_legendary'] == '1',
        'mythical': r['is_mythical'] == '1',
        'evolvesFrom': int(r['evolves_from_species_id']) if r['evolves_from_species_id'] else None,
        'chain': int(r['evolution_chain_id']) if r['evolution_chain_id'] else None,
        'flavor': flavor.get(i, (0, ''))[1],
    }

moves = {}
# move_names no trae el identificador: lo sacamos del nombre en inglés
en_moves = {}
for r in rows('move_names'):
    if r['local_language_id'] == '9':
        en_moves[r['move_id']] = r['name']
es_moves = names('move_names', 'move_id')
for mid, en in en_moves.items():
    if mid in es_moves:
        moves[sid(en)] = es_moves[mid]

en_ab = {r['ability_id']: r['name'] for r in rows('ability_names') if r['local_language_id'] == '9'}
es_ab = names('ability_names', 'ability_id')
abilities = {sid(en): es_ab[a] for a, en in en_ab.items() if a in es_ab}

item_ident = {r['id']: r['identifier'] for r in rows('items')}
es_items = names('item_names', 'item_id')
items = {sid(item_ident[i]): n for i, n in es_items.items() if i in item_ident}

en_nat = {r['nature_id']: r['name'] for r in rows('nature_names') if r['local_language_id'] == '9'}
es_nat = names('nature_names', 'nature_id')
natures = {en: es_nat[n] for n, en in en_nat.items() if n in es_nat}

en_types = {r['type_id']: r['name'] for r in rows('type_names') if r['local_language_id'] == '9'}
es_types = names('type_names', 'type_id')
types = {en: es_types[t] for t, en in en_types.items() if t in es_types}

exp = {}
for r in rows('experience'):
    exp.setdefault(r['growth_rate_id'], [0] * 101)[int(r['level'])] = int(r['experience'])

def dump(name, data):
    with open(os.path.join(out, name), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    print(name, len(data))

dump('species.json', species)
# Descripción de cada movimiento en español (la de la versión más reciente).
move_ident = {r['id']: sid(r['identifier']) for r in rows('moves')}
move_desc = {}
for r in rows('move_flavor_text'):
    if r['language_id'] == ES and r['move_id'] in move_ident:
        k = move_ident[r['move_id']]
        if k not in move_desc or int(r['version_group_id']) > move_desc[k][0]:
            move_desc[k] = (int(r['version_group_id']), ' '.join(r['flavor_text'].split()))
dump('move-desc-es.json', {k: v[1] for k, v in sorted(move_desc.items())})

dump('names-es.json', {'moves': moves, 'abilities': abilities, 'items': items, 'natures': natures, 'types': types})
dump('experience.json', exp)
