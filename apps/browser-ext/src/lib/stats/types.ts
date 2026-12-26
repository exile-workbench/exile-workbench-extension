// S33 R4: the parsed item text, the stat matcher's options and its answer; the query builder reads them.
import type { StoredSettings } from '@exile-workbench/contracts/browser-ext';
import type { StatsDb } from './db.ts';
import type { FallbackDb } from './fallback.ts';

/** One mod line of an item: PoB's `{...}` tags removed from `text`, kept as flags. */
export type ModLine = {
  /** The line as the trade site words it: tags removed, a "you've" wrap rejoined. */
  readonly text: string;
  /** Inside the item's `Implicits: N` block. */
  readonly implicit: boolean;
  readonly fractured: boolean;
  readonly crafted: boolean;
  /** PoB's `{range:f}` roll (0 = the lowest roll, 1 = the highest); absent when PoB wrote none. */
  readonly fraction?: number;
};

export type Rarity = 'NORMAL' | 'MAGIC' | 'RARE' | 'UNIQUE' | 'RELIC';

/** An item's PoB text, read: the selected variant applied, the name line raw (a timeless jewel's seed suffix kept). */
export type ParsedItem = {
  readonly rarity: Rarity;
  readonly name: string | null;
  /** Null for a magic item: its affixed name holds the base. */
  readonly baseType: string | null;
  /** Implicits first, in item order. */
  readonly mods: readonly ModLine[];
  readonly corrupted: boolean;
  readonly synthesised: boolean;
  /** Influence lines in item order ("Shaper Item", "Searing Exarch Item", ...). */
  readonly influences: readonly string[];
  readonly quality: number | null;
  readonly itemLevel: number | null;
  /** The longest linked socket group; 0 without sockets. */
  readonly links: number;
};

/** What the matcher needs of the item beside its lines: the class decides a (Local) id and a jewel's pool. */
export type MatchItem = {
  /** The clicked equipped slot; null for a socket click. */
  readonly slot: string | null;
  /** The base, a magic item's resolved one included. */
  readonly baseType: string | null;
  readonly name: string | null;
  /** PoE2 (S33 R12): the base's item class from the PoE2 base table; absent on PoE1 and for an unknown base. */
  readonly itemClass?: string | undefined;
  /** PoE2: a unique or relic (EE2's rarity fallback of a class-gated entry). */
  readonly unique?: boolean;
};

export type MatchOptions = {
  /** `createStatsDb(stats, jewelPools)`, built once per loaded table. */
  readonly db: StatsDb;
  /** `createFallbackDb(statsFallback)`, built once per loaded list. */
  readonly fallback: FallbackDb;
  readonly settings: Pick<StoredSettings, 'useItemValues' | 'matchFractured'>;
  readonly item: MatchItem;
};

/**
 * One trade stat filter the matcher found for one mod line of an item. `max` is set only where the
 * trade site matches the stat by its upper bound (a trigger-craft cooldown; a timeless jewel's seed
 * is set later by the query builder); `min` is absent when the item's own values are not used.
 */
export type StatFilter = {
  /** The trade stat id; an option id (`enchant.stat_X|N`) is kept whole. */
  readonly id: string;
  readonly min?: number;
  readonly max?: number;
  /** The source mod line's `ModLine.text` (a joined multi-line stat: its lines joined by `\n`). */
  readonly line: string;
};

export type MatchResult = {
  readonly filters: readonly StatFilter[];
  /** `ModLine.text` of each line neither the stats table nor the fallback list matched, in item order. */
  readonly unmatched: readonly string[];
};
