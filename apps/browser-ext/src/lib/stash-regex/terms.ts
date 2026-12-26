// S33 R15: a stash-search term (a literal with optional line anchors), how it renders and what it costs, and the positional n-gram index (2-, 3- and 4-grams of every line) that answers "does any line outside this set contain the term" without a scan (`pts: src/lib/stash-regex.ts`, written new).
import { escapeRegex } from '../stats/db.ts';

/** How a term carrying a space is written: the whole query in quotes (the default), or `\s`. */
export type SpaceMode = 'quote' | 'escape';

/** A candidate term: `^` binds it to a line's start, `$` to its end; both together = the whole line. */
export type Term = { readonly literal: string; readonly start: boolean; readonly end: boolean };

/** The term as the field shows it. */
const renderTerm = (term: Term, spaceMode: SpaceMode): string => {
  const body = `${term.start ? '^' : ''}${escapeRegex(term.literal)}${term.end ? '$' : ''}`;
  return spaceMode === 'escape' ? body.replaceAll(' ', '\\s') : body;
};

/** Terms joined by `|`; quote mode wraps the whole query when it holds a space, so the game reads it as one term. */
export const renderPattern = (terms: readonly Term[], spaceMode: SpaceMode): string => {
  const body = terms.map((t) => renderTerm(t, spaceMode)).join('|');
  return spaceMode === 'quote' && body.includes(' ') ? `"${body}"` : body;
};

/** Code-unit order: the same on every machine, unlike a locale compare. */
export const ordinal = (a: string, b: string): number => Number(a > b) - Number(a < b);

/** A stable key for a term, the rendered form with a raw literal (unique: names hold neither `^` nor `$` at the ends). */
export const termKey = (term: Term): string =>
  `${term.start ? '^' : ''}${term.literal}${term.end ? '$' : ''}`;

// A space or a symbol costs well above one character (a spaced term splits under a wrong space rule, a symbol may
// render differently in game); a term not from the item's name pays 2 more (names survive patches, flavour snapshots
// may not).
export const termCost = (
  term: Term,
  how: { readonly spaceMode: SpaceMode; readonly fromName: boolean },
): number =>
  renderTerm(term, how.spaceMode).length +
  (term.literal.includes(' ') ? 6 : 0) +
  (term.literal.match(/[^a-z0-9 ]/gu) ?? []).length * 3 +
  (how.fromName ? 0 : 2);

const MIN_GRAM = 2;
const MAX_GRAM = 4;

/** Every line once, joined by `\n` with a `\n` at both ends, and each in-line n-gram's offsets grouped by gram. */
export type LineIndex = {
  readonly blob: string;
  /** Offset of each line's first character, ascending; a line's id is its position here. */
  readonly lineStarts: Int32Array;
  readonly lineIds: ReadonlyMap<string, number>;
  /** gram -> slot; offsets of slot s are `pos[from[s]]` up to `pos[from[s + 1]]`. */
  readonly slots: ReadonlyMap<string, number>;
  readonly from: Int32Array;
  readonly pos: Uint32Array;
};

const eachGram = (blob: string, visit: (gram: string, at: number) => void): void => {
  for (let n = MIN_GRAM; n <= MAX_GRAM; n += 1) {
    for (let at = 0; at + n <= blob.length; at += 1) {
      const gram = blob.slice(at, at + n);
      if (!gram.includes('\n')) {
        visit(gram, at);
      }
    }
  }
};

/** Indexes the distinct lower-cased lines by a counting sort of their 2-, 3- and 4-grams into one flat array. */
export const indexLines = (lines: Iterable<string>): LineIndex => {
  const distinct = [...new Set([...lines].map((l) => l.toLowerCase()).filter((l) => l !== ''))];
  const blob = `\n${distinct.join('\n')}\n`;
  const lineStarts = new Int32Array(distinct.length);
  let start = 1;
  distinct.forEach((line, id) => {
    lineStarts[id] = start;
    start += line.length + 1;
  });
  const slots = new Map<string, number>();
  const counts: number[] = [];
  eachGram(blob, (gram) => {
    const slot = slots.get(gram);
    if (slot === undefined) {
      slots.set(gram, counts.length);
      counts.push(1);
    } else {
      counts[slot] = (counts[slot] ?? 0) + 1;
    }
  });
  const from = new Int32Array(counts.length + 1);
  counts.forEach((count, slot) => {
    from[slot + 1] = (from[slot] ?? 0) + count;
  });
  const cursor = from.slice(0, counts.length);
  const pos = new Uint32Array(from[counts.length] ?? 0);
  eachGram(blob, (gram, at) => {
    const slot = slots.get(gram) ?? 0;
    pos[cursor[slot] ?? 0] = at;
    cursor[slot] = (cursor[slot] ?? 0) + 1;
  });
  const lineIds = new Map(distinct.map((line, id) => [line, id]));
  return { blob, lineStarts, lineIds, slots, from, pos };
};

/** The id of the line holding blob offset `at` (binary search over the line starts). */
const lineAt = (index: LineIndex, at: number): number => {
  let lo = 0;
  let hi = index.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((index.lineStarts[mid] ?? 0) <= at) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
};

/** The literal's rarest gram (the longest size that fits) and its offset in the literal, or undefined when one is absent. */
const rarestGram = (
  index: LineIndex,
  literal: string,
): { readonly slot: number; readonly offset: number } | undefined => {
  const n = Math.min(MAX_GRAM, literal.length);
  let best: { slot: number; offset: number; size: number } | undefined;
  for (let offset = 0; offset + n <= literal.length; offset += 1) {
    const slot = index.slots.get(literal.slice(offset, offset + n));
    if (slot === undefined) {
      return undefined;
    }
    const size = (index.from[slot + 1] ?? 0) - (index.from[slot] ?? 0);
    if (best === undefined || size < best.size) {
      best = { slot, offset, size };
    }
  }
  return best;
};

/**
 * Whether some indexed line outside `exempt` contains the term (anchors bind to that line's ends). A literal shorter
 * than the smallest gram counts as present: it is never a safe term.
 */
export const occursOutside = (
  index: LineIndex,
  term: Term,
  exempt: ReadonlySet<number>,
): boolean => {
  const { literal } = term;
  if (literal.length < MIN_GRAM) {
    return true;
  }
  const rarest = rarestGram(index, literal);
  if (rarest === undefined) {
    return false;
  }
  const { blob } = index;
  for (let p = index.from[rarest.slot] ?? 0; p < (index.from[rarest.slot + 1] ?? 0); p += 1) {
    const at = (index.pos[p] ?? 0) - rarest.offset;
    const hit =
      at > 0 &&
      blob.startsWith(literal, at) &&
      (!term.start || blob[at - 1] === '\n') &&
      (!term.end || blob[at + literal.length] === '\n');
    if (hit && !exempt.has(lineAt(index, at))) {
      return true;
    }
  }
  return false;
};

/** The ids of those lines the index holds (the others are ignored). */
export const idsOf = (index: LineIndex, lines: Iterable<string>): ReadonlySet<number> =>
  new Set(
    [...lines].flatMap((line) => {
      const id = index.lineIds.get(line.toLowerCase());
      return id === undefined ? [] : [id];
    }),
  );
