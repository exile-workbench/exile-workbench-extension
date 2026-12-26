// @layer module. S33 R5, AC4: every click target of the four recorded builds runs the worker's pipeline (decode, resolve, match, query, URL) through the defining files over the built game data and default settings, and equals the old extension's frozen output, except the differences ACCEPTED lists (fixtures/golden/NOTES.md gives each one's evidence). Skipped, by name, where a vendor/ submodule is not filled; a missing or changed tracked recorded source fails.
import { parseJsonText } from '@exile-workbench/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  BaseTypes,
  FallbackStats,
  JewelPools,
  StatsTable,
} from '../src/lib/game-data/tables.ts';
import { buildGemQuery } from '../src/lib/pob/gem-query.ts';
import { searchItemName } from '../src/lib/pob/item-name.ts';
import { buildItemQuery, queryItemOf, type TradeQuery } from '../src/lib/pob/query.ts';
import { resolveTarget, type ResolveRefusal } from '../src/lib/pob/targets.ts';
import { tradeUrl } from '../src/lib/pob/url.ts';
import { resolveSettings, type Settings } from '../src/lib/settings/settings.ts';
import { createStatsDb, type StatsDb } from '../src/lib/stats/db.ts';
import { createFallbackDb, type FallbackDb } from '../src/lib/stats/fallback.ts';
import { parseItemText } from '../src/lib/stats/item-lines.ts';
import { matchMods } from '../src/lib/stats/match.ts';
import type { MatchItem, MatchOptions } from '../src/lib/stats/types.ts';
import { buildGameDataInMemory, vendorFilled } from './game-data.ts';
import {
  field,
  foulbornSearch,
  isObject,
  list,
  loadGoldenBuild,
  str,
  wireOf,
  type GoldenBuild,
  type GoldenEntry,
} from './golden-builds.ts';

/**
 * A difference from the golden query that traces to the vendored stats table (vendor/apt's stats.ndjson) being newer
 * than the old extension's copy; NOTES.md holds each one's target in words and its evidence. `id`: the stat filter at
 * `filter` (its index in the golden's one stat group) now carries `to` instead of `from`. `moved`: the filter `id` now
 * stands at index `to` (the newer table no longer words its line as PoB does, so the fallback list matches it, and
 * fallback filters follow the table's). `foulborn`: the old extension searched the decorated name, which the trade
 * site refuses (S23 R14); the search now carries the bare name and the Foulborn filter. The url is the golden url's prefix with the changed query.
 */
type Accepted =
  | {
      readonly kind: 'id';
      readonly build: number;
      readonly index: number;
      readonly filter: number;
      readonly from: string;
      readonly to: string;
    }
  | {
      readonly kind: 'moved';
      readonly build: number;
      readonly index: number;
      readonly id: string;
      readonly to: number;
    }
  | { readonly kind: 'foulborn'; readonly build: number; readonly index: number };

const ACCEPTED = [
  { kind: 'moved', build: 1, index: 109, id: 'explicit.stat_1943415243', to: 7 },
  { kind: 'moved', build: 1, index: 125, id: 'explicit.stat_1943415243', to: 7 },
  { kind: 'moved', build: 2, index: 34, id: 'explicit.stat_443525707', to: 6 },
  { kind: 'moved', build: 2, index: 34, id: 'explicit.stat_3175679225', to: 7 },
  { kind: 'moved', build: 4, index: 10, id: 'explicit.stat_3917489142', to: 6 },
  { kind: 'foulborn', build: 1, index: 151 },
  { kind: 'foulborn', build: 1, index: 158 },
  { kind: 'foulborn', build: 2, index: 208 },
  { kind: 'foulborn', build: 2, index: 214 },
  { kind: 'foulborn', build: 2, index: 222 },
  { kind: 'foulborn', build: 3, index: 40 },
  { kind: 'foulborn', build: 3, index: 55 },
  { kind: 'foulborn', build: 3, index: 83 },
  { kind: 'foulborn', build: 3, index: 85 },
] as const satisfies readonly Accepted[];

const LEAGUE = 'Standard';
const URL_PREFIX = `https://www.pathofexile.com/trade/search/${LEAGUE}?q=`;
// Only an unfilled vendor/ submodule skips; a missing or changed tracked recorded source fails buildGameDataInMemory.
const PRESENT = vendorFilled();

const json = (text: string | undefined, name: string): unknown => {
  const parsed = parseJsonText(text ?? '');
  if (!parsed.ok) {
    throw new Error(`game data: ${name} did not parse`);
  }
  return parsed.value;
};

// The step's own output (makeGameData, tested in build/game-data): only its outline is checked here.
const isTable = (value: unknown): value is StatsTable =>
  isObject(value) && 'entries' in value && Array.isArray(value.entries);
const isPools = (value: unknown): value is JewelPools => isObject(value) && 'families' in value;
const isFallback = (value: unknown): value is FallbackStats =>
  isObject(value) && 'result' in value && Array.isArray(value.result);
const isBases = (value: unknown): value is BaseTypes =>
  isObject(value) && 'flask' in value && Array.isArray(value.flask);

type Data = { readonly db: StatsDb; readonly fallback: FallbackDb; readonly bases: BaseTypes };

// The worker's tables: built once, indexed once (createStatsDb, createFallbackDb), read by every target.
const loadData = async (): Promise<Data> => {
  const built = await buildGameDataInMemory();
  const table = json(built.output('stats.json'), 'stats.json');
  const pools = json(built.output('jewel-pools.json'), 'jewel-pools.json');
  const fallback = json(built.output('stats-fallback.json'), 'stats-fallback.json');
  const bases = json(built.output('base-types.json'), 'base-types.json');
  if (!isTable(table) || !isPools(pools) || !isFallback(fallback) || !isBases(bases)) {
    throw new Error('game data: an output has another shape');
  }
  return { db: createStatsDb(table, pools), fallback: createFallbackDb(fallback), bases };
};

/** One target's answer in the golden entry's terms, each member as text: JSON keeps the key order. */
type Outcome = {
  readonly query: string;
  readonly url: string;
  readonly itemName: string;
  readonly unmatched: string;
  readonly error: string;
};
const KEYS = ['query', 'url', 'itemName', 'unmatched', 'error'] as const;

type Answer = {
  readonly query: unknown;
  readonly url: string | null;
  readonly itemName: string | null;
  readonly unmatched: readonly string[];
  readonly error: string | null;
};

const outcome = ({ query, url, itemName, unmatched, error }: Answer): Outcome => ({
  query: JSON.stringify(query),
  url: String(url),
  itemName: String(itemName),
  unmatched: JSON.stringify(unmatched),
  error: String(error),
});

const refused = (error: string): Outcome =>
  outcome({ query: null, url: null, itemName: null, unmatched: [], error });

// The old extension's message for the one refusal a golden target holds.
const refusalText = (refusal: ResolveRefusal): string =>
  refusal.kind === 'granted-by-item'
    ? `"${refusal.name}" is granted by an item, not a gem`
    : refusal.kind;

const urlOf = (query: TradeQuery): string => {
  const url = tradeUrl('poe1', LEAGUE, query);
  return url.ok ? url.value : url.error.kind;
};

type Run = { readonly data: Data; readonly settings: Settings };

const runEntry = (golden: GoldenBuild, entry: GoldenEntry, { data, settings }: Run): Outcome => {
  const { target, selects } = wireOf(golden, entry);
  const resolved = resolveTarget(golden.build, target, selects);
  if (!resolved.ok) {
    return refused(refusalText(resolved.error));
  }
  if (resolved.value.kind === 'gem') {
    const query = buildGemQuery(resolved.value.gem, settings);
    const itemName = searchItemName({ kind: 'gem', gem: resolved.value.gem, settings });
    return outcome({ query, url: urlOf(query), itemName, unmatched: [], error: null });
  }
  const parsed = parseItemText(resolved.value.item.text);
  const item = queryItemOf(parsed, data.bases, settings);
  // The query item's base goes to the matcher: a magic flask's base resolved out of its affixed name, as the worker does.
  const matchItem: MatchItem = {
    slot: resolved.value.slot,
    baseType: item.baseType,
    name: item.name,
  };
  const options: MatchOptions = { db: data.db, fallback: data.fallback, settings, item: matchItem };
  const match = matchMods(parsed.mods, options);
  const query = buildItemQuery(item, match, settings);
  if (!query.ok) {
    return refused(query.error.kind);
  }
  // The worker's own name rule: a timeless jewel by its bare unique name, as its query searches it.
  const itemName = searchItemName({ kind: 'item', item });
  const url = urlOf(query.value);
  return outcome({ query: query.value, url, itemName, unmatched: match.unmatched, error: null });
};

// The golden's one stat group's filters, and the query with them replaced (every other member in its place).
const goldenFilters = (query: unknown): readonly unknown[] =>
  list(field(list(field(field(query, 'query'), 'stats'))[0], 'filters'));
const withFilters = (query: unknown, filters: readonly unknown[]): unknown => {
  const inner = field(query, 'query');
  const group = list(field(inner, 'stats'))[0];
  const stats = [{ ...(isObject(group) ? group : {}), filters }];
  return { ...(isObject(query) ? query : {}), query: { ...(isObject(inner) ? inner : {}), stats } };
};

const applyAccepted = (query: unknown, accepted: readonly Accepted[]): unknown => {
  const renamed = goldenFilters(query).map((filter, i) => {
    const change = accepted.find((a) => a.kind === 'id' && a.filter === i);
    if (change?.kind !== 'id') {
      return filter;
    }
    // The listed old id must be the golden's: a list entry that no longer describes the golden fails here.
    expect(str(field(filter, 'id'))).toBe(change.from);
    return { ...(isObject(filter) ? filter : {}), id: change.to };
  });
  const moves = accepted
    .flatMap((a) => (a.kind === 'moved' ? [a] : []))
    .sort((a, b) => a.to - b.to);
  const kept = renamed.filter((f) => !moves.some((m) => field(f, 'id') === m.id));
  expect(renamed.length - kept.length).toBe(moves.length);
  for (const move of moves) {
    kept.splice(
      move.to,
      0,
      renamed.find((f) => field(f, 'id') === move.id),
    );
  }
  return withFilters(query, kept);
};

/** The golden entry as text, with the accepted differences of its (build, index) applied. */
const expectedOf = (entry: GoldenEntry, accepted: readonly Accepted[]): Outcome => {
  if (accepted.length === 0) {
    return outcome(entry);
  }
  const moved = applyAccepted(entry.query, accepted);
  const query = accepted.some((a) => a.kind === 'foulborn') ? foulbornSearch(moved) : moved;
  const url = `${URL_PREFIX}${encodeURIComponent(JSON.stringify(query))}`;
  // A listed difference that the pipeline no longer shows must fail: the change has to change the golden.
  expect(JSON.stringify(query)).not.toBe(JSON.stringify(entry.query));
  return outcome({ ...entry, query, url });
};

describe.skipIf(!PRESENT)('golden parity', () => {
  let goldens: readonly GoldenBuild[] = [];
  let data: Data | null = null;
  beforeAll(async () => {
    [goldens, data] = await Promise.all([
      Promise.all([1, 2, 3, 4].map(loadGoldenBuild)),
      loadData(),
    ]);
  });

  it('for every target of the four builds the query JSON and the unmatched list equal the golden, except the entries NOTES.md lists, each with its stat id and the vendored-data reason', () => {
    const settings = resolveSettings(undefined);
    const differs: string[] = [];
    const used = new Set<Accepted>();
    let checked = 0;
    goldens.forEach((golden, b) => {
      expect(golden.league).toBe(LEAGUE);
      golden.entries.forEach((entry, index) => {
        // The golden url is exactly the prefix and its query: an accepted url is derived the same way.
        expect(entry.url ?? URL_PREFIX).toBe(
          entry.url === null
            ? URL_PREFIX
            : `${URL_PREFIX}${encodeURIComponent(JSON.stringify(entry.query))}`,
        );
        const accepted = ACCEPTED.filter((a) => a.build === b + 1 && a.index === index);
        accepted.forEach((a) => used.add(a));
        const want = expectedOf(entry, accepted);
        const got = data === null ? null : runEntry(golden, entry, { data, settings });
        for (const key of KEYS) {
          if (got?.[key] !== want[key]) {
            differs.push(
              `build${String(b + 1)} #${String(index)} ${key}\n  got  ${String(got?.[key])}\n  want ${want[key]}`,
            );
          }
        }
        checked += 1;
      });
    });
    expect(differs).toEqual([]);
    expect({ checked, accepted: used.size }).toEqual({ checked: 1383, accepted: ACCEPTED.length });
  });
});
