// @layer unit. The league of an extension with no paired program: the trade site's lists asked at most once a day, the default by the one league chooser, the user's pick, and a pick the site no longer lists.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fakeDeadlines } from '../../test/fake-deadlines.ts';
import { TRADE_SITE_ORIGIN } from './family.ts';
import {
  leagueForClick,
  LEAGUES_KEPT_MS,
  ownLeagueOf,
  readOwnLeague,
  refreshLeagueLists,
  type RefreshDeps,
} from './own-league.ts';
import {
  readLeagueLists,
  refusePairing,
  writeLeagueLists,
  writeLeaguePicks,
  writeLeagues,
  writePairing,
} from './state.ts';

const NOW = 1_800_000_000_000;
const POE1_URL = `${TRADE_SITE_ORIGIN}/api/trade/data/leagues`;
const POE2_URL = `${TRADE_SITE_ORIGIN}/api/trade2/data/leagues`;

const league = (id: string, realm: string) => ({ id, realm, text: id });
const siteLists = (): Readonly<Record<string, unknown>> => ({
  [POE1_URL]: {
    result: [
      league('Hardcore Covens', 'pc'),
      league('Covens', 'pc'),
      league('Standard', 'pc'),
      league('Covens', 'sony'),
      league('Console only', 'xbox'),
    ],
  },
  [POE2_URL]: { result: [league('Dawn', 'poe2'), league('Standard', 'poe2')] },
});

type Answer = (url: string) => Response;
const listed: Answer = (url) => new Response(JSON.stringify(siteLists()[url]), { status: 200 });

// The browser's fetch, each request recorded; a throwing answer is a refused connection.
const site = (answer: Answer = listed) => {
  const asked: { readonly url: string; readonly init: RequestInit | undefined }[] = [];
  const at = (now: number): RefreshDeps => ({
    fetch: async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      asked.push({ url, init });
      await Promise.resolve();
      return answer(url);
    },
    deadline: () => new AbortController().signal,
    now: () => now,
    locks: navigator.locks,
  });
  return { asked, at, urls: () => asked.map((a) => a.url) };
};

const refusedConnection: Answer = () => {
  throw new TypeError('Failed to fetch');
};
const answering =
  (status: number, body: string): Answer =>
  () =>
    new Response(body, { status });

// A site that never answers: the request ends only when its signal does.
const silent: typeof globalThis.fetch = async (_input, init) =>
  await new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('timeout', 'TimeoutError'));
    });
  });

describe('league of a click', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('the first click asks the lists nobody asked yet and opens in the current league; two clicks at once and a later one share that ask', async () => {
    const { at, urls } = site();

    const both = await Promise.all([
      leagueForClick('poe1', at(NOW)),
      leagueForClick('poe2', at(NOW)),
    ]);
    const later = await leagueForClick('poe1', at(NOW + LEAGUES_KEPT_MS - 1));

    expect([...both, later].map((own) => [own?.league, own?.assumed])).toEqual([
      ['Covens', false],
      ['Dawn', false],
      ['Covens', false],
    ]);
    expect(urls()).toEqual([POE1_URL, POE2_URL]);
  });

  it("a click a day later leaves last season's default for the league the site lists now", async () => {
    await writeLeagueLists({ askedAtMs: NOW, poe1: ['Allflame'], poe2: [] });
    const { at } = site();
    expect((await leagueForClick('poe1', at(NOW + 1)))?.league).toBe('Allflame');
    expect((await leagueForClick('poe1', at(NOW + LEAGUES_KEPT_MS)))?.league).toBe('Covens');
  });

  it.each([
    { what: 'the kept league', kept: ['Allflame'], league: 'Allflame', assumed: false },
    {
      what: 'Standard, marked as assumed, with none kept',
      kept: [],
      league: 'Standard',
      assumed: true,
    },
  ])('a site silent for 2 s gives $what', async ({ kept, league: used, assumed }) => {
    await writeLeagueLists({ askedAtMs: 0, poe1: kept, poe2: [] });
    const clock = fakeDeadlines();
    const deps = { ...site().at(NOW), fetch: silent, deadline: clock.deadline };

    const click = leagueForClick('poe1', deps);
    // The click behind it waits for the same ask, never past its own 2 s.
    const second = leagueForClick('poe1', deps);
    await vi.waitFor(() => {
      expect(clock.requested).toEqual([2000, 2000]);
    });
    clock.advance(2000);

    expect([(await click)?.league, (await click)?.assumed]).toEqual([used, assumed]);
    expect((await second)?.league).toBe(used);
  });

  it("after the program refused the token a click keeps to the program's last league", async () => {
    await writePairing({ origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) });
    await writeLeagues({ poe1: 'Hardcore Covens', poe2: '' });
    await refusePairing();
    expect((await leagueForClick('poe1', site().at(NOW)))?.league).toBe('Hardcore Covens');
  });

  it('a paired extension asks nothing on a click and reads neither the pick nor the lists', async () => {
    const read = vi.spyOn(browser.storage.local, 'get');
    await writePairing({ origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) });
    const { at, urls } = site();
    expect([await leagueForClick('poe1', at(NOW)), await readOwnLeague('poe1'), urls()]).toEqual([
      null,
      null,
      [],
    ]);
    expect(read.mock.calls).toEqual([['ew.pairing'], ['ew.pairing']]);
  });
});

describe('own league', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it.each([
    { what: 'no pick: the first challenge softcore trade league', pick: '', used: 'Covens' },
    { what: 'a pick the site lists', pick: 'Standard', used: 'Standard' },
    { what: 'a pick the site dropped', pick: 'Allflame', used: 'Covens', gone: 'Allflame' },
    { what: 'a stored pick that is no league name', pick: '../x', used: 'Covens' },
  ])('$what', ({ pick, used, gone = null }) => {
    const ids = ['Hardcore Covens', 'Covens', 'Standard'];
    expect(ownLeagueOf({ pick, listed: ids })).toEqual({
      league: used,
      gone,
      assumed: false,
      listed: ids,
    });
  });

  it('a list with no challenge league gives its first league; no list gives the typed league, else Standard marked as assumed', () => {
    const noList = { gone: null, listed: [] } as const;
    expect(ownLeagueOf({ pick: '', listed: ['Standard', 'Hardcore'] }).league).toBe('Standard');
    expect(ownLeagueOf({ pick: 'Covens', listed: [] })).toEqual({
      ...noList,
      league: 'Covens',
      assumed: false,
    });
    expect(ownLeagueOf({ pick: '', listed: [] })).toEqual({
      ...noList,
      league: 'Standard',
      assumed: true,
    });
  });

  it("the program's last league comes before the site's default while the site lists it or no list was read, and after the user's pick", () => {
    const listed = ['Covens', 'HC Covens', 'Standard'];
    const leagueOf = (pick: string, program: string, ids: readonly string[] = listed) => {
      const own = ownLeagueOf({ pick, program, listed: ids });
      return [own.league, own.assumed];
    };
    expect(leagueOf('', 'HC Covens')).toEqual(['HC Covens', false]);
    expect(leagueOf('', 'HC Covens', [])).toEqual(['HC Covens', false]);
    expect(leagueOf('', 'Allflame')).toEqual(['Covens', false]);
    expect(leagueOf('Standard', 'HC Covens')).toEqual(['Standard', false]);
  });

  it('the ask is kept before the site is asked, so a popup closed at once or a second opening never asks again', async () => {
    await writeLeagueLists({ askedAtMs: 1, poe1: ['Covens'], poe2: ['Dawn'] });
    const { at, urls } = site();
    const seen: unknown[] = [];
    const deps = at(NOW);
    await refreshLeagueLists({
      ...deps,
      fetch: async (input, init) => {
        seen.push(await readLeagueLists());
        return await deps.fetch(input, init);
      },
    });
    const asked = { askedAtMs: NOW, poe1: ['Covens'], poe2: ['Dawn'] };
    expect(seen).toEqual([asked, asked]);
    expect(urls()).toHaveLength(2);
  });

  it("asks both games' lists once, keeps the PC leagues in the site's order, and asks again only a day later", async () => {
    const { asked, at, urls } = site();

    await refreshLeagueLists(at(NOW));
    await refreshLeagueLists(at(NOW + LEAGUES_KEPT_MS - 1));

    expect(LEAGUES_KEPT_MS).toBe(86_400_000);
    expect(urls()).toEqual([POE1_URL, POE2_URL]);
    expect(
      asked.map(({ init }) => [
        init?.method,
        init?.credentials,
        init?.redirect,
        init?.signal instanceof AbortSignal,
      ]),
    ).toEqual([
      ['GET', 'include', 'error', true],
      ['GET', 'include', 'error', true],
    ]);
    expect(await readLeagueLists()).toEqual({
      askedAtMs: NOW,
      poe1: ['Hardcore Covens', 'Covens', 'Standard'],
      poe2: ['Dawn', 'Standard'],
    });

    await refreshLeagueLists(at(NOW + LEAGUES_KEPT_MS));
    expect(urls()).toHaveLength(4);
  });

  it('a clock set back asks again instead of waiting for the old time', async () => {
    await writeLeagueLists({ askedAtMs: NOW, poe1: ['Covens'], poe2: ['Dawn'] });
    const { at, urls } = site();
    await refreshLeagueLists(at(NOW - 1));
    expect(urls()).toHaveLength(2);
  });

  it.each([
    { what: 'a refused connection', answer: refusedConnection },
    { what: 'a 403 page', answer: answering(403, '<html>') },
    { what: 'a body of another shape', answer: answering(200, '{"result":[{"id":1}]}') },
    { what: 'an empty list', answer: answering(200, '{"result":[]}') },
  ])('$what keeps the last list and still counts as the one ask of the day', async ({ answer }) => {
    await writeLeagueLists({ askedAtMs: 1, poe1: ['Covens'], poe2: [] });
    const { at, urls } = site(answer);

    await refreshLeagueLists(at(NOW));
    await refreshLeagueLists(at(NOW + 1));

    expect(urls()).toHaveLength(2);
    expect(await readLeagueLists()).toEqual({ askedAtMs: NOW, poe1: ['Covens'], poe2: [] });
  });

  it("reads each game's own pick and list from storage.local, and answers null for a paired extension", async () => {
    await writeLeagueLists({ askedAtMs: NOW, poe1: ['Covens', 'Standard'], poe2: ['Dawn'] });
    await writeLeaguePicks({ poe1: 'Standard', poe2: '' });

    expect((await readOwnLeague('poe1'))?.league).toBe('Standard');
    expect((await readOwnLeague('poe2'))?.league).toBe('Dawn');
    expect(new Set(Object.keys(await browser.storage.local.get(null)))).toEqual(
      new Set(['ew.leagueLists', 'ew.leaguePicks']),
    );

    await writePairing({ origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) });
    expect(await readOwnLeague('poe1')).toBeNull();
  });
});
