// S33 R14, AC13: a poe.ninja tab's prices from the daemon's PoE1 dense pass (never from poe.ninja): the tab's block by its category rule, the unit rates from the Currency block, the page's league against the daemon's, and the texts the modal shows for each outcome.
import type { NinjaPricesAnswer, StoredNinjaChoices } from '@exile-workbench/contracts/browser-ext';
import type { NinjaPoe1Dense } from '@exile-workbench/contracts';
import { ordinal } from '../stash-regex/terms.ts';
import { leagueSlugOf, tabRule } from './tabs.ts';

type Unavailable = Extract<NinjaPricesAnswer, { kind: 'unavailable' }>['reason'];

export const NO_DENSE_PRICE_TEXT = 'no daemon price for this tab';

/** The link beside every text that names the program to somebody who may not have it. */
export const PROGRAM_LINK = {
  text: 'Get Exile Workbench',
  href: 'https://github.com/exile-workbench/exile-workbench',
} as const;

/** What the modal says when the worker has no answer (S33 failure matrix, Ninja prices). */
export const UNAVAILABLE_TEXT = {
  'not-yet': 'Exile Workbench has no poe.ninja prices yet: try again in a minute',
  unpaired:
    'Prices and stash filters come from the Exile Workbench program: install it, then pair it from its About page.',
  down: 'Exile Workbench is not running: start it, then open this again',
  'no-league': 'set the PoE1 league in Exile Workbench',
  'no-rule': 'Exile Workbench has no item rule for this poe.ninja tab',
  refused: 'Exile Workbench refused the price read: see its log',
} as const satisfies Readonly<Record<Unavailable, string>>;

/** R14: the mismatch named, never priced. */
export const leagueMismatchText = (pageLeague: string, daemonLeague: string): string =>
  `This page shows the league "${pageLeague}", Exile Workbench prices "${daemonLeague}": open the ${daemonLeague} page of poe.ninja`;

// The Currency block's lines that carry the unit rates (the recorded dense fixture's names).
const RATE_NAMES = {
  divine: 'Divine Orb',
  exalted: 'Exalted Orb',
  mirror: 'Mirror of Kalandra',
} as const;

type Rates = Extract<NinjaPricesAnswer, { kind: 'priced' }>['rates'];
type PricedItem = Extract<NinjaPricesAnswer, { kind: 'priced' }>['items'][number];

const linesOf = (dense: NinjaPoe1Dense, type: string): readonly PricedItem[] | null => {
  const blocks = dense.itemOverviews.filter((b) => b.type === type);
  return blocks.length === 0
    ? null
    : blocks.flatMap((b) => b.lines.map((l) => ({ name: l.name, chaos: l.chaos })));
};

/** Chaos per divine, exalted and mirror from the Currency block; a unit with no positive line is absent. */
const ratesOf = (dense: NinjaPoe1Dense): Rates => {
  const currency = linesOf(dense, 'Currency') ?? [];
  const rateOf = (name: string): number | undefined => {
    const chaos = currency.find((l) => l.name === name)?.chaos;
    return chaos !== undefined && chaos > 0 ? chaos : undefined;
  };
  const divine = rateOf(RATE_NAMES.divine);
  const exalted = rateOf(RATE_NAMES.exalted);
  const mirror = rateOf(RATE_NAMES.mirror);
  return {
    ...(divine === undefined ? {} : { divine }),
    ...(exalted === undefined ? {} : { exalted }),
    ...(mirror === undefined ? {} : { mirror }),
  };
};

/**
 * One row per name at its most valuable variant (a gem level, a card stack: one line of item text, so a name regex is
 * only as precise as the dearest variant, `pts: src/lib/ninja.ts:207-211`), most valuable first.
 */
const byName = (lines: readonly PricedItem[]): readonly PricedItem[] => {
  const best = new Map<string, number>();
  for (const line of lines) {
    best.set(line.name, Math.max(best.get(line.name) ?? line.chaos, line.chaos));
  }
  return [...best]
    .map(([name, chaos]) => ({ name, chaos }))
    .toSorted((a, b) => (b.chaos === a.chaos ? ordinal(a.name, b.name) : b.chaos - a.chaos));
};

/** True when the page's URL league is the daemon's league under the site's slug rule. */
const sameLeague = (pageSlug: string, daemonLeague: string): boolean =>
  pageSlug.toLowerCase() === leagueSlugOf(daemonLeague);

export type PricesInput = {
  readonly tab: string;
  readonly pageLeague: string;
  readonly daemonLeague: string;
  readonly dense: NinjaPoe1Dense;
  readonly choices: StoredNinjaChoices;
  /** The bundled item db's names of a class (lower-cased keys). */
  readonly namesOfClasses: (classes: readonly string[]) => readonly string[];
};

/** The answer to `ninja-prices` from a dense body the daemon returned. */
export const pricesAnswer = (input: PricesInput): NinjaPricesAnswer => {
  const rule = tabRule(input.tab);
  if (rule === null) {
    return { kind: 'unavailable', reason: 'no-rule' };
  }
  if (!sameLeague(input.pageLeague, input.daemonLeague)) {
    return {
      kind: 'league-mismatch',
      pageLeague: input.pageLeague,
      daemonLeague: input.daemonLeague,
    };
  }
  const lines = rule.dense === undefined ? null : linesOf(input.dense, rule.dense);
  const { choices, daemonLeague: league } = input;
  return lines === null
    ? { kind: 'unpriced', league, names: input.namesOfClasses(rule.classes ?? []), choices }
    : { kind: 'priced', league, items: byName(lines), rates: ratesOf(input.dense), choices };
};

/** The tab's names, most valuable first, for the generator: the priced list or the unpriced names. */
export const namesOfAnswer = (answer: NinjaPricesAnswer): readonly string[] => {
  switch (answer.kind) {
    case 'priced':
      return answer.items.map((i) => i.name);
    case 'unpriced':
      return answer.names;
    case 'league-mismatch':
    case 'unavailable':
      return [];
  }
};
