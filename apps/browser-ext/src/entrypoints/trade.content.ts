// The trade page content script (S32 R9, R14, R15): on PoE1 /trade/ and PoE2 /trade2/ it wires the page's start (pages/trade/trade-page.ts) to the worker's messages, the document and the clock.
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createClock } from '../adapters/clock.ts';
import { createFiltersPanel } from '../pages/trade/filters-panel.ts';
import { TOGGLE_SELECTORS } from '../pages/trade/selectors.ts';
import { runTradePage } from '../pages/trade/trade-page.ts';

export default defineContentScript({
  matches: ['https://www.pathofexile.com/trade/*', 'https://www.pathofexile.com/trade2/*'],
  runAt: 'document_idle',
  main: async () => {
    await runTradePage({
      pathname: location.pathname,
      send: async (message) => {
        const answer: unknown = await browser.runtime.sendMessage(message);
        return answer;
      },
      panelFor: (page) =>
        createFiltersPanel({ doc: document, selector: TOGGLE_SELECTORS[page], ...createClock() }),
    });
  },
});
