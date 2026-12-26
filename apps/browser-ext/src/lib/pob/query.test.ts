// @layer unit. S33 R4 (the query rules): buildItemQuery and buildGemQuery against hand-built items and the old extension's frozen golden output (every gem entry, the non-stat part of every item entry).
import { readFixture } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import type { PobBuild, PobGem } from '@exile-workbench/contracts/browser-ext';
import { beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { buildBaseTypes } from '../../../build/game-data/base-types.ts';
import { parseNdjson } from '../../../build/game-data/json-shape.ts';
import { readRepoBytes, repoRoot } from '../../../test/game-data.ts';
import { foulbornSearch } from '../../../test/golden-builds.ts';
import type { BaseTypes } from '../game-data/tables.ts';
import { resolveSettings, type Settings } from '../settings/settings.ts';
import { parseItemText } from '../stats/item-lines.ts';
import type { StatFilter } from '../stats/types.ts';
import { decodePob } from './decode.ts';
import { buildGemQuery } from './gem-query.ts';
import { buildItemQuery, queryItemOf } from './query.ts';
import { resolveTarget, type ClickTarget, type PageSelect } from './targets.ts';
import { tradeUrl } from './url.ts';
import { parsePobXml } from './xml.ts';

// The golden files are untrusted JSON to this test: read field by field, a missing one fails the read.
const readOwn = (value: object, key: string): unknown => {
  const own: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return own;
};
const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, key)
    ? readOwn(value, key)
    : undefined;
const str = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new Error(`golden: expected a string, got ${typeof value}`);
  }
  return value;
};
const num = (value: unknown): number => {
  if (typeof value !== 'number') {
    throw new Error(`golden: expected a number, got ${typeof value}`);
  }
  return value;
};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

type GoldenEntry = {
  readonly target: unknown;
  readonly url: string | null;
  readonly query: unknown;
};
type Golden = {
  readonly build: PobBuild;
  readonly league: string;
  readonly settings: Settings;
  readonly entries: readonly GoldenEntry[];
};

const loadGolden = async (n: number): Promise<Golden> => {
  const code =
    readFixture(`apps/browser-ext/test/fixtures/pobbin/build${String(n)}.pob.txt`).split('\n')[0] ??
    '';
  const xml = await decodePob(code);
  const build = xml.ok ? parsePobXml(xml.value) : null;
  const golden = parseJsonText(
    readFixture(`apps/browser-ext/test/fixtures/golden/build${String(n)}.golden.json`),
  );
  if (build?.ok !== true || !golden.ok) {
    throw new Error(`build ${String(n)} or its golden file does not read`);
  }
  const entries = list(field(golden.value, 'entries')).map((entry) => {
    const url = field(entry, 'url');
    return {
      target: field(entry, 'target'),
      url: url === null ? null : str(url),
      query: field(entry, 'query'),
    };
  });
  return {
    build: build.value,
    league: str(field(golden.value, 'league')),
    settings: resolveSettings(field(golden.value, 'settings')),
    entries,
  };
};

const kindOf = (entry: GoldenEntry): string => str(field(entry.target, 'kind'));

// A slot by name; a socket by index among the page's sockets of its spec, whose count is its last index + 1 (the
// capture clicked every allocated socket after the item set's gear sockets, CAPTURE.md).
const itemTarget = (golden: Golden, entry: GoldenEntry): ClickTarget => {
  const slot = field(entry.target, 'slot');
  if (slot !== undefined) {
    return { slot: str(slot) };
  }
  const spec = field(entry.target, 'specIndex');
  const last = Math.max(
    ...golden.entries
      .filter((e) => kindOf(e) === 'socket' && field(e.target, 'specIndex') === spec)
      .map((e) => num(field(e.target, 'socketIndex'))),
  );
  return { socketIndex: num(field(entry.target, 'socketIndex')), socketCount: last + 1 };
};

// The golden query's stat filters as the matcher's filters: the stat part the matcher (Task 5) owns.
const goldenFilters = (query: unknown): StatFilter[] =>
  list(field(list(field(field(query, 'query'), 'stats'))[0], 'filters')).map((f) => {
    const value = field(f, 'value');
    const min = field(value, 'min');
    const max = field(value, 'max');
    return {
      id: str(field(f, 'id')),
      line: '',
      ...(min === undefined ? {} : { min: num(min) }),
      ...(max === undefined ? {} : { max: num(max) }),
    };
  });

// The magic bases the build bundles: Task 3's derivation over vendor/apt's items.ndjson.
const aptBases = (): BaseTypes => {
  const path = 'vendor/apt/renderer/public/data/en/items.ndjson';
  const bytes = readRepoBytes(join(repoRoot(), path));
  return buildBaseTypes(parseNdjson(new TextDecoder().decode(bytes), path));
};

// The page's select as the old capture saw it (absent when the build has one set of that kind).
const pageSelects = (target: unknown): PageSelect[] =>
  list(field(target, 'selects')).map((select, i) => ({
    name: `select ${String(i)}`,
    value: str(field(select, 'selected')),
    options: list(field(select, 'options')).map(str),
  }));

const gem = (over: Partial<PobGem>): PobGem => ({
  name: 'Spell Echo',
  skillId: 'SupportMulticast',
  gemId: 'Metadata/Items/Gems/SupportGemMulticast',
  level: 20,
  quality: 0,
  enabled: true,
  support: true,
  ...over,
});

describe('buildQuery (golden)', () => {
  let goldens: readonly Golden[] = [];
  beforeAll(async () => {
    goldens = await Promise.all([1, 2, 3, 4].map(loadGolden));
  });

  it('every gem entry of the four golden builds yields the golden query and URL text, the granted ones no gem', () => {
    const tally = { checked: 0, granted: 0, total: 0 };
    for (const golden of goldens) {
      for (const entry of golden.entries.filter((e) => kindOf(e) === 'gem')) {
        tally.total += 1;
        const target = {
          gemIndex: num(field(entry.target, 'gemIndex')),
          gemCount: num(field(entry.target, 'gemCount')),
        };
        const resolved = resolveTarget(golden.build, target, pageSelects(entry.target));
        if (!resolved.ok || resolved.value.kind !== 'gem') {
          expect([entry.url, resolved.ok ? 'item' : resolved.error.kind]).toEqual([
            null,
            'granted-by-item',
          ]);
          tally.granted += 1;
          continue;
        }
        const query = buildGemQuery(resolved.value.gem, golden.settings);
        expect(query).toEqual(entry.query);
        expect(tradeUrl('poe1', golden.league, query)).toEqual({ ok: true, value: entry.url });
        tally.checked += 1;
      }
    }
    expect(tally).toEqual({ checked: 796, granted: 8, total: 804 });
  });

  it('every item entry with the golden stat filters fed back yields the golden query and URL text', () => {
    const bases = aptBases();
    const differ: string[] = [];
    let checked = 0;
    for (const golden of goldens) {
      for (const entry of golden.entries.filter((e) => kindOf(e) !== 'gem')) {
        const resolved = resolveTarget(
          golden.build,
          itemTarget(golden, entry),
          pageSelects(entry.target),
        );
        if (!resolved.ok || resolved.value.kind !== 'item') {
          throw new Error(`golden item target did not resolve: ${JSON.stringify(entry.target)}`);
        }
        const item = queryItemOf(parseItemText(resolved.value.item.text), bases, golden.settings);
        const query = buildItemQuery(
          item,
          { filters: goldenFilters(entry.query), unmatched: [] },
          golden.settings,
        );
        const url = query.ok ? tradeUrl('poe1', golden.league, query.value) : null;
        // A Foulborn unique's golden url holds the decorated name the site refuses (NOTES.md): the fixed query's url.
        const fixed = foulbornSearch(entry.query);
        const want =
          fixed === entry.query
            ? entry.url
            : `${entry.url?.split('?q=')[0] ?? ''}?q=${encodeURIComponent(JSON.stringify(fixed))}`;
        if (url?.ok !== true || url.value !== want) {
          differ.push(String(field(entry.target, 'slot') ?? field(entry.target, 'socketIndex')));
        }
        checked += 1;
      }
    }
    const maxIds = goldens.flatMap((g) =>
      g.entries.flatMap((e) =>
        goldenFilters(e.query)
          .filter((f) => f.max !== undefined)
          .map((f) => f.id.replace(/_[a-z]+$/u, '_<name>')),
      ),
    );
    expect({ checked, differ, maxIds: [...new Set(maxIds)] }).toEqual({
      checked: 579,
      differ: [],
      maxIds: ['explicit.pseudo_timeless_jewel_<name>'],
    });
  });
});

const BASES = {
  flask: ['Divine Life Flask', 'Gold Flask', 'Quicksilver Flask'],
  other: ['Gold', 'Ring', 'Two-Stone Ring'],
} as const satisfies BaseTypes;
const TIMELESS = [
  'Rarity: UNIQUE',
  'Elegant Hubris 40320; 4; Mind Over Matter',
  'Timeless Jewel',
  'Radius: Large',
  'Implicits: 0',
  'Commissioned 40320 coins to commemorate Cadiigan',
  'Passives in radius are Conquered by the Eternal Empire',
  'Historic',
].join('\n');
const FLASK = [
  'Rarity: MAGIC',
  "Masochist's Quicksilver Flask of the Owl",
  'Quality: 20',
  'Implicits: 0',
  '{range:0.5}(20-25)% increased Movement Speed during Effect',
].join('\n');
const RING = [
  'Rarity: MAGIC',
  'Harmonic Two-Stone Ring of the Owl',
  'Item Level: 84',
  'Implicits: 1',
  '+16% to Fire and Cold Resistances',
].join('\n');
const RARE = [
  'Rarity: RARE',
  'Doom Shell',
  'Vaal Regalia',
  'Item Level: 86',
  'Quality: 20',
  'Sockets: B-B-B-B-B G',
  'Shaper Item',
  'Searing Exarch Item',
  'Implicits: 0',
  '+90 to maximum Energy Shield',
  '{variant:2}Corrupted',
  'Selected Variant: 1',
].join('\n');
const SEED = {
  id: 'explicit.pseudo_timeless_jewel_cadiigan',
  line: 'Commissioned 40320 coins to commemorate Cadiigan',
  min: 40320,
} as const satisfies StatFilter;
const ES = {
  id: 'explicit.stat_3489782002',
  line: '+90 to maximum Energy Shield',
  min: 90,
} as const satisfies StatFilter;

const itemQuery = (text: string, filters: readonly StatFilter[], stored: object): unknown => {
  const settings = resolveSettings(stored);
  const query = buildItemQuery(
    queryItemOf(parseItemText(text), BASES, settings),
    { filters, unmatched: [] },
    settings,
  );
  return query.ok ? query.value.query : query.error;
};

describe('buildQuery', () => {
  it('a Foulborn unique (U+0020 or U+00A0 after the prefix) searches its bare name with foulborn_item true, and a rare whose name starts with Foulborn carries neither', () => {
    const ring = (rarity: string, name: string): string =>
      [`Rarity: ${rarity}`, name, 'Two-Stone Ring', 'Corrupted', 'Implicits: 0'].join('\n');
    const foulborn = {
      status: { option: 'securable' },
      stats: [{ type: 'and', filters: [] }],
      name: "Berek's Respite",
      type: 'Two-Stone Ring',
      filters: {
        misc_filters: {
          filters: { corrupted: { option: 'true' }, foulborn_item: { option: 'true' } },
        },
      },
    };

    expect(itemQuery(ring('UNIQUE', "Foulborn Berek's Respite"), [], {})).toEqual(foulborn);
    expect(itemQuery(ring('UNIQUE', "Foulborn\u00A0Berek's Respite"), [], {})).toEqual(foulborn);
    const rare = itemQuery(ring('RARE', 'Foulborn Knuckle'), [], {});
    expect([field(rare, 'name'), JSON.stringify(rare).includes('foulborn_item')]).toEqual([
      undefined,
      false,
    ]);
  });

  it('status.option is listingMode, a timeless jewel searches its bare name with min equal max equal the seed, a magic flask carries query.type, a gem carries type with level and quality minimums per the settings, and no filter carries max otherwise', () => {
    const timeless = itemQuery(TIMELESS, [SEED], {
      listingMode: 'available',
      useItemValues: false,
    });
    const flask = itemQuery(FLASK, [], {});
    const ringByDefault = itemQuery(RING, [], {});
    const ringAll = itemQuery(RING, [], { magicBaseType: 'all' });
    const rare = itemQuery(RARE, [ES], {});
    const gemQuery = buildGemQuery(gem({ level: 21, quality: 23 }), resolveSettings({}));

    expect(timeless).toEqual({
      status: { option: 'available' },
      stats: [{ type: 'and', filters: [{ id: SEED.id, value: { min: 40320, max: 40320 } }] }],
      name: 'Elegant Hubris',
      type: 'Timeless Jewel',
    });
    expect(field(flask, 'type')).toBe('Quicksilver Flask');
    expect(field(ringByDefault, 'type')).toBeUndefined();
    expect(field(ringAll, 'type')).toBe('Two-Stone Ring');
    expect(gemQuery.query.filters).toEqual({
      misc_filters: { filters: { gem_level: { min: 21 }, quality: { min: 23 } } },
    });
    expect(rare).toEqual({
      status: { option: 'securable' },
      stats: [
        {
          type: 'and',
          filters: [
            { id: ES.id, value: { min: 90 } },
            { id: 'pseudo.pseudo_has_shaper_influence' },
          ],
        },
      ],
      type: 'Vaal Regalia',
      filters: {
        misc_filters: { filters: { searing_item: { option: 'true' } } },
        type_filters: { filters: { rarity: { option: 'nonunique' } } },
        socket_filters: { filters: { links: { min: 5 } } },
      },
    });
  });

  it('an unselected variant line counts for nothing; item level and quality apply only when their settings are on', () => {
    expect(
      field(itemQuery(RARE, [ES], { minItemLevel: true, minQuality: true }), 'filters'),
    ).toEqual({
      misc_filters: {
        filters: { searing_item: { option: 'true' }, ilvl: { min: 86 }, quality: { min: 20 } },
      },
      type_filters: { filters: { rarity: { option: 'nonunique' } } },
      socket_filters: { filters: { links: { min: 5 } } },
    });
  });

  it('mod matching at 75 % counts the filters, an unresolved seed range searches the seed stat valueless', () => {
    const count = itemQuery(RARE, [ES], { searchMode: 'count75', matchInfluence: false });
    const ranged = itemQuery(TIMELESS, [{ ...SEED, line: 'Commissioned (2000-160000) coins' }], {});

    expect(field(count, 'stats')).toEqual([
      { type: 'count', filters: [{ id: ES.id, value: { min: 90 } }], value: { min: 1 } },
    ]);
    expect(field(ranged, 'stats')).toEqual([{ type: 'and', filters: [{ id: SEED.id }] }]);
  });

  it('a rare with no base, no name and no matched filter answers nothing-to-search', () => {
    expect(itemQuery('Rarity: RARE', [], {})).toEqual({ kind: 'nothing-to-search' });
  });
});

describe('buildGemQuery', () => {
  const defaults = resolveSettings({});

  it('a support gem carries its trade type with " Support", the level and a quality above 0 as minimums', () => {
    expect(buildGemQuery(gem({ quality: 20 }), defaults)).toEqual({
      query: {
        status: { option: 'securable' },
        type: 'Spell Echo Support',
        stats: [{ type: 'and', filters: [] }],
        filters: { misc_filters: { filters: { gem_level: { min: 20 }, quality: { min: 20 } } } },
      },
      sort: { price: 'asc' },
    });
  });

  it('without use item values no minimum is set; listed recency rides trade_filters', () => {
    const settings = resolveSettings({
      useItemValues: false,
      listedRecency: '3days',
      listingMode: 'any',
    });

    expect(buildGemQuery(gem({ name: 'Arc', support: false, quality: 20 }), settings)).toEqual({
      query: {
        status: { option: 'any' },
        type: 'Arc',
        stats: [{ type: 'and', filters: [] }],
        filters: { trade_filters: { filters: { indexed: { option: '3days' } } } },
      },
      sort: { price: 'asc' },
    });
  });
});
