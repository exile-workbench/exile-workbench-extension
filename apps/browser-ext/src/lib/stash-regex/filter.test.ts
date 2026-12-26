// @layer module. S33 R16, AC14, AC15: buildCategoryFilter's output run through gameSearchMatches over the full Ctrl+C block of every item of the recorded oils, scarabs and divination-card tabs in both scopes (the built tables, read from disk; skipped by name where a vendor/ submodule is not filled, failed where a tracked recorded source is missing or changed), and the split at the field length on an inline tab.
import { join } from 'node:path';
import { readFixture } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arrayAt,
  isRecord,
  isStringArray,
  ordinal,
  stringAt,
} from '../../../build/game-data/json-shape.ts';
import { VENDOR_FILES } from '../../../build/game-data/make.ts';
import { readFlavours } from '../../../build/game-data/poe2.ts';
import {
  buildGameDataInMemory,
  readRepoBytes,
  repoRoot,
  vendorFilled,
} from '../../../test/game-data.ts';
import { createGameData } from '../../worker/game-data.ts';
import type { ItemDb } from '../game-data/tables.ts';
import {
  buildCategoryFilter,
  prepareStashRegexData,
  type AvoidScope,
  type CategoryFilter,
  type StashRegexData,
} from './filter.ts';
import {
  FIELD_LENGTH,
  gameSearchMatches,
  renderItemBlock,
  UNIVERSAL_LINES,
} from './game-search.ts';

type Tab = {
  readonly slug: 'oils' | 'scarabs' | 'divination-cards';
  readonly itemClass: string;
  readonly rarity: string;
  readonly stack: string;
  readonly floor: number;
};
const OILS = {
  slug: 'oils',
  itemClass: 'Stackable Currency',
  rarity: 'Currency',
  stack: '3/10',
  floor: 10,
} as const satisfies Tab;
const SCARABS = {
  slug: 'scarabs',
  itemClass: 'Map Fragments',
  rarity: 'Normal',
  stack: '2/10',
  floor: 10,
} as const satisfies Tab;
const CARDS = {
  slug: 'divination-cards',
  itemClass: 'Divination Cards',
  rarity: 'Divination Card',
  stack: '3/8',
  floor: 20,
} as const satisfies Tab;
const TABS = [OILS, SCARABS, CARDS] as const;
const SCOPES = ['tab', 'game'] as const satisfies readonly AvoidScope[];
const MAP_DEVICE = 'can be used in a personal map device to add modifiers to a map.';

const parse = (text: string): unknown => {
  const result = parseJsonText(text);
  if (!result.ok) {
    throw new Error(`filter.test: unparsable JSON. Fix: re-copy the file.`);
  }
  return result.value;
};

/** A recorded poe.ninja exchange tab: names most valuable first, and the selection at the tab's floor. */
const loadTab = (tab: Tab): { names: readonly string[]; selected: ReadonlySet<string> } => {
  const raw = parse(readFixture(`apps/browser-ext/test/fixtures/ninja/${tab.slug}.json`));
  const root = isRecord(raw) ? raw : {};
  const value = new Map(
    arrayAt(root, 'lines')
      .filter(isRecord)
      .map((l) => [stringAt(l, 'id') ?? '', Number(l['primaryValue'])]),
  );
  const items = arrayAt(root, 'items')
    .filter(isRecord)
    .map((i) => ({
      name: stringAt(i, 'name') ?? '',
      chaos: value.get(stringAt(i, 'id') ?? '') ?? 0,
    }))
    .toSorted((a, b) => b.chaos - a.chaos);
  return {
    names: items.map((i) => i.name),
    selected: new Set(items.filter((i) => i.chaos >= tab.floor).map((i) => i.name)),
  };
};

/** The lines a pattern lights, each read as an item of one line (one aggregate call first: most patterns hit none). */
const litLines = (pattern: string, lines: readonly string[]): readonly string[] =>
  gameSearchMatches(pattern, lines) ? lines.filter((l) => gameSearchMatches(pattern, [l])) : [];

/** The full Ctrl+C block of one item of the tab, from the item db (name, its lines as flavour, its avoid-only block). */
const blockOf = (db: ItemDb, tab: Tab, name: string): readonly string[] => {
  const entry = db[name];
  return renderItemBlock({
    itemClass: tab.itemClass,
    rarity: tab.rarity,
    name,
    properties: [`Stack Size: ${tab.stack}`],
    description: entry?.a ?? [],
    flavour: entry?.t ?? [],
    note: 'Note: ~b/o 20 chaos',
  });
};

/** AC14 over one output: what it lights that it must not. Empty arrays everywhere = the check passes. */
const ac14Findings = (args: {
  readonly filter: CategoryFilter;
  readonly db: ItemDb;
  readonly tab: Tab;
  readonly names: readonly string[];
  readonly selected: ReadonlySet<string>;
  readonly corpus: readonly string[] | undefined;
}): Record<string, readonly string[]> => {
  const { filter, db, tab } = args;
  const wanted = new Set([...args.selected].map((n) => n.toLowerCase()));
  const lights = (lines: readonly string[]): boolean =>
    filter.parts.some((p) => gameSearchMatches(p.pattern, lines));
  const classes = new Set([...wanted].map((n) => db[n]?.c));
  const population = [
    ...new Set([
      ...args.names.map((n) => n.toLowerCase()),
      ...Object.keys(db).filter((n) => classes.has(db[n]?.c)),
    ]),
  ].filter((n) => !wanted.has(n));
  const named = new Set(filter.inseparable.map((i) => i.unselected));
  const wantedLines = new Set([...wanted].flatMap((n) => blockOf(db, tab, n)));
  return {
    unlitSelected: [...wanted].filter((n) => !lights(blockOf(db, tab, n))),
    strayUnnamed: population.filter((n) => !named.has(n) && lights(blockOf(db, tab, n))),
    namedWithoutSharedLine: filter.inseparable
      .filter((i) => !blockOf(db, tab, i.unselected).includes(i.line) || !wantedLines.has(i.line))
      .map((i) => i.unselected),
    universal: filter.parts.flatMap((p) => litLines(p.pattern, UNIVERSAL_LINES)),
    corpus: filter.parts.flatMap((p) =>
      litLines(
        p.pattern,
        (args.corpus ?? []).filter((l) => !wantedLines.has(l)),
      ),
    ),
    mapDevice: filter.parts.flatMap((p) => litLines(p.pattern, [MAP_DEVICE])),
    overField: filter.parts.filter((p) => p.overBudget).map((p) => p.pattern),
  };
};

const CLEAN = {
  unlitSelected: [],
  strayUnnamed: [],
  namedWithoutSharedLine: [],
  universal: [],
  corpus: [],
  mapDevice: [],
  overField: [],
} as const;

const PRESENT = vendorFilled();

type Loaded = { readonly data: StashRegexData; readonly corpus: readonly string[] };

// vendor/ is a submodule: a checkout that has not filled it skips this block by name. The recorded sources are tracked:
// a missing or changed one fails buildGameDataInMemory.
describe.skipIf(!PRESENT)('buildCategoryFilter', () => {
  const loaded: { value?: Loaded } = {};
  beforeAll(async () => {
    const built = await buildGameDataInMemory();
    const output = (name: string): unknown => parse(built.output(name) ?? 'null');
    const corpus = output('noise-corpus.json');
    const noiseCorpus = isStringArray(corpus) ? corpus : [];
    // The worker's own reader over the built files: what the page gets.
    const data = await createGameData({
      url: (file) => file,
      fetch: async (file) =>
        await Promise.resolve(new Response(typeof file === 'string' ? built.output(file) : null)),
    }).stash();
    loaded.value = { data, corpus: noiseCorpus };
  });
  const get = (): Loaded => {
    if (loaded.value === undefined) {
      throw new Error('filter.test: the tables did not load. Fix: see beforeAll.');
    }
    return loaded.value;
  };

  it('on the oils, scarabs and divination card tabs in scopes tab and game, exactNames answers when the names fit, no output lights an unselected item of its category through gameSearchMatches over the full Ctrl+C block, under game no corpus line is hit, the scarab tab never takes a term from Map Device, and two cards printing one line are named', () => {
    const { data, corpus } = get();
    const db = data.itemDb;
    const scarabs = loadTab(SCARABS);
    expect(
      scarabs.names.filter((n) => db[n.toLowerCase()]?.t.includes(MAP_DEVICE) !== true),
    ).toEqual([]);

    for (const tab of TABS) {
      const { names, selected } = loadTab(tab);
      expect(selected.size).toBeGreaterThan(0);
      expect(selected.size).toBeLessThan(names.length);
      for (const scope of SCOPES) {
        const filter = buildCategoryFilter({ names, selected, scope, data });
        const findings = ac14Findings({
          filter,
          db,
          tab,
          names,
          selected,
          corpus: scope === 'game' ? corpus : undefined,
        });
        expect({ tab: tab.slug, scope, ...findings }).toEqual({ tab: tab.slug, scope, ...CLEAN });
        // exactNames: six oils fit the field as anchored whole names; 95 cards do not.
        const exact = [...selected]
          .map((n) => `^${n.toLowerCase()}$`)
          .toSorted(ordinal)
          .join('|');
        const fits = exact.length <= FIELD_LENGTH;
        expect({
          tab: tab.slug,
          scope,
          fits,
          parts: filter.parts.length,
          exact: filter.parts[0]?.exact,
        }).toEqual({
          tab: tab.slug,
          scope,
          fits,
          parts: fits ? 1 : filter.parts.length,
          exact: fits,
        });
      }
    }

    // Six oils fit the field: exactNames answers with the anchored whole names, readable and exact.
    const oils = loadTab(OILS);
    expect(buildCategoryFilter({ ...oils, scope: 'game', data }).parts.map((p) => p.exact)).toEqual(
      [true],
    );

    // "Brush, Paint and Palette" rewards "The Artist" and prints its name: no regex separates the two, so it is named.
    const cards = loadTab(CARDS);
    const artist = buildCategoryFilter({
      names: cards.names,
      selected: new Set(['The Artist']),
      scope: 'tab',
      data,
    });
    expect(artist.parts.map((p) => p.pattern)).toEqual(['"^the artist$"']);
    expect(artist.inseparable).toEqual([
      { selected: 'the artist', unselected: 'brush, paint and palette', line: 'the artist' },
    ]);
    expect(
      ac14Findings({
        filter: artist,
        db,
        tab: CARDS,
        names: cards.names,
        selected: new Set(['The Artist']),
        corpus: undefined,
      }),
    ).toEqual(CLEAN);
  });

  // PoB lists 32 names with two or more flavours, and a copy prints one: a term out of the other misses the item.
  it.each(['Windshriek', "Malachai's Awakening"])(
    '%s is lit whichever of its flavours the copy prints, in twelve selections of its class',
    (unique) => {
      const { data } = get();
      const db = data.itemDb;
      const lua = new TextDecoder().decode(readRepoBytes(join(repoRoot(), VENDOR_FILES.flavour)));
      const flavours = readFlavours(lua)[unique] ?? [];
      const name = unique.toLowerCase();
      const names = Object.keys(db)
        .filter((n) => db[n]?.c === db[name]?.c)
        .toSorted(ordinal);
      expect(flavours.length).toBeGreaterThan(1);

      const unlit = Array.from({ length: 12 }, (_, seed) => {
        const selected = new Set([name, ...names.filter((_n, at) => (at * 7 + seed) % 12 < 5)]);
        const { parts } = buildCategoryFilter({ names, selected, scope: 'tab', data });
        return flavours.filter(
          (text) => !parts.some((p) => gameSearchMatches(p.pattern, [name, ...text])),
        );
      });

      expect(unlit.flat()).toEqual([]);
    },
  );
});

// An inline tab where only the anchored whole name separates an item: a selected name's every substring, start and end
// is printed by an unselected item ("<name> extra", "old <name>"), so twelve names need more than one field.
const SELECTED = [
  'quintessence of the northern lights',
  'orb of (tier 1.5) mastery [rare]+',
  'chronicle of the unbroken circle',
  'reliquary key of the forgotten vault',
  'lantern of the drowned cartographer',
  'sigil of the hollow crown regent',
  'emblem of the sundered tide keeper',
  'fragment of the ashen star chorus',
  'tablet of the winding silver road',
  'relic of the shattered ember throne',
  'charm of the whispering glass ridge',
  'shard of the eternal frost warden',
] as const;
const SYNTHETIC = {
  slug: 'oils',
  itemClass: 'Synthetic',
  rarity: 'Normal',
  stack: '1/10',
  floor: 0,
} as const satisfies Tab;

const syntheticData = (): {
  data: StashRegexData;
  names: readonly string[];
  corpus: readonly string[];
} => {
  const names = SELECTED.flatMap((n) => [n, `${n} extra`, `old ${n}`]);
  const itemDb: ItemDb = Object.fromEntries(
    names.map((n) => [n, { c: 'Synthetic', t: [], a: [] }]),
  );
  const corpus = [...SELECTED, 'a line about the northern lights', 'the hollow crown is empty'];
  return {
    data: prepareStashRegexData({ itemDb, noiseCorpus: corpus }),
    names,
    corpus,
  };
};

describe('buildCategoryFilter', () => {
  it('a 12-item selection over 250 characters splits into numbered parts each within the field and each passing the AC14 check', () => {
    const { data, names, corpus } = syntheticData();
    const selected = new Set<string>(SELECTED);
    expect(SELECTED.map((n) => `^${n}$`).join('|').length).toBeGreaterThan(FIELD_LENGTH);

    for (const scope of SCOPES) {
      const filter = buildCategoryFilter({ names, selected, scope, data });

      expect(filter.parts.length).toBeGreaterThan(1);
      expect(filter.parts.map((p) => p.part)).toEqual(filter.parts.map((_, at) => at + 1));
      expect(filter.parts.flatMap((p) => p.names)).toEqual([...SELECTED]);
      expect(filter.parts.filter((p) => p.pattern.length > FIELD_LENGTH)).toEqual([]);
      // A regex meta character in a name is escaped, so the name still matches itself.
      expect(
        filter.parts.some((p) =>
          p.pattern.includes('orb of \\(tier 1\\.5\\) mastery \\[rare\\]\\+'),
        ),
      ).toBe(true);
      for (const part of filter.parts) {
        const one: CategoryFilter = { ...filter, parts: [part] };
        const unlit = part.names.filter((n) => !gameSearchMatches(part.pattern, [n]));
        expect({ scope, part: part.part, unlit }).toEqual({ scope, part: part.part, unlit: [] });
        expect(
          ac14Findings({
            filter: one,
            db: data.itemDb,
            tab: SYNTHETIC,
            names,
            selected,
            corpus: scope === 'game' ? corpus : undefined,
          }),
        ).toEqual({
          ...CLEAN,
          unlitSelected: [...selected].filter((n) => !part.names.includes(n)),
        });
      }
    }
  });
});
