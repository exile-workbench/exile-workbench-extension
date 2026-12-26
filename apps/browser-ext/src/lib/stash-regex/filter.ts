// S33 R15, R16: a poe.ninja tab's selection -> stash-search patterns, the one pipeline the page and the tests call. Exact anchored names when they fit the field, else the cheapest-term cover; parts split at the field length, each against the full avoid set (`pts: src/lib/ninja-filter.ts`, `src/lib/stash-regex.ts`, written new).
import type { ItemDb, NoiseCorpus } from '../game-data/tables.ts';
import { collectCandidates, coverNames, type Candidates, type Needle } from './cover.ts';
import { FIELD_LENGTH, gameSearchMatches, UNIVERSAL_LINES } from './game-search.ts';
import {
  idsOf,
  indexLines,
  occursOutside,
  ordinal,
  renderPattern,
  termKey,
  type LineIndex,
  type SpaceMode,
  type Term,
} from './terms.ts';

/** The bundled tables, indexed once per data load and shared by every call. */
export type StashRegexData = {
  readonly itemDb: ItemDb;
  /** Every line of the noise corpus. */
  readonly corpus: LineIndex;
  readonly universal: LineIndex;
};

/** Indexes the noise corpus and the universal lines; the costly step (a few hundred ms), run once per data load. */
export const prepareStashRegexData = (tables: {
  readonly itemDb: ItemDb;
  readonly noiseCorpus: NoiseCorpus;
}): StashRegexData => ({
  itemDb: tables.itemDb,
  corpus: indexLines(tables.noiseCorpus),
  universal: indexLines(UNIVERSAL_LINES),
});

/** `tab`: unambiguous against this category's items (a dedicated tab). `game`: against every line the game prints. */
export type AvoidScope = 'tab' | 'game';

export type CategoryFilterInput = {
  /** Every priced name of the tab, most valuable first. */
  readonly names: readonly string[];
  readonly selected: ReadonlySet<string>;
  readonly scope: AvoidScope;
  readonly data: StashRegexData;
  /** Defaults: the PoE1 field (250) and `quote`. */
  readonly budget?: number;
  readonly spaceMode?: SpaceMode;
};

/** One paste: part `part` of the split, for `names`. */
export type FilterPart = {
  readonly part: number;
  readonly pattern: string;
  readonly names: readonly string[];
  /** Keys of the picked terms (`^` and `$` mark the anchors). */
  readonly terms: readonly string[];
  /** True when the part is the anchored whole names. */
  readonly exact: boolean;
  readonly overBudget: boolean;
};

/** An unselected item the output lights because it prints `line`, a line the selected item prints too. */
export type Inseparable = {
  readonly selected: string;
  readonly unselected: string;
  readonly line: string;
};

export type CategoryFilter = {
  readonly parts: readonly FilterPart[];
  /** Selected names no safe term separates (matched by the whole name). */
  readonly ambiguous: readonly string[];
  readonly inseparable: readonly Inseparable[];
};

type Population = { readonly name: string; readonly lines: readonly string[] };

/** The unselected items of the tab's item classes, priced or not, with every line each prints. */
const unselectedPopulation = (
  data: StashRegexData,
  names: readonly string[],
  wanted: ReadonlySet<string>,
): readonly Population[] => {
  const classes = new Set(names.flatMap((n) => data.itemDb[n]?.c ?? []));
  const pool = new Set([
    ...names,
    ...Object.keys(data.itemDb).filter((n) => classes.has(data.itemDb[n]?.c ?? '')),
  ]);
  return [...pool]
    .filter((name) => !wanted.has(name))
    .map((name) => {
      const own = data.itemDb[name];
      return { name, lines: [name, ...(own?.t ?? []), ...(own?.a ?? [])] };
    });
};

const memoised = (judge: (term: Term) => boolean): ((term: Term) => boolean) => {
  const seen = new Map<string, boolean>();
  return (term) => {
    const key = termKey(term);
    const known = seen.get(key);
    if (known !== undefined) {
      return known;
    }
    const answer = judge(term);
    seen.set(key, answer);
    return answer;
  };
};

type Plan = {
  readonly candidates: Candidates;
  readonly budget: number;
  readonly spaceMode: SpaceMode;
};

const buildPart = (plan: Plan, names: readonly string[], part: number): FilterPart => {
  const exactTerms = names
    .map((name): Term => ({ literal: name, start: true, end: true }))
    .toSorted((a, b) => ordinal(a.literal, b.literal));
  const exactPattern = renderPattern(exactTerms, plan.spaceMode);
  const exact = exactPattern.length <= plan.budget;
  const terms = exact ? exactTerms : coverNames(plan.candidates, names);
  const pattern = exact ? exactPattern : renderPattern(terms, plan.spaceMode);
  return {
    part,
    pattern,
    names,
    terms: terms.map(termKey),
    exact,
    overBudget: pattern.length > plan.budget,
  };
};

/** The longest leading slice that fits (binary search: more names never make a shorter pattern), at least one name. */
const nextPart = (plan: Plan, rest: readonly string[], part: number): FilterPart => {
  let lo = 1;
  let hi = rest.length;
  let fitted = buildPart(plan, rest.slice(0, 1), part);
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const attempt = buildPart(plan, rest.slice(0, mid), part);
    if (attempt.overBudget) {
      hi = mid - 1;
    } else {
      fitted = attempt;
      lo = mid + 1;
    }
  }
  return fitted;
};

/** One part when the selection fits the field, else numbered parts, most valuable names first. */
const splitParts = (plan: Plan, names: readonly string[]): readonly FilterPart[] => {
  const whole = buildPart(plan, names, 1);
  if (!whole.overBudget) {
    return [whole];
  }
  const parts: FilterPart[] = [];
  for (let rest = names; rest.length > 0;) {
    const part = nextPart(plan, rest, parts.length + 1);
    parts.push(part);
    rest = rest.slice(part.names.length);
  }
  return parts;
};

/** The unselected items the parts light, each with the selected item whose line it shares. */
const inseparableOf = (
  parts: readonly FilterPart[],
  population: readonly Population[],
  needles: readonly Needle[],
): readonly Inseparable[] => {
  const owner = new Map(needles.flatMap((n) => n.lines.map((line) => [line, n.name] as const)));
  return population.flatMap((item) => {
    if (!parts.some((p) => gameSearchMatches(p.pattern, item.lines))) {
      return [];
    }
    const line = item.lines.find((l) => owner.has(l)) ?? '';
    return [{ selected: owner.get(line) ?? '', unselected: item.name, line }];
  });
};

/**
 * The stash filter for a poe.ninja tab's selection. Names are matched to the bundled tables lower-cased (the tables
 * are keyed by the decoded lower-cased name). Every line of every unselected item of the tab's classes is avoided,
 * unconditionally: a line the whole category prints is therefore never a term source.
 */
export const buildCategoryFilter = (input: CategoryFilterInput): CategoryFilter => {
  const { data, scope } = input;
  const names = [...new Set(input.names.map((n) => n.toLowerCase()))];
  const wanted = new Set([...input.selected].map((n) => n.toLowerCase()));
  const chosen = names.filter((n) => wanted.has(n));
  if (chosen.length === 0) {
    return { parts: [], ambiguous: [], inseparable: [] };
  }
  const needles = chosen.map((name) => ({
    name,
    lines: [...new Set([name, ...(data.itemDb[name]?.t ?? [])])],
  }));
  const population = unselectedPopulation(data, names, wanted);
  const category = indexLines(population.flatMap((p) => p.lines));
  const none = new Set<number>();
  const own = idsOf(
    data.corpus,
    names.flatMap((n) => [n, ...(data.itemDb[n]?.t ?? [])]),
  );
  const safe = memoised(
    (term) =>
      !occursOutside(data.universal, term, none) &&
      !occursOutside(category, term, none) &&
      (scope === 'tab' || !occursOutside(data.corpus, term, own)),
  );
  const spaceMode = input.spaceMode ?? 'quote';
  const candidates = collectCandidates(needles, safe, spaceMode);
  const parts = splitParts({ candidates, budget: input.budget ?? FIELD_LENGTH, spaceMode }, chosen);
  return {
    parts,
    ambiguous: candidates.ambiguous,
    inseparable: inseparableOf(parts, population, needles),
  };
};
