// S33 R4: an item's PoE1 trade query from its matched stat filters and the settings: status, the stat group, name and type, the timeless jewel's bare name and exact seed, the magic base, links, item level, quality, corrupted, influences and rarity (`pts: src/lib/query-build.ts:52-127`, `search.ts:54-62`, `:205-238`, `:274-281`, written new).
import type { Result } from '@exile-workbench/contracts';
import { undecoratedName } from '@exile-workbench/contracts/foulborn';
import type { BaseTypes } from '../game-data/tables.ts';
import type { Settings } from '../settings/settings.ts';
import type { MatchResult, ParsedItem, StatFilter } from '../stats/types.ts';

type OptionFilter = { readonly option: string };
type MinFilter = { readonly min: number };
/** One `filters` member of a filter group (`misc_filters`, `type_filters`, ...), keyed by the trade site's name. */
export type FilterGroup = Readonly<Record<string, OptionFilter | MinFilter>>;
export type QueryFilters = Readonly<Record<string, { readonly filters: FilterGroup }>>;
type QueryStat = {
  readonly id: string;
  readonly value?: { readonly min?: number; readonly max?: number };
};
type StatGroup = {
  readonly type: 'and' | 'count';
  readonly filters: readonly QueryStat[];
  readonly value?: { readonly min: number };
};

/** The `q` of a trade search URL. Members are built in the old extension's order, so its JSON text equals the old one. */
export type TradeQuery = {
  readonly query: {
    readonly status: { readonly option: Settings['listingMode'] };
    readonly type?: string;
    readonly stats: readonly StatGroup[];
    readonly name?: string;
    readonly filters?: QueryFilters;
  };
  readonly sort: { readonly price: 'asc' };
};

/** What the query reads of an item besides its mods: the header (a timeless jewel's name cut, a magic base resolved) and the flags. */
export type QueryItem = {
  readonly rarity: ParsedItem['rarity'];
  readonly name: string | null;
  readonly baseType: string | null;
  readonly corrupted: boolean;
  readonly synthesised: boolean;
  /** The influence lines as PoB writes them ("Shaper Item", "Searing Exarch Item"). */
  readonly influences: readonly string[];
  readonly quality: number | null;
  readonly itemLevel: number | null;
  /** The longest linked group of the item's sockets, 0 without sockets. */
  readonly links: number;
};

// Classic influences have no misc filter on the trade site: a pseudo stat each (the old stats list's "pseudo" group).
const INFLUENCE_PSEUDO: Readonly<Record<string, string>> = {
  'Shaper Item': 'pseudo.pseudo_has_shaper_influence',
  'Elder Item': 'pseudo.pseudo_has_elder_influence',
  'Hunter Item': 'pseudo.pseudo_has_hunter_influence',
  'Crusader Item': 'pseudo.pseudo_has_crusader_influence',
  'Redeemer Item': 'pseudo.pseudo_has_redeemer_influence',
  'Warlord Item': 'pseudo.pseudo_has_warlord_influence',
} as const;

// PoB names a timeless jewel "<unique> <seed>; <variant>; <notable>": the site refuses a search by that whole name.
const TIMELESS_NAME =
  /^(?:Glorious Vanity|Lethal Pride|Brutal Restraint|Militant Faith|Elegant Hubris|Heroic Tragedy)\b/u;
const TIMELESS_BASE = 'Timeless Jewel';
const TIMELESS_SEED_STAT = 'explicit.pseudo_timeless_jewel_';

/**
 * The base hiding in a magic item's affixed name ("Masochist's Quicksilver Flask of the Owl"): the longest whole-word
 * span that names a base, case-sensitive, so "Ring" is never read out of "Ringmail" and "Gold Flask" beats "Gold".
 */
const magicBaseOf = (
  affixedName: string,
  bases: BaseTypes,
): { readonly type: string; readonly isFlask: boolean } | null => {
  const flasks = new Set(bases.flask);
  const known = new Set([...bases.flask, ...bases.other]);
  const words = affixedName.trim().split(/\s+/u);
  let best: string | null = null;
  for (let i = 0; i < words.length; i += 1) {
    for (let j = i + 1; j <= words.length; j += 1) {
      const span = words.slice(i, j).join(' ');
      if (known.has(span) && span.length > (best?.length ?? 0)) {
        best = span;
      }
    }
  }
  return best === null ? null : { type: best, isFlask: flasks.has(best) };
};

/**
 * The query's view of a parsed item: a timeless jewel's bare unique name, a magic item's base by `magicBaseType` (a
 * flask's base is its function, so `flasks` is the default); the flags as the parser read them.
 */
export const queryItemOf = (item: ParsedItem, bases: BaseTypes, settings: Settings): QueryItem => {
  const name =
    item.baseType === TIMELESS_BASE && item.name !== null
      ? (TIMELESS_NAME.exec(item.name)?.[0] ?? item.name)
      : item.name;
  const magic =
    item.rarity === 'MAGIC' && settings.magicBaseType !== 'off' && name !== null
      ? magicBaseOf(name, bases)
      : null;
  const baseType =
    magic !== null && (settings.magicBaseType === 'all' || magic.isFlask)
      ? magic.type
      : item.baseType;
  const { rarity, corrupted, synthesised, influences, quality, itemLevel, links } = item;
  return { rarity, name, baseType, corrupted, synthesised, influences, quality, itemLevel, links };
};

/** `trade_filters`: the listed-recency filter, none for "any time". */
export const tradeFilters = (settings: Settings): FilterGroup =>
  settings.listedRecency === 'any' ? {} : { indexed: { option: settings.listedRecency } };

type Groups = {
  readonly misc?: FilterGroup;
  readonly type?: FilterGroup;
  readonly trade?: FilterGroup;
  readonly socket?: FilterGroup;
};

/** `query.filters` with each non-empty group in the site's order; null when every group is empty. */
export const filtersBlock = (groups: Groups): QueryFilters | null => {
  const entries = (
    [
      ['misc_filters', groups.misc],
      ['type_filters', groups.type],
      ['trade_filters', groups.trade],
      ['socket_filters', groups.socket],
    ] as const
  ).filter(([, group]) => group !== undefined && Object.keys(group).length > 0);
  return entries.length === 0
    ? null
    : Object.fromEntries(entries.map(([key, group]) => [key, { filters: group ?? {} }]));
};

/** `nothing-to-search`: no name, no type and no stat filter, e.g. a rare whose every mod went unmatched. */
export type ItemQueryRefusal = { readonly kind: 'nothing-to-search' };

// A timeless jewel's seed is only useful exact (min = max = seed), whatever `useItemValues` says; an unresolved
// "(a-b)" seed range searches the stat valueless.
const withSeed = (item: QueryItem, filter: StatFilter): StatFilter => {
  if (item.baseType !== TIMELESS_BASE || !filter.id.startsWith(TIMELESS_SEED_STAT)) {
    return filter;
  }
  if (/\(\d+-\d+\)/u.test(filter.line)) {
    return { id: filter.id, line: filter.line };
  }
  const seed = /\d+/u.exec(filter.line)?.[0];
  return seed === undefined
    ? filter
    : { id: filter.id, line: filter.line, min: Number(seed), max: Number(seed) };
};

const queryStat = (filter: StatFilter): QueryStat => {
  const value = {
    ...(filter.min === undefined ? {} : { min: filter.min }),
    ...(filter.max === undefined ? {} : { max: filter.max }),
  };
  return Object.keys(value).length === 0 ? { id: filter.id } : { id: filter.id, value };
};

/** The one stat group: the filters deduplicated by id (first wins), then the classic influences' pseudo stats. */
const statGroup = (item: QueryItem, match: MatchResult, settings: Settings): StatGroup => {
  const seen = new Set<string>();
  const stats: QueryStat[] = [];
  const add = (stat: QueryStat): void => {
    if (!seen.has(stat.id)) {
      seen.add(stat.id);
      stats.push(stat);
    }
  };
  match.filters.forEach((filter) => {
    add(queryStat(withSeed(item, filter)));
  });
  if (settings.matchInfluence) {
    item.influences.forEach((influence) => {
      const id = INFLUENCE_PSEUDO[influence];
      if (id !== undefined) {
        add({ id });
      }
    });
  }
  const share = { and: null, count75: 0.75, count50: 0.5 }[settings.searchMode];
  return share === null
    ? { type: 'and', filters: stats }
    : {
        type: 'count',
        filters: stats,
        value: { min: Math.max(1, Math.ceil(share * stats.length)) },
      };
};

type Member = readonly [key: string, filter: OptionFilter | MinFilter | null];

const YES: OptionFilter = { option: 'true' } as const;
const minOf = (value: number | null): MinFilter | null => (value === null ? null : { min: value });

/** The members that are set, in their order. */
const group = (members: readonly Member[]): FilterGroup =>
  Object.fromEntries(members.flatMap(([key, filter]) => (filter === null ? [] : [[key, filter]])));

const UNIQUE_RARITIES: readonly string[] = ['UNIQUE', 'RELIC'] as const;
const isUnique = (item: QueryItem): boolean => UNIQUE_RARITIES.includes(item.rarity);
/** PoB keeps the game's "Foulborn " before a mutated unique's name; the site reads the mutation from its own filter (S23 R14). */
const isFoulborn = (item: QueryItem): boolean =>
  isUnique(item) && item.name !== null && undecoratedName(item.name) !== item.name;

/** `misc_filters` in the site's order: corrupted, the two eldritch influences, synthesised, item level, quality; then Foulborn. */
const miscFilters = (item: QueryItem, settings: Settings): FilterGroup => {
  const marked = (line: string): OptionFilter | null =>
    settings.matchInfluence && item.influences.includes(line) ? YES : null;
  return group([
    ['corrupted', item.corrupted && settings.matchCorrupted ? YES : null],
    ['searing_item', marked('Searing Exarch Item')],
    ['tangled_item', marked('Eater of Worlds Item')],
    // Synthesis marks the item's source like an influence, so it rides the same setting.
    ['synthesised_item', settings.matchInfluence && item.synthesised ? YES : null],
    ['ilvl', settings.minItemLevel ? minOf(item.itemLevel) : null],
    ['quality', settings.minQuality ? minOf(item.quality) : null],
    ['foulborn_item', isFoulborn(item) ? YES : null],
  ]);
};

const NON_UNIQUE_RARITIES: readonly string[] = ['RARE', 'MAGIC'] as const;

/**
 * The PoE1 query of an item: `status.option` is `listingMode`; a unique (a relic too) searches its name and base, a
 * Foulborn one its bare name with the Foulborn filter, any other item its base when it has one (a magic item only when
 * `queryItemOf` resolved one); `max` only on a timeless
 * jewel's seed or where the matcher set it.
 */
export const buildItemQuery = (
  item: QueryItem,
  match: MatchResult,
  settings: Settings,
): Result<TradeQuery, ItemQueryRefusal> => {
  const name = isUnique(item) && item.name !== null ? undecoratedName(item.name) : null;
  const stats = statGroup(item, match, settings);
  if (name === null && item.baseType === null && stats.filters.length === 0) {
    return { ok: false, error: { kind: 'nothing-to-search' } };
  }
  const filters = filtersBlock({
    misc: miscFilters(item, settings),
    type:
      NON_UNIQUE_RARITIES.includes(item.rarity) && settings.rarityNonUnique
        ? { rarity: { option: 'nonunique' } }
        : {},
    trade: tradeFilters(settings),
    // Fewer than 5 links narrows nothing worth a filter.
    socket: group([['links', settings.minLinks && item.links >= 5 ? minOf(item.links) : null]]),
  });
  return {
    ok: true,
    value: {
      query: {
        status: { option: settings.listingMode },
        stats: [stats],
        ...(name === null ? {} : { name }),
        ...(item.baseType === null ? {} : { type: item.baseType }),
        ...(filters === null ? {} : { filters }),
      },
      sort: { price: 'asc' },
    },
  };
};
