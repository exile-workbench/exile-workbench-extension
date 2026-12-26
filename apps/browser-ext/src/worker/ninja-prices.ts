// S33 R13, R14, R18, AC13: the worker's side of the poe.ninja page: the sender rule, the tab's prices read from the daemon's dense pass (`GET /ninja/poe1/dense?league=<daemon league>` with the token; nothing goes to poe.ninja), the stash regex built here over the bundled tables, and `ew.ninjaFilter` read and written on the page's behalf.
import type { NinjaPoe1Dense } from '@exile-workbench/contracts';
import {
  StoredNinjaChoicesSchema,
  type ExtMessage,
  type NinjaFilterAnswer,
  type NinjaPricesAnswer,
  type StoredNinjaChoices,
} from '@exile-workbench/contracts/browser-ext';
import { namesOfAnswer, pricesAnswer } from '../lib/ninja/prices.ts';
import { tabRule } from '../lib/ninja/tabs.ts';
import {
  buildCategoryFilter,
  type CategoryFilter,
  type FilterPart,
  type Inseparable,
  type StashRegexData,
} from '../lib/stash-regex/filter.ts';
import { ordinal } from '../lib/stash-regex/terms.ts';
import type { DaemonClient, DenseOutcome } from './daemon-client.ts';
import { atPage } from './page-source.ts';

/** The poe.ninja page the ninja messages may come from: this origin, compared whole, and this path prefix (S33 R18). */
const NINJA_PAGE_ORIGIN = 'https://poe.ninja';
const NINJA_PAGE_PREFIX = '/poe1/economy/';

/** S33 R18, AC16: true only for a tab on `https://poe.ninja/poe1/economy/...`. */
export const fromNinjaPage = (url: string | undefined): boolean =>
  atPage(url, NINJA_PAGE_ORIGIN, [NINJA_PAGE_PREFIX]);

export type NinjaPricesDeps = {
  /** The daemon client's dense read (the stored pairing, its token, a 401 removing it: S32 R8). */
  readonly dense: DaemonClient['ninjaDense'];
  /** The daemon's PoE1 league name, `''` when none is set, null when no program is paired. */
  readonly poe1League: () => Promise<string | null>;
  /** `ew.ninjaFilter` in storage.sync, read raw and written whole. */
  readonly choices: {
    readonly read: () => Promise<unknown>;
    readonly write: (choices: StoredNinjaChoices) => Promise<void>;
  };
  /** The bundled tables, indexed once per data load (the caller memoises). */
  readonly stashData: () => Promise<StashRegexData>;
  /** One debug line; never a token, an origin or a price. */
  readonly log: (line: string) => void;
};

type PricesMessage = Extract<ExtMessage, { kind: 'ninja-prices' }>;
type FilterMessage = Extract<ExtMessage, { kind: 'ninja-filter' }>;

export type NinjaPrices = {
  readonly prices: (message: PricesMessage) => Promise<NinjaPricesAnswer>;
  readonly filter: (message: FilterMessage) => Promise<NinjaFilterAnswer>;
};

type Dense =
  | { readonly kind: 'read'; readonly league: string; readonly dense: NinjaPoe1Dense }
  | Extract<NinjaPricesAnswer, { kind: 'unavailable' }>;

// No stored pass yet answers 404 (today) or 503 (a pass in flight): the price comes later, not never.
const unavailable = (reason: Extract<Dense, { kind: 'unavailable' }>['reason']): Dense => ({
  kind: 'unavailable',
  reason,
});

const reasonOf = (
  outcome: Exclude<DenseOutcome, { kind: 'read' }>,
): Extract<Dense, { kind: 'unavailable' }>['reason'] => {
  switch (outcome.kind) {
    case 'unpaired':
      return 'unpaired';
    case 'down':
    case 'timeout':
      return 'down';
    case 'store-unreadable':
      return 'refused';
    case 'refused':
      if (outcome.httpStatus === 401) {
        return 'unpaired';
      }
      return outcome.httpStatus === 404 || outcome.httpStatus === 503 ? 'not-yet' : 'refused';
  }
};

const readDense = async (deps: NinjaPricesDeps): Promise<Dense> => {
  const league = await deps.poe1League();
  if (league === null) {
    return unavailable('unpaired');
  }
  if (league === '') {
    return unavailable('no-league');
  }
  const outcome = await deps.dense(league);
  return outcome.kind === 'read'
    ? { kind: 'read', league, dense: outcome.dense }
    : unavailable(reasonOf(outcome));
};
const readChoices = async (deps: NinjaPricesDeps): Promise<StoredNinjaChoices> => {
  let stored: unknown;
  try {
    stored = await deps.choices.read();
  } catch {
    deps.log('ninja choices unreadable: defaults');
  }
  return (
    StoredNinjaChoicesSchema.safeParse(stored ?? {}).data ?? StoredNinjaChoicesSchema.parse({})
  );
};

const namesOfClasses =
  (data: StashRegexData) =>
  (classes: readonly string[]): readonly string[] =>
    classes.length === 0
      ? []
      : Object.keys(data.itemDb)
          .filter((name) => classes.includes(data.itemDb[name]?.c ?? ''))
          .toSorted(ordinal);

/** The wire shape of the generator's answer: the members the modal shows. */
const builtAnswer = (built: CategoryFilter): NinjaFilterAnswer => ({
  kind: 'built',
  parts: built.parts.map(({ part, pattern, names, overBudget }: FilterPart) => ({
    part,
    pattern,
    names,
    overBudget,
  })),
  ambiguous: built.ambiguous,
  inseparable: built.inseparable.map(({ selected, unselected, line }: Inseparable) => ({
    selected,
    unselected,
    line,
  })),
});

/** The worker's poe.ninja handlers; holds the last dense body read so a regex build needs no second read. */
export const createNinjaPrices = (deps: NinjaPricesDeps): NinjaPrices => {
  let last: Extract<Dense, { kind: 'read' }> | null = null;

  const answer = async (
    message: Pick<PricesMessage, 'tab' | 'leagueSlug'>,
    choices: StoredNinjaChoices,
    reuse: { readonly reuse: boolean },
  ): Promise<NinjaPricesAnswer> => {
    const dense = reuse.reuse && last !== null ? last : await readDense(deps);
    if (dense.kind === 'unavailable') {
      return dense;
    }
    last = dense;
    // The item db is loaded only for a tab whose names come from it: one the pass does not price.
    const rule = tabRule(message.tab);
    const fromDb =
      rule?.classes !== undefined && !dense.dense.itemOverviews.some((b) => b.type === rule.dense);
    const tables = fromDb ? await deps.stashData() : null;
    return pricesAnswer({
      tab: message.tab,
      pageLeague: message.leagueSlug,
      daemonLeague: dense.league,
      dense: dense.dense,
      choices,
      namesOfClasses: tables === null ? () => [] : namesOfClasses(tables),
    });
  };

  return {
    prices: async (message) => await answer(message, await readChoices(deps), { reuse: false }),
    filter: async (message) => {
      try {
        await deps.choices.write(message.choices);
      } catch {
        deps.log('ninja choices not written: storage refused');
      }
      const priced = await answer(message, message.choices, { reuse: true });
      if (priced.kind === 'unavailable') {
        return priced;
      }
      if (priced.kind === 'league-mismatch') {
        return { kind: 'unavailable', reason: 'refused' };
      }
      const built = buildCategoryFilter({
        names: namesOfAnswer(priced),
        selected: new Set(message.selected),
        scope: message.choices.avoid,
        data: await deps.stashData(),
      });
      return builtAnswer(built);
    },
  };
};
