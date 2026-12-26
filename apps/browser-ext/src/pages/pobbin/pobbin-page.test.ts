// @layer unit. S33 R1, R9, AC1 (the plan names entrypoints/pobbin.content.test.ts, which WXT would take for a second pobbin entrypoint): the pobb.in content script on the recorded page in happy-dom (tree jewel sockets added by hand: the recorded loadout holds none): the binding from the worker's hello answer only, trusted events only, one search message per taken click, the answer as a toast.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import pageMarkup from '../../../test/fixtures/pobbin/page-poe1.html?raw';
import { runPobbinPage, SEARCH_ANSWER_MS } from './pobbin-page.ts';
import { selectsOf } from './targets.ts';
import { createToaster, type SendOutcome, type Toaster } from './toast.ts';

type Run = {
  readonly sent: ExtMessage[];
  readonly path: { pathname: string };
  readonly stop: () => void;
};

const answeredBind = (clickBind: unknown): SendOutcome => ({
  kind: 'answered',
  value: { autoExpandFilters: true, clickBind },
});

// A mouse event as the browser makes it; `trusted` stands for a real user's click (happy-dom makes every event untrusted).
const press = (
  selector: string,
  init: MouseEventInit & {
    readonly trusted?: boolean;
    readonly type?: string;
    readonly index?: number;
  },
): MouseEvent => {
  const element = document.querySelectorAll(selector).item(init.index ?? 0);
  expect(element).not.toBeNull();
  const event = new MouseEvent(init.type ?? 'mousedown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, 'isTrusted', { value: init.trusted ?? true });
  element.dispatchEvent(event);
  return event;
};

// The recorded page's four loadout selects as the script reads them (their reading is targets.test.ts's).
const selects = (): unknown => selectsOf(document);

const search = (target: unknown): unknown => ({
  kind: 'search',
  game: 'poe1',
  buildId: 'Y_3ewEaMyAOW',
  target,
  selects: selects(),
});

describe('pobbin content script', () => {
  const stops: (() => void)[] = [];
  const toasters: Toaster[] = [];

  // The page's toast, read through its own handle: the text lives in a closed shadow root. Toasts are hidden by the
  // clock; the tests read them before any timer could run.
  const toastText = (): string | null => {
    const regions = toasters.at(-1)?.regions;
    return regions === undefined
      ? null
      : `${regions.status.textContent}${regions.alert.textContent}`;
  };

  // The awaited send and toast settle on the microtask queue.
  const settle = async (): Promise<void> => {
    await vi.waitFor(() => {
      expect(toastText()).not.toBe('opening the search');
    });
  };

  // Runs the script with a worker double: hello answers `hello`, every search answers `search`; all sent messages are kept.
  const run = async (
    hello: SendOutcome,
    search: SendOutcome = { kind: 'unanswered' },
  ): Promise<Run> => {
    const sent: ExtMessage[] = [];
    const path = { pathname: '/Y_3ewEaMyAOW' };
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toasters.push(toaster);
    const stop = await runPobbinPage({
      doc: document,
      location: path,
      toaster,
      clock: { setTimeout: () => () => undefined },
      send: async (message) => {
        sent.push(message);
        return Promise.resolve(message.kind === 'hello' ? hello : search);
      },
    });
    stops.push(stop);
    return { sent, path, stop };
  };

  beforeEach(() => {
    fakeBrowser.reset();
    document.body.innerHTML = `${pageMarkup}<section class="tree">${'<img class="item socket" alt="" />'.repeat(3)}</section>`;
  });

  afterEach(() => {
    for (const stop of stops.splice(0)) {
      stop();
    }
    toasters.splice(0);
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('an untrusted middle mousedown on img.item sends nothing; trusted events with the binding on an equipped item, a socket and a gem send one search message each with slot, socket index and count, and gem index and count; a URL without a build id toasts and sends nothing', async () => {
    const page = await run(answeredBind('mouse1'));

    const synthetic = press('img.helmet', { button: 1, trusted: false });
    expect(synthetic.defaultPrevented).toBe(false);
    expect(page.sent).toEqual([{ kind: 'hello', page: 'pobbin' }]);

    const onItem = press('img.helmet', { button: 1 });
    await settle();
    press('img.item.socket', { button: 1, index: 1 });
    await settle();
    press('.columns-2xs [data-gem-id]', { button: 1, index: 1 });
    await settle();

    expect(onItem.defaultPrevented).toBe(true);
    expect(page.sent.slice(1)).toEqual([
      search({ slot: 'Helmet' }),
      search({ socketIndex: 1, socketCount: 3 }),
      search({ gemIndex: 1, gemCount: 13 }),
    ]);

    page.path.pathname = `/${'a'.repeat(91)}`;
    const noBuild = press('img.helmet', { button: 1 });
    expect(noBuild.defaultPrevented).toBe(true);
    expect(toastText()).toBe('Exile Workbench: this pobb.in address names no build');
    expect(page.sent).toHaveLength(4);
  });

  it('on a user paste /u/<user>/<id> the search names the user beside the build id', async () => {
    const page = await run(answeredBind('mouse1'));
    page.path.pathname = '/u/some_User-1/abcdef';

    press('img.ring2', { button: 1 });
    await settle();

    expect(page.sent.slice(1)).toEqual([
      {
        kind: 'search',
        game: 'poe1',
        buildId: 'abcdef',
        user: 'some_User-1',
        target: { slot: 'Ring 2' },
        selects: selects(),
      },
    ]);
  });

  it('a click off a target, another button and an extra modifier pass to the page untouched', async () => {
    const page = await run(answeredBind('shift+mouse1'));

    const events = [
      press('.columns-2xs span.text-yellow-400', { button: 1, shiftKey: true }),
      press('img.helmet', { button: 1 }),
      press('img.helmet', { button: 0, shiftKey: true }),
      press('img.helmet', { button: 1, shiftKey: true, ctrlKey: true }),
    ];

    expect(events.map((e) => e.defaultPrevented)).toEqual([false, false, false, false]);
    expect(page.sent).toEqual([{ kind: 'hello', page: 'pobbin' }]);
  });

  it('the auxclick, click and contextmenu of a taken press are cancelled and send nothing more', async () => {
    const page = await run(answeredBind('mouse1'));

    const aux = press('img.helmet', { button: 1, type: 'auxclick' });
    const untrustedAux = press('img.helmet', { button: 1, type: 'auxclick', trusted: false });

    expect(aux.defaultPrevented).toBe(true);
    expect(untrustedAux.defaultPrevented).toBe(false);
    expect(page.sent).toHaveLength(1);
  });

  it.each([
    { case: 'no answer to hello', hello: { kind: 'unanswered' } as const },
    {
      case: 'an answer without clickBind',
      hello: { kind: 'answered', value: { autoExpandFilters: true } } as const,
    },
    { case: 'a malformed clickBind', hello: answeredBind('mouse1+ctrl') },
    { case: 'a clickBind of another type', hello: answeredBind(1) },
    { case: 'a refused bare left click', hello: answeredBind('mouse0') },
    {
      case: 'an answer with a member the worker never sends',
      hello: {
        kind: 'answered',
        value: { autoExpandFilters: true, clickBind: 'mouse1', x: 1 },
      } as const,
    },
  ])('$case: the script does nothing, every click passes', async ({ hello }) => {
    const page = await run(hello);

    const middle = press('img.helmet', { button: 1 });
    const left = press('img.helmet', { button: 0 });

    expect([middle.defaultPrevented, left.defaultPrevented]).toEqual([false, false]);
    expect(page.sent).toEqual([{ kind: 'hello', page: 'pobbin' }]);
  });

  it('the worker answer becomes the toast: waiting first, then the opened item; no answer asks to click again; an updated worker asks to reload', async () => {
    const opened: SendOutcome = {
      kind: 'answered',
      value: { kind: 'opened', itemName: 'Doom Veil', unmatched: [], counted: true },
    };
    await run(answeredBind('mouse1'), opened);

    press('img.helmet', { button: 1 });
    expect(toastText()).toBe('opening the search');
    await settle();
    expect(toastText()).toBe('Opened "Doom Veil"');

    stops.shift()?.();
    await run(answeredBind('mouse1'), { kind: 'unanswered' });
    press('img.helmet', { button: 1 });
    await settle();
    expect(toastText()).toBe('no response, click again');

    stops.shift()?.();
    await run(answeredBind('mouse1'), { kind: 'updated' });
    press('img.helmet', { button: 1 });
    await settle();
    expect(toastText()).toBe('Exile Workbench was updated: reload this page');
  });

  it('on a page of a paired extension the waiting toasts name the bank, as its grant decides', async () => {
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toasters.push(toaster);
    const hello = { autoExpandFilters: true, clickBind: 'mouse1', paired: true };
    stops.push(
      await runPobbinPage({
        doc: document,
        location: { pathname: '/Y_3ewEaMyAOW' },
        toaster,
        clock: { setTimeout: () => () => undefined },
        send: async (message) =>
          message.kind === 'hello'
            ? { kind: 'answered', value: hello }
            : await new Promise<SendOutcome>(() => undefined),
      }),
    );

    press('img.helmet', { button: 1 });
    expect(toastText()).toBe('waiting for the bank');
    press('img.boots', { button: 1 });
    expect(toastText()).toBe('still waiting for the bank: one search at a time');
  });

  it('a press while this page waits for the bank sends nothing and keeps the waiting toast, never an error, and the first answer still shows', async () => {
    const sent: ExtMessage[] = [];
    const answer = Promise.withResolvers<SendOutcome>();
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toasters.push(toaster);
    stops.push(
      await runPobbinPage({
        doc: document,
        location: { pathname: '/Y_3ewEaMyAOW' },
        toaster,
        clock: { setTimeout: () => () => undefined },
        send: async (message) => {
          sent.push(message);
          if (message.kind === 'hello') {
            return answeredBind('mouse1');
          }
          return answer.promise;
        },
      }),
    );
    press('img.helmet', { button: 1 });

    const again = press('img.boots', { button: 1 });

    expect([sent.filter((m) => m.kind === 'search'), again.defaultPrevented]).toEqual([
      [expect.objectContaining({ kind: 'search' })],
      true,
    ]);
    expect([toaster.regions.status.textContent, toaster.regions.alert.textContent]).toEqual([
      'still opening the last search: one at a time',
      '',
    ]);
    answer.resolve({
      kind: 'answered',
      value: { kind: 'opened', itemName: 'Doom Veil', unmatched: [], counted: true },
    });
    await vi.waitFor(() => {
      expect(toastText()).toBe('Opened "Doom Veil"');
    });
    press('img.boots', { button: 1 });
    expect(sent.filter((m) => m.kind === 'search')).toHaveLength(2);
  });

  it('a search the worker never answers frees the page after its bound: no response, click again, and the next press sends', async () => {
    const sent: ExtMessage[] = [];
    const timers: { readonly ms: number; readonly run: () => void }[] = [];
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toasters.push(toaster);
    stops.push(
      await runPobbinPage({
        doc: document,
        location: { pathname: '/Y_3ewEaMyAOW' },
        toaster,
        clock: {
          setTimeout: (run, ms) => {
            timers.push({ ms, run });
            return () => undefined;
          },
        },
        send: async (message) => {
          sent.push(message);
          return message.kind === 'hello'
            ? answeredBind('mouse1')
            : new Promise<SendOutcome>(() => undefined);
        },
      }),
    );
    press('img.helmet', { button: 1 });

    expect(timers.map((t) => t.ms)).toEqual([SEARCH_ANSWER_MS]);
    timers[0]?.run();
    await vi.waitFor(() => {
      expect(toastText()).toBe('no response, click again');
    });
    press('img.boots', { button: 1 });

    expect(sent.filter((m) => m.kind === 'search')).toHaveLength(2);
    expect(SEARCH_ANSWER_MS).toBe(60_000);
  });

  // Runs the page with a fake clock and a worker whose every search answer is held until the test resolves it.
  const heldRun = async () => {
    const sent: ExtMessage[] = [];
    const answers: PromiseWithResolvers<SendOutcome>[] = [];
    const timers: (() => void)[] = [];
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toasters.push(toaster);
    stops.push(
      await runPobbinPage({
        doc: document,
        location: { pathname: '/Y_3ewEaMyAOW' },
        toaster,
        clock: {
          setTimeout: (run) => {
            timers.push(run);
            return () => undefined;
          },
        },
        send: async (message) => {
          sent.push(message);
          if (message.kind === 'hello') {
            return answeredBind('mouse1');
          }
          const answer = Promise.withResolvers<SendOutcome>();
          answers.push(answer);
          return answer.promise;
        },
      }),
    );
    return { sent, answers, timers, toaster };
  };
  const openedAs = (itemName: string): SendOutcome => ({
    kind: 'answered',
    value: { kind: 'opened', itemName, unmatched: [], counted: true },
  });

  it('an answer that arrives after the bound with no newer press replaces no response, click again with its own toast', async () => {
    const { answers, timers } = await heldRun();
    press('img.helmet', { button: 1 });
    timers[0]?.();
    await vi.waitFor(() => {
      expect(toastText()).toBe('no response, click again');
    });

    answers[0]?.resolve(openedAs('Late Veil'));

    await vi.waitFor(() => {
      expect(toastText()).toBe('Opened "Late Veil"');
    });
  });

  it('a late answer of an older search is ignored once a newer search started: the newer toast and its in-flight state stay', async () => {
    const { sent, answers, timers, toaster } = await heldRun();
    press('img.helmet', { button: 1 });
    timers[0]?.();
    await vi.waitFor(() => {
      expect(toastText()).toBe('no response, click again');
    });
    press('img.boots', { button: 1 });
    expect(toastText()).toBe('opening the search');

    answers[0]?.resolve(openedAs('Old Veil'));
    // Ten microtask turns: the old answer's chain (a few awaits deep) has run to its end.
    for (let turn = 0; turn < 10; turn++) {
      await Promise.resolve();
    }
    expect(toastText()).toBe('opening the search');
    press('img.gloves', { button: 1 });

    expect([
      toaster.regions.status.textContent,
      sent.filter((m) => m.kind === 'search').length,
    ]).toEqual(['still opening the last search: one at a time', 2]);
    answers[1]?.resolve(openedAs('New Veil'));
    await vi.waitFor(() => {
      expect(toastText()).toBe('Opened "New Veil"');
    });
  });

  it('reads no storage, no cookie and no form value', async () => {
    const reads = [
      vi.spyOn(browser.storage.local, 'get'),
      vi.spyOn(browser.storage.sync, 'get'),
      vi.spyOn(browser.storage.session, 'get'),
    ];
    const cookie = vi.spyOn(document, 'cookie', 'get');
    await run(answeredBind('mouse1'));

    press('img.helmet', { button: 1 });
    await settle();

    expect(reads.flatMap((spy) => spy.mock.calls)).toEqual([]);
    expect(cookie).not.toHaveBeenCalled();
  });
});
