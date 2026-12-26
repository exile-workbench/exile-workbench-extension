// The bundled game-data tables' shapes (S33 R20): written by build/game-data (makeGameData) into data/, read by the extension's matcher and stash regex. Types only; the one definition both sides import.

/** One wording of a stat: `str` may hold several lines joined by `\n`; `neg` = "reduced" wording, `val` = the implied value. */
export type StatMatcher = { readonly str: string; readonly neg?: 1; readonly val?: number };
/** Trade ids per group (opaque: a pipe option id `enchant.stat_X|N` is one id); `inv` = GGG spells it reduced, `nv` = no value. */
export type StatIds = {
  readonly ids: Readonly<Record<string, readonly string[]>>;
  readonly inv?: 1;
  readonly nv?: 1;
};
/** The ids a stat takes on one item class (`cat`, APT's `resolve.test` value): the local-versus-global pick. */
export type StatSelect = StatIds & { readonly cat: string };
export type StatEntry = StatIds & {
  readonly matchers: readonly StatMatcher[];
  readonly sel?: readonly StatSelect[];
};
/** `stats.json`: `maxLines` = the most lines one matcher spans (the matcher's join window). */
export type StatsTable = { readonly maxLines: number; readonly entries: readonly StatEntry[] };

export type FallbackStat = { readonly id: string; readonly text: string; readonly type: string };
/** `stats-fallback.json`: GGG's shape, cut to the groups an item mod can become a filter in. */
export type FallbackStats = {
  readonly result: readonly { readonly id: string; readonly entries: readonly FallbackStat[] }[];
};

/** `base-types.json`: sorted base names; `other` never repeats a flask. */
export type BaseTypes = {
  readonly flask: readonly string[];
  readonly other: readonly string[];
  /** PoE2 only (S33 R12): base name -> its item class (EE2's `craftable.category`, e.g. "Focus", "Two Hand Sword"). */
  readonly classes?: Readonly<Record<string, string>>;
  /** PoE2 only: unique name -> its flavour lines (PoB2's Data/FlavourText.lua), dropped from its item text. */
  readonly flavour?: Readonly<Record<string, readonly string[]>>;
};

export type JewelFamily = 'abyss' | 'jewel' | 'cluster';
/** `jewel-pools.json`: per family, the sorted trade stat hashes (the number after `stat_`) a jewel of it can roll. */
export type JewelPools = { readonly families: Readonly<Record<JewelFamily, readonly number[]>> };

/** `noise-corpus.json`: sorted, lower-cased, distinct lines. */
export type NoiseCorpus = readonly string[];
/** `item-db.json`: lower-cased item name -> its class id `c`, its own lines `t` (verbatim in game, a term source), its avoid-only lines `a`. */
export type ItemDb = Readonly<
  Record<
    string,
    { readonly c: string; readonly t: readonly string[]; readonly a: readonly string[] }
  >
>;
