// The worker's stored state (S32 data, R7, R8): the pairing, the leagues, an unpaired user's league picks and the trade site's lists in storage.local, the pending pairing in storage.session, each read at call time through its strict contracts schema; no module state.
import { parseWith } from '@exile-workbench/contracts';
import {
  StoredLeagueListsSchema,
  StoredLeaguesSchema,
  StoredPairingSchema,
  StoredPendingPairingSchema,
  type StoredLeagueLists as LeagueLists,
  type StoredLeagues as Leagues,
  type StoredPairing as Pairing,
  type StoredPendingPairing as PendingPairing,
} from '@exile-workbench/contracts/browser-ext';
import { browser } from 'wxt/browser';

/** How long a pending pairing waits for the user's Confirm (S32 R7). */
export const PENDING_PAIRING_TTL_MS = 120_000;

const PAIRING_KEY = 'ew.pairing';
const PENDING_KEY = 'ew.pairing.pending';
// Set when the program refused the stored token: the pairing is gone and the user has not said so.
const TOKEN_REFUSED_KEY = 'ew.tokenRefused';
const LEAGUES_KEY = 'ew.leagues';
const LEAGUE_PICKS_KEY = 'ew.leaguePicks';
const LEAGUE_LISTS_KEY = 'ew.leagueLists';

const parsePairing = (value: unknown): Pairing | null => {
  const parsed = parseWith(StoredPairingSchema, 'StoredPairing', value);
  return parsed.ok ? parsed.value : null;
};

const parsePending = (value: unknown): PendingPairing | null => {
  const parsed = parseWith(StoredPendingPairingSchema, 'StoredPendingPairing', value);
  return parsed.ok ? parsed.value : null;
};

const storedPending = async (): Promise<PendingPairing | null> =>
  parsePending((await browser.storage.session.get(PENDING_KEY))[PENDING_KEY]);

const parseLeagues = (value: unknown): Leagues | null => {
  const parsed = parseWith(StoredLeaguesSchema, 'StoredLeagues', value);
  return parsed.ok ? parsed.value : null;
};

const parseLeagueLists = (value: unknown): LeagueLists | null => {
  const parsed = parseWith(StoredLeagueListsSchema, 'StoredLeagueLists', value);
  return parsed.ok ? parsed.value : null;
};

// A write that its own reader would refuse is a bug in the caller: it throws, naming the key and never the value.
const checked = <T>(key: string, value: T, parse: (v: unknown) => T | null): T => {
  if (parse(value) === null) {
    throw new Error(`${key}: refused to store a value its reader would not accept`);
  }
  return value;
};

/** The stored pairing, null when absent or malformed (read as unpaired). */
export const readPairing = async (): Promise<Pairing | null> =>
  parsePairing((await browser.storage.local.get(PAIRING_KEY))[PAIRING_KEY]);

export const writePairing = async (pairing: Pairing): Promise<void> => {
  const value = checked(
    PAIRING_KEY,
    { origin: pairing.origin, token: pairing.token },
    parsePairing,
  );
  await browser.storage.local.set({ [PAIRING_KEY]: value });
  await browser.storage.local.remove(TOKEN_REFUSED_KEY);
};

/** The user's own Unpair: the pairing and the memory of a refused one. */
export const clearPairing = async (): Promise<void> => {
  await browser.storage.local.remove([PAIRING_KEY, TOKEN_REFUSED_KEY]);
};

/** The program refused the stored token: the pairing goes, and stays remembered as refused until the user pairs again or unpairs. */
export const refusePairing = async (): Promise<void> => {
  await browser.storage.local.set({ [TOKEN_REFUSED_KEY]: true });
  await browser.storage.local.remove(PAIRING_KEY);
};

/** True after `refusePairing`; it means nothing while a pairing is stored. */
export const readTokenRefused = async (): Promise<boolean> =>
  (await browser.storage.local.get(TOKEN_REFUSED_KEY))[TOKEN_REFUSED_KEY] === true;

export const clearPending = async (): Promise<void> => {
  await browser.storage.session.remove(PENDING_KEY);
};

/** The pending pairing while `now` is before its `expiresAt`, else null; an expired entry is deleted so its token does not outlive the request. */
export const readPending = async (now: number): Promise<PendingPairing | null> => {
  const pending = await storedPending();
  if (pending !== null && now >= pending.expiresAt) {
    // storage.session has no compare-and-delete: a second read narrows the window in which a newer pair written
    // meanwhile is lost to the gap between that read and the remove.
    const again = await storedPending();
    if (
      again?.origin === pending.origin &&
      again.token === pending.token &&
      again.expiresAt === pending.expiresAt
    ) {
      await clearPending();
    }
    return null;
  }
  return pending;
};

/** Calls `listener` whenever the pending pairing is written or removed, from any extension page or the worker. */
export const onPendingChanged = (listener: () => void): void => {
  browser.storage.session.onChanged.addListener((changes) => {
    if (PENDING_KEY in changes) {
      listener();
    }
  });
};

/** Stores a pending pairing expiring at `now + PENDING_PAIRING_TTL_MS`, replacing any older one. */
export const writePending = async (pairing: Pairing, now: number): Promise<void> => {
  const value = checked(
    PENDING_KEY,
    { origin: pairing.origin, token: pairing.token, expiresAt: now + PENDING_PAIRING_TTL_MS },
    parsePending,
  );
  await browser.storage.session.set({ [PENDING_KEY]: value });
};

/** The last stored leagues, null when absent or malformed. */
export const readLeagues = async (): Promise<Leagues | null> =>
  parseLeagues((await browser.storage.local.get(LEAGUES_KEY))[LEAGUES_KEY]);

export const writeLeagues = async (leagues: Leagues): Promise<void> => {
  const value = checked(LEAGUES_KEY, { poe1: leagues.poe1, poe2: leagues.poe2 }, parseLeagues);
  await browser.storage.local.set({ [LEAGUES_KEY]: value });
};

/** The leagues the user picked with no program paired, `''` for the default; null when absent or malformed. */
export const readLeaguePicks = async (): Promise<Leagues | null> =>
  parseLeagues((await browser.storage.local.get(LEAGUE_PICKS_KEY))[LEAGUE_PICKS_KEY]);

export const writeLeaguePicks = async (picks: Leagues): Promise<void> => {
  const value = checked(LEAGUE_PICKS_KEY, { poe1: picks.poe1, poe2: picks.poe2 }, parseLeagues);
  await browser.storage.local.set({ [LEAGUE_PICKS_KEY]: value });
};

/** The trade site's league lists as last asked, null when absent or malformed. */
export const readLeagueLists = async (): Promise<LeagueLists | null> =>
  parseLeagueLists((await browser.storage.local.get(LEAGUE_LISTS_KEY))[LEAGUE_LISTS_KEY]);

export const writeLeagueLists = async (lists: LeagueLists): Promise<void> => {
  const value = checked(LEAGUE_LISTS_KEY, lists, parseLeagueLists);
  await browser.storage.local.set({ [LEAGUE_LISTS_KEY]: value });
};
