// @layer unit. S33 R3, R8, AC3, AC7: the worker's search over a hand-made PoB build, a fake pobb.in fetch, fake leagues and a spy daemon client that records every grant.
import { parseJsonText, type BankGrantRequest, type Result } from '@exile-workbench/contracts';
import { SearchAnswerSchema } from '@exile-workbench/contracts/browser-ext';
import { describe, expect, it } from 'vitest';
import { buildXml, codeOf } from '../../test/pob-code.ts';
import { createStatsDb } from '../lib/stats/db.ts';
import { createFallbackDb } from '../lib/stats/fallback.ts';
import { TRADE_SITE_ORIGIN } from './family.ts';
import type { GrantOutcome } from './grant.ts';
import { ownLeagueOf } from './own-league.ts';
import { handleSearch, type SearchDeps, type SearchMessage } from './search.ts';

const PAIRING = { origin: 'http://127.0.0.1:17860', token: 'ab'.repeat(32) } as const;
const SENDER = { tab: { id: 3, index: 4, windowId: 7 } } as const;

const DATA = {
  baseTypes: { flask: [], other: ['Hubris Circlet'] },
  db: createStatsDb(
    { maxLines: 1, entries: [] },
    { families: { abyss: [], jewel: [], cluster: [] } },
  ),
  fallback: createFallbackDb({ result: [] }),
} as const;

type Raw = { readonly status: number; readonly body: string } | 'refuse';

type Over = {
  readonly raw?: Raw;
  readonly daemonLeague?: string | null;
  readonly storedPoe1?: string | null;
  readonly grant?: GrantOutcome;
  /** No paired program: the user's pick ('' for none) and the trade site's list. */
  readonly unpaired?: { readonly pick: string; readonly listed: readonly string[] };
};

// The worker's collaborators with spies on every way out: pobb.in fetches, grants sent and tabs opened.
const fakeDeps = async (over: Over = {}) => {
  const fetched: { readonly url: string; readonly init: RequestInit | undefined }[] = [];
  const grants: BankGrantRequest[] = [];
  const tabs: unknown[] = [];
  const raw = over.raw ?? { status: 200, body: await codeOf(buildXml()) };
  const storedPoe1 = over.storedPoe1 ?? null;
  const deps: SearchDeps = {
    fetch: async (input, init) => {
      fetched.push({ url: input instanceof Request ? input.url : input.toString(), init });
      if (raw === 'refuse') {
        throw new TypeError('Failed to fetch');
      }
      return await Promise.resolve(new Response(raw.body, { status: raw.status }));
    },
    deadline: () => new AbortController().signal,
    loadData: async () => await Promise.resolve(DATA),
    storedSettings: async () => await Promise.resolve({}),
    daemonLeague: async () =>
      await Promise.resolve(over.daemonLeague === undefined ? 'Mercenaries' : over.daemonLeague),
    storedLeagues: async () =>
      await Promise.resolve(storedPoe1 === null ? null : { poe1: storedPoe1, poe2: '' }),
    ownLeague: async () =>
      await Promise.resolve(over.unpaired === undefined ? null : ownLeagueOf(over.unpaired)),
    inFlight: new Set(),
    grant: {
      readPairing: async () => await Promise.resolve(over.unpaired === undefined ? PAIRING : null),
      tokenRefused: async () => await Promise.resolve(false),
      grant: async (_pairing, body) => {
        grants.push(body);
        return await Promise.resolve(over.grant ?? { kind: 'answer', answer: { granted: true } });
      },
      createTab: async (props) => {
        tabs.push(props);
        return await Promise.resolve({ id: 9 });
      },
      deadline: () => new AbortController().signal,
    },
  };
  return { deps, fetched, grants, tabs };
};

const message = (
  target: SearchMessage['target'],
  over: Partial<SearchMessage> = {},
): SearchMessage => ({
  kind: 'search',
  game: 'poe1',
  buildId: 'AbC_12-x',
  target,
  selects: [],
  ...over,
});

const search = async (
  target: SearchMessage['target'],
  over: Over = {},
  msg: Partial<SearchMessage> = {},
) => {
  const fake = await fakeDeps(over);
  const answer = await handleSearch(message(target, msg), SENDER, fake.deps);
  expect(SearchAnswerSchema.safeParse(answer).success).toBe(true);
  return { answer, grants: fake.grants, tabs: fake.tabs, fetched: fake.fetched };
};

const urlOf = (tabs: readonly unknown[]): string => {
  const tab: unknown = tabs[0];
  return typeof tab === 'object' && tab !== null && 'url' in tab && typeof tab.url === 'string'
    ? tab.url
    : '';
};

// The `q` of the opened tab's URL, parsed.
const queryOf = (tabs: readonly unknown[]): Result<unknown, string> =>
  parseJsonText(new URL(urlOf(tabs)).searchParams.get('q') ?? '');

const SEARCH_PREFIX = `${TRADE_SITE_ORIGIN}/trade/search/`;

describe('search', () => {
  it('a /raw 404, a text that is not a PoB code and an empty socket each answer their toast and send no grant (a spy daemon client records none)', async () => {
    const helmet = { slot: 'Helmet' } as const;
    const notFound = await search(helmet, { raw: { status: 404, body: 'Not Found' } });
    const notCode = await search(helmet, {
      raw: { status: 200, body: '<html>not a build</html>' },
    });
    const socket = await search({ socketIndex: 0, socketCount: 1 });
    const glove = await search({ slot: 'Gloves' });

    expect(
      [notFound, notCode, socket, glove].map((r) => ({
        answer: r.answer,
        grants: r.grants,
        tabs: r.tabs,
      })),
    ).toEqual([
      {
        answer: { kind: 'failed', toast: 'pobb.in answered HTTP 404: the build was not read' },
        grants: [],
        tabs: [],
      },
      {
        answer: { kind: 'failed', toast: "pobb.in's answer is not a Path of Building build" },
        grants: [],
        tabs: [],
      },
      {
        answer: { kind: 'failed', toast: 'no item in this build at the clicked place' },
        grants: [],
        tabs: [],
      },
      {
        answer: { kind: 'failed', toast: 'no item in this build at the clicked place' },
        grants: [],
        tabs: [],
      },
    ]);
  });

  it("PoE2 (S33 R12): /status poe2League Dawn names it in the trade2 URL and never the PoE1 league, '' with ew.leagues poe2 Kept names Kept, both empty toasts set the PoE2 league and sends no grant, and the grant is the one search family", async () => {
    const poe2Xml =
      '<PathOfBuilding2><Build mainSocketGroup="1"/><Items activeItemSet="1">' +
      '<Item id="1">\nRarity: RARE\nDoom Veil\nAncestral Tiara\n+20 to maximum Life\n</Item>' +
      '<ItemSet id="1" title="Default"><Slot name="Helmet" itemId="1"/></ItemSet></Items></PathOfBuilding2>';
    const run = async (daemon: string, stored: string) => {
      const fake = await fakeDeps({ raw: { status: 200, body: await codeOf(poe2Xml) } });
      const deps: SearchDeps = {
        ...fake.deps,
        daemonLeague: async (game) =>
          await Promise.resolve(game === 'poe2' ? daemon : 'Mercenaries'),
        storedLeagues: async () => await Promise.resolve({ poe1: 'Phrecia', poe2: stored }),
      };
      const answer = await handleSearch(
        message({ slot: 'Helmet' }, { game: 'poe2' }),
        SENDER,
        deps,
      );
      return { answer, url: urlOf(fake.tabs), grants: fake.grants };
    };
    const daemon = await run('Dawn', 'Kept');
    const stored = await run('', 'Kept');
    const none = await run('', '');
    // A daemon league that is not a LeagueId is no league: `..` would normalise the trade path.
    const dots = await run('..', '');
    const control = await run('Da\u0007wn', '');

    expect({
      daemon: daemon.url.startsWith(`${TRADE_SITE_ORIGIN}/trade2/search/poe2/Dawn?q=`),
      stored: stored.url.startsWith(`${TRADE_SITE_ORIGIN}/trade2/search/poe2/Kept?q=`),
      none: none.answer,
      dots: dots.answer,
      control: control.answer,
      grants: [...daemon.grants, ...none.grants, ...dots.grants, ...control.grants],
    }).toEqual({
      daemon: true,
      stored: true,
      none: { kind: 'failed', toast: 'set the PoE2 league in Exile Workbench' },
      dots: { kind: 'failed', toast: 'set the PoE2 league in Exile Workbench' },
      control: { kind: 'failed', toast: 'set the PoE2 league in Exile Workbench' },
      grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
    });
  });

  it("/status poe1League Mercenaries names it in the URL, '' with ew.leagues Phrecia names Phrecia, both empty toasts set the PoE1 league and sends no grant", async () => {
    const helmet = { slot: 'Helmet' } as const;
    const daemon = await search(helmet, { daemonLeague: 'Mercenaries', storedPoe1: 'Phrecia' });
    const stored = await search(helmet, { daemonLeague: '', storedPoe1: 'Phrecia' });
    const down = await search(helmet, { daemonLeague: null, storedPoe1: 'Phrecia' });
    const none = await search(helmet, { daemonLeague: '', storedPoe1: '' });
    const nothing = await search(helmet, { daemonLeague: null, storedPoe1: null });

    expect({
      daemon: urlOf(daemon.tabs).startsWith(`${SEARCH_PREFIX}Mercenaries?q=`),
      stored: urlOf(stored.tabs).startsWith(`${SEARCH_PREFIX}Phrecia?q=`),
      down: urlOf(down.tabs).startsWith(`${SEARCH_PREFIX}Phrecia?q=`),
      none,
      nothing: { answer: nothing.answer, grants: nothing.grants, tabs: nothing.tabs },
      fetchedWithoutLeague: [none.fetched.length, nothing.fetched.length],
    }).toEqual({
      daemon: true,
      stored: true,
      down: true,
      none: {
        answer: { kind: 'failed', toast: 'set the PoE1 league in Exile Workbench' },
        grants: [],
        tabs: [],
        fetched: [],
      },
      nothing: {
        answer: { kind: 'failed', toast: 'set the PoE1 league in Exile Workbench' },
        grants: [],
        tabs: [],
      },
      fetchedWithoutLeague: [0, 0],
    });
  });

  it('with no program paired the search opens in its own league, asks no bank, and names a league it assumed or found gone', async () => {
    const helmet = { slot: 'Helmet' } as const;
    const listed = ['Covens', 'Standard'];
    const seen = [];
    // The fake daemon names Mercenaries: an unpaired search must not take it.
    for (const unpaired of [
      { pick: 'Standard', listed },
      { pick: 'Allflame', listed },
      { pick: '', listed: [] },
    ]) {
      const { answer, grants, tabs } = await search(helmet, { unpaired });
      const league = new URL(urlOf(tabs)).pathname.split('/').at(-1);
      seen.push({ league, answer, grants });
    }

    const opened = {
      kind: 'opened',
      itemName: 'Doom Veil',
      unmatched: ['+20 to maximum Life'],
      counted: null,
    } as const;
    expect(seen).toEqual([
      { league: 'Standard', answer: opened, grants: [] },
      {
        league: 'Covens',
        answer: {
          ...opened,
          leagueNote: 'The trade site no longer lists Allflame: searched in Covens.',
        },
        grants: [],
      },
      {
        league: 'Standard',
        answer: {
          ...opened,
          leagueNote:
            "Searched in Standard. To choose your league, click the Exile Workbench icon in the browser's toolbar.",
        },
        grants: [],
      },
    ]);
  });

  it('a storage that cannot be read says so and opens nothing', async () => {
    const fake = await fakeDeps();
    const answer = await handleSearch(message({ slot: 'Helmet' }), SENDER, {
      ...fake.deps,
      ownLeague: async () => await Promise.reject(new Error('storage')),
    });
    expect({ answer, tabs: fake.tabs }).toEqual({
      answer: {
        kind: 'failed',
        toast: "the extension's storage could not be read: click again",
      },
      tabs: [],
    });
  });

  it('an opened item names it with its unmatched lines; a gem opens by its type; the grant, the tab and the /raw read are as R3 and R6 say', async () => {
    const helmet = await search({ slot: 'Helmet' });
    const gem = await search({ gemIndex: 0, gemCount: 3 });
    const user = await search({ slot: 'Helmet' }, {}, { user: 'some_user' });

    expect({
      helmet: helmet.answer,
      grants: helmet.grants,
      tab: { ...(typeof helmet.tabs[0] === 'object' ? helmet.tabs[0] : {}), url: '' },
      query: queryOf(helmet.tabs),
      gem: gem.answer,
      gemQuery: queryOf(gem.tabs),
      fetched: [...helmet.fetched, ...user.fetched].map((f) => ({
        url: f.url,
        credentials: f.init?.credentials,
        redirect: f.init?.redirect,
        signal: f.init?.signal instanceof AbortSignal,
      })),
    }).toEqual({
      helmet: {
        kind: 'opened',
        itemName: 'Doom Veil',
        unmatched: ['+20 to maximum Life'],
        counted: true,
      },
      grants: [{ family: 'search', origin: 'browser-ext', priority: 'click' }],
      tab: { url: '', active: false, index: 5, windowId: 7 },
      query: {
        ok: true,
        value: {
          query: {
            status: { option: 'securable' },
            stats: [{ type: 'and', filters: [] }],
            type: 'Hubris Circlet',
            // `rarityNonUnique` is on by default.
            filters: { type_filters: { filters: { rarity: { option: 'nonunique' } } } },
          },
          sort: { price: 'asc' },
        },
      },
      gem: { kind: 'opened', itemName: 'Cleave', unmatched: [], counted: true },
      gemQuery: {
        ok: true,
        value: {
          query: {
            status: { option: 'securable' },
            type: 'Cleave',
            stats: [{ type: 'and', filters: [] }],
            filters: { misc_filters: { filters: { gem_level: { min: 20 } } } },
          },
          sort: { price: 'asc' },
        },
      },
      fetched: [
        {
          url: 'https://pobb.in/AbC_12-x/raw',
          credentials: 'omit',
          redirect: 'error',
          signal: true,
        },
        {
          url: 'https://pobb.in/u/some_user/AbC_12-x/raw',
          credentials: 'omit',
          redirect: 'error',
          signal: true,
        },
      ],
    });
  });

  it('an item-granted skill, an item with nothing to search, a PoE2 build, pobb.in unreachable and a /raw body past the cap each toast and send no grant', async () => {
    const granted = await search({ gemIndex: 1, gemCount: 3 });
    const nothing = await search({ slot: 'Ring 1' });

    const poe2 = await search({ slot: 'Helmet' }, {}, { game: 'poe2' });
    const refused = await search({ slot: 'Helmet' }, { raw: 'refuse' });
    const huge = await search(
      { slot: 'Helmet' },
      { raw: { status: 200, body: 'A'.repeat(9 * 1024 * 1024) } },
    );
    const outOfSync = await search({ gemIndex: 0, gemCount: 4 });

    expect(
      [granted, nothing, poe2, refused, huge, outOfSync].map((r) => ({
        answer: r.answer,
        grants: r.grants,
        tabs: r.tabs,
      })),
    ).toEqual(
      [
        'Death Wish is granted by an item: there is no gem to search',
        'nothing to search: this item has no base, name or matched mod',

        // S33 R12: a PoE2 page whose /raw is a PoB1 build.
        "pobb.in's answer is not a PoE2 Path of Building build",
        'pobb.in did not answer',
        "pobb.in's answer is not a Path of Building build",
        'the page and the build are out of sync: reload the page',
      ].map((toast) => ({ answer: { kind: 'failed', toast }, grants: [], tabs: [] })),
    );
    expect(poe2.fetched.map((f) => f.url)).toEqual(['https://pobb.in/AbC_12-x/raw']);
  });

  it('a second click on a tab whose search is pending answers at once and fetches nothing; the tab is free again after', async () => {
    const fake = await fakeDeps();
    const first = handleSearch(message({ slot: 'Helmet' }), SENDER, fake.deps);
    const second = await handleSearch(message({ slot: 'Helmet' }), SENDER, fake.deps);
    const firstAnswer = await first;
    const third = await handleSearch(message({ slot: 'Helmet' }), SENDER, fake.deps);

    expect({
      second,
      first: firstAnswer.kind,
      third: third.kind,
      fetches: fake.fetched.length,
      grants: fake.grants.length,
    }).toEqual({
      second: { kind: 'failed', toast: 'a search is already running in this tab' },
      first: 'opened',
      third: 'opened',
      fetches: 2,
      grants: 2,
    });
  });

  it('the answer names a support gem by its trade type and a timeless jewel by its bare unique name, as the old extension printed them', async () => {
    const support = await search({ gemIndex: 2, gemCount: 3 });
    const timeless = await search({ slot: 'Amulet' });

    expect([support.answer, timeless.answer]).toEqual([
      { kind: 'opened', itemName: 'Faster Attacks Support', unmatched: [], counted: true },
      { kind: 'opened', itemName: 'Glorious Vanity', unmatched: [], counted: true },
    ]);
  });

  it('a bank refusal opens nothing and answers the refusal toast', async () => {
    const refused = await search(
      { slot: 'Helmet' },
      { grant: { kind: 'answer', answer: { granted: false, waitMs: 4200 } } },
    );

    expect({ answer: refused.answer, tabs: refused.tabs }).toEqual({
      answer: { kind: 'failed', toast: 'the bank refused this search: retry in 5 s' },
      tabs: [],
    });
  });
});
