// @layer unit. S33 Task 3 (R20): the stats table's rules on inline APT records (negation, multi-line joining, implied value, the (Local) select, curated ids, pipe option ids, area mods, wrapper order) and the fallback list's cut.
import { describe, expect, it } from 'vitest';
import type { JsonRecord } from './json-shape.ts';
import { buildFallbackStats, buildStatsTable } from './stats.ts';

const ids = (explicit: string, more: Record<string, readonly string[]> = {}): JsonRecord => ({
  ids: { explicit: [explicit], ...more },
});
const NO_GGG = { result: [] } as const;

describe('buildStatsTable', () => {
  it('a negate matcher keeps neg, a value matcher keeps val, and a multi-line matcher sets maxLines', () => {
    const table = buildStatsTable(
      [
        {
          ref: '#% increased Speed',
          matchers: [
            { string: '#% increased Speed' },
            { string: '#% reduced Speed', negate: true },
            { string: 'Always fast', value: 100 },
          ],
          trade: ids('explicit.stat_1'),
        },
        {
          ref: 'a\nb\nc',
          matchers: [{ string: 'Line a\nLine b\nLine c' }],
          trade: ids('explicit.stat_2'),
        },
      ],
      NO_GGG,
    );

    expect(table).toEqual({
      maxLines: 3,
      entries: [
        {
          matchers: [
            { str: '#% increased Speed' },
            { str: '#% reduced Speed', neg: 1 },
            { str: 'Always fast', val: 100 },
          ],
          ids: { explicit: ['explicit.stat_1'] },
        },
        { matchers: [{ str: 'Line a\nLine b\nLine c' }], ids: { explicit: ['explicit.stat_2'] } },
      ],
    });
  });

  it('a select wrapper is its null-test stat plus a sel per item class: the (Local) pick', () => {
    const table = buildStatsTable(
      [
        {
          resolve: { strat: 'select', test: ['ARMOUR', null] },
          stats: [
            {
              ref: '#% increased Armour',
              matchers: [{ string: '#% increased Armour' }],
              trade: ids('explicit.stat_local'),
            },
            {
              ref: '#% increased Armour',
              matchers: [{ string: '#% increased Armour' }],
              trade: { ...ids('explicit.stat_global'), inverted: true },
            },
          ],
        },
      ],
      NO_GGG,
    );

    expect(table.entries).toEqual([
      {
        matchers: [{ str: '#% increased Armour' }],
        ids: { explicit: ['explicit.stat_global'] },
        inv: 1,
        sel: [{ cat: 'ARMOUR', ids: { explicit: ['explicit.stat_local'] } }],
      },
    ]);
  });

  it('only the six filter groups are kept, a pipe option id stays whole, and a stat with no kept id is dropped', () => {
    const table = buildStatsTable(
      [
        {
          ref: 'Allocates #',
          matchers: [{ string: '1 added passive skill is Acrimony' }],
          trade: {
            ids: { enchant: ['enchant.stat_3599615742|25970'], scourge: ['scourge.stat_9'] },
          },
        },
        {
          ref: 'Only scourge',
          matchers: [{ string: 'Only scourge' }],
          trade: { ids: { scourge: ['scourge.stat_8'] } },
        },
      ],
      NO_GGG,
    );

    expect(table.entries).toEqual([
      {
        matchers: [{ str: '1 added passive skill is Acrimony' }],
        ids: { enchant: ['enchant.stat_3599615742|25970'] },
      },
    ]);
  });

  it('area mods are dropped, a merge wrapper flattens with its no-# sibling first, and duplicates collapse', () => {
    const speed = {
      ref: '#% Speed',
      matchers: [{ string: '#% Speed' }],
      trade: ids('explicit.stat_1'),
    };
    const table = buildStatsTable(
      [
        {
          ref: 'Area',
          fromAreaMods: 'yes',
          matchers: [{ string: 'Area' }],
          trade: ids('explicit.stat_3'),
        },
        {
          resolve: { strat: 'trivial-merge' },
          stats: [
            speed,
            {
              ref: 'Instant Recovery',
              matchers: [{ string: 'Instant Recovery' }],
              trade: ids('explicit.stat_2'),
            },
            { ...speed, fromAreaMods: 'yes', trade: ids('explicit.stat_4') },
          ],
        },
        speed,
      ],
      NO_GGG,
    );

    expect(table.entries.map((e) => e.ids['explicit'])).toEqual([
      ['explicit.stat_2'],
      ['explicit.stat_1'],
    ]);
  });

  it("a stat whose GGG filter text has no '#' is marked nv: it takes no value", () => {
    const ggg = {
      result: [
        {
          id: 'explicit',
          entries: [{ id: 'explicit.stat_5', text: 'Has 1 Socket', type: 'explicit' }],
        },
      ],
    };
    const table = buildStatsTable(
      [
        {
          ref: 'Has 1 Socket',
          matchers: [{ string: 'Has 1 Socket' }],
          trade: ids('explicit.stat_5'),
        },
      ],
      ggg,
    );

    expect(table.entries[0]?.nv).toBe(1);
  });
});

describe('buildFallbackStats', () => {
  it('keeps the five item groups with id, text and type, and refuses a list missing one', () => {
    const group = (id: string) => ({
      id,
      label: id,
      entries: [{ id: `${id}.stat_1`, text: '# to Strength', type: id, option: { options: [] } }],
    });
    const all = [
      'pseudo',
      'explicit',
      'implicit',
      'crafted',
      'enchant',
      'fractured',
      'crucible',
    ].map(group);

    expect(buildFallbackStats({ result: all }).result.map((g) => g.id)).toEqual([
      'explicit',
      'implicit',
      'crafted',
      'enchant',
      'fractured',
    ]);
    expect(buildFallbackStats({ result: all }).result[0]?.entries).toEqual([
      { id: 'explicit.stat_1', text: '# to Strength', type: 'explicit' },
    ]);
    expect(() => buildFallbackStats({ result: all.slice(0, 3) })).toThrow(
      /holds 2 of the 5 groups/u,
    );
  });
});
