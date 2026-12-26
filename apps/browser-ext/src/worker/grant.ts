// S33 R6, R7: the click grant before a trade tab opens; the bank's answer decides whether one inactive tab opens right after the pobb.in tab, and every failure is a toast that never says "budget".
import type { BankGrantAnswer, BankGrantRequest } from '@exile-workbench/contracts';
import type { StoredPairing } from '@exile-workbench/contracts/browser-ext';
import { TRADE_SITE_ORIGIN } from './family.ts';
import { atPage } from './page-source.ts';

/** R6, D-S33-5: the bank answers a click within 30000 ms of its admission (S2 I4), plus the hop. */
export const GRANT_TIMEOUT_MS = 35_000;

/** The one body a click sends (R6). */
const CLICK_GRANT = {
  family: 'search',
  origin: 'browser-ext',
  priority: 'click',
} as const satisfies BankGrantRequest;

/**
 * What the daemon client's `grant` call (Task 14: `POST <pairing.origin>/bank/grant` with the pairing's token) reports:
 * `answer` a 200 whose body `BankGrantAnswerSchema` accepted; `down` a network error before any HTTP answer;
 * `refused` any other HTTP answer (a 401 among them, which also removes the pairing, S32 R8) or a 200 the schema
 * refused; `timeout` the signal aborted.
 */
export type GrantOutcome =
  | { readonly kind: 'answer'; readonly answer: BankGrantAnswer }
  | { readonly kind: 'down' }
  | { readonly kind: 'refused'; readonly httpStatus: number }
  | { readonly kind: 'timeout' };

/** The tab the click came from: the new tab opens right after it, in its window. */
export type SenderTab = { readonly index: number; readonly windowId?: number | undefined };

type TabCreate = {
  readonly url: string;
  readonly active: false;
  readonly index: number;
  readonly windowId?: number;
};

export type GrantDeps = {
  /** `state.ts` `readPairing`: null = unpaired, no grant is sent; a rejection = storage unreadable. */
  readonly readPairing: () => Promise<StoredPairing | null>;
  /** `state.ts` `readTokenRefused`: the program refused this extension, so its searches are not counted. */
  readonly tokenRefused: () => Promise<boolean>;
  /** The daemon client's grant call to `pairing`; it aborts its request when `signal` does and never rejects. */
  readonly grant: (
    pairing: StoredPairing,
    body: BankGrantRequest,
    signal: AbortSignal,
  ) => Promise<GrantOutcome>;
  /** `browser.tabs.create` (no `tabs` permission needed to create one). */
  readonly createTab: (props: TabCreate) => Promise<unknown>;
  /** A signal that aborts after `ms`: `AbortSignal.timeout` in the worker, a hand-driven clock in tests. */
  readonly deadline: (ms: number) => AbortSignal;
};

/** The tab opened, counted by the bank or not (D5), `null` with no program paired, or the toast of why nothing opened. */
export type GrantResult =
  | { readonly kind: 'opened'; readonly counted: boolean | null }
  | { readonly kind: 'failed'; readonly toast: string };

const GRANT_TOAST = {
  noAnswer: 'the bank did not answer',
  stopping: 'the bank refused this search: the daemon is stopping',
  notTrade: 'the search URL is not the trade site: nothing was opened',
  tabFailed: 'the trade tab did not open',
} as const;

const MS_PER_S = 1000;
const TRADE_PATHS = ['/trade/', '/trade2/'] as const;
const NO_ANSWER = { kind: 'failed', toast: GRANT_TOAST.noAnswer } as const;
const TAB_FAILED = { kind: 'failed', toast: GRANT_TOAST.tabFailed } as const;
const COUNTED = { kind: 'opened', counted: true } as const;
const UNCOUNTED = { kind: 'opened', counted: false } as const;
const NO_BANK = { kind: 'opened', counted: null } as const;

/** The URL to open and the tab it opens after. */
type Opening = { readonly url: string; readonly senderTab: SenderTab };

/** R6: N is `waitMs` rounded up to whole seconds; 0 is the daemon stopping (S2 R21). */
const refusedToast = (waitMs: number): string =>
  waitMs === 0
    ? GRANT_TOAST.stopping
    : `the bank refused this search: retry in ${String(Math.ceil(waitMs / MS_PER_S))} s`;

// Asserted before the grant, so no query text can smuggle another origin into a tab or spend a search on one.
const isTradeUrl = (url: string): boolean => atPage(url, TRADE_SITE_ORIGIN, TRADE_PATHS);

// The grant raced against its own bound: a client that ignores the signal still cannot hold the click past it.
const boundedGrant = async (deps: GrantDeps, pairing: StoredPairing): Promise<GrantOutcome> => {
  const signal = deps.deadline(GRANT_TIMEOUT_MS);
  const aborted = new Promise<GrantOutcome>((resolve) => {
    if (signal.aborted) {
      resolve({ kind: 'timeout' });
    }
    signal.addEventListener('abort', () => {
      resolve({ kind: 'timeout' });
    });
  });
  return await Promise.race([deps.grant(pairing, CLICK_GRANT, signal), aborted]);
};

const openTab = async (
  { url, senderTab }: Opening,
  deps: GrantDeps,
  opened: GrantResult,
): Promise<GrantResult> => {
  const props: TabCreate = {
    url,
    active: false,
    index: senderTab.index + 1,
    ...(senderTab.windowId === undefined ? {} : { windowId: senderTab.windowId }),
  };
  try {
    await deps.createTab(props);
    return opened;
  } catch {
    return TAB_FAILED;
  }
};

/**
 * R6, R7: asks the bank for one click search, then opens `url` in one inactive tab right after `senderTab` on a
 * grant; unpaired it opens with no bank to count it (uncounted when the program refused the token), a daemon that refused the connection opens it uncounted (D5); every other answer, or no answer
 * within `GRANT_TIMEOUT_MS`, opens nothing.
 */
export const grantAndOpen = async (
  url: string,
  senderTab: SenderTab,
  deps: GrantDeps,
): Promise<GrantResult> => {
  if (!isTradeUrl(url)) {
    return { kind: 'failed', toast: GRANT_TOAST.notTrade };
  }
  const opening = { url, senderTab };
  let pairing;
  let unpaired: GrantResult = NO_BANK;
  try {
    pairing = await deps.readPairing();
    if (pairing === null && (await deps.tokenRefused())) {
      unpaired = UNCOUNTED;
    }
  } catch {
    // Fail-closed: an unreadable pairing may be a paired daemon whose bank would refuse this search.
    return NO_ANSWER;
  }
  if (pairing === null) {
    return await openTab(opening, deps, unpaired);
  }
  const outcome = await boundedGrant(deps, pairing);
  switch (outcome.kind) {
    case 'answer':
      if (outcome.answer.granted) {
        return await openTab(opening, deps, COUNTED);
      }
      // The route always sets `waitMs` on a refusal; a refusal without it is no answer this code can read.
      return {
        kind: 'failed',
        toast:
          outcome.answer.waitMs === undefined
            ? GRANT_TOAST.noAnswer
            : refusedToast(outcome.answer.waitMs),
      };
    case 'down':
      return await openTab(opening, deps, UNCOUNTED);
    case 'refused':
    case 'timeout':
      return NO_ANSWER;
  }
};
