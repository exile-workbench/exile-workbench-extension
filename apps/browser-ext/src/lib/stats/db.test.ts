// @layer module. S33 R4: the stats-table pass: PoB's range resolution and plural folding on inline text, then matchDb over the real stats table and jewel pools built from vendor/ and the tracked recorded sources (skipped, by name, where a vendor/ submodule is not filled; a missing or changed source fails).
import { parseJsonText } from '@exile-workbench/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGameDataInMemory, vendorFilled } from '../../../test/game-data.ts';
import type { JewelPools, StatsTable } from '../game-data/tables.ts';
import { createStatsDb, matchDb, optionalPlurals, resolveRanges, type StatsDb } from './db.ts';

describe('resolveRanges and optionalPlurals', () => {
  it('a range resolves to a + f*(b-a) rounded half-up at the bounds decimals, to the midpoint without a fraction', () => {
    expect(resolveRanges('+(80-100) to maximum Life', 0.25)).toBe('+85 to maximum Life');
    expect(resolveRanges('(0.21-0.34)% of Damage Leeched', 0.5)).toBe('0.28% of Damage Leeched');
    expect(resolveRanges('Adds (10-20) to (30-41) Fire Damage', 1)).toBe(
      'Adds 20 to 41 Fire Damage',
    );
    expect(resolveRanges('Adds (10-20) to (30-41) Fire Damage', undefined)).toBe(
      'Adds 15 to 35.5 Fire Damage',
    );
  });

  it('every word takes an optional trailing s both ways; a letter run glued to a digit stays', () => {
    expect(optionalPlurals('Abyssal Sockets per 2x3')).toBe('Abyssals? Sockets? pers? 2x3');
  });
});

// The real tables need every vendored file and the tracked recorded sources; a missing or changed source fails
// buildGameDataInMemory, only an unfilled vendor/ skips.
const PRESENT = vendorFilled();

const json = (text: string | undefined): unknown => {
  const parsed = parseJsonText(text ?? '');
  if (!parsed.ok) {
    throw new Error('game data: an output did not parse');
  }
  return parsed.value;
};

// The step's own output (makeGameData, tested in build/game-data): only its outline is checked here.
const isTable = (value: unknown): value is StatsTable =>
  typeof value === 'object' &&
  value !== null &&
  'maxLines' in value &&
  'entries' in value &&
  Array.isArray(value.entries);
const isPools = (value: unknown): value is JewelPools =>
  typeof value === 'object' && value !== null && 'families' in value;

describe.skipIf(!PRESENT)('matchDb on the real stats table', () => {
  let db: StatsDb;
  let pools: JewelPools;
  beforeAll(async () => {
    const data = await buildGameDataInMemory();
    const table = json(data.output('stats.json'));
    const built = json(data.output('jewel-pools.json'));
    if (!isTable(table) || !isPools(built)) {
      throw new Error('game data: stats.json or jewel-pools.json has another shape');
    }
    pools = built;
    db = createStatsDb(table, pools);
  });

  const scope = { preferred: 'explicit', fraction: undefined } as const;

  it('negation, (Local) by item class, a valueless stat and the jewel pool pick the ids the table and PoB name', () => {
    expect(
      matchDb(db, {
        ...scope,
        text: '15% increased Mana Cost of Skills',
        category: 'other',
        family: null,
      }),
    ).toEqual({ id: 'explicit.stat_474294393', value: -15, maxOnly: false });
    expect(
      matchDb(db, { ...scope, text: '40% increased Armour', category: 'armour', family: null })?.id,
    ).toBe('explicit.stat_1062208444');
    expect(
      matchDb(db, { ...scope, text: '40% increased Armour', category: 'other', family: null })?.id,
    ).toBe('explicit.stat_2866361420');
    expect(
      matchDb(db, { ...scope, text: 'Cannot be Frozen', category: 'other', family: null }),
    ).toEqual({ id: 'explicit.stat_876831634', maxOnly: false });
    const regen = { ...scope, text: 'Regenerate 10 Energy Shield per second' } as const;
    expect(matchDb(db, { ...regen, category: 'other', family: null })?.id).toBe(
      'explicit.stat_1330109706',
    );
    const onJewel = matchDb(db, { ...regen, category: 'jewel', family: 'abyss' })?.id ?? '';
    expect(pools.families.abyss).toContain(Number(/stat_(\d+)/u.exec(onJewel)?.[1]));
  });
});
