// S33 R12 (review T1): Exiled Exchange 2's decision for a class-gated stat entry, reproduced: its item class sets (vendor/ee2/renderer/src/parser/meta.ts:69-117) and `_resolveTranslation`'s `select` strategy (parser/stat-translations.ts:400-432, testItemCategory :~560). Exports pickPoe2Ids.
import type { StatEntry, StatIds } from '../game-data/tables.ts';
import type { DbQuery } from '../stats/db.ts';

// EE2's ItemCategory values (meta.ts:1-67) are items.ndjson's `craftable.category` strings, so the sets name those.
const ONE_HANDED_MELEE = [
  'One Hand Axe',
  'One Hand Mace',
  'One Hand Sword',
  'Claw',
  'Dagger',
  'Rune Dagger',
  'Spear',
  'Flail',
] as const;
const TWO_HANDED_MELEE = [
  'Two Hand Axe',
  'Two Hand Mace',
  'Two Hand Sword',
  'Warstaff',
  'Talisman',
] as const;
/** meta.ts WEAPON = Staff, FishingRod, Trap (the data's "TrapTool"), WEAPON_ONE_HANDED (Sceptre, Wand, one-hand melee), MARTIAL_WEAPON. */
const WEAPON = [
  'Staff',
  'Fishing Rod',
  'TrapTool',
  'Sceptre',
  'Wand',
  ...ONE_HANDED_MELEE,
  'Bow',
  'Crossbow',
  ...TWO_HANDED_MELEE,
] as const satisfies readonly string[];
/** meta.ts ARMOUR. */
const ARMOUR = [
  'Body Armour',
  'Boots',
  'Gloves',
  'Helmet',
  'Shield',
  'Focus',
  'Buckler',
  'Targe',
  // EE2's enum spells the category as its data does (66029a3d).
  'CrestShield',
] as const satisfies readonly string[];

const inSet = (set: readonly string[], actual: string): boolean => set.includes(actual);

/** EE2's testItemCategory: the two set names, else the exact class. */
const testItemClass = (actual: string, expected: string): boolean => {
  switch (expected) {
    case 'WEAPON':
      return inSet(WEAPON, actual);
    case 'ARMOUR':
      return inSet(ARMOUR, actual);
    default:
      return expected === actual;
  }
};

// EE2's ItemRarity value a rarity-gated entry names.
const UNIQUE_RARITY = 'Unique';
// The ungated member of `# to all Attributes`.
const ALL_ATTRIBUTES = 'explicit.stat_1379411836';

/**
 * The ids EE2 resolves for one line on one item: among the entry's stats that carry the line's group (all of them when
 * none does), a lone one wins; else the first gated stat whose class test passes, then one gated on the rarity, then
 * the ungated default. Where EE2 would test a null class (a base the PoE2 table does not know), null: the line stays
 * unmatched instead of taking the default by luck.
 */
export const pickPoe2Ids = (entry: StatEntry, query: DbQuery): StatIds | null => {
  const gated = entry.sel ?? [];
  if (gated.length === 0) {
    return entry;
  }
  const carries = (ids: StatIds): boolean => ids.ids[query.preferred] !== undefined;
  const anyCarries = carries(entry) || gated.some(carries);
  const onTrade = (ids: StatIds): boolean => !anyCarries || carries(ids);
  const candidates = [...(onTrade(entry) ? [entry] : []), ...gated.filter(onTrade)];
  if (candidates.length === 1) {
    return candidates[0] ?? null;
  }
  // A unique weapon's explicit all Attributes is the global stat, never the weapon one (PoB2, the listings; ee2/0013).
  if (query.unique === true && entry.ids['explicit']?.includes(ALL_ATTRIBUTES) === true) {
    return entry;
  }
  const itemClass = query.itemClass;
  if (itemClass === undefined) {
    return null;
  }
  const byClass = gated.find((s) => onTrade(s) && testItemClass(itemClass, s.cat));
  const byRarity =
    query.unique === true ? gated.find((s) => onTrade(s) && s.cat === UNIQUE_RARITY) : undefined;
  return byClass ?? byRarity ?? (onTrade(entry) ? entry : null);
};
