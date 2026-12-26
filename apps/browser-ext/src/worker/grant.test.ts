// @layer unit. S33 R6, R7, AC6: the click grant over a fake daemon client, a recording tabs.create and a hand-driven deadline clock.
import type { BankGrantRequest } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { TRADE_SITE_ORIGIN } from './family.ts';
import { GRANT_TIMEOUT_MS, grantAndOpen, type GrantDeps, type GrantOutcome } from './grant.ts';
import { fakeDeadlines } from '../../test/fake-deadlines.ts';

const URL_OK = `${TRADE_SITE_ORIGIN}/trade/search/Mercenaries?q=%7B%7D`;
const SENDER = { index: 4, windowId: 7 } as const;

type Answer = GrantOutcome | 'hang' | 'unpaired';
const PAIRING = { origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) } as const;

// The daemon client's grant as a spy; 'hang' never answers, even when its signal aborts; 'unpaired' stores no pairing.
const fakeDeps = (answer: Answer) => {
  const grants: BankGrantRequest[] = [];
  const tabs: unknown[] = [];
  const clock = fakeDeadlines();
  const deps: GrantDeps = {
    readPairing: async () => await Promise.resolve(answer === 'unpaired' ? null : PAIRING),
    tokenRefused: async () => await Promise.resolve(false),
    grant: async (pairing, body) => {
      expect(pairing).toEqual(PAIRING);
      grants.push(body);
      if (answer === 'unpaired') {
        throw new Error('unreachable: no pairing, no grant');
      }
      return answer === 'hang' ? await new Promise<GrantOutcome>(() => undefined) : answer;
    },
    createTab: async (props) => {
      tabs.push(props);
      return await Promise.resolve({ id: 99 });
    },
    deadline: clock.deadline,
  };
  return { deps, grants, tabs, clock };
};

const run = async (answer: Answer, url = URL_OK) => {
  const fake = fakeDeps(answer);
  const result = await grantAndOpen(url, SENDER, fake.deps);
  return { result, grants: fake.grants, tabs: fake.tabs };
};

describe('grant', () => {
  it('unpaired opens the tab with no bank to count it and sends no grant; connection refused opens it not counted; a 500 and a grant that never answers (fake clock past 35000 ms) open nothing and toast the bank did not answer', async () => {
    const opened = { url: URL_OK, active: false, index: 5, windowId: 7 };
    const unpaired = await run('unpaired');
    const down = await run({ kind: 'down' });
    const http500 = await run({ kind: 'refused', httpStatus: 500 });
    const unauthorized = await run({ kind: 'refused', httpStatus: 401 });

    const hang = fakeDeps('hang');
    const pending = grantAndOpen(URL_OK, SENDER, hang.deps);
    await hang.clock.asked;
    hang.clock.advance(GRANT_TIMEOUT_MS - 1);
    const early = await Promise.race([pending, Promise.resolve('still waiting')]);
    hang.clock.advance(1);
    const late = await pending;

    expect({
      unpaired,
      down,
      http500,
      unauthorized,
      early,
      late,
      hangTabs: hang.tabs,
      bound: hang.clock.requested,
    }).toEqual({
      // Unpaired: no grant at all; down: the grant reached no daemon. Both open the tab, the second one uncounted (D5).
      unpaired: { result: { kind: 'opened', counted: null }, grants: [], tabs: [opened] },
      down: {
        result: { kind: 'opened', counted: false },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [opened],
      },
      http500: {
        result: { kind: 'failed', toast: 'the bank did not answer' },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [],
      },
      unauthorized: {
        result: { kind: 'failed', toast: 'the bank did not answer' },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [],
      },
      early: 'still waiting',
      late: { kind: 'failed', toast: 'the bank did not answer' },
      hangTabs: [],
      bound: [35_000],
    });
  });

  it('granted true opens one inactive tab right after the sender tab, granted false with waitMs 4200 opens nothing and toasts the bank refused this search: retry in 5 s, waitMs 0 toasts the daemon is stopping, and no toast holds the word budget', async () => {
    const granted = await run({ kind: 'answer', answer: { granted: true } });
    const refused = await run({ kind: 'answer', answer: { granted: false, waitMs: 4200 } });
    const guard = await run({ kind: 'answer', answer: { granted: false, waitMs: 5000 } });
    const stopping = await run({ kind: 'answer', answer: { granted: false, waitMs: 0 } });
    const noWait = await run({ kind: 'answer', answer: { granted: false } });
    const toasts = [refused, guard, stopping, noWait].map((r) =>
      r.result.kind === 'failed' ? r.result.toast : '',
    );

    expect({ granted, refused, stopping, toasts }).toEqual({
      granted: {
        result: { kind: 'opened', counted: true },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [{ url: URL_OK, active: false, index: 5, windowId: 7 }],
      },
      refused: {
        result: { kind: 'failed', toast: 'the bank refused this search: retry in 5 s' },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [],
      },
      stopping: {
        result: { kind: 'failed', toast: 'the bank refused this search: the daemon is stopping' },
        grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
        tabs: [],
      },
      toasts: [
        'the bank refused this search: retry in 5 s',
        'the bank refused this search: retry in 5 s',
        'the bank refused this search: the daemon is stopping',
        'the bank did not answer',
      ],
    });
    expect(toasts.filter((t) => /budget/iu.test(t))).toEqual([]);
  });

  it('a URL off the trade site, or off its search paths, sends no grant and opens nothing', async () => {
    const results = await Promise.all(
      [
        'https://evil.example/trade/search/Mercenaries?q=%7B%7D',
        `${TRADE_SITE_ORIGIN}.evil.example/trade/search/x`,
        URL_OK.replace('https:', 'ftp:'),
        `${TRADE_SITE_ORIGIN}/api/trade/search/x`,
        'not a url',
      ].map(async (url) => await run({ kind: 'answer', answer: { granted: true } }, url)),
    );

    expect(results).toEqual(
      Array.from({ length: 5 }, () => ({
        result: {
          kind: 'failed',
          toast: 'the search URL is not the trade site: nothing was opened',
        },
        grants: [],
        tabs: [],
      })),
    );
  });

  it('a pairing the program refused opens the tab as not counted, and sends no grant', async () => {
    const fake = fakeDeps('unpaired');
    const result = await grantAndOpen(URL_OK, SENDER, {
      ...fake.deps,
      tokenRefused: async () => await Promise.resolve(true),
    });
    expect({ result, grants: fake.grants, tabs: fake.tabs.length }).toEqual({
      result: { kind: 'opened', counted: false },
      grants: [],
      tabs: 1,
    });
  });

  it('an unreadable pairing sends no grant and opens nothing', async () => {
    const fake = fakeDeps({ kind: 'answer', answer: { granted: true } });
    const result = await grantAndOpen(URL_OK, SENDER, {
      ...fake.deps,
      readPairing: async () => await Promise.reject(new Error('storage refused')),
    });

    expect({ result, grants: fake.grants, tabs: fake.tabs }).toEqual({
      result: { kind: 'failed', toast: 'the bank did not answer' },
      grants: [],
      tabs: [],
    });
  });

  it('a granted search whose tab cannot be created toasts that the tab did not open', async () => {
    const fake = fakeDeps({ kind: 'answer', answer: { granted: true } });
    const result = await grantAndOpen(
      URL_OK,
      { index: 0 },
      {
        ...fake.deps,
        createTab: async () => await Promise.reject(new Error('No tab with id')),
      },
    );

    expect(result).toEqual({ kind: 'failed', toast: 'the trade tab did not open' });
  });
});
