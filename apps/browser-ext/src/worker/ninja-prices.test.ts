// @layer unit. S33 R14, R18, AC13: the worker's poe.ninja side with a recording fetch: the dense read to the paired daemon with the token and the daemon's league, nothing to poe.ninja, every daemon failure a reason, the sender rule, and a regex build that writes the remembered choices.
import { readFixture } from '@exile-workbench/config/testing';
import type { StoredNinjaChoices } from '@exile-workbench/contracts/browser-ext';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { prepareStashRegexData } from '../lib/stash-regex/filter.ts';
import { createDaemonClient } from './daemon-client.ts';
import { createNinjaPrices, fromNinjaPage, type NinjaPricesDeps } from './ninja-prices.ts';
import { clearPairing, readPairing, writePairing } from './state.ts';

const ORIGIN = 'http://127.0.0.1:17861';
const TOKEN = 'a'.repeat(64);
const CHOICES = {
  minChaos: 5,
  maxChaos: null,
  unit: 'divine',
  avoid: 'game',
} as const satisfies StoredNinjaChoices;

type Call = { readonly url: string; readonly headers: Readonly<Record<string, string>> };
type Reply = { readonly status: number; readonly body: string } | 'refused';

const urlOf = (input: string | URL | Request): string => {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
};

const headersOf = (init: RequestInit | undefined): Readonly<Record<string, string>> =>
  Object.fromEntries(new Headers(init?.headers).entries());

/** A worker over the real daemon client and a recording fetch that answers `reply`; the pairing is in WXT's in-memory storage. */
const worker = (
  reply: Reply,
  change: Partial<NinjaPricesDeps> = {},
): {
  readonly calls: Call[];
  readonly written: StoredNinjaChoices[];
  readonly prices: ReturnType<typeof createNinjaPrices>;
} => {
  const calls: Call[] = [];
  const written: StoredNinjaChoices[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push({ url: urlOf(input), headers: headersOf(init) });
    await Promise.resolve();
    if (reply === 'refused') {
      throw new TypeError('Failed to fetch');
    }
    return new Response(reply.body, { status: reply.status });
  };
  const client = createDaemonClient({
    fetch,
    deadline: () => new AbortController().signal,
    log: () => undefined,
  });
  const prices = createNinjaPrices({
    dense: client.ninjaDense,
    poe1League: async () => await Promise.resolve('Hardcore Covens'),
    choices: {
      read: async () => await Promise.resolve({ minChaos: 2, unit: 'mirror' }),
      write: async (choices) => {
        written.push(choices);
        await Promise.resolve();
      },
    },
    stashData: async () =>
      await Promise.resolve(prepareStashRegexData({ itemDb: {}, noiseCorpus: [] })),
    log: () => undefined,
    ...change,
  });
  return { calls, written, prices };
};

const dense = (): Reply => ({
  status: 200,
  body: readFixture('packages/contracts/fixtures/ninja-poe1/dense-overview.json'),
});
const CURRENCY = { kind: 'ninja-prices', tab: 'currency', leagueSlug: 'covenshc' } as const;

describe('ninja prices', () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    await writePairing({ origin: ORIGIN, token: TOKEN });
  });

  it('the worker reads GET /ninja/poe1/dense?league=<daemon league> with the token and sends nothing to poe.ninja', async () => {
    const { calls, prices } = worker(dense());

    const answer = await prices.prices(CURRENCY);

    expect(calls).toEqual([
      {
        url: `${ORIGIN}/ninja/poe1/dense?league=Hardcore%20Covens`,
        headers: { 'x-apt-token': TOKEN },
      },
    ]);
    expect(calls.some((c) => c.url.includes('poe.ninja'))).toBe(false);
    expect(answer).toMatchObject({
      kind: 'priced',
      league: 'Hardcore Covens',
      choices: { minChaos: 2, maxChaos: null, unit: 'mirror', avoid: 'tab' },
    });
  });

  it('404 and 503 answer not yet, 401 unpaired, a refused connection down, a 500 or a foreign body refused', async () => {
    const replies: readonly Reply[] = [
      { status: 404, body: '{"code":"not_found","message":"no such route"}' },
      { status: 503, body: '' },
      { status: 401, body: '' },
      'refused',
      { status: 500, body: '' },
      { status: 200, body: '{"lines":[]}' },
    ];
    const reasons = [];
    // One after the other: the 401 removes the shared stored pairing, which the next read needs.
    for (const reply of replies) {
      await writePairing({ origin: ORIGIN, token: TOKEN });
      reasons.push(await worker(reply).prices.prices(CURRENCY));
    }
    expect(reasons).toEqual(
      ['not-yet', 'not-yet', 'unpaired', 'down', 'refused', 'refused'].map((reason) => ({
        kind: 'unavailable',
        reason,
      })),
    );
  });

  it('no pairing or no PoE1 league sends nothing', async () => {
    await clearPairing();
    const unpaired = worker(dense(), { poe1League: async () => await Promise.resolve(null) });
    const noLeague = worker(dense(), { poe1League: async () => await Promise.resolve('') });
    expect(await unpaired.prices.prices(CURRENCY)).toEqual({
      kind: 'unavailable',
      reason: 'unpaired',
    });
    expect(await noLeague.prices.prices(CURRENCY)).toEqual({
      kind: 'unavailable',
      reason: 'no-league',
    });
    expect([...unpaired.calls, ...noLeague.calls]).toEqual([]);
  });

  it('a 401 on the dense read removes the stored pairing (S32 R8) and answers unpaired', async () => {
    const { prices } = worker({ status: 401, body: '' });

    expect(await prices.prices(CURRENCY)).toEqual({ kind: 'unavailable', reason: 'unpaired' });
    expect(await readPairing()).toBeNull();
  });

  it('a filter build writes the choices, reuses the read body and answers the anchored names', async () => {
    const { calls, written, prices } = worker(dense());
    await prices.prices(CURRENCY);

    const answer = await prices.filter({
      kind: 'ninja-filter',
      tab: 'currency',
      leagueSlug: 'covenshc',
      selected: ['Divine Orb', 'Mirror of Kalandra'],
      choices: CHOICES,
    });

    expect(written).toEqual([CHOICES]);
    expect(calls).toHaveLength(1);
    expect(answer).toEqual({
      kind: 'built',
      parts: [
        {
          part: 1,
          pattern: '"^divine orb$|^mirror of kalandra$"',
          names: ['mirror of kalandra', 'divine orb'],
          overBudget: false,
        },
      ],
      ambiguous: [],
      inseparable: [],
    });
  });

  it('a filter for another league than the daemon prices builds nothing', async () => {
    const { prices } = worker(dense());
    expect(
      await prices.filter({
        kind: 'ninja-filter',
        tab: 'currency',
        leagueSlug: 'covens',
        selected: ['Divine Orb'],
        choices: CHOICES,
      }),
    ).toEqual({ kind: 'unavailable', reason: 'refused' });
  });

  it('hears only https://poe.ninja/poe1/economy/ pages', () => {
    expect(fromNinjaPage('https://poe.ninja/poe1/economy/covens/currency')).toBe(true);
    expect(fromNinjaPage('https://poe.ninja/poe2/economy/covens/currency')).toBe(false);
    const plain = new URL('https://poe.ninja/poe1/economy/covens/currency');
    plain.protocol = 'http:';
    expect(fromNinjaPage(plain.href)).toBe(false);
    expect(fromNinjaPage('https://poe.ninja.example.com/poe1/economy/covens/currency')).toBe(false);
    expect(fromNinjaPage('https://evil.example/poe1/economy/?https://poe.ninja')).toBe(false);
    expect(fromNinjaPage('https://pobb.in/poe1/economy/x/y')).toBe(false);
    expect(fromNinjaPage(undefined)).toBe(false);
    expect(fromNinjaPage('not a url')).toBe(false);
  });
});
