// S33 R12, R20: the worker's bundled game data (PoE1's, and PoE2's twins on the first PoE2 search), read from the extension's own data/ folder (made by the build's game-data step) at most once per worker lifetime and only when a message needs it; a failed load is forgotten, so the next message tries again. Exports createGameData.
import type {
  BaseTypes,
  FallbackStats,
  ItemDb,
  JewelPools,
  NoiseCorpus,
  StatsTable,
} from '../lib/game-data/tables.ts';
import type { Game } from '@exile-workbench/contracts';
import { POE2_STAT_RULES } from '../lib/pob/poe2.ts';
import { prepareStashRegexData, type StashRegexData } from '../lib/stash-regex/filter.ts';
import { createStatsDb } from '../lib/stats/db.ts';
import { createFallbackDb } from '../lib/stats/fallback.ts';
import type { SearchData } from './search.ts';

export type GameDataDeps = {
  /** The worker's `fetch`, for the extension's own files only. */
  readonly fetch: typeof globalThis.fetch;
  /** The extension URL of one file in data/ (`stats.json`). */
  readonly url: (file: string) => string;
};

export type GameData = {
  /** The pobb.in search's tables and the matcher's indexes of one game; PoE2's are read on its first search only. */
  readonly search: (game?: Game) => Promise<SearchData>;
  /** The stash regex's tables and its line indexes (the costly build, a few hundred ms). */
  readonly stash: () => Promise<StashRegexData>;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One file of data/ and the check its parsed JSON must pass. */
type TableFile<T> = { readonly file: string; readonly guard: (v: unknown) => v is T };

// The files are this extension's own build output, as trusted as its code: the guards catch a missing or truncated
// file (a build without data), not a forged one, so each checks the members the readers index first.
const BASE_TYPES = {
  file: 'base-types.json',
  guard: (v): v is BaseTypes =>
    isRecord(v) && Array.isArray(v['flask']) && Array.isArray(v['other']),
} as const satisfies TableFile<BaseTypes>;
const STATS = {
  file: 'stats.json',
  guard: (v): v is StatsTable =>
    isRecord(v) && typeof v['maxLines'] === 'number' && Array.isArray(v['entries']),
} as const satisfies TableFile<StatsTable>;
const JEWEL_POOLS = {
  file: 'jewel-pools.json',
  guard: (v): v is JewelPools => isRecord(v) && isRecord(v['families']),
} as const satisfies TableFile<JewelPools>;
const STATS_FALLBACK = {
  file: 'stats-fallback.json',
  guard: (v): v is FallbackStats => isRecord(v) && Array.isArray(v['result']),
} as const satisfies TableFile<FallbackStats>;
const ITEM_DB = {
  file: 'item-db.json',
  guard: (v): v is ItemDb => isRecord(v),
} as const satisfies TableFile<ItemDb>;
const recordOf = (v: unknown, member: (m: unknown) => boolean): boolean =>
  isRecord(v) && Object.values(v).every(member);
const isStringList = (v: unknown): boolean =>
  Array.isArray(v) && v.every((line) => typeof line === 'string');
// PoE2's base types also carry the readers' `classes` (base -> item class) and `flavour` (unique -> lines): a file
// without them is a stale build's.
const POE2_BASE_TYPES = {
  file: 'poe2-base-types.json',
  guard: (v): v is BaseTypes =>
    BASE_TYPES.guard(v) &&
    recordOf(v['classes'], (c) => typeof c === 'string') &&
    recordOf(v['flavour'], isStringList),
} as const satisfies TableFile<BaseTypes>;
const POE2_STATS = {
  file: 'poe2-stats.json',
  guard: STATS.guard,
} as const satisfies TableFile<StatsTable>;
const NOISE_CORPUS = {
  file: 'noise-corpus.json',
  guard: (v): v is NoiseCorpus => Array.isArray(v) && v.every((line) => typeof line === 'string'),
} as const satisfies TableFile<NoiseCorpus>;

const readTable = async <T>(deps: GameDataDeps, { file, guard }: TableFile<T>): Promise<T> => {
  const res = await deps.fetch(deps.url(file));
  if (!res.ok) {
    throw new Error(`game data: ${file} answered HTTP ${String(res.status)}`);
  }
  const value: unknown = await res.json();
  if (!guard(value)) {
    throw new Error(`game data: ${file} is not the table the build writes`);
  }
  return value;
};
/** One promise per worker lifetime; a rejected one is dropped so the next caller loads again. */
const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
  let kept: Promise<T> | null = null;
  return async () => {
    if (kept === null) {
      const started = load();
      kept = started;
      started.catch(() => {
        kept = null;
      });
    }
    return await kept;
  };
};

const stashOnce = (deps: GameDataDeps): (() => Promise<StashRegexData>) =>
  once(async () => {
    const [itemDb, noiseCorpus] = await Promise.all([
      readTable(deps, ITEM_DB),
      readTable(deps, NOISE_CORPUS),
    ]);
    return prepareStashRegexData({ itemDb, noiseCorpus });
  });

// S33 R12: PoE2 has no jewel pools and no recorded fallback list; its rules restrict nothing by pool.
const NO_POOLS = { families: { abyss: [], jewel: [], cluster: [] } } as const;

/** The worker's data: nothing is read at worker start, each set on its first use. */
export const createGameData = (deps: GameDataDeps): GameData => {
  const poe1 = once(async () => {
    const [baseTypes, stats, pools, fallback] = await Promise.all([
      readTable(deps, BASE_TYPES),
      readTable(deps, STATS),
      readTable(deps, JEWEL_POOLS),
      readTable(deps, STATS_FALLBACK),
    ]);
    return { baseTypes, db: createStatsDb(stats, pools), fallback: createFallbackDb(fallback) };
  });
  const poe2 = once(async () => {
    const [baseTypes, stats] = await Promise.all([
      readTable(deps, POE2_BASE_TYPES),
      readTable(deps, POE2_STATS),
    ]);
    return {
      baseTypes,
      db: createStatsDb(stats, NO_POOLS, POE2_STAT_RULES),
      fallback: createFallbackDb({ result: [] }),
    };
  });
  return {
    search: async (game = 'poe1') => await (game === 'poe2' ? poe2() : poe1()),
    stash: stashOnce(deps),
  };
};
