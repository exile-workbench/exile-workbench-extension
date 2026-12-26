// The trade page's start (S32 R9, R14, R15): sends the worker one hello and, only on autoExpandFilters true in the answer, arms the filter helper; it reads no storage and sends nothing else.
import { HelloAnswerSchema, type ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { type FiltersPanel, openFiltersOnLoad } from './filters-panel.ts';
import { type TradePage, tradePageOf } from './selectors.ts';

type TradePageDeps = {
  readonly pathname: string;
  /** Sends a message to the extension's worker and resolves its answer; rejects when nobody answers. */
  readonly send: (message: ExtMessage) => Promise<unknown>;
  readonly panelFor: (page: TradePage) => FiltersPanel;
};

type Answer =
  { readonly kind: 'answered'; readonly value: unknown } | { readonly kind: 'unanswered' };

// Only the worker's exact answer with true turns the helper on; any other shape is not the worker's (R14) and keeps it off.
const autoExpandOf = (answer: Answer): boolean =>
  answer.kind === 'answered' &&
  HelloAnswerSchema.safeParse(answer.value).data?.autoExpandFilters === true;

export const runTradePage = async (deps: TradePageDeps): Promise<void> => {
  const page = tradePageOf(deps.pathname);
  if (page === null) {
    return;
  }
  // A refused hello gets no answer (R14): the script keeps its default, off.
  const answer = await deps.send({ kind: 'hello', page }).then(
    (value): Answer => ({ kind: 'answered', value }),
    (): Answer => ({ kind: 'unanswered' }),
  );
  openFiltersOnLoad({ autoExpandFilters: autoExpandOf(answer) }, deps.panelFor(page));
};
