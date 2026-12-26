// S33 R4: matchMods, an item's mod lines to trade stat filters: the stats table first with multi-line joining, then the fallback list, the rest unmatched; the group each line prefers and value.min from the item's own roll (pts: src/lib/search.ts:282-326, written new).
import type { JewelFamily } from '../game-data/tables.ts';
import { matchDb, mergedFirstId, sameWordingIds, type DbHit, type ItemCategory } from './db.ts';
import { fallbackValue, fixedStatId, matchFallback, sameTextIds } from './fallback.ts';
import type { MatchItem, MatchOptions, MatchResult, ModLine, StatFilter } from './types.ts';

const ARMOUR_SLOTS: readonly string[] = ['Helmet', 'Body Armour', 'Gloves', 'Boots'] as const;
// An off-hand armour base in a weapon slot takes the armour-local ids; whole words, a magic affix may trail.
const OFFHAND_ARMOUR = /\b(?:Shield|Buckler|Bundle)\b/u;

/** The item class that tells a local stat from its global twin; a socket click (no slot) is a jewel. */
const categoryOf = (item: MatchItem): ItemCategory => {
  // A magic or normal item has no base line: the class comes out of the name.
  const base = item.baseType ?? item.name;
  if (item.slot === null || (base?.endsWith('Jewel') ?? false)) {
    return 'jewel';
  }
  if (ARMOUR_SLOTS.includes(item.slot)) {
    return 'armour';
  }
  if (item.slot.startsWith('Weapon ')) {
    return OFFHAND_ARMOUR.test(base ?? '') ? 'armour' : 'weapon';
  }
  return 'other';
};

type Context = {
  readonly options: MatchOptions;
  readonly category: ItemCategory;
  readonly family: JewelFamily | null;
  /** Keyed by line text, as PoB tags every copy of a line alike. */
  readonly preferredByText: ReadonlyMap<string, string>;
  /** The first `{range:}` of a text wins for every copy of it. */
  readonly fractionByText: ReadonlyMap<string, number>;
};

/** The context of one section: `section` = the group its lines prefer (implicit, enchant or explicit). */
type SectionContext = Context & { readonly section: string };

type Out = { readonly filters: StatFilter[]; readonly unmatched: string[] };

const contextOf = (lines: readonly ModLine[], options: MatchOptions): Context => {
  const category = categoryOf(options.item);
  const implicitTexts = new Set(lines.filter((l) => l.implicit).map((l) => l.text));
  const preferredByText = new Map<string, string>();
  // A crafted implicit is an enchanted one (an instilled amulet, a cluster's white line): trade lists it as enchant.
  for (const line of lines.filter((l) => l.crafted && implicitTexts.has(l.text))) {
    preferredByText.set(line.text, 'enchant');
  }
  // The explicit group already holds fractured listings: demanding fractured only narrows (a crafting base).
  if (options.settings.matchFractured) {
    for (const line of lines.filter((l) => l.fractured)) {
      preferredByText.set(line.text, 'fractured');
    }
  }
  const fractionByText = new Map<string, number>();
  for (const line of lines) {
    if (line.fraction !== undefined && !fractionByText.has(line.text)) {
      fractionByText.set(line.text, line.fraction);
    }
  }
  return {
    options,
    category,
    family: category === 'jewel' ? options.db.rules.jewelFamily(options.item.baseType) : null,
    preferredByText,
    fractionByText,
  };
};

/**
 * A fixed "Socketed Gems are Supported by Level # <gem>" line the table knows only as GGG's `indexable_support_*` id
 * searches the recorded list's first `stat_*` id of the same group and the same wording. The indexable ids are the
 * "(Random Support Gem)" roll of Forbidden Shako and the like: the old extension found live that
 * `indexable_support_24` returns 3 listings, all Shako rolls, while `stat_749770518` returns 356 for the same
 * Inspiration line on Bitterdream (pts: src/lib/stat-db.ts:38-49, test/stat-db.test.ts:163). The table keeps the
 * indexable id where the list has no `stat_*` twin. On the uniques whose support line IS that random roll it goes the
 * other way: where the table merges a fixed id and an indexable one under one wording (stats.ndjson:8124, :8165, the
 * fixed one first), the line searches the indexable id.
 */
const fixedSupportId = (id: string, line: string, ctx: SectionContext): string => {
  const dot = id.indexOf('.');
  const indexable = `${id.slice(0, dot)}.indexable_support_`;
  // The game's own list (StatRules.randomSupportUniques): PoE1's two Shakos, none for PoE2.
  if (ctx.options.db.rules.randomSupportUniques.includes(ctx.options.item.name ?? '')) {
    return id.startsWith(indexable)
      ? id
      : (sameWordingIds(ctx.options.db, id).find((other) => other.startsWith(indexable)) ?? id);
  }
  return id.startsWith(indexable)
    ? (fixedStatId(ctx.options.fallback, line, id.slice(0, dot)) ?? id)
    : id;
};
const filterOf = (hit: DbHit, line: string, ctx: SectionContext): StatFilter => {
  const id = fixedSupportId(hit.id, line, ctx);
  const value = ctx.options.settings.useItemValues ? hit.value : undefined;
  if (value === undefined) {
    return { id, line };
  }
  return hit.maxOnly ? { id, max: value, line } : { id, min: value, line };
};

type Found = { readonly hit: DbHit; readonly text: string; readonly used: number };

/** The longest join of lines from `start` the table matches (several trade stats span lines), or null. */
const longestHit = (texts: readonly string[], start: number, ctx: SectionContext): Found | null => {
  const first = texts[start] ?? '';
  for (let k = Math.min(ctx.options.db.maxLines, texts.length - start); k >= 1; k--) {
    const text = texts.slice(start, start + k).join('\n');
    // A join takes its first line's preference and roll.
    const hit = matchDb(ctx.options.db, {
      text,
      fraction: ctx.fractionByText.get(first),
      preferred: ctx.preferredByText.get(first) ?? ctx.section,
      category: ctx.category,
      family: ctx.family,
      itemClass: ctx.options.item.itemClass,
      unique: ctx.options.item.unique ?? false,
    });
    if (hit !== null) {
      return { hit, text, used: k };
    }
  }
  return null;
};

const fallbackFilter = (text: string, ctx: SectionContext): StatFilter | null => {
  const { fallback, settings } = ctx.options;
  const stat = matchFallback(fallback, text, ctx.preferredByText.get(text) ?? ctx.section);
  if (stat === null) {
    return null;
  }
  // A template with no '#' is a fixed stat: a min there means nothing.
  const value =
    settings.useItemValues && stat.text.includes('#')
      ? fallbackValue(text, stat.text, ctx.fractionByText.get(text))
      : undefined;
  const id = mergedFirstId(ctx.options.db, sameTextIds(fallback, stat)) ?? stat.id;
  return value === undefined ? { id, line: text } : { id, min: value, line: text };
};

// One section: the table's hits first, then the fallback's, as the old query listed them.
const matchSection = (texts: readonly string[], ctx: SectionContext, out: Out): void => {
  const missed: string[] = [];
  for (let i = 0; i < texts.length;) {
    const found = longestHit(texts, i, ctx);
    if (found === null) {
      missed.push(texts[i] ?? '');
      i++;
    } else {
      out.filters.push(filterOf(found.hit, found.text, ctx));
      i += found.used;
    }
  }
  for (const text of missed) {
    const filter = fallbackFilter(text, ctx);
    if (filter === null) {
      out.unmatched.push(text);
    } else {
      out.filters.push(filter);
    }
  }
};

/**
 * An item's mod lines (`parseItemText(text).mods`) to trade stat filters, implicits first, in item order, one per
 * matched line or joined lines (the query builder dedupes by id), and the lines nothing matched.
 */
export const matchMods = (lines: readonly ModLine[], options: MatchOptions): MatchResult => {
  const ctx = contextOf(lines, options);
  const out: Out = { filters: [], unmatched: [] };
  const implicits = lines.filter((l) => l.implicit).map((l) => l.text);
  const explicits = lines.filter((l) => !l.implicit).map((l) => l.text);
  const section = options.db.rules.implicitSection(options.item.baseType);
  matchSection(implicits, { ...ctx, section }, out);
  matchSection(explicits, { ...ctx, section: 'explicit' }, out);
  return out;
};
