// The stats table (APT's stats.ndjson slimmed, R20) and the fallback list (GGG's recorded data/stats, D-S33-6): buildStatsTable, buildFallbackStats. Output types in src/lib/game-data/tables.ts.
import type {
  FallbackStats,
  StatEntry,
  StatMatcher,
  StatSelect,
  StatsTable,
} from '../../src/lib/game-data/tables.ts';
import { arrayAt, isRecord, isStringArray, stringAt, type JsonRecord } from './json-shape.ts';

/** The only groups a PoB item mod can become a PoE1 trade filter in. */
const KEEP_GROUPS: readonly string[] = [
  'explicit',
  'implicit',
  'crafted',
  'enchant',
  'fractured',
  'pseudo',
] as const;
/** The groups the old template fallback looked in (no pseudo: a fallback never invents a pseudo filter). */
const FALLBACK_GROUPS = ['explicit', 'implicit', 'crafted', 'enchant', 'fractured'] as const;

/** The per-game inputs of one table: GGG's filter text per id (empty when none is recorded) and the groups kept. */
type TableContext = {
  readonly gggText: ReadonlyMap<string, string>;
  readonly keep: readonly string[];
};

const keptIds = (stat: JsonRecord, keep: readonly string[]): Record<string, readonly string[]> => {
  const trade = isRecord(stat['trade']) ? stat['trade'] : {};
  const ids = isRecord(trade['ids']) ? trade['ids'] : {};
  const kept: Record<string, readonly string[]> = {};
  for (const group of keep) {
    const list = ids[group];
    if (isStringArray(list) && list.length > 0) {
      kept[group] = list;
    }
  }
  return kept;
};

const slimMatcher = (raw: unknown): StatMatcher | undefined => {
  if (!isRecord(raw)) {
    return undefined;
  }
  const str = stringAt(raw, 'string');
  if (str === undefined) {
    return undefined;
  }
  const value = raw['value'];
  return {
    str,
    ...(raw['negate'] === true ? { neg: 1 as const } : {}),
    ...(typeof value === 'number' ? { val: value } : {}),
  };
};

/** One APT stat -> its slim entry, or undefined when it can never become a trade filter. */
const slimStat = (stat: JsonRecord, ctx: TableContext): StatEntry | undefined => {
  const { gggText } = ctx;
  const ids = keptIds(stat, ctx.keep);
  const firstId = Object.values(ids)[0]?.[0];
  const matchers = arrayAt(stat, 'matchers')
    .map(slimMatcher)
    .filter((m) => m !== undefined);
  if (firstId === undefined || matchers.length === 0) {
    return undefined;
  }
  const trade = isRecord(stat['trade']) ? stat['trade'] : {};
  // APT keeps every stat in its "increased" orientation; GGG's own text without '#' is a fixed stat.
  const text = gggText.get(firstId);
  return {
    matchers,
    ids,
    ...(trade['inverted'] === true ? { inv: 1 as const } : {}),
    ...(text !== undefined && !text.includes('#') ? { nv: 1 as const } : {}),
  };
};

/** A `select` wrapper: the stat whose test is null is the default, each other one is gated on its item class. */
const selectEntry = (wrapper: JsonRecord, ctx: TableContext): StatEntry | undefined => {
  const resolve = isRecord(wrapper['resolve']) ? wrapper['resolve'] : {};
  const tests = arrayAt(resolve, 'test');
  const stats = arrayAt(wrapper, 'stats').filter(isRecord);
  const defaultStat = stats[tests.indexOf(null)];
  const base = defaultStat === undefined ? undefined : slimStat(defaultStat, ctx);
  if (base === undefined) {
    return undefined;
  }
  const sel: StatSelect[] = [];
  stats.forEach((stat, i) => {
    const cat = tests[i];
    const alt = typeof cat === 'string' ? slimStat(stat, ctx) : undefined;
    if (typeof cat === 'string' && alt !== undefined) {
      sel.push({
        cat,
        ids: alt.ids,
        ...(alt.inv === undefined ? {} : { inv: alt.inv }),
        ...(alt.nv === undefined ? {} : { nv: alt.nv }),
      });
    }
  });
  return sel.length > 0 ? { ...base, sel } : base;
};

const hasHash = (stat: JsonRecord): number => Number((stringAt(stat, 'ref') ?? '').includes('#'));

/** The entries one ndjson record yields: a wrapper flattens (a sibling with no '#' first: it names one exact roll). */
const entriesOf = (record: JsonRecord, ctx: TableContext): readonly (StatEntry | undefined)[] => {
  const stats = record['stats'];
  if (record['matchers'] === undefined && Array.isArray(stats)) {
    const resolve = isRecord(record['resolve']) ? record['resolve'] : {};
    if (resolve['strat'] === 'select') {
      return [selectEntry(record, ctx)];
    }
    // EE2's `only-type`: a stat gated on a socketed rune's host class ({ rune: 'Body Armour' }) never reads an item's
    // own line, so only the ungated (null-test) stats stay. APT (PoE1) has no such wrapper.
    const tests = arrayAt(resolve, 'test');
    const onlyType = resolve['strat'] === 'only-type';
    return stats
      .filter((_stat, i) => !onlyType || tests[i] === null)
      .filter(isRecord)
      .toSorted((a, b) => hasHash(a) - hasHash(b))
      .filter((s) => s['fromAreaMods'] === undefined)
      .map((s) => slimStat(s, ctx));
  }
  // Map-device area modifiers reuse item wording and never sit on a tradeable item.
  return record['fromAreaMods'] === undefined ? [slimStat(record, ctx)] : [];
};

/** GGG's filter text per trade id, over every group of the recorded list. */
const gggTextById = (fallback: unknown): ReadonlyMap<string, string> => {
  const texts = new Map<string, string>();
  const groups = isRecord(fallback) ? arrayAt(fallback, 'result') : [];
  for (const group of groups.filter(isRecord)) {
    for (const entry of arrayAt(group, 'entries').filter(isRecord)) {
      const id = stringAt(entry, 'id');
      const text = stringAt(entry, 'text');
      if (id !== undefined && text !== undefined) {
        texts.set(id, text);
      }
    }
  }
  return texts;
};

/**
 * APT's stat records and GGG's recorded list -> the stats table, deduplicated, in source order. `keep` = the trade
 * groups kept: PoE1's by default; PoE2 (S33 R12) passes its own with EE2's records and no recorded list.
 */
export const buildStatsTable = (
  records: readonly JsonRecord[],
  fallback: unknown,
  keep: readonly string[] = KEEP_GROUPS,
): StatsTable => {
  const ctx: TableContext = { gggText: gggTextById(fallback), keep };
  const seen = new Set<string>();
  const entries: StatEntry[] = [];
  let maxLines = 1;
  for (const entry of records.flatMap((r) => entriesOf(r, ctx))) {
    const key = entry === undefined ? '' : JSON.stringify(entry);
    if (entry !== undefined && !seen.has(key)) {
      seen.add(key);
      entries.push(entry);
      maxLines = Math.max(maxLines, ...entry.matchers.map((m) => m.str.split('\n').length));
    }
  }
  return { maxLines, entries };
};

/** GGG's recorded list cut to the fallback's groups and to the fields the fallback reads. */
export const buildFallbackStats = (fallback: unknown): FallbackStats => {
  const groups = isRecord(fallback) ? arrayAt(fallback, 'result').filter(isRecord) : [];
  const wanted: readonly string[] = FALLBACK_GROUPS;
  const result = groups
    .filter((g) => wanted.includes(stringAt(g, 'id') ?? ''))
    .map((g) => ({
      id: stringAt(g, 'id') ?? '',
      entries: arrayAt(g, 'entries')
        .filter(isRecord)
        .flatMap((e) => {
          const id = stringAt(e, 'id');
          const text = stringAt(e, 'text');
          const type = stringAt(e, 'type');
          return id === undefined || text === undefined || type === undefined
            ? []
            : [{ id, text, type }];
        }),
    }));
  if (result.length !== FALLBACK_GROUPS.length) {
    throw new Error(
      `game data: stats-fallback.json holds ${String(result.length)} of the ${String(FALLBACK_GROUPS.length)} groups ${FALLBACK_GROUPS.join(', ')}. Fix: re-copy the recorded list.`,
    );
  }
  return { result };
};
