// @layer unit. S32 R8 (Unpair), R16, AC7 (the popup part), AC17: the popup's view-model over WXT's in-memory storage and the real daemon client on a fake fetch.
import type { Status } from '@exile-workbench/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createDaemonClient, type DaemonClientDeps } from '../../worker/daemon-client.ts';
import {
  readLeaguePicks,
  readPairing,
  readPending,
  writeLeagueLists,
  writeLeaguePicks,
  writePairing,
  writePending,
} from '../../worker/state.ts';
import {
  confirm,
  loadPopup,
  pickLeague,
  reject,
  setAutoExpand,
  unpair,
  type PopupDeps,
  type PopupModel,
} from './popup-view.ts';

const TOKEN = 'ab'.repeat(32);
const ORIGIN = 'http://127.0.0.1:17861';
const NOW = 1_000_000;

const status = (poe1League: string): Status => ({
  ok: true,
  version: '0.1.0',
  revision: '1638d16',
  protocol: 1,
  uptimeMs: 360_000,
  ready: true,
  config: { port: 17861, poe2League: 'Rise of the Abyssal', poe1League, accountName: '' },
  session: true,
  store: null,
  modules: [],
  workers: [],
  ninja: null,
  liquidity: null,
  budget: null,
  paused: null,
  game: { running: null, reportedAtMs: null },
  contracts: { violations: {} },
});

const LISTS = {
  askedAtMs: NOW,
  poe1: ['Hardcore Covens', 'Covens', 'Standard'],
  poe2: ['Dawn', 'Standard'],
} as const;
const NEEDS_PROGRAM = 'Prices and stash filters on poe.ninja need the Exile Workbench program.';

type Daemon = 'down' | 'timeout' | { readonly status: Status; readonly identities: number };

// The real daemon client over a fetch answering by path; 'down' refuses every connection. Each URL is recorded.
const setup = (daemon: Daemon) => {
  const urls: string[] = [];
  const fetch: DaemonClientDeps['fetch'] = async (input) => {
    const url = input instanceof Request ? input.url : input.toString();
    urls.push(url);
    if (daemon === 'down' || daemon === 'timeout') {
      throw new TypeError('Failed to fetch');
    }
    return await Promise.resolve(
      url.endsWith('/status')
        ? new Response(JSON.stringify(daemon.status), { status: 200 })
        : new Response('{}', { status: daemon.identities }),
    );
  };
  const deps: PopupDeps = {
    client: createDaemonClient({
      fetch,
      // 'timeout': the call's bound has passed (the client reads an aborted signal as a timeout).
      deadline: () => (daemon === 'timeout' ? AbortSignal.abort() : new AbortController().signal),
      log: () => undefined,
    }),
    now: () => NOW,
    leagueRefresh: () => 'done',
  };
  return { deps, urls };
};

const fact = (model: PopupModel, label: string): string | undefined =>
  model.facts.find((f) => f.label === label)?.value;

const labels = (model: PopupModel): readonly string[] => [
  ...(model.request?.buttons ?? []).map((b) => b.label),
  ...model.buttons.map((b) => b.label),
];

// Every string the view hands to the DOM, so a test can prove the token is never among them.
const allText = (model: PopupModel): string => JSON.stringify(model);

describe('popup', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a pending pairing names 127.0.0.1:<port> and shows Confirm pairing, named Confirm pairing with 127.0.0.1:<port>, and Reject, and never the token', async () => {
    const { deps } = setup('down');
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);

    const model = await loadPopup(deps);

    expect(model.request?.text).toBe(
      'The Hub at 127.0.0.1:17861 asked to pair with this extension.',
    );
    expect(model.request?.buttons).toEqual([
      { action: 'confirm', label: 'Confirm pairing', name: 'Confirm pairing with 127.0.0.1:17861' },
      { action: 'reject', label: 'Reject', name: 'Reject' },
    ]);
    expect(allText(model)).not.toContain(TOKEN);
    expect(model.headline).toBe('Pairing requested');
    expect(model.notes).toEqual([]);
  });

  it('a long revision shows its first 12 characters, a -dirty suffix kept, and the whole value as the title', async () => {
    const long = { ...status('Standard'), revision: '0123456789abcdef0123-dirty' };
    const { deps } = setup({ status: long, identities: 200 });
    await writePairing({ origin: ORIGIN, token: TOKEN });

    const model = await loadPopup(deps);

    expect(model.facts.find((f) => f.label === 'Revision')).toEqual({
      label: 'Revision',
      value: '0123456789ab-dirty',
      title: '0123456789abcdef0123-dirty',
    });
  });

  it('Confirm writes ew.pairing and clears the pending entry', async () => {
    const { deps } = setup({ status: status('Standard'), identities: 200 });
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);

    const shown = await loadPopup(deps);
    const model = await confirm(deps, shown.request?.pending ?? null);

    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });
    expect(await readPending(NOW)).toBeNull();
    expect(model.request).toBeNull();
    expect(model.headline).toBe('Paired');
    expect(model.error).toBeNull();
  });

  it('a pair request that replaced the shown one while the popup was open is not stored by Confirm: it says so and shows the new address', async () => {
    const { deps } = setup({ status: status('Standard'), identities: 200 });
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);
    const shown = await loadPopup(deps);
    expect(shown.request?.buttons[0]?.name).toBe('Confirm pairing with 127.0.0.1:17861');
    await writePending({ origin: 'http://127.0.0.1:45555', token: 'cd'.repeat(32) }, NOW - 500);

    const model = await confirm(deps, shown.request?.pending ?? null);

    expect(await readPairing()).toBeNull();
    expect(model.error).toBe('The pair request changed. Check the address and confirm again.');
    expect(model.request?.buttons[0]?.name).toBe('Confirm pairing with 127.0.0.1:45555');
  });

  it('Reject after the shown request was replaced keeps the new one, says so and shows its address', async () => {
    const { deps } = setup('down');
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);
    const shown = await loadPopup(deps);
    await writePending({ origin: 'http://127.0.0.1:45555', token: 'cd'.repeat(32) }, NOW - 500);

    const model = await reject(deps, shown.request?.pending ?? null);

    expect((await readPending(NOW))?.origin).toBe('http://127.0.0.1:45555');
    expect(model.error).toBe('The pair request changed. Check the address and confirm again.');
    expect(model.request?.buttons[0]?.name).toBe('Confirm pairing with 127.0.0.1:45555');
  });

  it('Reject clears the pending entry and writes nothing', async () => {
    const { deps } = setup('down');
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);

    const shown = await loadPopup(deps);
    const model = await reject(deps, shown.request?.pending ?? null);

    expect(await readPending(NOW)).toBeNull();
    expect(await browser.storage.local.get(null)).toEqual({});
    expect(model.request).toBeNull();
    expect(model.headline).toBe('Ready');
  });

  it('an expired pending pairing is not shown, and a Confirm after it expired writes nothing and says so', async () => {
    const { deps } = setup('down');
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 120_000);

    const model = await loadPopup(deps);
    const confirmed = await confirm(deps, { origin: ORIGIN, expiresAt: NOW });

    expect(model.request).toBeNull();
    expect(labels(model)).toEqual([]);
    expect(await readPairing()).toBeNull();
    expect(confirmed.error).toBe('The pair request expired. Click Pair on the Hub again.');
  });

  it('unpaired shows a league for each game, the default the current softcore trade league, says what needs the program with a link to it, and asks no daemon', async () => {
    await writeLeagueLists(LISTS);
    const { deps, urls } = setup('down');

    const model = await loadPopup(deps);

    expect(model.headline).toBe('Ready');
    expect(model.leagues).toEqual([
      {
        game: 'poe1',
        label: 'PoE1 league',
        value: 'Covens',
        options: LISTS.poe1,
        note: null,
        error: null,
      },
      {
        game: 'poe2',
        label: 'PoE2 league',
        value: 'Dawn',
        options: LISTS.poe2,
        note: null,
        error: null,
      },
    ]);
    expect(model.leaguesHint).toBeNull();
    expect(model.notes).toEqual([
      NEEDS_PROGRAM,
      'Have it already? Click Pair the browser extension on its About page.',
    ]);
    expect(model.link).toEqual({
      text: 'Get Exile Workbench',
      href: 'https://github.com/exile-workbench/exile-workbench',
    });
    expect(model.facts).toEqual([]);
    expect(model.buttons).toEqual([]);
    expect(urls).toEqual([]);
  });

  it('a pick is stored for its game alone and shown; a pick the trade site no longer lists is named, the default in use', async () => {
    await writeLeagueLists(LISTS);
    await writeLeaguePicks({ poe1: '', poe2: 'Allflame' });
    const { deps } = setup('down');

    const model = await pickLeague(deps, { game: 'poe1', league: 'Standard' });

    expect(await readLeaguePicks()).toEqual({ poe1: 'Standard', poe2: 'Allflame' });
    expect(model.leagues.map((l) => [l.value, l.note])).toEqual([
      ['Standard', null],
      ['Dawn', 'The trade site no longer lists Allflame. Searches open in Dawn.'],
    ]);
  });

  it('with no list the league is typed: trimmed and stored, an impossible name refused in words, an emptied field back to the default', async () => {
    const { deps } = setup('down');

    const typed = await pickLeague(deps, { game: 'poe1', league: '  Covens ' });
    const refused = await pickLeague(deps, { game: 'poe1', league: 'a/b' });

    expect(typed.leagues.map((l) => [l.value, l.options])).toEqual([
      ['Covens', []],
      ['Standard', []],
    ]);
    expect(typed.leaguesHint).toBe(
      "The trade site's league list could not be read. Type the league as the trade site names it.",
    );
    expect(refused.error).toBeNull();
    expect(refused.leagues.map((l) => [l.value, l.error])).toEqual([
      ['a/b', 'That is no league name. Type it as the trade site names it.'],
      ['Standard', null],
    ]);
    expect(await readLeaguePicks()).toEqual({ poe1: 'Covens', poe2: '' });

    const emptied = await pickLeague(deps, { game: 'poe1', league: ' ' });
    expect(emptied.leagues[0]?.value).toBe('Standard');
  });

  it('paired waits for no league list and offers no league of its own, even while a list is due', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const { deps } = setup({ status: status('Mercenaries'), identities: 200 });

    const model = await loadPopup({ ...deps, leagueRefresh: () => 'todo' });

    expect([model.leaguesReading, model.leagues, model.link]).toEqual([false, [], null]);
  });

  it("paired with poe1League '' shows paired, the revision, not set for PoE1 and the PoE2 league, and keeps the leagues in ew.leagues", async () => {
    const { deps, urls } = setup({ status: status(''), identities: 200 });
    await writePairing({ origin: ORIGIN, token: TOKEN });

    const model = await loadPopup(deps);

    expect(model.headline).toBe('Paired');
    expect(model.notes).toEqual([]);
    expect(model.facts).toEqual([
      { label: 'Daemon', value: 'Reachable' },
      { label: 'Revision', value: '1638d16' },
      { label: 'PoE1 league', value: 'Not set' },
      { label: 'PoE2 league', value: 'Rise of the Abyssal' },
    ]);
    expect(model.buttons).toEqual([{ action: 'unpair', label: 'Unpair', name: 'Unpair' }]);
    expect(await browser.storage.local.get('ew.leagues')).toEqual({
      'ew.leagues': { poe1: '', poe2: 'Rise of the Abyssal' },
    });
    expect(urls).toHaveLength(2);
    expect(urls).toEqual(expect.arrayContaining([`${ORIGIN}/status`, `${ORIGIN}/bank/identities`]));
    expect(allText(model)).not.toContain(TOKEN);
  });

  it('paired with the daemon timing out shows only the not-answering hint, and paired with the daemon up shows no hint', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });

    const timedOut = await loadPopup(setup('timeout').deps);
    const up = await loadPopup(setup({ status: status('Mercenaries'), identities: 200 }).deps);

    expect(timedOut.notes).toEqual([
      'Exile Workbench is not answering: searches will not open until it does.',
    ]);
    expect(up.notes).toEqual([]);
  });

  it('paired with the daemon down shows down, the one muted hint to start it, and the last leagues read', async () => {
    const { deps } = setup('down');
    await writePairing({ origin: ORIGIN, token: TOKEN });
    await browser.storage.local.set({ 'ew.leagues': { poe1: 'Mercenaries', poe2: '' } });

    const model = await loadPopup(deps);

    expect(model.headline).toBe('Paired');
    expect(model.notes).toEqual(['Start Exile Workbench: searches open uncounted until then.']);
    expect(fact(model, 'Daemon')).toBe('Down');
    expect(fact(model, 'PoE1 league')).toBe('Mercenaries');
    expect(fact(model, 'PoE2 league')).toBe('Not set');
  });

  it('a 401 on the token removes ew.pairing, and the popup says the token was refused and searches are not counted until Unpair (AC7)', async () => {
    const { deps } = setup({ status: status('Standard'), identities: 401 });
    await writePairing({ origin: ORIGIN, token: TOKEN });

    const refused = await loadPopup(deps);
    const next = await loadPopup(deps);
    const unpaired = await unpair(deps);

    expect(await readPairing()).toBeNull();
    for (const model of [refused, next]) {
      expect(model.headline).toBe('Token refused');
      expect(model.notes).toEqual([
        "Pair again from the Hub's About screen.",
        'Your trade-site searches are not counted by the bank.',
      ]);
      expect(model.leagues.map((l) => [l.label, l.value])).toEqual([
        ['PoE1 league', 'Standard'],
        ['PoE2 league', 'Rise of the Abyssal'],
      ]);
      expect([labels(model), model.link]).toEqual([['Unpair'], null]);
    }
    expect(unpaired.headline).toBe('Ready');
  });

  it('a pair request is shown alone, with no league and nothing to wait for', async () => {
    const { deps } = setup('down');
    await writePending({ origin: ORIGIN, token: TOKEN }, NOW - 1_000);
    const model = await loadPopup({ ...deps, leagueRefresh: () => 'todo' });
    expect([model.headline, model.leagues, model.leaguesReading]).toEqual([
      'Pairing requested',
      [],
      false,
    ]);
  });

  it('Unpair removes ew.pairing and the view reads as unpaired', async () => {
    const { deps } = setup({ status: status('Standard'), identities: 200 });
    await writePairing({ origin: ORIGIN, token: TOKEN });

    const model = await unpair(deps);

    expect(await readPairing()).toBeNull();
    expect(model.headline).toBe('Ready');
    expect(model.buttons).toEqual([]);
  });

  it('autoExpandFilters reads true by default and flipping it after another window wrote ew.settings keeps the other write', async () => {
    const { deps } = setup('down');

    const opened = await loadPopup(deps);
    await browser.storage.sync.set({ 'ew.settings': { autoExpandFilters: true, other: 'kept' } });
    const flipped = await setAutoExpand(deps, { autoExpandFilters: false });

    expect(opened.autoExpandFilters).toBe(true);
    expect(flipped.autoExpandFilters).toBe(false);
    expect(await browser.storage.sync.get('ew.settings')).toEqual({
      'ew.settings': { autoExpandFilters: false, other: 'kept' },
    });
  });

  it('a refused storage write is shown and changes nothing', async () => {
    const { deps } = setup('down');
    vi.spyOn(browser.storage.sync, 'set').mockRejectedValueOnce(new Error('quota exceeded'));

    const model = await setAutoExpand(deps, { autoExpandFilters: false });

    expect(model.error).toBe('The browser refused to save the change. Try again.');
    expect(model.autoExpandFilters).toBe(true);
    expect(await browser.storage.sync.get(null)).toEqual({});
  });

  it('the league row shows both daemon leagues read only, with no select', async () => {
    const { deps } = setup({ status: status('Mercenaries'), identities: 200 });
    await writePairing({ origin: ORIGIN, token: TOKEN });
    await browser.storage.sync.set({ 'ew.settings': { league: 'Standard' } });

    const model = await loadPopup(deps);

    // Plain text facts, the daemon's value each: no stored override (the old one is not carried, S33 R11).
    expect(model.facts.filter((f) => f.label.endsWith('league'))).toEqual([
      { label: 'PoE1 league', value: 'Mercenaries' },
      { label: 'PoE2 league', value: 'Rise of the Abyssal' },
    ]);
    expect(Object.keys(model.settings ?? {})).not.toContain('league');
    expect(labels(model)).toEqual(['Unpair']);
  });

  it('the settings read resolved: a wrong type reads as its default and an unknown key is dropped', async () => {
    const { deps } = setup('down');
    await browser.storage.sync.set({
      'ew.settings': { listingMode: 3, foo: 'x', useItemValues: false },
    });

    const model = await loadPopup(deps);

    expect(model.settings?.listingMode).toBe('securable');
    expect(model.settings?.useItemValues).toBe(false);
    expect(Object.keys(model.settings ?? {})).not.toContain('foo');
  });

  it('unreadable storage is shown and offers no action', async () => {
    const { deps } = setup('down');
    vi.spyOn(browser.storage.local, 'get').mockRejectedValue(new Error('storage gone'));

    const model = await loadPopup(deps);

    expect(model.headline).toBe('State unknown');
    expect(model.error).toBe(
      "The extension's storage could not be read. Close and reopen this window.",
    );
    expect(labels(model)).toEqual([]);
    expect(model.autoExpandFilters).toBeNull();
  });
});
