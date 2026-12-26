// @layer unit. S33 R3 (the pure part): resolveTarget against the old extension's frozen golden output of the four copied builds (1383 targets), the socket order, the gem rule and the refusals.
import type { PobBuild } from '@exile-workbench/contracts/browser-ext';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  loadGoldenBuild as loadBuild,
  headerNames,
  wireOf,
  type GoldenBuild,
} from '../../../test/golden-builds.ts';
import { resolveTarget, SELECT_KIND, type PageSelect } from './targets.ts';

const mismatches = (golden: GoldenBuild, n: number): string[] =>
  golden.entries.flatMap((entry, i) => {
    const { target, selects } = wireOf(golden, entry);
    const resolved = resolveTarget(golden.build, target, selects);
    const where = `build${String(n)} entry ${String(i)} (${entry.kind})`;
    if (entry.error !== null) {
      const refused = !resolved.ok && resolved.error.kind === 'granted-by-item';
      const named = refused && entry.error.startsWith(`"${resolved.error.name}"`);
      return named
        ? []
        : [`${where}: expected the refusal ${entry.error}, got ${JSON.stringify(resolved)}`];
    }
    if (!resolved.ok) {
      return [
        `${where}: expected ${String(entry.itemName)}, got the refusal ${resolved.error.kind}`,
      ];
    }
    const names = headerNames(resolved.value);
    const timeless =
      resolved.value.kind === 'item' && resolved.value.header.baseType === 'Timeless Jewel';
    const sameName = names.some((name) =>
      timeless ? name.startsWith(`${entry.itemName ?? ''} `) : name === entry.itemName,
    );
    // An unmatched line is a line of the item's own text: a second check that it is the same item.
    const text = resolved.value.kind === 'item' ? resolved.value.item.text : '';
    const ownLines = entry.unmatched.every((line) => text.includes(line));
    return sameName && ownLines
      ? []
      : [`${where}: expected ${String(entry.itemName)}, got ${names.join(' / ')}`];
  });

const ITEM: PobBuild['items'][number] = {
  id: 7,
  text: 'Rarity: RARE\nNew Item\nCrimson Jewel',
} as const;
const handBuild = (over: Partial<PobBuild>): PobBuild => ({
  items: [ITEM],
  itemSets: [],
  activeItemSet: 0,
  specs: [],
  activeSpec: 0,
  skillSets: [],
  activeSkillSet: 0,
  mainSocketGroup: 0,
  ...over,
});

describe('resolveTarget', () => {
  let golden: readonly GoldenBuild[] = [];
  beforeAll(async () => {
    golden = await Promise.all([1, 2, 3, 4].map(loadBuild));
  });

  it('for every golden target the resolver finds the item or gem the golden names, sockets in the deterministic order, gems against the selected skill set and main socket group, and an empty socket answers no-item', () => {
    expect(golden.map((g) => g.entries.length)).toEqual([327, 702, 306, 48]);
    expect(golden.flatMap((g, i) => mismatches(g, i + 1))).toEqual([]);

    const emptySocket = handBuild({
      specs: [
        {
          title: 'T',
          nodes: [1, 2],
          sockets: [
            { nodeId: 1, itemId: 0 },
            { nodeId: 2, itemId: 7 },
          ],
        },
      ],
    });
    expect(resolveTarget(emptySocket, { socketIndex: 0, socketCount: 2 }, [])).toEqual({
      ok: false,
      error: { kind: 'no-item' },
    });
  });

  it('on the recorded page shape (a loadout select, then item set, skill set and tree, each named by its kind) every select decides its own kind, though build 3 gives all three kinds the same seven titles', () => {
    const build3 = golden[2];
    expect(build3).toBeDefined();
    const g = build3 ?? { build: handBuild({}), league: '', entries: [] };
    const titles = g.build.itemSets.map((s) => s.title);
    expect(g.build.specs.map((s) => s.title)).toEqual(titles);
    expect(g.build.skillSets.map((s) => s.title)).toEqual(titles);
    const active = (index: number): string => titles[index] ?? '';
    // The other kinds stay on their active set; the loadout select shows "Custom". A socket's golden count holds the
    // gear sockets of the item set with the spec's own title: at capture the one tree select also picked the item
    // set by its shared titles, so a socket click puts the item-set select on that title too.
    const page = (kind: string, value: string): PageSelect[] => {
      const valueOf = (k: string, activeIndex: number): string =>
        k === kind || (kind === SELECT_KIND.spec && k === SELECT_KIND.itemSet)
          ? value
          : active(activeIndex);
      return [
        { name: 'loadout', value: 'Custom', options: ['Custom', ...titles] },
        {
          name: SELECT_KIND.itemSet,
          value: valueOf(SELECT_KIND.itemSet, g.build.activeItemSet),
          options: titles,
        },
        {
          name: SELECT_KIND.skillSet,
          value: valueOf(SELECT_KIND.skillSet, g.build.activeSkillSet),
          options: titles,
        },
        {
          name: SELECT_KIND.spec,
          value: valueOf(SELECT_KIND.spec, g.build.activeSpec),
          options: titles,
        },
      ];
    };
    const kindOf = {
      slot: SELECT_KIND.itemSet,
      socket: SELECT_KIND.spec,
      gem: SELECT_KIND.skillSet,
    };
    const wrong = g.entries.flatMap((entry, i) => {
      const { target, selects } = wireOf(g, entry);
      const kind = kindOf[entry.kind === 'slot' || entry.kind === 'socket' ? entry.kind : 'gem'];
      const value = selects[0]?.value ?? '';
      const resolved = resolveTarget(g.build, target, page(kind, value));
      const names = resolved.ok ? headerNames(resolved.value) : [resolved.error.kind];
      const found = names.some(
        (name) => name === entry.itemName || name.startsWith(`${entry.itemName ?? ''} `),
      );
      return entry.error === null && !found
        ? [
            `build3 entry ${String(i)} (${entry.kind}, ${value}): expected ${String(entry.itemName)}, got ${names.join(' / ')}`,
          ]
        : [];
    });
    expect(wrong).toEqual([]);
  });

  it('sorts tree sockets cluster first, then unique, then by base type and name, after the item set gear sockets; unallocated sockets are no socket', () => {
    const items = [
      { id: 1, text: 'Rarity: RARE\nB\nCobalt Jewel' },
      { id: 2, text: 'Rarity: UNIQUE\nWatcher\nPrismatic Jewel' },
      { id: 3, text: 'Rarity: MAGIC\nLarge Cluster Jewel of x' },
      { id: 4, text: 'Rarity: RARE\nZ\nLarge Cluster Jewel' },
      { id: 5, text: 'Rarity: RARE\nA\nCobalt Jewel' },
      { id: 6, text: 'Rarity: RARE\nX\nMurderous Eye Jewel' },
      { id: 9, text: 'Rarity: RARE\nOff\nCobalt Jewel' },
    ];
    const build = handBuild({
      items,
      itemSets: [
        {
          title: 'S',
          slots: [
            { name: 'Helmet', itemId: 1 },
            { name: 'Helmet Abyssal Socket 1', itemId: 6 },
          ],
        },
      ],
      specs: [
        {
          title: 'T',
          nodes: [10, 20, 30, 40, 50],
          sockets: [1, 2, 3, 4, 5]
            .map((k) => ({ nodeId: k * 10, itemId: k }))
            .concat([{ nodeId: 60, itemId: 9 }]),
        },
      ],
    });

    const order = [0, 1, 2, 3, 4, 5].map((socketIndex) => {
      const resolved = resolveTarget(build, { socketIndex, socketCount: 6 }, []);
      return resolved.ok && resolved.value.kind === 'item' ? resolved.value.item.id : null;
    });
    // Magic item 3 has no base line: no cluster to the rule, and its empty base sorts first among the rest.
    expect(order).toEqual([6, 4, 2, 3, 5, 1]);
    expect(resolveTarget(build, { socketIndex: 0, socketCount: 7 }, [])).toEqual({
      ok: false,
      error: { kind: 'out-of-sync' },
    });
  });

  it('takes the set from the select whose options cover the build titles, the active set when none does; a missing slot answers no-item', () => {
    const build = handBuild({
      items: [ITEM, { id: 8, text: 'Rarity: RARE\nOther\nGold Ring' }],
      itemSets: [
        { title: 'One', slots: [{ name: 'Ring 1', itemId: 7 }] },
        { title: 'Two', slots: [{ name: 'Ring 1', itemId: 8 }] },
        { title: 'Three', slots: [] },
      ],
      activeItemSet: 1,
    });
    const idOf = (selects: PageSelect[], slot = 'Ring 1'): string => {
      const resolved = resolveTarget(build, { slot }, selects);
      if (!resolved.ok) {
        return resolved.error.kind;
      }
      return resolved.value.kind === 'item' ? String(resolved.value.item.id) : 'gem';
    };

    expect(idOf([])).toBe('8');
    expect(idOf([{ name: 'a', value: 'One', options: ['x', 'y', 'z'] }])).toBe('8');
    // One title covered is under the threshold max(2, 3 - 1).
    expect(idOf([{ name: 'a', value: 'One', options: ['One', 'y', 'z'] }])).toBe('8');
    expect(idOf([{ name: 'a', value: ' One ', options: ['One ', 'Two', 'z'] }])).toBe('7');
    expect(
      idOf([
        { name: 'tree', value: 'Two', options: ['Two', 'q'] },
        { name: 'gear', value: 'One', options: ['One', 'Two', 'Three'] },
      ]),
    ).toBe('7');
    expect(idOf([{ name: 'a', value: 'Three', options: ['One', 'Two', 'Three'] }])).toBe('no-item');
    expect(idOf([], 'Helmet')).toBe('no-item');
  });

  it('renders gems as pobb.in does: swap groups only as the main group, no lone enchant, no support-only group outside a weapon, enabled gems only; an item-granted skill is refused', () => {
    const gem = (
      name: string,
      over: Partial<{
        support: boolean;
        enabled: boolean;
        skillId: string;
        gemId: string | null;
      }> = {},
    ) => ({
      name,
      skillId: over.skillId ?? name,
      gemId: over.gemId === undefined ? `Metadata/Items/Gems/${name}` : over.gemId,
      level: 20,
      quality: 0,
      enabled: over.enabled ?? true,
      support: over.support ?? false,
    });
    const build = handBuild({
      skillSets: [
        {
          title: 'Main',
          skills: [
            { slot: 'Weapon 1 Swap', gems: [gem('SwapSkill')] },
            { slot: 'Weapon 2 Swap', gems: [gem('MainSwapSkill')] },
            { slot: 'Helmet', gems: [gem('Enchant', { skillId: 'EnchantmentOfX' })] },
            { slot: 'Gloves', gems: [gem('LoneSupport', { support: true })] },
            { slot: 'Weapon 1', gems: [gem('WeaponSupport', { support: true })] },
            {
              slot: 'Body Armour',
              gems: [
                gem('Off', { enabled: false }),
                gem('Granted', { gemId: null }),
                gem('Sup', { support: true }),
              ],
            },
            { slot: null, gems: [] },
          ],
        },
      ],
      mainSocketGroup: 2,
    });
    const nameAt = (gemIndex: number, gemCount = 4): string => {
      const resolved = resolveTarget(build, { gemIndex, gemCount }, []);
      return resolved.ok && resolved.value.kind === 'gem'
        ? resolved.value.gem.name
        : JSON.stringify(resolved);
    };

    expect([0, 1, 3].map((i) => nameAt(i))).toEqual(['MainSwapSkill', 'WeaponSupport', 'Sup']);
    expect(resolveTarget(build, { gemIndex: 2, gemCount: 4 }, [])).toEqual({
      ok: false,
      error: { kind: 'granted-by-item', name: 'Granted' },
    });
    expect(resolveTarget(build, { gemIndex: 0, gemCount: 5 }, [])).toEqual({
      ok: false,
      error: { kind: 'out-of-sync' },
    });
    expect(resolveTarget(handBuild({}), { gemIndex: 0, gemCount: 1 }, [])).toEqual({
      ok: false,
      error: { kind: 'no-item' },
    });
  });
});
