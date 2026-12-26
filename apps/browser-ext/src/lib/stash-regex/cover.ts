// S33 R15: the cheapest-term cover. Per wanted item every safe term its lines offer (the shortest safe substring at each position, the shortest safe line start and end, the whole line), then a greedy set cover by coverage per cost (`pts: src/lib/stash-regex.ts`, written new).
import { ordinal, termCost, termKey, type SpaceMode, type Term } from './terms.ts';

/** A wanted item: its lower-cased name and every line it prints verbatim (the name first). */
export type Needle = { readonly name: string; readonly lines: readonly string[] };

/** What the cover chooses from: each term with the names it finds, and each name with its terms. */
export type Candidates = {
  readonly terms: ReadonlyMap<string, { readonly term: Term; readonly cost: number }>;
  readonly covers: ReadonlyMap<string, readonly string[]>;
  readonly byName: ReadonlyMap<string, readonly string[]>;
  /** Names no safe term separates; their fallback is the whole anchored name. */
  readonly ambiguous: readonly string[];
};

/** The bounds of a term (`pts:` defaults): 2 to 12 characters, at least two of them letters or digits. */
const MIN_TERM = 2;
const MAX_TERM = 12;
const MIN_ALNUM = 2;
const usable = (literal: string): boolean =>
  (literal.match(/[a-z0-9]/gu) ?? []).length >= MIN_ALNUM;

/** Every term a line offers that `safe` accepts; extending a safe term only costs more and finds less, so none is kept. */
const lineTerms = (line: string, safe: (term: Term) => boolean): readonly Term[] => {
  const found: Term[] = [];
  const first = (make: (len: number) => Term, max: number, min: number): void => {
    for (let len = min; len <= max; len += 1) {
      const term = make(len);
      if (usable(term.literal) && safe(term)) {
        found.push(term);
        return;
      }
    }
  };
  const max = Math.min(MAX_TERM, line.length);
  const shortest = Math.min(MIN_TERM, line.length);
  for (let i = 0; i + shortest <= line.length; i += 1) {
    const room = Math.min(MAX_TERM, line.length - i);
    first((len) => ({ literal: line.slice(i, i + len), start: false, end: false }), room, shortest);
  }
  first((len) => ({ literal: line.slice(0, len), start: true, end: false }), max, 1);
  first((len) => ({ literal: line.slice(line.length - len), start: false, end: true }), max, 1);
  const whole: Term = { literal: line, start: true, end: true };
  if (safe(whole)) {
    found.push(whole);
  }
  return found;
};

/** Every safe term of every wanted item, built once per selection and shared by every part of a split. */
export const collectCandidates = (
  needles: readonly Needle[],
  safe: (term: Term) => boolean,
  spaceMode: SpaceMode,
): Candidates => {
  const terms = new Map<string, { term: Term; cost: number }>();
  const covers = new Map<string, Set<string>>();
  const byName = new Map<string, Set<string>>();
  const ambiguous: string[] = [];
  const add = (found: { readonly term: Term; readonly fromName: boolean }, name: string): void => {
    const { term } = found;
    const key = termKey(term);
    const cost = termCost(term, { spaceMode, fromName: found.fromName });
    const known = terms.get(key);
    terms.set(key, { term, cost: Math.min(cost, known?.cost ?? cost) });
    covers.set(key, (covers.get(key) ?? new Set()).add(name));
    byName.set(name, (byName.get(name) ?? new Set()).add(key));
  };
  for (const { name, lines } of needles) {
    const found = lines.flatMap((line) =>
      lineTerms(line, safe).map((term) => ({ term, fromName: line === name })),
    );
    found.forEach((one) => {
      add(one, name);
    });
    if (found.length === 0) {
      ambiguous.push(name);
      add({ term: { literal: name, start: true, end: true }, fromName: true }, name);
    }
  }
  const listed = <K>(map: Map<K, Set<string>>): ReadonlyMap<K, readonly string[]> =>
    new Map([...map].map(([k, v]) => [k, [...v]]));
  return { terms, covers: listed(covers), byName: listed(byName), ambiguous };
};

type Scored = { readonly key: string; readonly count: number; readonly score: number };

/** Better = finds more per cost, then finds more, then sorts first: the same input always gives the same cover. */
const better = (a: Scored, b: Scored | undefined): boolean =>
  b === undefined ||
  a.score > b.score ||
  (a.score === b.score && (a.count > b.count || (a.count === b.count && a.key < b.key)));

/** The best term that still finds a remaining name, or undefined when none does. */
const pickBest = (
  candidates: Candidates,
  hits: ReadonlyMap<string, number>,
): Scored | undefined => {
  let best: Scored | undefined;
  for (const [key, count] of hits) {
    const cost = candidates.terms.get(key)?.cost ?? Number.POSITIVE_INFINITY;
    const next = { key, count, score: count / cost };
    best = count > 0 && better(next, best) ? next : best;
  }
  return best;
};

/** Greedy set cover of `names` by the candidates; the picked terms in key order. */
export const coverNames = (candidates: Candidates, names: readonly string[]): readonly Term[] => {
  const remaining = new Set(names);
  const hits = new Map<string, number>();
  for (const key of names.flatMap((name) => candidates.byName.get(name) ?? [])) {
    hits.set(key, (hits.get(key) ?? 0) + 1);
  }
  const picked: string[] = [];
  while (remaining.size > 0) {
    const best = pickBest(candidates, hits);
    if (best === undefined) {
      throw new Error(
        `stash regex: no candidate covers ${[...remaining].join(', ')}. Fix: collectCandidates gives every name a term.`,
      );
    }
    picked.push(best.key);
    const found = (candidates.covers.get(best.key) ?? []).filter((name) => remaining.delete(name));
    for (const key of found.flatMap((name) => candidates.byName.get(name) ?? [])) {
      hits.set(key, (hits.get(key) ?? 1) - 1);
    }
  }
  return picked.toSorted(ordinal).flatMap((key) => {
    const entry = candidates.terms.get(key);
    return entry === undefined ? [] : [entry.term];
  });
};
