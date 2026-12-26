// The PoE2 data supplement (S6 R14, amended 13.12.2026): puts our generated EE2-shaped rows under EE2's own items.ndjson and stats.ndjson. An EE2 row, trade id or matcher always wins, so an upstream update retires ours. Exports mergeItems, mergeStats, rowText, jsonOf, readEe2Tables, readSupplement, withSupplement, SUPPLEMENT_FILES.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJson, parseJsonText } from '@exile-workbench/contracts';
import { z } from 'zod';

/** The supplement's files, relative to the repo root (scripts/gen-poe2-supplement.mjs writes them). */
export const SUPPLEMENT_FILES = {
  items: 'packages/game-data/data/poe2/ee2-supplement-items.ndjson',
  stats: 'packages/game-data/data/poe2/ee2-supplement-stats.ndjson',
} as const;

const ItemSchema = z.looseObject({
  namespace: z.string(),
  refName: z.string().optional(),
  unique: z.looseObject({ base: z.string() }).optional(),
});
const MatcherSchema = z.looseObject({
  string: z.string(),
  advanced: z.string().optional(),
  value: z.number().optional(),
});
const StatSchema = z.looseObject({
  ref: z.string(),
  matchers: z.array(MatcherSchema),
  trade: z.looseObject({
    option: z.boolean().optional(),
    // EE2's logbook factions carry `ids: null`.
    ids: z.record(z.string(), z.array(z.string())).nullable(),
  }),
});
const GroupSchema = z.looseObject({ resolve: z.looseObject({}), stats: z.array(StatSchema) });
const LineSchema = z.union([GroupSchema, StatSchema]);
type Item = z.infer<typeof ItemSchema>;
type Matcher = z.infer<typeof MatcherSchema>;
type Stat = z.infer<typeof StatSchema>;
type Group = z.infer<typeof GroupSchema>;
type Line = z.infer<typeof LineSchema>;

/** What became of the supplement's rows: their names (`refName`, or the first `ref` of a stat line) per outcome. */
export type Merged = {
  /** The whole ndjson text, EE2's lines first and in their order. */
  readonly text: string;
  readonly added: readonly string[];
  /** The places of the added rows in the supplement. */
  readonly kept: readonly number[];
  /** EE2 holds everything the row carries. */
  readonly retired: readonly string[];
  /** The row cannot go in without changing what an EE2 line answers: left out. */
  readonly conflicts: readonly string[];
};

const rowsOf = <T>(
  ndjson: string,
  schema: z.ZodType<T>,
  name: string,
): { text: string; row: T }[] =>
  ndjson
    .split('\n')
    .filter((text) => text.trim() !== '')
    .map((text) => {
      const read = parseJson(text, schema, name);
      if (!read.ok) {
        throw new Error(`supplement: a ${name} line does not parse: ${JSON.stringify(read.error)}`);
      }
      return { text, row: read.value };
    });

/**
 * A row in upstream's own spelling (Python's json.dumps, a space behind `:` and `,`): EE2 finds whole classes of rows
 * by a piece of their text (`ITEMS_ITERATOR('": "UNIQUE"')`), which a compact line never holds.
 */
export const rowText = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(rowText).join(', ')}]`;
  }
  return typeof value === 'object' && value !== null
    ? `{${Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${JSON.stringify(k)}: ${rowText(v)}`)
        .join(', ')}}`
    : JSON.stringify(value);
};

// The trade site's own item list carries 29 uniques named INCOMPLETE, and the game data items marked [DNT]: no player can
// hold one, and EE2 copies both. A row with no name stays: it is a real unique whose name EE2 lost.
const PLACEHOLDER = /^(?:INCOMPLETE$|\[(?:DNT|UNUSED)\b)/u;
const isReal = ({ row }: { readonly row: Item }): boolean => !PLACEHOLDER.test(row.refName ?? '');

const joined = (texts: readonly string[]): string => texts.map((t) => `${t}\n`).join('');

const groupOf = (item: Item): string => `${item.namespace}::${String(item.refName)}`;
// EE2 tells a unique's rows apart by their base (Parser.ts findInDatabase), every other row by its name alone.
const keyOf = (item: Item): string => `${groupOf(item)}::${item.unique?.base ?? ''}`;

/**
 * EE2 reads the rows of one name as a run from the first (commonFind), so a row of a name EE2 knows goes right behind
 * EE2's own rows of it, and one of a new name to the end. A placeholder of either table is no item and goes nowhere.
 */
export const mergeItems = (ee2: string, supplement: string): Merged => {
  const rows = rowsOf(ee2, ItemSchema, 'items.ndjson').filter(isReal);
  const keys = new Set(rows.map(({ row }) => keyOf(row)));
  const lastOf = new Map(rows.map(({ row }, i) => [groupOf(row), i]));
  const behind = new Map<number, string[]>();
  const tail: string[] = [];
  const added: string[] = [];
  const kept: number[] = [];
  const retired: string[] = [];
  for (const [at, item] of rowsOf(supplement, ItemSchema, 'supplement items').entries()) {
    const { text, row } = item;
    const name = String(row.refName);
    if (!isReal(item)) {
      continue;
    }
    if (keys.has(keyOf(row))) {
      retired.push(name);
      continue;
    }
    keys.add(keyOf(row));
    const last = lastOf.get(groupOf(row));
    const run = last === undefined ? tail : (behind.get(last) ?? []);
    run.push(text);
    if (last !== undefined) {
      behind.set(last, run);
    }
    added.push(name);
    kept.push(at);
  }
  const out = rows.flatMap(({ text }, i) => [text, ...(behind.get(i) ?? [])]);
  return { text: joined([...out, ...tail]), added, kept, retired, conflicts: [] };
};

const isGroup = (line: Line): line is Group => Array.isArray(line['stats']);
const statsOf = (line: Line): readonly Stat[] => (isGroup(line) ? line.stats : [line]);
/** A trade id without its mod type: the stat it names (`explicit.stat_1` and `rune.stat_1` are one stat). */
const statOfId = (id: string): string => id.slice(id.indexOf('.') + 1);
const numbersOf = (stat: Stat): string[] =>
  Object.values(stat.trade.ids ?? {})
    .flat()
    .map(statOfId);
/** The text EE2's matcher index looks a line up by. */
const textOf = (m: Matcher): string => m.advanced ?? m.string;

/** EE2's lines by each stat number, matcher text and ref they answer to. */
type Lookup = Map<string, number>;
const register = (lookup: Lookup, line: Line, at: number): void => {
  for (const stat of statsOf(line)) {
    lookup.set(`ref ${stat.ref}`, at);
    numbersOf(stat).forEach((n) => lookup.set(`id ${n}`, at));
    stat.matchers.forEach((m) => lookup.set(`text ${textOf(m)}`, at));
  }
};

const keysOf = (stat: Stat): string[] => [
  `ref ${stat.ref}`,
  ...numbersOf(stat).map((n) => `id ${n}`),
  // An option text EE2 holds under another value stays EE2's (extend drops ours), so it makes no conflict.
  ...(stat.trade.option === true ? [] : stat.matchers.map((m) => `text ${textOf(m)}`)),
];

/** EE2's stat with the mod types, trade ids of a type and option values only ours names; EE2's own first and unchanged. */
const extend = (theirs: Stat, ours: Stat, lookup: Lookup): Stat => {
  const values = new Set(theirs.matchers.map((m) => m.value));
  const matchers =
    theirs.trade.option === true
      ? ours.matchers.filter((m) => !values.has(m.value) && !lookup.has(`text ${textOf(m)}`))
      : [];
  const held = theirs.trade.ids ?? {};
  const allIds = Object.fromEntries(
    Object.entries(ours.trade.ids ?? {}).map(([type, ids]) => [
      type,
      [...new Set([...(held[type] ?? []), ...ids])],
    ]),
  );
  return {
    ...theirs,
    matchers: [...theirs.matchers, ...matchers],
    trade: { ...theirs.trade, ids: { ...held, ...allIds } },
  };
};

const sameStat = (a: Stat, b: Stat): boolean => {
  const numbers = new Set(numbersOf(a));
  return numbersOf(b).some((n) => numbers.has(n));
};

/** EE2's line with ours put under it, null when ours does not fit it. */
const merged = (theirs: Line, ours: Line, lookup: Lookup): Line | null => {
  const mine = statsOf(ours);
  const known = statsOf(theirs);
  // Ours groups EE2's one stat with others of the same text: EE2's stat stays whole, in the place ours names it.
  if (known.length === 1 && mine.length > 1) {
    const own = known[0];
    return own !== undefined && mine.some((m) => sameStat(m, own))
      ? { ...ours, stats: mine.map((m) => (sameStat(m, own) ? extend(own, m, lookup) : m)) }
      : null;
  }
  if (!mine.every((m) => known.some((k) => sameStat(k, m)))) {
    return null;
  }
  const stats = known.map((k) => {
    const match = mine.find((m) => sameStat(k, m));
    return match === undefined ? k : extend(k, match, lookup);
  });
  return isGroup(theirs) ? { ...theirs, stats } : (stats[0] ?? null);
};

/**
 * EE2 finds a stat line by one matcher text (a hash to one line), so no text may stand on two lines: a row of a new
 * stat goes to the end, one of a stat EE2 knows adds its missing mod types or option values to EE2's line, and one
 * that shares a text with another EE2 stat only goes in as the group both stand in.
 */
export const mergeStats = (ee2: string, supplement: string): Merged => {
  const lines = rowsOf(ee2, LineSchema, 'stats.ndjson').map(({ text, row }) => ({ text, row }));
  const lookup: Lookup = new Map();
  lines.forEach(({ row }, i) => {
    register(lookup, row, i);
  });
  const added: string[] = [];
  const kept: number[] = [];
  const retired: string[] = [];
  const conflicts: string[] = [];
  for (const [at, { text, row }] of rowsOf(supplement, LineSchema, 'supplement stats').entries()) {
    const name = statsOf(row)[0]?.ref ?? '';
    const homes = new Set(
      statsOf(row)
        .flatMap(keysOf)
        .flatMap((key) => lookup.get(key) ?? []),
    );
    const [home] = homes;
    if (home === undefined) {
      register(lookup, row, lines.length);
      lines.push({ text, row });
      added.push(name);
      kept.push(at);
      continue;
    }
    const line = lines[home];
    const next = homes.size === 1 && line !== undefined ? merged(line.row, row, lookup) : null;
    if (next === null) {
      conflicts.push(name);
    } else if (rowText(next) === rowText(line?.row)) {
      retired.push(name);
    } else {
      register(lookup, next, home);
      lines[home] = { text: rowText(next), row: next };
      added.push(name);
      kept.push(at);
    }
  }
  return { text: joined(lines.map((l) => l.text)), added, kept, retired, conflicts };
};

/** Any JSON text of a build input, untyped; a broken one throws. */
export const jsonOf = (text: string): unknown => {
  const read = parseJsonText(text);
  if (!read.ok) {
    throw new Error(`supplement: ${read.error}`);
  }
  return read.value;
};

export type SupplementTexts = { readonly items: string; readonly stats: string };

/** The two English tables of an EE2 data folder (`renderer/public/data/en`). */
export const readEe2Tables = (folder: string): SupplementTexts => ({
  items: readFileSync(join(folder, 'items.ndjson'), 'utf8'),
  stats: readFileSync(join(folder, 'stats.ndjson'), 'utf8'),
});

/** The committed supplement of a repo. */
export const readSupplement = (repo: string): SupplementTexts => ({
  items: readFileSync(join(repo, SUPPLEMENT_FILES.items), 'utf8'),
  stats: readFileSync(join(repo, SUPPLEMENT_FILES.stats), 'utf8'),
});

/** EE2's two English tables with the supplement under them, the one merge the daemon, the overlay and the extension share. */
export const withSupplement = (ee2: SupplementTexts, ours: SupplementTexts): SupplementTexts => ({
  items: mergeItems(ee2.items, ours.items).text,
  stats: mergeStats(ee2.stats, ours.stats).text,
});
