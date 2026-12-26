// S32 R15, A-S32-7: the trade page a content script runs on, read from its path, and that page's filter toggle selector.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';

// The hello pages that are trade pages (S33 adds pobbin to the hello set).
export type TradePage = Extract<Extract<ExtMessage, { kind: 'hello' }>['page'], 'trade' | 'trade2'>;

export const TOGGLE_SELECTORS = {
  // The PoE1 trade page's toggle (pts: src/content-trade.ts:26-33).
  trade: 'button.toggle-search-btn',
  // Unrecorded: the PoE2 trade page's markup has not been read yet (A-S32-7, a live read owed); PoE1's selector until it is.
  trade2: 'button.toggle-search-btn',
} as const satisfies Readonly<Record<TradePage, string>>;

/** The trade page of a path, `/trade2/...` before `/trade/...`; any other path is no trade page. */
export const tradePageOf = (pathname: string): TradePage | null => {
  if (pathname.startsWith('/trade2/')) {
    return 'trade2';
  }
  return pathname.startsWith('/trade/') ? 'trade' : null;
};
