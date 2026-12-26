// The league of an extension with no paired program: the trade site's own lists, asked from the user's browser by the popup or a click and at most once a day, the user's pick per game, and the default by contracts' one league chooser. Exports ownLeagueOf, readOwnLeague, leagueListsDue, refreshLeagueLists, leagueForClick.
import {
  challengeLeagueOf,
  LeagueIdSchema,
  parseJsonText,
  type Game,
} from '@exile-workbench/contracts';
import { siteLeagueNames, type StoredLeagueLists } from '@exile-workbench/contracts/browser-ext';
import {
  readLeagueLists,
  readLeaguePicks,
  readLeagues,
  readPairing,
  writeLeagueLists,
} from './state.ts';
import { TRADE_API_URLS } from './tap.ts';

/** How long the lists are kept before they are asked again, an ask that failed included. */
export const LEAGUES_KEPT_MS = 86_400_000;
/** The longest the popup and a click wait for the lists, another ask's end included. */
const POPUP_WAIT_MS = 5000;
const CLICK_WAIT_MS = 2000;
const LOCK = 'ew.leagueLists';
const HTTP_OK = 200;
/** The league both games always have: what is searched while no list was read and nothing was typed. */
const STANDARD = 'Standard';

// Each game's trade API (an entry of the tap's filter, the one place naming it) and the realm of its PC leagues: the
// PoE1 list repeats every league for the consoles.
const LISTS = {
  poe1: { api: TRADE_API_URLS[0], realm: 'pc' },
  poe2: { api: TRADE_API_URLS[1], realm: 'poe2' },
} as const satisfies Readonly<Record<Game, { readonly api: string; readonly realm: string }>>;

export type OwnLeague = {
  /** The league a search opens in. */
  readonly league: string;
  /** The user's pick the trade site no longer lists; `league` is then the default. */
  readonly gone: string | null;
  /** Neither a list nor a typed league: `league` is Standard, a guess the user must be told of. */
  readonly assumed: boolean;
  /** The trade site's leagues in its order, empty when its list was never read. */
  readonly listed: readonly string[];
};

type LeagueSources = {
  /** The stored pick, `''` for none. */
  readonly pick: string;
  /** The league the program last had, `''` or absent for none: a player of its hardcore league stays there. */
  readonly program?: string;
  /** The trade site's list, empty when never read. */
  readonly listed: readonly string[];
};

/** The league of one game: the pick, else the program's last league, each while the site lists it; else the default. */
export const ownLeagueOf = ({ pick, program = '', listed }: LeagueSources): OwnLeague => {
  const isLeague = (name: string): boolean => LeagueIdSchema.safeParse(name).success;
  const isUsable = (name: string): boolean =>
    isLeague(name) && (listed.length === 0 || listed.includes(name));
  if (isUsable(pick)) {
    return { league: pick, gone: null, assumed: false, listed };
  }
  const gone = isLeague(pick) ? pick : null;
  if (isUsable(program)) {
    return { league: program, gone, assumed: false, listed };
  }
  const league = challengeLeagueOf(listed) ?? listed[0] ?? STANDARD;
  return { league, gone, assumed: listed.length === 0, listed };
};

/** The own league of `game`, null while a program is paired: its league wins then. Rejects when storage is unreadable. */
export const readOwnLeague = async (game: Game): Promise<OwnLeague | null> => {
  if ((await readPairing()) !== null) {
    return null;
  }
  const [picks, program, lists] = await Promise.all([
    readLeaguePicks(),
    readLeagues(),
    readLeagueLists(),
  ]);
  return ownLeagueOf({
    pick: picks?.[game] ?? '',
    program: program?.[game] ?? '',
    listed: lists?.[game] ?? [],
  });
};

export type RefreshDeps = {
  readonly fetch: typeof globalThis.fetch;
  /** A signal that aborts after `ms`: `AbortSignal.timeout` in the popup and the worker. */
  readonly deadline: (ms: number) => AbortSignal;
  /** Wall-clock ms. */
  readonly now: () => number;
  /** `navigator.locks`, one set for the popup and the worker: two asks at once become one. */
  readonly locks: Pick<LockManager, 'request'>;
};

// One game's PC leagues in the site's order, empty when the site did not answer with a list. The request carries the
// user's own cookies, as the trade page's does: the site may show a check page to a browser it does not know.
const askList = async (
  game: Game,
  fetch: RefreshDeps['fetch'],
  signal: AbortSignal,
): Promise<readonly string[]> => {
  const { api, realm } = LISTS[game];
  try {
    const res = await fetch(api.replace('*', 'data/leagues'), {
      method: 'GET',
      credentials: 'include',
      redirect: 'error',
      signal,
    });
    const parsed = parseJsonText(await res.text());
    return res.status === HTTP_OK && parsed.ok ? siteLeagueNames(parsed.value, realm) : [];
  } catch {
    // No answer in time: the last list stays, if there is one.
    const none: readonly string[] = [];
    return none;
  }
};

const isFresh = (lists: StoredLeagueLists | null, now: number): boolean =>
  lists !== null && now >= lists.askedAtMs && now - lists.askedAtMs < LEAGUES_KEPT_MS;

/** True when no list was asked within the last day. */
export const leagueListsDue = async (now: number): Promise<boolean> =>
  !isFresh(await readLeagueLists(), now);

const refreshWithin = async (deps: RefreshDeps, waitMs: number): Promise<void> => {
  const now = deps.now();
  if (!(await leagueListsDue(now))) {
    return;
  }
  const signal = deps.deadline(waitMs);
  await deps.locks.request(LOCK, { signal }, async () => {
    // Read again: the ask this one waited for has kept its answer.
    const kept = await readLeagueLists();
    if (isFresh(kept, now)) {
      return;
    }
    // Kept before the site is asked: a popup closed at once still used up the day's ask.
    const asked = { askedAtMs: now, poe1: kept?.poe1 ?? [], poe2: kept?.poe2 ?? [] };
    await writeLeagueLists(asked);
    const [poe1, poe2] = await Promise.all([
      askList('poe1', deps.fetch, signal),
      askList('poe2', deps.fetch, signal),
    ]);
    await writeLeagueLists({
      askedAtMs: now,
      poe1: poe1.length === 0 ? asked.poe1 : poe1,
      poe2: poe2.length === 0 ? asked.poe2 : poe2,
    });
  });
};

/**
 * Asks both games' lists unless they were asked within the last day, and keeps them; a list that could not be read
 * leaves the last one in place. Rejects when storage refuses or another ask did not end in time.
 */
export const refreshLeagueLists = async (deps: RefreshDeps): Promise<void> => {
  await refreshWithin(deps, POPUP_WAIT_MS);
};

/**
 * The league a click on `game` opens in, null while a program is paired. The lists are refreshed first by the popup's
 * rule, for `CLICK_WAIT_MS` at most; without them the kept league stands. Rejects when storage is unreadable.
 */
export const leagueForClick = async (game: Game, deps: RefreshDeps): Promise<OwnLeague | null> => {
  if ((await readPairing()) !== null) {
    return null;
  }
  await refreshWithin(deps, CLICK_WAIT_MS).catch(() => undefined);
  return await readOwnLeague(game);
};
