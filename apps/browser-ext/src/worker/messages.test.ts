// @layer unit. S32 R9, R14, AC8 (the unit part), AC15, S33 R1, R18, AC16: the worker's content-script message handler over WXT's in-memory storage, its page handlers recording spies.
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { handleContentMessage, type ContentAnswer, type ContentMessageDeps } from './messages.ts';
import { TRADE_SITE_ORIGIN } from './family.ts';
import { clearPairing, writePairing } from './state.ts';

const OWN_ID = 'abcdefghijklmnopabcdefghijklmnop';
const TRADE_TAB = {
  id: OWN_ID,
  url: `${TRADE_SITE_ORIGIN}/trade/search/Standard`,
  frameId: 0,
  tab: { url: `${TRADE_SITE_ORIGIN}/trade/search/Standard` },
} as const;
const TRADE2_TAB = {
  id: OWN_ID,
  url: `${TRADE_SITE_ORIGIN}/trade2/search/poe2/Standard`,
  frameId: 0,
  tab: { url: `${TRADE_SITE_ORIGIN}/trade2/search/poe2/Standard` },
} as const;

const POBBIN_TAB = {
  id: OWN_ID,
  url: 'https://pobb.in/abcde',
  frameId: 0,
  tab: { url: 'https://pobb.in/abcde', id: 7, index: 2 },
} as const;
const NINJA_TAB = {
  id: OWN_ID,
  url: 'https://poe.ninja/poe1/economy/mirage/currency',
  frameId: 0,
  tab: { id: 9, index: 0 },
} as const;
const SEARCH = {
  kind: 'search',
  game: 'poe1',
  buildId: 'abcde',
  target: { slot: 'Helmet' },
  selects: [],
} as const;
const PRICES = { kind: 'ninja-prices', tab: 'currency', leagueSlug: 'mirage' } as const;
const FILTER = {
  ...PRICES,
  kind: 'ninja-filter',
  selected: ['divine orb'],
  choices: { minChaos: 10, maxChaos: null, unit: 'chaos', avoid: 'tab' },
} as const;

type Outcome = {
  readonly kept: boolean;
  readonly answers: ContentAnswer[];
  readonly lines: string[];
};

/** One page handler call: its message kind and, for a search, the sender it was handed. */
type Handled = { readonly kind: ExtMessage['kind']; readonly sender?: unknown };

const NOT_YET = { kind: 'unavailable', reason: 'not-yet' } as const;

// One message through the handler: whether it kept the channel open, every answer sent, every debug line; each page
// handler is a spy that records its call into `handled` and answers at once.
const send = async (
  message: unknown,
  sender: Parameters<typeof handleContentMessage>[1],
  handled: Handled[] = [],
): Promise<Outcome> => {
  const lines: string[] = [];
  const answers: ContentAnswer[] = [];
  const answered = Promise.withResolvers<undefined>();
  const deps: ContentMessageDeps = {
    extensionId: OWN_ID,
    log: (line) => lines.push(line),
    sendResponse: (answer) => {
      answers.push(answer);
      answered.resolve(undefined);
    },
    handlers: {
      search: async (_message, searchSender) => {
        handled.push({ kind: 'search', sender: searchSender });
        return await Promise.resolve({ kind: 'failed', toast: 'spy' });
      },
      ninja: {
        prices: async () => {
          handled.push({ kind: 'ninja-prices' });
          return await Promise.resolve(NOT_YET);
        },
        filter: async () => {
          handled.push({ kind: 'ninja-filter' });
          return await Promise.resolve(NOT_YET);
        },
      },
    },
  };
  const kept = handleContentMessage(message, sender, deps);
  if (kept) {
    await answered.promise;
  }
  return { kept, answers, lines };
};

describe('content messages', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("another extension's sender.id, a tab on https://example.test and kind hello with page pobbin get no answer and one debug line each, and a trade tab's hello gets only autoExpandFilters", async () => {
    const hello = { kind: 'hello', page: 'trade' };

    const foreignExtension = await send(hello, {
      ...TRADE_TAB,
      id: 'ponmlkjihgfedcbaponmlkjihgfedcba',
    });
    const foreignTab = await send(hello, {
      id: OWN_ID,
      url: 'https://example.test/trade/x',
      frameId: 0,
      tab: { url: 'https://example.test/trade/x' },
    });
    const pobbin = await send({ kind: 'hello', page: 'pobbin' }, TRADE_TAB);
    const trade = await send(hello, TRADE_TAB);

    for (const refused of [foreignExtension, foreignTab, pobbin]) {
      expect(refused.kept).toBe(false);
      expect(refused.answers).toEqual([]);
      expect(refused.lines).toHaveLength(1);
    }
    expect(trade).toEqual({ kept: true, answers: [{ autoExpandFilters: true }], lines: [] });
  });

  it('a hello answers the stored autoExpandFilters, ignoring the other settings', async () => {
    await fakeBrowser.storage.sync.set({
      'ew.settings': { autoExpandFilters: false, laterSetting: 'x' },
    });

    const trade2 = await send({ kind: 'hello', page: 'trade2' }, TRADE2_TAB);

    expect(trade2.answers).toEqual([{ autoExpandFilters: false }]);
  });

  it('a malformed setting reads as the default true', async () => {
    await fakeBrowser.storage.sync.set({ 'ew.settings': { autoExpandFilters: 'no' } });

    const trade = await send({ kind: 'hello', page: 'trade' }, TRADE_TAB);

    expect(trade.answers).toEqual([{ autoExpandFilters: true }]);
  });

  it("a page that is not the tab's own page, a tab-less sender, an http tab, an extra member and a non-object are refused with one debug line each", async () => {
    const cases = [
      await send({ kind: 'hello', page: 'trade2' }, TRADE_TAB),
      await send({ kind: 'hello', page: 'trade' }, { id: OWN_ID }),
      await send(
        { kind: 'hello', page: 'trade' },
        {
          id: OWN_ID,
          url: `${TRADE_SITE_ORIGIN.replace('https:', 'http:')}/trade/x`,
          frameId: 0,
        },
      ),
      await send({ kind: 'hello', page: 'trade', token: 'x' }, TRADE_TAB),
      await send('hello', TRADE_TAB),
      await send({ kind: 'hello', page: 'trade' }, { tab: TRADE_TAB.tab }),
    ];

    expect(cases.map((c) => [c.kept, c.answers.length, c.lines.length])).toEqual(
      cases.map(() => [false, 0, 1]),
    );
  });

  it('search from a poe.ninja tab and ninja-prices from a pobb.in tab get no answer', async () => {
    const handled: Handled[] = [];
    const outcomes = [
      await send(SEARCH, NINJA_TAB, handled),
      await send(PRICES, POBBIN_TAB, handled),
      await send(FILTER, POBBIN_TAB, handled),
      await send(SEARCH, TRADE_TAB, handled),
      await send(
        SEARCH,
        { id: OWN_ID, url: 'https://pobb.in.example/abcde', frameId: 0, tab: { index: 0 } },
        handled,
      ),
      await send(
        PRICES,
        { id: OWN_ID, url: 'https://poe.ninja/poe2/economy/x', frameId: 0, tab: { index: 0 } },
        handled,
      ),
      await send(SEARCH, { ...POBBIN_TAB, id: 'ponmlkjihgfedcbaponmlkjihgfedcba' }, handled),
    ];

    expect(outcomes.map((o) => [o.kept, o.answers.length])).toEqual(outcomes.map(() => [false, 0]));
    expect(handled).toEqual([]);
    expect(outcomes.slice(0, 3).map((o) => o.lines)).toEqual([
      ['content message refused: search from outside its page'],
      ['content message refused: ninja-prices from outside its page'],
      ['content message refused: ninja-filter from outside its page'],
    ]);
  });

  it('a search from a pobb.in tab reaches the search handler with the tab id and index and its answer goes back; the ninja kinds from a poe.ninja PoE1 economy tab reach their handlers', async () => {
    const handled: Handled[] = [];

    const search = await send(SEARCH, POBBIN_TAB, handled);
    const prices = await send(PRICES, NINJA_TAB, handled);
    const filter = await send(FILTER, NINJA_TAB, handled);

    expect(search).toEqual({ kept: true, answers: [{ kind: 'failed', toast: 'spy' }], lines: [] });
    expect([prices.answers, filter.answers]).toEqual([[NOT_YET], [NOT_YET]]);
    expect(handled).toEqual([
      { kind: 'search', sender: { tab: { id: 7, index: 2, windowId: undefined } } },
      { kind: 'ninja-prices' },
      { kind: 'ninja-filter' },
    ]);
  });

  it('a pobbin hello is checked against the exact origin https://pobb.in (pobb.in.example, http and a subdomain refused) and, from pobb.in, answers autoExpandFilters and the stored canonical click binding, the default for a conflicting one', async () => {
    const hello = { kind: 'hello', page: 'pobbin' };
    const from = async (url: string) => send(hello, { id: OWN_ID, url, frameId: 0, tab: { url } });

    const refused = [
      await from('https://pobb.in.example/abcde'),
      await from('https://pobb.in/abcde'.replace('https:', 'http:')),
      await from('https://evil.pobb.in/abcde'),
    ];
    const byDefault = await from('https://pobb.in/abcde');
    await writePairing({ origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) });
    await fakeBrowser.storage.sync.set({
      'ew.settings': { clickBind: 'ctrl+shift+mouse1', autoExpandFilters: false },
    });
    const stored = await from('https://pobb.in/abcde');
    await clearPairing();
    await fakeBrowser.storage.sync.set({ 'ew.settings': { clickBind: 'mouse0' } });
    const conflicting = await from('https://pobb.in/abcde');

    expect(refused.map((o) => [o.kept, o.answers.length, o.lines])).toEqual(
      refused.map(() => [false, 0, ['content message refused: hello from outside its page']]),
    );
    expect(byDefault.answers).toEqual([
      { autoExpandFilters: true, clickBind: 'mouse1', paired: false },
    ]);
    expect(stored.answers).toEqual([
      { autoExpandFilters: false, clickBind: 'ctrl+shift+mouse1', paired: true },
    ]);
    expect(conflicting.answers).toEqual([
      { autoExpandFilters: true, clickBind: 'mouse1', paired: false },
    ]);
  });

  it("the page is the sending frame's own url from the top frame: a poe.ninja tab with no tab.url (no host permission) is heard, a child frame and a tab.url-only claim from another frame are not", async () => {
    const handled: Handled[] = [];
    const frame = 'https://poe.ninja/poe1/economy/mirage/currency';

    const top = await send(PRICES, { id: OWN_ID, url: frame, frameId: 0, tab: {} }, handled);
    const child = await send(PRICES, { id: OWN_ID, url: frame, frameId: 1, tab: {} }, handled);
    const framed = await send(
      PRICES,
      { id: OWN_ID, url: 'https://evil.example/x', frameId: 0, tab: { url: frame } },
      handled,
    );

    expect([top.kept, child.kept, framed.kept]).toEqual([true, false, false]);
    expect(handled).toEqual([{ kind: 'ninja-prices' }]);
  });

  it('a handler that rejects answers nothing and logs its kind', async () => {
    const lines: string[] = [];
    const answers: ContentAnswer[] = [];
    const logged = Promise.withResolvers<undefined>();
    const kept = handleContentMessage(SEARCH, POBBIN_TAB, {
      extensionId: OWN_ID,
      log: (line) => {
        lines.push(line);
        logged.resolve(undefined);
      },
      sendResponse: (answer) => answers.push(answer),
      handlers: {
        search: async () => await Promise.reject(new Error('boom')),
        ninja: {
          prices: async () => await Promise.reject(new Error('unused')),
          filter: async () => await Promise.reject(new Error('unused')),
        },
      },
    });
    await logged.promise;

    expect([kept, answers, lines]).toEqual([true, [], ['search unanswered: the handler failed']]);
  });

  it('a refusal line names the reason, never the message or the tab url', async () => {
    const refused = await send(
      { kind: 'hello', page: 'trade', secret: 'leak-me' },
      { id: OWN_ID, url: 'https://example.test/private-path', frameId: 0 },
    );

    expect(refused.lines.join('\n')).not.toMatch(/leak-me|private-path|example\.test/u);
  });
});
