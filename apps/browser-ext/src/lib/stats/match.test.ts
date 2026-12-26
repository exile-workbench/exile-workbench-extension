// @layer unit. S33 R4: matchMods over small inline tables (each matching rule, value.min from PoB's roll); the real tables are matched in db.test.ts.
import { describe, expect, it } from 'vitest';
import type { FallbackStats, JewelPools, StatsTable } from '../game-data/tables.ts';
import { POE2_STAT_RULES } from '../pob/poe2.ts';
import { createStatsDb } from './db.ts';
import { createFallbackDb } from './fallback.ts';
import { matchMods } from './match.ts';
import type { MatchItem, MatchOptions, ModLine } from './types.ts';

const TABLE = {
  maxLines: 2,
  entries: [
    {
      matchers: [{ str: '#% increased Attack Speed' }, { str: '#% reduced Attack Speed', neg: 1 }],
      ids: { explicit: ['explicit.stat_1'], implicit: ['implicit.stat_1'] },
    },
    {
      matchers: [{ str: 'Grants # Life when used\nGrants # Mana when used' }],
      ids: { explicit: ['explicit.stat_2'] },
    },
    {
      matchers: [
        { str: '#% chance to Avoid being Stunned' },
        { str: 'Cannot be Stunned', val: 100 },
      ],
      ids: { explicit: ['explicit.stat_3'] },
    },
    {
      matchers: [{ str: '#% increased Armour' }],
      ids: { explicit: ['explicit.stat_4'] },
      sel: [{ cat: 'ARMOUR', ids: { explicit: ['explicit.stat_44'] } }],
    },
    {
      matchers: [{ str: 'Allocates Iron Reflexes' }],
      ids: { enchant: ['enchant.stat_5|12'] },
      nv: 1,
    },
    {
      matchers: [{ str: 'Regenerate # Energy Shield per second' }],
      ids: { explicit: ['explicit.stat_600'] },
    },
    {
      matchers: [{ str: 'Regenerate # Energy Shield per second' }],
      ids: { explicit: ['explicit.stat_601'] },
    },
    {
      matchers: [{ str: '+# to maximum Life' }],
      ids: { explicit: ['explicit.stat_7'], fractured: ['fractured.stat_7'] },
    },
    {
      matchers: [{ str: '+#% to Cold Resistance' }],
      ids: { implicit: ['implicit.stat_9'], enchant: ['enchant.stat_9'] },
    },
  ],
} as const satisfies StatsTable;
const POOLS = { families: { abyss: [], jewel: [601], cluster: [] } } as const satisfies JewelPools;
const FALLBACK = {
  result: [
    {
      id: 'explicit',
      entries: [{ id: 'explicit.stat_8', text: '# to Rare Wording', type: 'explicit' }],
    },
  ],
} as const satisfies FallbackStats;

const RING = {
  slot: 'Ring 1',
  baseType: 'Iron Ring',
  name: 'Doom Loop',
} as const satisfies MatchItem;
const DEFAULTS = { useItemValues: true, matchFractured: false } as const;

const options = (
  item: MatchItem = RING,
  settings: MatchOptions['settings'] = DEFAULTS,
): MatchOptions => ({
  db: createStatsDb(TABLE, POOLS),
  fallback: createFallbackDb(FALLBACK),
  settings,
  item,
});

const mod = (text: string, more: Partial<ModLine> = {}): ModLine => ({
  text,
  implicit: false,
  fractured: false,
  crafted: false,
  ...more,
});

describe('matchMods', () => {
  it("a reduced line matches with a negative value, a two-line stat joins, an implied 100 % matcher matches, a (Local) line maps, an option id stays whole, a jewel line prefers its family's pool, a fractured mod uses the fractured group only with matchFractured, and a line the db misses falls back to stats-fallback then lands in unmatched", () => {
    const ring = matchMods(
      [
        mod('10% reduced Attack Speed'),
        mod('Grants 20 Life when used'),
        mod('Grants 10 Mana when used'),
        mod('Cannot be Stunned'),
        mod('Allocates Iron Reflexes'),
        mod('Regenerate 12 Energy Shield per second'),
        mod('+12 to Rare Wording'),
        mod('A line no table knows'),
      ],
      options(),
    );
    expect(ring).toEqual({
      filters: [
        { id: 'explicit.stat_1', min: -10, line: '10% reduced Attack Speed' },
        {
          id: 'explicit.stat_2',
          min: 15,
          line: 'Grants 20 Life when used\nGrants 10 Mana when used',
        },
        { id: 'explicit.stat_3', min: 100, line: 'Cannot be Stunned' },
        { id: 'enchant.stat_5|12', line: 'Allocates Iron Reflexes' },
        { id: 'explicit.stat_600', min: 12, line: 'Regenerate 12 Energy Shield per second' },
        { id: 'explicit.stat_8', min: 12, line: '+12 to Rare Wording' },
      ],
      unmatched: ['A line no table knows'],
    });

    const armour = (slot: string): string | undefined =>
      matchMods(
        [mod('40% increased Armour')],
        options({ slot, baseType: 'Astral Plate', name: 'Rage Shell' }),
      ).filters[0]?.id;
    expect(armour('Body Armour')).toBe('explicit.stat_44');
    expect(armour('Ring 1')).toBe('explicit.stat_4');

    const jewel = matchMods(
      [mod('Regenerate 12 Energy Shield per second')],
      options({ slot: null, baseType: 'Cobalt Jewel', name: 'Gale Spark' }),
    );
    expect(jewel.filters.map((f) => f.id)).toEqual(['explicit.stat_601']);

    const fractured = [mod('+(80-100) to maximum Life', { fractured: true, fraction: 0.25 })];
    expect(matchMods(fractured, options()).filters).toEqual([
      { id: 'explicit.stat_7', min: 85, line: '+(80-100) to maximum Life' },
    ]);
    expect(
      matchMods(fractured, options(RING, { useItemValues: true, matchFractured: true })).filters,
    ).toEqual([{ id: 'fractured.stat_7', min: 85, line: '+(80-100) to maximum Life' }]);
  });

  it('value.min is the item own roll by the range fraction, the midpoint when PoB wrote none, absent with item values off', () => {
    const roll = (
      more: Partial<ModLine>,
      useItemValues: { readonly on: boolean } = { on: true },
    ): number | undefined =>
      matchMods(
        [mod('+(80-100) to maximum Life', more)],
        options(RING, { useItemValues: useItemValues.on, matchFractured: false }),
      ).filters[0]?.min;
    expect(roll({ fraction: 0.25 })).toBe(85);
    expect(roll({ fraction: 1 })).toBe(100);
    expect(roll({})).toBe(90);
    expect(roll({ fraction: 0.25 }, { on: false })).toBeUndefined();
  });

  it('a crafted implicit prefers the enchant group, a cluster jewel all its implicits, and table hits of a section precede its fallback hits', () => {
    const crafted = matchMods(
      [mod('+20% to Cold Resistance', { implicit: true, crafted: true })],
      options(),
    );
    expect(crafted.filters.map((f) => f.id)).toEqual(['enchant.stat_9']);
    const cluster = matchMods(
      [mod('+20% to Cold Resistance', { implicit: true })],
      options({ slot: null, baseType: 'Large Cluster Jewel', name: 'Grim Coil' }),
    );
    expect(cluster.filters.map((f) => f.id)).toEqual(['enchant.stat_9']);
    const plain = matchMods([mod('+20% to Cold Resistance', { implicit: true })], options());
    expect(plain.filters.map((f) => f.id)).toEqual(['implicit.stat_9']);
    const order = matchMods(
      [mod('+12 to Rare Wording'), mod('10% increased Attack Speed')],
      options(),
    );
    expect(order.filters.map((f) => f.id)).toEqual(['explicit.stat_1', 'explicit.stat_8']);
  });
});

// The rules the golden files do not exercise, each on its own small table.
const RULES_TABLE = {
  maxLines: 3,
  entries: [
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Burning Damage' }],
      ids: { explicit: ['explicit.indexable_support_68'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Inspiration' }],
      ids: { explicit: ['explicit.indexable_support_24'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Greater Multiple Projectiles' }],
      ids: { explicit: ['explicit.indexable_support_1'] },
    },
    // The vendored table's merge (stats.ndjson:8124, :8165): the fixed id first, the random-support id after it.
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Flamewood' }],
      ids: { explicit: ['explicit.stat_285773939'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Flamewood' }],
      ids: { explicit: ['explicit.indexable_support_154'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Impending Doom' }],
      ids: { explicit: ['explicit.stat_3227145554'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Impending Doom' }],
      ids: { explicit: ['explicit.indexable_support_155'] },
    },
    {
      matchers: [{ str: 'Socketed Gems are Supported by Level # Pulverise' }],
      ids: { explicit: ['explicit.indexable_support_200'] },
    },
    {
      matchers: [{ str: '#% increased Totem Life' }],
      ids: { implicit: ['implicit.stat_10'], enchant: ['enchant.stat_10'] },
    },
    {
      matchers: [{ str: '# Added Passive Skills are Jewel Sockets' }],
      ids: { explicit: ['explicit.stat_4079888060'], enchant: ['enchant.stat_4079888060'] },
    },
    {
      matchers: [{ str: 'Trigger a Socketed Spell on Using a Skill, with a # second Cooldown' }],
      ids: { explicit: ['explicit.stat_1582781759'] },
    },
    {
      matchers: [{ str: 'Allocates # Passive Skills\nPassage' }],
      ids: { explicit: ['explicit.stat_11'] },
    },
    { matchers: [{ str: 'Has # Sockets' }], ids: { explicit: ['explicit.stat_12'] } },
    { matchers: [{ str: 'Has 1 Socket' }], ids: { explicit: ['explicit.stat_13'] }, nv: 1 },
  ],
} as const satisfies StatsTable;

const RULES_FALLBACK = {
  result: [
    {
      id: 'explicit',
      entries: [
        {
          id: 'explicit.indexable_support_68',
          text: 'Socketed Gems are Supported by Level # Burning Damage',
          type: 'explicit',
        },
        {
          id: 'explicit.stat_2680613507',
          text: 'Socketed Gems are Supported by Level # Burning Damage',
          type: 'explicit',
        },
        {
          id: 'explicit.stat_2696557965',
          text: 'Socketed Gems are Supported by Level # Greater Multiple Projectiles',
          type: 'explicit',
        },
        {
          id: 'explicit.stat_749770518',
          text: 'Socketed Gems are Supported by Level # Inspiration',
          type: 'explicit',
        },
        {
          id: 'explicit.stat_1866911844',
          text: 'Socketed Gems are Supported by Level # Inspiration',
          type: 'explicit',
        },
      ],
    },
  ],
} as const satisfies FallbackStats;

const ruleMatchOn = (item: MatchItem, ...texts: string[]): ReturnType<typeof matchMods> =>
  matchMods(
    texts.map((text) => mod(text)),
    {
      db: createStatsDb(RULES_TABLE, POOLS),
      fallback: createFallbackDb(RULES_FALLBACK),
      settings: DEFAULTS,
      item,
    },
  );
const ruleMatch = (...texts: string[]): ReturnType<typeof matchMods> => ruleMatchOn(RING, ...texts);

describe('matchMods table rules', () => {
  it('a fixed support line the table knows only as a random-support indexable id searches the recorded list first stat id of its wording, and keeps the indexable id when the list has none', () => {
    expect(
      ruleMatch(
        'Socketed Gems are Supported by Level 16 Burning Damage',
        'Socketed Gems are Supported by Level 15 Inspiration',
        'Socketed Gems are Supported by Level 20 Pulverise',
      ).filters.map((f) => [f.id, f.min]),
    ).toEqual([
      ['explicit.stat_2680613507', 16],
      ['explicit.stat_749770518', 15],
      ['explicit.indexable_support_200', 20],
    ]);
  });

  it("on Forbidden Shako and its Replica the rolled support line keeps the table's indexable id, which searches that random-support roll; another item's line searches the stat id", () => {
    const line = 'Socketed Gems are Supported by Level 30 Greater Multiple Projectiles';
    const helmet = (name: string): MatchItem => ({ slot: 'Helmet', baseType: 'Leather Cap', name });

    expect([
      ruleMatchOn(helmet('Forbidden Shako'), line).filters.map((f) => f.id),
      ruleMatchOn(helmet('Replica Forbidden Shako'), line).filters.map((f) => f.id),
      ruleMatchOn(helmet('Bitterdream'), line).filters.map((f) => f.id),
    ]).toEqual([
      ['explicit.indexable_support_1'],
      ['explicit.indexable_support_1'],
      ['explicit.stat_2696557965'],
    ]);
  });

  it("on Forbidden Shako a support line the table merges as a fixed id then a random-support id searches the random-support id; another item's line keeps the fixed id", () => {
    const helmet = (name: string): MatchItem => ({ slot: 'Helmet', baseType: 'Leather Cap', name });
    const lines = [
      'Socketed Gems are Supported by Level 30 Flamewood',
      'Socketed Gems are Supported by Level 25 Impending Doom',
    ];

    expect([
      ruleMatchOn(helmet('Forbidden Shako'), ...lines).filters.map((f) => f.id),
      ruleMatchOn(helmet('Bitterdream'), ...lines).filters.map((f) => f.id),
    ]).toEqual([
      ['explicit.indexable_support_154', 'explicit.indexable_support_155'],
      ['explicit.stat_285773939', 'explicit.stat_3227145554'],
    ]);
  });

  it('the random-support rule is PoE1 data: under PoE2 rules a "Forbidden Shako" keeps the fixed id the table lists first', () => {
    const poe2 = matchMods([mod('Socketed Gems are Supported by Level 30 Flamewood')], {
      db: createStatsDb(RULES_TABLE, POOLS, POE2_STAT_RULES),
      fallback: createFallbackDb(RULES_FALLBACK),
      settings: DEFAULTS,
      item: { slot: 'Helmet', baseType: 'Leather Cap', name: 'Forbidden Shako' },
    });

    expect(poe2.filters.map((f) => f.id)).toEqual(['explicit.stat_285773939']);
  });

  it('a fallback hit whose same-text ids the table holds as one merged wording searches the id the table lists first, not the list order', () => {
    const merged = {
      maxLines: 1,
      entries: [
        {
          matchers: [{ str: '#% to Item Rarity during Effect' }],
          ids: { explicit: ['explicit.stat_3251705960'] },
        },
        {
          matchers: [{ str: '#% to Item Rarity during Effect' }],
          ids: { explicit: ['explicit.stat_1740200922'] },
        },
      ],
    } as const satisfies StatsTable;
    const list = {
      result: [
        {
          id: 'explicit',
          entries: [
            {
              id: 'explicit.stat_1740200922',
              text: '#% increased Rarity of Items found during Effect',
              type: 'explicit',
            },
            {
              id: 'explicit.stat_3251705960',
              text: '#% increased Rarity of Items found during Effect',
              type: 'explicit',
            },
          ],
        },
      ],
    } as const satisfies FallbackStats;

    const order = matchMods([mod('25% increased Rarity of Items found during Effect')], {
      db: createStatsDb(merged, POOLS),
      fallback: createFallbackDb(list),
      settings: DEFAULTS,
      item: RING,
    });

    expect(order.filters.map((f) => [f.id, f.min])).toEqual([['explicit.stat_3251705960', 25]]);
  });

  it('a group the line does not prefer falls through explicit, enchant, implicit in that order', () => {
    expect(ruleMatch('30% increased Totem Life').filters.map((f) => f.id)).toEqual([
      'enchant.stat_10',
    ]);
  });

  it('stat_4079888060 searches its enchant id even for an explicit line', () => {
    expect(ruleMatch('2 Added Passive Skills are Jewel Sockets').filters.map((f) => f.id)).toEqual([
      'enchant.stat_4079888060',
    ]);
  });

  it('the trigger craft cooldown: a 4 second roll searches stat_1582781759 by value.max, an 8 second roll stat_3079007202 with no value', () => {
    const line = (s: number): string =>
      `Trigger a Socketed Spell on Using a Skill, with a ${String(s)} second Cooldown`;
    expect(ruleMatch(line(4)).filters).toEqual([
      { id: 'explicit.stat_1582781759', max: 4, line: line(4) },
    ]);
    expect(ruleMatch(line(8)).filters).toEqual([{ id: 'explicit.stat_3079007202', line: line(8) }]);
  });

  it('a matcher whose last line is Passage matches without it', () => {
    expect(ruleMatch('Allocates 3 Passive Skills').filters.map((f) => f.id)).toEqual([
      'explicit.stat_11',
    ]);
  });

  it('a literal matcher wins over a templated sibling of the same folded wording', () => {
    expect(ruleMatch('Has 1 Socket').filters).toEqual([
      { id: 'explicit.stat_13', line: 'Has 1 Socket' },
    ]);
    expect(ruleMatch('Has 2 Sockets').filters).toEqual([
      { id: 'explicit.stat_12', min: 2, line: 'Has 2 Sockets' },
    ]);
  });
});
