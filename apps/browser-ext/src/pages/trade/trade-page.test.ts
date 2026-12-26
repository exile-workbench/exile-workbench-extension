// @layer unit. S32 R9, R14, R15, AC8 (the hello answer part): the trade content script sends only hello with its page, takes autoExpandFilters from the worker's answer alone and never reads browser.storage, on WXT's in-memory browser.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FILTERS_WINDOW_MS, type FiltersPanel } from './filters-panel.ts';
import type { TradePage } from './selectors.ts';
import { runTradePage } from './trade-page.ts';

// The worker side as the fake browser delivers it: every message is recorded, `answer` is sent back when given.
const worker = (answer: { readonly value: unknown } | null) => {
  const received: unknown[] = [];
  fakeBrowser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    received.push(message);
    if (answer === null) {
      return undefined;
    }
    sendResponse(answer.value);
    return true;
  });
  return received;
};

// Runs the script on a path with a recording panel; the storage reads are spied on.
const run = async (pathname: string) => {
  const panels: TradePage[] = [];
  const arms: number[] = [];
  const panel: FiltersPanel = {
    arm: (ms) => {
      arms.push(ms);
    },
    stop: () => undefined,
  };
  const storageReads = [
    vi.spyOn(browser.storage.local, 'get'),
    vi.spyOn(browser.storage.sync, 'get'),
    vi.spyOn(browser.storage.session, 'get'),
  ];
  await runTradePage({
    pathname,
    send: async (message: ExtMessage) => {
      const answer: unknown = await browser.runtime.sendMessage(message);
      return answer;
    },
    panelFor: (page) => {
      panels.push(page);
      return panel;
    },
  });
  return { panels, arms, storageReads: storageReads.flatMap((spy) => spy.mock.calls) };
};

describe('trade content script', () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    // A stored setting the script must never read: only the worker's answer counts.
    await browser.storage.local.set({ 'ew.settings': { autoExpandFilters: true } });
    await browser.storage.sync.set({ 'ew.settings': { autoExpandFilters: true } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('it sends hello with its page, reads autoExpandFilters only from the answer, and never touches browser.storage', async () => {
    const received = worker({ value: { autoExpandFilters: false } });

    const result = await run('/trade/search/Standard');

    expect(received).toEqual([{ kind: 'hello', page: 'trade' }]);
    expect(result.arms).toEqual([]);
    expect(result.storageReads).toEqual([]);
  });

  it('on /trade2/ it sends hello with page trade2 and arms the trade2 panel for one window on autoExpandFilters true', async () => {
    const received = worker({ value: { autoExpandFilters: true } });

    const result = await run('/trade2/search/poe2/Standard');

    expect(received).toEqual([{ kind: 'hello', page: 'trade2' }]);
    expect(result.panels).toEqual(['trade2']);
    expect(result.arms).toEqual([FILTERS_WINDOW_MS]);
    expect(result.storageReads).toEqual([]);
  });

  it.each([
    { case: 'no answer (a refused hello)', answer: null },
    { case: 'a non-boolean setting', answer: { value: { autoExpandFilters: 'true' } } },
    { case: 'an answer of another shape', answer: { value: true } },
    {
      case: 'an answer with a key the worker never sends',
      answer: { value: { autoExpandFilters: true, token: 'x' } },
    },
  ])('$case keeps the default: nothing is armed', async ({ answer }) => {
    worker(answer);

    const result = await run('/trade/search/Standard');

    expect(result.arms).toEqual([]);
    expect(result.storageReads).toEqual([]);
  });

  it('a hello nobody listens to (sendMessage rejects) keeps the default: nothing is armed', async () => {
    const result = await run('/trade/search/Standard');

    expect(result.arms).toEqual([]);
  });

  it('a path outside /trade/ and /trade2/ sends nothing and arms nothing', async () => {
    const received = worker({ value: { autoExpandFilters: true } });

    const result = await run('/trade');

    expect(received).toEqual([]);
    expect(result.arms).toEqual([]);
  });
});
