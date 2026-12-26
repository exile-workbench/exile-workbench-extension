// S33 R12: what a PoE2 search needs beside the PoE1 pipeline it shares (decode, XML reader, target resolver, stat matcher): PoB2's dialect, PoE2's matcher rules as data, PoB2's item text cut to the lines a trade2 search reads, and the trade2 query of an item or a gem (`vendor/ee2/renderer/src/web/price-check/trade/pathofexile-trade.ts` createTradeRequest is the reference; the differences are listed in test/fixtures/golden/poe2/REVIEW.md).
import type { PobGem } from '@exile-workbench/contracts/browser-ext';
import type { BaseTypes } from '../game-data/tables.ts';
import type { Settings } from '../settings/settings.ts';
import type { StatRules, StatsDb } from '../stats/db.ts';
import type { FallbackDb } from '../stats/fallback.ts';
import { parseItemText, stripTags } from '../stats/item-lines.ts';
import { matchMods } from '../stats/match.ts';
import type { MatchResult, ParsedItem } from '../stats/types.ts';
import { searchItemName } from './item-name.ts';
import {
  filtersBlock,
  type FilterGroup,
  type QueryItem,
  queryItemOf,
  tradeFilters,
  type TradeQuery,
} from './query.ts';
import type { Resolved } from './targets.ts';
import type { PobDialect } from './xml.ts';
import { pickPoe2Ids } from './poe2-class.ts';

type StatGroup = TradeQuery['query']['stats'][number];
type QueryStat = StatGroup['filters'][number];

/** PoB2's export: root `PathOfBuilding2`; support gem ids under both `Metadata/Items/Gem/` and `.../Gems/` (recorded). */
export const POE2_DIALECT = {
  root: 'PathOfBuilding2',
  supportGemId: /^Metadata\/Items\/Gems?\/Support/u,
} as const satisfies PobDialect;

/**
 * PoE2's matcher rules: EE2's groups (a revealed desecrated mod searches as explicit, as EE2 does for an item that
 * can still be modified), no PoE1 alias, override, cooldown craft, jewel pool or cluster rule: none is verified for
 * PoE2, so none fires.
 */
export const POE2_STAT_RULES = {
  groupOrder: ['explicit', 'implicit', 'enchant', 'fractured', 'desecrated', 'crafted', 'pseudo'],
  groupOverrides: {},
  idOverrides: {},
  aliases: [],
  cooldown: null,
  jewelFamily: () => null,
  implicitSection: () => 'implicit',
  pickIds: pickPoe2Ids,
  randomSupportUniques: [],
} as const satisfies StatRules;

const IMPLICITS = /^Implicits: (\d+)$/u;
/**
 * PoB2 lines that are no mod of the item: the rune list and socket count lines, a base's charm slots and spirit,
 * the quality cap note, the sanctified flag, and a base's granted skill ("Grants Skill: Level 18 Unleash": its base is
 * already the query's type).
 */
const NOT_A_MOD = [
  /^Rune: /u,
  /^Charm Slots: /u,
  /^Spirit: /u,
  /^Maximum Quality is /u,
  /^Sanctified$/u,
  /^Grants Skill: /u,
] as const;
// A socketed rune's or soul core's line: the rune is swapped freely, so a search for the item never asks for it.
const RUNE_TAG = '{rune}';

/** PoB2's item text cut for the PoE1 reader, and the socketed rune lines left out of the search. */
export type Poe2ItemText = { readonly text: string; readonly runeLines: readonly string[] };

/**
 * The item text `parseItemText` reads: lines that are no mod dropped, rune lines dropped (each lowers `Implicits: N`
 * when inside its block), an enchant line marked `{crafted}` so the matcher takes it as enchanted (a crafted implicit
 * is an enchant, `match.ts`). `flavour`: the unique's flavour lines from PoB2's own table (Data/FlavourText.lua); a
 * pasted item carries them as explicit lines (Classes/Item.lua BuildRaw writes explicitModLines unmarked), so an
 * explicit line equal to one is dropped.
 */
export const poe2ItemText = (text: string, flavour: readonly string[] = []): Poe2ItemText => {
  const lines = text.split('\n').map((line) => line.trim());
  const out: string[] = [];
  const runeLines: string[] = [];
  let marker = -1;
  let left = 0;
  let dropped = 0;
  // Each `Implicits: N` marker loses only the lines dropped inside its own block.
  const settle = (): void => {
    const head = out[marker];
    if (head !== undefined && dropped > 0) {
      out[marker] = `Implicits: ${String(Number(IMPLICITS.exec(head)?.[1]) - dropped)}`;
    }
    dropped = 0;
  };
  for (const line of lines) {
    const count = IMPLICITS.exec(line);
    if (count !== null) {
      settle();
      marker = out.length;
      left = Number(count[1]);
      out.push(line);
      continue;
    }
    const inImplicits = left > 0;
    left = Math.max(0, left - 1);
    const rune = line.includes(RUNE_TAG);
    const flavourLine = !inImplicits && flavour.includes(line);
    if (rune || flavourLine || NOT_A_MOD.some((re) => re.test(line))) {
      if (rune) {
        runeLines.push(stripTags(line));
      }
      dropped += Number(inImplicits);
      continue;
    }
    out.push(line.includes('{enchant}') ? `{crafted}${line}` : line);
  }
  settle();
  return { text: out.join('\n'), runeLines };
};

/** A PoE2 item the search refuses in words: a timeless jewel (its seed stats are not verified for trade2). */
type Poe2ItemRefusal = { readonly kind: 'not-supported'; readonly what: string };

const TIMELESS_BASE = 'Timeless Jewel';

/** The refusal of a PoE2 item kind this search does not build, or null. */
const poe2RefusedItem = (item: ParsedItem): Poe2ItemRefusal | null =>
  item.baseType === TIMELESS_BASE ? { kind: 'not-supported', what: 'PoE2 timeless jewels' } : null;

const queryStat = (filter: MatchResult['filters'][number]): QueryStat => {
  const value = {
    ...(filter.min === undefined ? {} : { min: filter.min }),
    ...(filter.max === undefined ? {} : { max: filter.max }),
  };
  return Object.keys(value).length === 0 ? { id: filter.id } : { id: filter.id, value };
};

// One stat group: the filters deduplicated by id (first wins), `and` or `count` by the search mode as on PoE1.
const statGroup = (match: MatchResult, settings: Settings): StatGroup => {
  const seen = new Set<string>();
  const stats: QueryStat[] = [];
  for (const filter of match.filters) {
    if (!seen.has(filter.id)) {
      seen.add(filter.id);
      stats.push(queryStat(filter));
    }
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

const YES = { option: 'true' } as const;

/**
 * The trade2 query of an item (EE2's createTradeRequest's member names): a unique searches its name and base, any
 * other item its base; `type_filters` holds rarity, item level and quality (trade2 moved the last two there from
 * PoE1's `misc_filters`), `misc_filters` corrupted; null when there is nothing to search.
 */
const buildPoe2ItemQuery = (
  item: QueryItem,
  match: MatchResult,
  settings: Settings,
): TradeQuery | null => {
  const unique = item.rarity === 'UNIQUE' || item.rarity === 'RELIC';
  const name = unique ? item.name : null;
  const stats = statGroup(match, settings);
  if (name === null && item.baseType === null && stats.filters.length === 0) {
    return null;
  }
  const type: FilterGroup = {
    ...(!unique && settings.rarityNonUnique ? { rarity: { option: 'nonunique' } } : {}),
    ...(settings.minItemLevel && item.itemLevel !== null ? { ilvl: { min: item.itemLevel } } : {}),
    ...(settings.minQuality && item.quality !== null ? { quality: { min: item.quality } } : {}),
  };
  const filters = filtersBlock({
    type,
    misc: item.corrupted && settings.matchCorrupted ? { corrupted: YES } : {},
    trade: tradeFilters(settings),
  });
  return {
    query: {
      status: { option: settings.listingMode },
      stats: [stats],
      ...(name === null ? {} : { name }),
      ...(item.baseType === null ? {} : { type: item.baseType }),
      ...(filters === null ? {} : { filters }),
    },
    sort: { price: 'asc' },
  };
};

/** The tables a PoE2 search reads: PoE2's base types, its stats db (`POE2_STAT_RULES`) and an empty fallback list. */
export type Poe2Tables = {
  readonly baseTypes: BaseTypes;
  readonly db: StatsDb;
  readonly fallback: FallbackDb;
};

/** A PoE2 search built: the query, the name the answer shows, the unmatched lines (the rune lines are not among them). */
export type Poe2Built =
  | {
      readonly kind: 'built';
      readonly query: TradeQuery;
      readonly itemName: string;
      readonly unmatched: readonly string[];
    }
  | { readonly kind: 'nothing-to-search' }
  | Poe2ItemRefusal;

/**
 * The db as one search sees it, recording the first line of every query the class gate refused: the unknown-base
 * reason names only such a line. A shallow copy per search: the indexes are shared, not rebuilt.
 */
const recordingGate = (
  base: StatsDb,
): { readonly db: StatsDb; readonly gateRefused: Set<string> } => {
  const gateRefused = new Set<string>();
  const { pickIds } = base.rules;
  const db: StatsDb = {
    ...base,
    rules: {
      ...base.rules,
      pickIds: (entry, query) => {
        const ids = pickIds(entry, query);
        if (ids === null) {
          gateRefused.add(query.text.split('\n')[0] ?? '');
        }
        return ids;
      },
    },
  };
  return { db, gateRefused };
};

/** The PoE2 query of a resolved item or gem: the PoE1 reader and matcher over PoE2's cut text and tables. */
export const buildPoe2Search = (
  resolved: Resolved,
  tables: Poe2Tables,
  settings: Settings,
): Poe2Built => {
  if (resolved.kind === 'gem') {
    // The shown name is what is searched: PoE1's name rule appends " Support", PoE2's gem types carry none.
    const query = buildPoe2GemQuery(resolved.gem, settings);
    return { kind: 'built', query, itemName: query.query.type ?? resolved.gem.name, unmatched: [] };
  }
  const { header } = resolved;
  const flavour =
    header.rarity === 'UNIQUE' && header.name !== null
      ? tables.baseTypes.flavour?.[header.name]
      : undefined;
  const parsed = parseItemText(poe2ItemText(resolved.item.text, flavour).text);
  const refused = poe2RefusedItem(parsed);
  if (refused !== null) {
    return refused;
  }
  const item = queryItemOf(parsed, tables.baseTypes, settings);
  // EE2 decides a class-gated line by the base's item class (review T1); an unknown base decides none of them.
  const itemClass = item.baseType === null ? undefined : tables.baseTypes.classes?.[item.baseType];
  const { db, gateRefused } = recordingGate(tables.db);
  const match = matchMods(parsed.mods, {
    db,
    fallback: tables.fallback,
    settings,
    item: {
      slot: resolved.slot,
      baseType: item.baseType,
      name: item.name,
      itemClass,
      unique: item.rarity === 'UNIQUE' || item.rarity === 'RELIC',
    },
  });
  const unknownBase =
    itemClass === undefined && match.unmatched.some((line) => gateRefused.has(line))
      ? [
          `${item.baseType ?? 'this base'} is not in the PoE2 item table: lines that depend on its item class were not searched`,
        ]
      : [];
  const query = buildPoe2ItemQuery(item, match, settings);
  return query === null
    ? { kind: 'nothing-to-search' }
    : {
        kind: 'built',
        query,
        itemName: searchItemName({ kind: 'item', item }),
        unmatched: [...match.unmatched, ...unknownBase],
      };
};

/**
 * The trade2 query of a gem: its name as the type (PoE2 support gems carry no " Support" suffix: EE2's items.ndjson
 * names "Atziri's Impatience"), `misc_filters.gem_level` and `type_filters.quality` minimums per the settings.
 */
const buildPoe2GemQuery = (gem: PobGem, settings: Settings): TradeQuery => {
  const filters = filtersBlock({
    misc: settings.useItemValues ? { gem_level: { min: gem.level } } : {},
    type: settings.useItemValues && gem.quality > 0 ? { quality: { min: gem.quality } } : {},
    trade: tradeFilters(settings),
  });
  return {
    query: {
      status: { option: settings.listingMode },
      type: gem.name,
      stats: [{ type: 'and', filters: [] }],
      ...(filters === null ? {} : { filters }),
    },
    sort: { price: 'asc' },
  };
};
