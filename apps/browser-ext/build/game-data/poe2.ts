// The PoE2 twins of the bundled tables (S33 R12, R20): Exiled Exchange 2's stats.ndjson and items.ndjson (APT's PoE2 fork, the same record format) through the PoE1 builders with PoE2's groups and flask categories. Exports buildPoe2Tables, POE2_GAME_DATA_FILES.
import type { BaseTypes, StatsTable } from '../../src/lib/game-data/tables.ts';
import { buildBaseTypes } from './base-types.ts';
import { arrayAt, isRecord, ordinal, stringAt, type JsonRecord } from './json-shape.ts';
import { buildStatsTable } from './stats.ts';

/**
 * The trade groups an item mod can become a PoE2 filter in (EE2's `ModifierType` values that sit on an item): `rune`
 * = a socketed rune or soul core, `desecrated` = a revealed desecrated mod. `sanctum` and `skill` are relic and gem
 * stats, never a PoB item line.
 */
const POE2_GROUPS: readonly string[] = [
  'explicit',
  'implicit',
  'crafted',
  'enchant',
  'fractured',
  'rune',
  'desecrated',
  'pseudo',
] as const;

/** EE2's items.ndjson at the pinned commit: 18 flasks, 12 charms, about 1900 other bases (counted 10.12.2026). */
const POE2_BASES = {
  flaskCategories: ['Flask', 'Charm'],
  floor: { flask: 15, other: 1000 },
} as const;

/** The files the PoE2 tables are written to in data/; the worker reads them on the first PoE2 search only. */
export const POE2_GAME_DATA_FILES = ['poe2-stats.json', 'poe2-base-types.json'] as const;
type Poe2File = (typeof POE2_GAME_DATA_FILES)[number];

const isOptionStat = (stat: unknown): boolean =>
  isRecord(stat) && isRecord(stat['trade']) && stat['trade']['option'] === true;

/** A stat with several trade ids in one mod type: the copy does not tell which one the item carries. */
const isAnyOfStat = (stat: unknown): boolean => {
  const trade = isRecord(stat) ? stat['trade'] : undefined;
  const ids = isRecord(trade) && isRecord(trade['ids']) ? Object.values(trade['ids']) : [];
  return ids.some((list) => Array.isArray(list) && list.length > 1);
};

const isLeftOut = (stat: unknown): boolean => isOptionStat(stat) || isAnyOfStat(stat);

/**
 * EE2's option stats ("Allocates #": 875 notables, each a matcher with its value) search on trade2 as
 * `value.option` (EE2's calculatedStatToFilter), a shape the PoE1 table and query do not carry: they are left out,
 * so such a line lands in `unmatched` and is never searched as a `min`. The same for a stat of several trade ids
 * (our supplement's "#% more Spell Damage" of a staff, wand or focus): the daemon asks for any of them in a count
 * group, the matcher here answers one id and would pick one by luck.
 */
const searchableStats = (records: readonly JsonRecord[]): JsonRecord[] =>
  records.flatMap((record) => {
    const stats = record['stats'];
    if (Array.isArray(stats)) {
      // A wrapper's `resolve.test` is positional: it loses the same members as its stats.
      const keep = stats.map((s) => !isLeftOut(s));
      const kept = stats.filter((_s, i) => keep[i] === true);
      const resolve = isRecord(record['resolve']) ? record['resolve'] : undefined;
      const test = resolve === undefined ? [] : arrayAt(resolve, 'test');
      const trimmed =
        resolve === undefined || test.length === 0
          ? record
          : { ...record, resolve: { ...resolve, test: test.filter((_t, i) => keep[i] === true) } };
      return kept.length === 0 ? [] : [{ ...trimmed, stats: kept }];
    }
    return isLeftOut(record) ? [] : [record];
  });

/**
 * Each base's item class (EE2's `ITEM` records' `craftable.category`), which EE2 tests a class-gated stat against
 * (review T1): base name -> class, sorted.
 */
const classesOf = (items: readonly JsonRecord[]): Readonly<Record<string, string>> => {
  const classes = new Map<string, string>();
  for (const item of items.filter((i) => i['namespace'] === 'ITEM')) {
    const name = stringAt(item, 'name');
    const craftable = item['craftable'];
    const category = isRecord(craftable) ? stringAt(craftable, 'category') : undefined;
    if (name !== undefined && category !== undefined && !classes.has(name)) {
      classes.set(name, category);
    }
  }
  return Object.fromEntries([...classes].toSorted(([a], [b]) => ordinal(a, b)));
};

// One entry of PoB2's Data/FlavourText.lua (a generated file, one `["key"] = value,` per line; PoB's own writes
// `[1] = {` and `key = value,`) and one quoted string.
const ENTRY_START = /^\t(?:\[\d+\] = )?\{$/u;
const NAME = /^\t\t(?:\["name"\]|name) = "((?:[^"\\]|\\.)*)",$/u;
const TEXT_LINE = /^\t\t\t"((?:[^"\\]|\\.)*)",$/u;
const unescapeLua = (s: string): string => s.replace(/\\(.)/gu, '$1');

/**
 * PoB's flavour table (src/Data/FlavourText.lua of vendor/pob1 and vendor/pob2, looked up by `item.title` there):
 * unique name -> the lines of each entry of it. An item prints one entry's text; a name can have several.
 */
export const readFlavours = (
  lua: string,
): Readonly<Record<string, readonly (readonly string[])[]>> => {
  const flavour = new Map<string, string[][]>();
  let name: string | undefined;
  for (const line of lua.split('\n').map((l) => l.replace(/\r$/u, ''))) {
    if (ENTRY_START.test(line)) {
      name = undefined;
      continue;
    }
    const named = NAME.exec(line)?.[1];
    if (named !== undefined) {
      name = unescapeLua(named);
      flavour.set(name, [...(flavour.get(name) ?? []), []]);
      continue;
    }
    const text = TEXT_LINE.exec(line)?.[1];
    if (text !== undefined && name !== undefined) {
      flavour.get(name)?.at(-1)?.push(unescapeLua(text));
    }
  }
  const written = [...flavour]
    .map(([n, texts]) => [n, texts.filter((lines) => lines.length > 0)] as const)
    .filter(([, texts]) => texts.length > 0);
  return Object.fromEntries(written.toSorted(([a], [b]) => ordinal(a, b)));
};

/** Unique name -> its flavour lines, every entry of one name joined (review T4): what a copy may hold, to drop it. */
export const readFlavourText = (lua: string): Readonly<Record<string, readonly string[]>> =>
  Object.fromEntries(
    Object.entries(readFlavours(lua)).map(([name, texts]) => [name, texts.flat()]),
  );

/**
 * EE2's parsed records -> the PoE2 stats table (no recorded GGG list: no `nv` mark), and base types with each base's
 * item class and each unique's flavour lines.
 */
export const buildPoe2Tables = (input: {
  readonly stats: readonly JsonRecord[];
  readonly items: readonly JsonRecord[];
  /** PoB2's Data/FlavourText.lua. */
  readonly flavour: string;
}): Readonly<Record<Poe2File, StatsTable | BaseTypes>> => ({
  'poe2-stats.json': buildStatsTable(searchableStats(input.stats), undefined, POE2_GROUPS),
  'poe2-base-types.json': {
    ...buildBaseTypes(input.items, POE2_BASES),
    classes: classesOf(input.items),
    flavour: readFlavourText(input.flavour),
  },
});
