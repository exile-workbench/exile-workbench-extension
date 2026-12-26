// @layer module. S33 Task 15 (R12, R20): the PoE2 twins of the stats table and base types, built from the vendored Exiled Exchange 2 files through the PoE1 builders. Skips by name where vendor/ee2 is absent.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BaseTypes, StatEntry, StatsTable } from '../../src/lib/game-data/tables.ts';
import { onDisk, readRepoBytes, repoRoot } from '../../test/game-data.ts';
import { parseNdjson } from './json-shape.ts';
import { buildPoe2Tables, readFlavourText } from './poe2.ts';

const EE2 = 'vendor/ee2/renderer/public/data/en';
const read = (file: string): string =>
  new TextDecoder().decode(readRepoBytes(join(repoRoot(), EE2, file)));
const vendored = onDisk(`${EE2}/stats.ndjson`) && onDisk(`${EE2}/items.ndjson`);

const isTable = (v: unknown): v is StatsTable =>
  typeof v === 'object' && v !== null && 'entries' in v && 'maxLines' in v;
const isBases = (v: unknown): v is BaseTypes =>
  typeof v === 'object' && v !== null && 'flask' in v && 'other' in v;

describe("PoB2's flavour table", () => {
  it('reads each named entry of Data/FlavourText.lua into name -> lines, a name seen twice keeping both lists, escapes undone', () => {
    const lua = [
      'return {',
      '\t{',
      '\t\t["id"] = "FourUniqueJewel4",',
      '\t\t["name"] = "Megalomaniac",',
      '\t\t["text"] = {',
      '\t\t\t"If you\'re going to act like you\'re better",',
      '\t\t\t"than everyone else, make sure you are.",',
      '\t\t},',
      '\t},',
      '\t{',
      '\t\t["id"] = "X1",',
      '\t\t["name"] = "Wayfarer",',
      '\t\t["origin"] = "Ezomyte",',
      '\t\t["text"] = {',
      '\t\t\t"\\"I carry neither food nor drink.\\"",',
      '\t\t},',
      '\t},',
      '\t{',
      '\t\t["id"] = "X2",',
      '\t\t["name"] = "Wayfarer",',
      '\t\t["text"] = {',
      '\t\t\t"Second.",',
      '\t\t},',
      '\t},',
      '}',
    ].join('\n');

    expect(readFlavourText(lua)).toEqual({
      Megalomaniac: [
        "If you're going to act like you're better",
        'than everyone else, make sure you are.',
      ],
      Wayfarer: ['"I carry neither food nor drink."', 'Second.'],
    });
  });

  it("reads PoB's own form of the file: numbered entries and bare keys", () => {
    const lua = [
      'return {',
      '\t[1] = {',
      '\t\tid = "UniqueAxe5",',
      '\t\tname = "Jack, the Axe",',
      '\t\ttext = {',
      '\t\t\t"\\"More blood...\\"",',
      '\t\t},',
      '\t},',
      '}',
    ].join('\n');

    expect(readFlavourText(lua)).toEqual({ 'Jack, the Axe': ['"More blood..."'] });
  });
});

describe.runIf(vendored)('PoE2 game data (vendor/ee2)', () => {
  const tables = buildPoe2Tables({
    stats: parseNdjson(read('stats.ndjson'), 'stats.ndjson'),
    items: parseNdjson(read('items.ndjson'), 'items.ndjson'),
    flavour: '',
  });
  const stats = tables['poe2-stats.json'];
  const bases = tables['poe2-base-types.json'];
  const entriesOf = (wording: string): StatEntry[] =>
    isTable(stats) ? stats.entries.filter((e) => e.matchers.some((m) => m.str === wording)) : [];

  it("keeps EE2's rune and desecrated groups, the negation of a reduced wording, and only the ungated stat of an only-type wrapper", () => {
    expect(isTable(stats) && isBases(bases)).toBe(true);
    const ignite = entriesOf('#% increased Ignite Magnitude');
    expect(ignite).toHaveLength(1);
    expect(ignite[0]?.ids['rune']).toEqual(['rune.stat_3791899485']);
    expect(ignite[0]?.ids['desecrated']).toEqual(['desecrated.stat_3791899485']);
    expect(ignite[0]?.matchers).toContainEqual({ str: '#% reduced Ignite Magnitude', neg: 1 });
    // `# to Spirit`: the { rune: 'Body Armour' } stat 2704225257 is dropped, the equipment stat stays.
    expect(entriesOf('# to Spirit').map((e) => e.ids['explicit'])).toEqual([
      ['explicit.stat_3981240776'],
    ]);
    // An option stat (trade2 `value.option`) is left out: "Allocates #" never becomes a `min` filter.
    expect(entriesOf('Allocates Gem Enthusiast')).toEqual([]);
    expect(entriesOf('Allocates #')).toEqual([]);
    // No skill or sanctum group: a gem or relic stat never comes from a PoB item line.
    expect(
      isTable(stats) && stats.entries.some((e) => 'skill' in e.ids || 'sanctum' in e.ids),
    ).toBe(false);
  });

  it('the base types hold the PoE2 jewels and the charms and flasks as flask bases', () => {
    expect(isBases(bases) && bases.other.includes('Sapphire')).toBe(true);
    expect(isBases(bases) && bases.other.includes('Roaring Staff')).toBe(true);
    expect(isBases(bases) && bases.flask.length >= 15).toBe(true);
    expect(isBases(bases) && bases.flask.some((b) => b.endsWith('Charm'))).toBe(true);
  });
});
