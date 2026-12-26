// @layer unit. S33 Task 3 (R20): what the noise corpus takes from each of its sources, on inline inputs.
import { describe, expect, it } from 'vitest';
import type { GameItems } from './items.ts';
import { buildNoiseCorpus, readNoiseExtra } from './noise.ts';

const NO_ITEMS = {
  classHelp: {},
  help: [],
  uniqueFlavour: {},
  items: [],
} as const satisfies GameItems;

describe('buildNoiseCorpus', () => {
  it("holds GGG's mod texts, APT's names and unique bases, the item db's names and own text, the recorded reward and help lines and the boilerplate, lower-cased, distinct and sorted", () => {
    const corpus = buildNoiseCorpus({
      fallback: { result: [{ id: 'explicit', entries: [{ id: 'x', text: '+# to Strength' }] }] },
      items: [{ name: 'Starforge', namespace: 'UNIQUE', unique: { base: 'Infernal Sword' } }],
      game: {
        ...NO_ITEMS,
        help: ['Pack Density: #'],
        items: [{ n: 'A Card', c: 'DivinationCard', t: [], a: ['Jewellery of Farrul'] }],
      },
      itemDb: {
        'abyss scarab': { c: 'MapFragment', t: ['forged in stars'], a: [] },
        starforge: { c: 'Two Hand Sword', t: [], a: ['(400-500)% increased physical damage'] },
      },
      extra: [],
    });

    const wanted = [
      '+# to strength',
      'starforge',
      'infernal sword',
      'abyss scarab',
      'forged in stars',
      'jewellery of farrul',
      'pack density: #',
      'item class:',
    ];
    expect(wanted.filter((l) => !corpus.includes(l))).toEqual([]);
    // A unique's mods are in GGG's texts with `#` for the roll: a rolled twin only lengthens a term.
    expect(corpus).not.toContain('(400-500)% increased physical damage');
    expect(corpus.filter((l) => l === 'starforge')).toHaveLength(1);
    expect(corpus).toEqual(corpus.toSorted((a, b) => Number(a > b) - Number(a < b)));
  });
});

describe('buildNoiseCorpus with the recorded supplement', () => {
  it('merges the supplement lines lower-cased, trimmed, de-duplicated and in ordinal order', () => {
    const corpus = buildNoiseCorpus({
      fallback: { result: [] },
      items: [{ name: 'Starforge', namespace: 'UNIQUE' }],
      game: NO_ITEMS,
      itemDb: {},
      extra: [' Fathom Screamer', 'starforge', 'STARFORGE', '10021', 'fathom screamer'],
    });

    expect(corpus.filter((l) => ['10021', 'fathom screamer', 'starforge'].includes(l))).toEqual([
      '10021',
      'fathom screamer',
      'starforge',
    ]);
    expect(corpus).toEqual([...new Set(corpus)].toSorted((a, b) => Number(a > b) - Number(a < b)));
  });

  it('readNoiseExtra takes a list of strings and refuses anything else', () => {
    expect(readNoiseExtra(['rooster fiend'])).toEqual(['rooster fiend']);
    expect(() => readNoiseExtra({ 'rooster fiend': 1 })).toThrow(/noise-extra\.json/u);
    expect(() => readNoiseExtra(['ok', 3])).toThrow(/noise-extra\.json/u);
  });
});
