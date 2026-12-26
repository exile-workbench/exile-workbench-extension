// S33 R4, D-S33-6 (Factory: createFallbackDb indexes the list once): the fallback pass for a line the stats table misses: GGG's recorded filter texts as templates, with sign and plural folding tiers, and the line's value aligned to the template's '#' (pts: src/lib/stat-match.ts, src/lib/search.ts:68-128, written new).
import { escapeRegex, optionalPlurals, resolveRanges } from './db.ts';
import type { FallbackStat, FallbackStats } from '../game-data/tables.ts';

type Tier = ReadonlyMap<string, readonly FallbackStat[]>;
/** The fallback list indexed: build once, match many. */
export type FallbackDb = {
  readonly exact: Tier;
  readonly signFolded: Tier;
  readonly sFolded: Tier;
};

const NUMBER = '([+-]?\\d+(?:\\.\\d+)?)';
const PLACEHOLDER = '\u0000';

/**
 * Numbers and "(a-b)" become '#'; the sign stays (GGG has real pairs differing only by a leading '+'), and the
 * plural after a count folds (PoB "# Charges", GGG "# Charge").
 */
const normalize = (text: string): string =>
  text
    .replace(/\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/gu, '#')
    .replace(/\d+(?:\.\d+)?/gu, '#')
    .replace(/#+/gu, '#')
    .replace(/#\s+([A-Za-z]+?)s\b/gu, '# $1')
    .toLowerCase()
    .trim();

// A template with no '#' names one exact roll ("1 Added Passive Skill is Renewal"): keyed by its raw text only.
const rawKey = (text: string): string => text.toLowerCase().trim();
// GGG templates are always "+#": a "-9 to ..." line reaches one only with the sign folded away.
const signFold = (key: string): string => key.replace(/[+-]#/gu, '#');
// The loosest tier: every word-final 's' dropped ("Abyssal Socket" against "Abyssal Sockets").
const sFold = (key: string): string => key.replace(/([a-z])s\b/gu, '$1');

const add = (tier: Map<string, FallbackStat[]>, key: string, stat: FallbackStat): void => {
  const list = tier.get(key) ?? [];
  list.push(stat);
  tier.set(key, list);
};

/** GGG's templates under three keys each (exact, sign folded, sign and plural folded): built once per list. */
export const createFallbackDb = (fallback: FallbackStats): FallbackDb => {
  const exact = new Map<string, FallbackStat[]>();
  const signFolded = new Map<string, FallbackStat[]>();
  const sFolded = new Map<string, FallbackStat[]>();
  for (const group of fallback.result) {
    for (const stat of group.entries) {
      const key = stat.text.includes('#') ? normalize(stat.text) : rawKey(stat.text);
      add(exact, key, stat);
      add(signFolded, signFold(key), stat);
      add(sFolded, sFold(signFold(key)), stat);
    }
  }
  return { exact, signFolded, sFolded };
};

/** The fallback stat for a line, the `preferred` group's first, or null; tiers from exact to loosest. */
export const matchFallback = (
  db: FallbackDb,
  line: string,
  preferred: string,
): FallbackStat | null => {
  const { exact, signFolded, sFolded } = db;
  const folded = normalize(line);
  const raw = rawKey(line);
  const candidates =
    exact.get(folded) ??
    exact.get(raw) ??
    signFolded.get(signFold(folded)) ??
    signFolded.get(signFold(raw)) ??
    sFolded.get(sFold(signFold(folded))) ??
    sFolded.get(sFold(signFold(raw)));
  const first = candidates?.[0];
  return first === undefined
    ? null
    : (candidates?.find((c) => c.id.startsWith(`${preferred}.`)) ?? first);
};

/** The ids of `stat`'s group the recorded list words exactly as `stat`, `stat` among them, in list order. */
export const sameTextIds = (db: FallbackDb, stat: FallbackStat): readonly string[] => {
  const group = stat.id.slice(0, stat.id.indexOf('.') + 1);
  const key = stat.text.includes('#') ? normalize(stat.text) : rawKey(stat.text);
  return (db.exact.get(key) ?? [])
    .filter((c) => c.text === stat.text && c.id.startsWith(group))
    .map((c) => c.id);
};

/** The first `<group>.stat_` id the recorded list words exactly as `line` (no sign or plural folding), or undefined. */
export const fixedStatId = (db: FallbackDb, line: string, group: string): string | undefined =>
  db.exact.get(normalize(line))?.find((c) => c.id.startsWith(`${group}.stat_`))?.id;

const average = (numbers: readonly number[]): number =>
  numbers.reduce((a, b) => a + b, 0) / numbers.length;

/**
 * The line's value aligned to the template's '#' (a literal "per 100 Strength" is never a roll), averaged when
 * several; when the template does not align, every number of the line averaged; undefined when it has none.
 */
export const fallbackValue = (
  line: string,
  template: string,
  fraction: number | undefined,
): number | undefined => {
  const resolved = resolveRanges(line, fraction);
  const pattern = optionalPlurals(escapeRegex(template.replace(/[+-]?#/gu, PLACEHOLDER)))
    .split(PLACEHOLDER)
    .join(NUMBER);
  const aligned = new RegExp(`^${pattern}$`, 'iu').exec(resolved)?.slice(1) ?? [];
  if (aligned.length > 0) {
    return average(aligned.map(Number));
  }
  const all = resolved.match(/-?\d+(?:\.\d+)?/gu) ?? [];
  return all.length > 0 ? average(all.map(Number)) : undefined;
};
