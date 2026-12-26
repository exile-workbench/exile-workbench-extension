// The noise corpus (R20): every line of text an item can show, which a stash regex must not match by accident, from GGG's recorded stats, APT's items and the recorded game items. Exports buildNoiseCorpus, readNoiseExtra. Output type in src/lib/game-data/tables.ts.
import type { ItemDb, NoiseCorpus } from '../../src/lib/game-data/tables.ts';
import type { GameItems } from './items.ts';
import {
  arrayAt,
  isRecord,
  isStringArray,
  ordinal,
  stringAt,
  type JsonRecord,
} from './json-shape.ts';

/** Lines every item carries that name nothing: header, requirements, properties, tags, help. */
const BOILERPLATE = [
  'Item Class:',
  'Rarity: Normal',
  'Rarity: Magic',
  'Rarity: Rare',
  'Rarity: Unique',
  'Rarity: Currency',
  'Rarity: Divination Card',
  'Rarity: Gem',
  'Rarity: Quest',
  'Requirements:',
  'Level:',
  'Str:',
  'Dex:',
  'Int:',
  'Sockets:',
  'Item Level:',
  'Quality:',
  'Quality (Attack Modifiers):',
  'Quality (Life and Mana Modifiers):',
  'Corrupted',
  'Unidentified',
  'Mirrored',
  'Split',
  'Synthesised Item',
  'Fractured Item',
  'Searing Exarch Item',
  'Eater of Worlds Item',
  'Shaper Item',
  'Elder Item',
  'Crusader Item',
  'Redeemer Item',
  'Hunter Item',
  'Warlord Item',
  'Stack Size:',
  'Note:',
  'Map Tier:',
  'Item Quantity:',
  'Item Rarity:',
  'Monster Pack Size:',
  'Area Level:',
  'Physical Damage:',
  'Elemental Damage:',
  'Chaos Damage:',
  'Critical Strike Chance:',
  'Attacks per Second:',
  'Weapon Range:',
  'Armour:',
  'Evasion Rating:',
  'Energy Shield:',
  'Ward:',
  'Chance to Block:',
  'Radius:',
  'Limited to:',
  'Talisman Tier:',
  'Experience:',
  'Place into an allocated Jewel Socket',
  'Right click to drink',
  'Right click this item to',
  'Shift click to unstack',
  'Can be used in a personal Map Device',
  'Travel to this Map by using it in a personal Map Device',
] as const;

/** Item names from APT: every record's name (uniques, gems, cards, bases, beasts) and a unique's base. */
const itemNames = (item: JsonRecord): readonly (string | undefined)[] => {
  const unique = item['unique'];
  return [stringAt(item, 'name'), isRecord(unique) ? stringAt(unique, 'base') : undefined];
};

export type NoiseInputs = {
  /** GGG's recorded data/stats (every group). */
  readonly fallback: unknown;
  /** APT's items.ndjson records. */
  readonly items: readonly JsonRecord[];
  /** The recorded game items: what each prints and every help line of the client. */
  readonly game: GameItems;
  /** The item db: every name, and the uniques' flavour. */
  readonly itemDb: ItemDb;
  /** The recorded supplement: old-corpus lines (captured beasts, maps, charts) no vendored source carries. */
  readonly extra: readonly string[];
};

/** GGG's mod texts, APT's and the item db's item names, the flavour, help and reward lines, lower-cased and sorted (a unique's mods are in GGG's texts). */
export const buildNoiseCorpus = ({
  fallback,
  items,
  game,
  itemDb,
  extra,
}: NoiseInputs): NoiseCorpus => {
  const lines = new Set<string>();
  const add = (text: string | undefined): void => {
    if (text !== undefined && text.trim() !== '') {
      lines.add(text.trim().toLowerCase());
    }
  };
  const groups = isRecord(fallback) ? arrayAt(fallback, 'result').filter(isRecord) : [];
  for (const entry of groups.flatMap((g) => arrayAt(g, 'entries').filter(isRecord))) {
    add(stringAt(entry, 'text'));
  }
  items.flatMap(itemNames).forEach(add);
  Object.keys(itemDb).forEach(add);
  Object.values(itemDb)
    .flatMap((item) => item.t)
    .forEach(add);
  game.items.flatMap((item) => item.a).forEach(add);
  game.help.forEach(add);
  extra.forEach(add);
  BOILERPLATE.forEach(add);
  return [...lines].toSorted(ordinal);
};

/** The recorded noise supplement: a list of lines. */
export const readNoiseExtra = (value: unknown): readonly string[] => {
  if (!isStringArray(value)) {
    throw new Error(
      'game data: noise-extra.json is not a list of lines. Fix: restore it from git (its sha256 is in sources.sha256.json).',
    );
  }
  return value;
};
