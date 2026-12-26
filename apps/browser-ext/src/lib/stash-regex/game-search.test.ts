// @layer unit. S33 R15: the game's search model on inline item blocks: per-line case-insensitive matching, AND-ed space terms, quote-wrapping only at both ends, and the universal header lines every item prints.
import { describe, expect, it } from 'vitest';
import { gameSearchMatches, renderItemBlock, UNIVERSAL_LINES } from './game-search.ts';

const goldenOil = renderItemBlock({
  itemClass: 'Stackable Currency',
  rarity: 'Currency',
  name: 'Golden Oil',
  properties: ['Stack Size: 3/10'],
  description: [],
  flavour: ['"Most people only have one"'],
  note: 'Note: ~b/o 20 chaos',
});

describe('gameSearchMatches', () => {
  it('case-insensitive per line, a space ANDs terms, a pattern is quote-wrapped only when it starts and ends with a quote, and Item Class and Rarity lines are universal', () => {
    // Case-insensitive, one line at a time: anchors bind to a line, nothing spans two lines.
    expect(gameSearchMatches('GOLDEN', goldenOil)).toBe(true);
    expect(gameSearchMatches('^golden oil$', goldenOil)).toBe(true);
    expect(gameSearchMatches('^oil$', goldenOil)).toBe(false);
    expect(gameSearchMatches('currency.*golden', goldenOil)).toBe(false);

    // An unquoted space splits AND-ed terms, each free to match its own line; one missing term fails the query.
    expect(gameSearchMatches('oil golden', goldenOil)).toBe(true);
    expect(gameSearchMatches('currency golden', goldenOil)).toBe(true);
    expect(gameSearchMatches('golden mirror', goldenOil)).toBe(false);
    expect(gameSearchMatches('"oil golden"', goldenOil)).toBe(false);
    expect(gameSearchMatches('"golden oil"', goldenOil)).toBe(true);

    // A leading quote alone is part of the term (flavour text opens with one), never stripped.
    expect(gameSearchMatches('"most', goldenOil)).toBe(true);
    expect(gameSearchMatches('"most', ['most people only have one'])).toBe(false);
    expect(gameSearchMatches('', goldenOil)).toBe(false);
    expect(gameSearchMatches('(', goldenOil)).toBe(false);

    // The block opens with the Item Class and Rarity lines, so `ac` (Sta-ck-able) lights every item, and both lines
    // are in the universal set every pattern must miss.
    expect(goldenOil.slice(0, 3)).toEqual([
      'item class: stackable currency',
      'rarity: currency',
      'golden oil',
    ]);
    expect(gameSearchMatches('ac', goldenOil)).toBe(true);
    expect(UNIVERSAL_LINES).toEqual(
      expect.arrayContaining([
        'item class: stackable currency',
        'item class: divination cards',
        'item class: map fragments',
        'rarity: currency',
        'rarity: divination card',
        'rarity: normal',
        '--------',
        'level: 9999',
        'note: ~b/o 1 chaos',
      ]),
    );
  });
});
