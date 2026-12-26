// The popup's view-model (S32 R8, R16, S33 R10, R11): DOM-free, it reads the stored state and a paired daemon when the popup opens (the leagues of an unpaired one: league-view.ts), and turns them into text and actions; main.ts only renders. The token is read and written here but never put in the model.
import { LeagueIdSchema, type Status } from '@exile-workbench/contracts';
import type {
  StoredLeagues as Leagues,
  StoredPairing as Pairing,
} from '@exile-workbench/contracts/browser-ext';
import { PROGRAM_LINK } from '../../lib/ninja/prices.ts';
import { resolveSettings, type Settings } from '../../lib/settings/settings.ts';
import type { DaemonClient } from '../../worker/daemon-client.ts';
import {
  clearPairing,
  clearPending,
  readLeaguePicks,
  readLeagues,
  readPairing,
  readPending,
  readTokenRefused,
  writeLeaguePicks,
  writeLeagues,
  writePairing,
} from '../../worker/state.ts';
import { autoExpandOf, readSettings, writeSettings } from '../../worker/settings.ts';
import {
  readLeagueSection,
  type LeaguePick,
  type LeagueSection,
  type RefreshState,
} from './league-view.ts';

export type PopupDeps = {
  readonly client: Pick<DaemonClient, 'status' | 'identities'>;
  /** Wall-clock ms, compared with a pending pairing's `expiresAt`. */
  readonly now: () => number;
  /** `league-view.ts` `LeagueKeeper.state`: how far this opening's read of the site's lists is. */
  readonly leagueRefresh: () => RefreshState;
};

type PopupAction = 'confirm' | 'reject' | 'unpair';
/** `name` is the accessible name: the spec's full text where the visible label is shorter (S32 R16). */
type PopupButton = { readonly action: PopupAction; readonly label: string; readonly name: string };
/** `title` holds the whole value when `value` shows only its start. */
type PopupFact = { readonly label: string; readonly value: string; readonly title?: string };

/** One form control's new value (S33 R10): the key of a `STORED_SETTINGS` row and what its control holds. */
export type SettingChange = { readonly key: keyof Settings; readonly value: string | boolean };

/** A refused setting write: which setting, and the words shown under its control. */
export type RefusedSetting = { readonly key: keyof Settings; readonly text: string };

/** The pair request the popup showed: Confirm stores the pending entry only while it is still this one (S32 R7, R16). */
export type ShownRequest = { readonly origin: string; readonly expiresAt: number };

export type PopupModel = LeagueSection & {
  /** The pairing state in two or three words. */
  readonly headline: string;
  /** One sentence each, in order. */
  readonly notes: readonly string[];
  /** A pair request from the Hub that has not expired (S32 R7), with Confirm and Reject. */
  readonly request: {
    readonly text: string;
    readonly buttons: readonly PopupButton[];
    readonly pending: ShownRequest;
  } | null;
  /** Where to get the program, while none was ever paired or the user unpaired it. */
  readonly link: { readonly text: string; readonly href: string } | null;
  readonly facts: readonly PopupFact[];
  readonly buttons: readonly PopupButton[];
  /** The trade page helper's switch; null when the settings could not be read. */
  readonly autoExpandFilters: boolean | null;
  /** The 14 settings resolved (S33 R10), what the form shows; null when they could not be read. */
  readonly settings: Settings | null;
  /** The setting whose save the browser just refused, shown under its control; null otherwise. */
  readonly refusedSetting: RefusedSetting | null;
  /** What went wrong and what to do, null when nothing did. */
  readonly error: string | null;
};

const NEEDS_PROGRAM = 'Prices and stash filters on poe.ninja need the Exile Workbench program.';
const HOW_TO_PAIR = 'Have it already? Click Pair the browser extension on its About page.';
const BANK_SENTENCE = 'Your trade-site searches are not counted by the bank.';
const NO_LEAGUE_NAME = 'That is no league name. Type it as the trade site names it.';
// Paired but the daemon refused the connection: the search still opens (S33 R7, D5), uncounted.
const START_DAEMON = 'Start Exile Workbench: searches open uncounted until then.';
// Paired but the daemon did not answer in time: the grant times out and nothing opens (S33 R7).
const NOT_ANSWERING = 'Exile Workbench is not answering: searches will not open until it does.';
const PAIR_AGAIN = "Pair again from the Hub's About screen.";
const WRITE_REFUSED = 'The browser refused to save the change. Try again.';
const READ_REFUSED = "The extension's storage could not be read. Close and reopen this window.";
const REQUEST_EXPIRED = 'The pair request expired. Click Pair on the Hub again.';
const REQUEST_CHANGED = 'The pair request changed. Check the address and confirm again.';

type Daemon = Awaited<ReturnType<PopupDeps['client']['status']>>;
type PairState = 'paired' | 'not-paired' | 'token-refused';

const leagueText = (league: string | undefined): string => {
  if (league === undefined) {
    return 'Unknown';
  }
  return league === '' ? 'Not set' : league;
};

// Down and a timeout read the same to the user: nothing answered in time (S32 R16 names reachable or down).
const DAEMON_TEXT = {
  up: 'Reachable',
  'not-daemon': 'Not Exile Workbench',
  down: 'Down',
  timeout: 'Down',
} as const satisfies Readonly<Record<Daemon['kind'], string>>;

const REVISION_SHOWN = 12;
const DIRTY = '-dirty';

// One line in the popup's width: the commit's first 12 characters, the -dirty mark kept, the whole value on hover.
const revisionFact = (revision: string): PopupFact => {
  const dirty = revision.endsWith(DIRTY);
  const commit = dirty ? revision.slice(0, -DIRTY.length) : revision;
  if (commit.length <= REVISION_SHOWN) {
    return { label: 'Revision', value: revision };
  }
  return {
    label: 'Revision',
    value: `${commit.slice(0, REVISION_SHOWN)}${dirty ? DIRTY : ''}`,
    title: revision,
  };
};

const daemonFacts = (daemon: Daemon, leagues: Leagues | null): readonly PopupFact[] => [
  { label: 'Daemon', value: DAEMON_TEXT[daemon.kind] },
  ...(daemon.kind === 'up' ? [revisionFact(daemon.status.revision)] : []),
  { label: 'PoE1 league', value: leagueText(leagues?.poe1) },
  { label: 'PoE2 league', value: leagueText(leagues?.poe2) },
];

const NOTES = {
  paired: [],
  'not-paired': [NEEDS_PROGRAM, HOW_TO_PAIR],
  'token-refused': [PAIR_AGAIN, BANK_SENTENCE],
} as const satisfies Readonly<Record<PairState, readonly string[]>>;

const notesOf = (state: PairState, daemon: Daemon | null): readonly string[] => {
  if (state === 'paired' && daemon?.kind === 'down') {
    return [START_DAEMON];
  }
  return state === 'paired' && daemon?.kind === 'timeout' ? [NOT_ANSWERING] : NOTES[state];
};

const HEADLINES = {
  paired: 'Paired',
  // It works on its own: no pairing is no fault.
  'not-paired': 'Ready',
  'token-refused': 'Token refused',
} as const satisfies Readonly<Record<PairState, string>>;

// What the popup shows when the stored state cannot be read: the reason, and no action that would act on a guess.
const UNREADABLE = {
  headline: 'State unknown',
  notes: [],
  request: null,
  leagues: [],
  leaguesHint: null,
  leaguesReading: false,
  link: null,
  facts: [],
  buttons: [],
  autoExpandFilters: null,
  settings: null,
  refusedSetting: null,
  error: READ_REFUSED,
} as const satisfies PopupModel;

const pairState = (
  { pairing, tokenRefused }: { readonly pairing: Pairing | null; readonly tokenRefused: boolean },
  token: Asked['token'],
): PairState => {
  if (pairing === null) {
    return tokenRefused ? 'token-refused' : 'not-paired';
  }
  return token?.kind === 'unpaired' ? 'token-refused' : 'paired';
};

const statusLeagues = (status: Status): Leagues => ({
  poe1: status.config.poe1League ?? '',
  poe2: status.config.poe2League,
});

// The pair request card: the address on the line above a short Confirm, whose accessible name keeps the spec's text.
const requestOf = (pending: ShownRequest): NonNullable<PopupModel['request']> => {
  const address = pending.origin.slice('http://'.length);
  return {
    pending: { origin: pending.origin, expiresAt: pending.expiresAt },
    text: `The Hub at ${address} asked to pair with this extension.`,
    buttons: [
      { action: 'confirm', label: 'Confirm pairing', name: `Confirm pairing with ${address}` },
      { action: 'reject', label: 'Reject', name: 'Reject' },
    ],
  };
};

const NO_LEAGUES = {
  leagues: [],
  leaguesHint: null,
  leaguesReading: false,
} as const satisfies LeagueSection;

type Asked = {
  readonly daemon: Daemon | null;
  readonly token: Awaited<ReturnType<PopupDeps['client']['identities']>> | null;
};

// The paired daemon's /status and the token check, each bounded by the client; unpaired, nothing is asked.
const askDaemon = async (client: PopupDeps['client'], pairing: Pairing | null): Promise<Asked> => {
  if (pairing === null) {
    return { daemon: null, token: null };
  }
  const [daemon, token] = await Promise.all([
    client.status(pairing.origin),
    client.identities(pairing.origin, pairing.token),
  ]);
  return { daemon, token };
};

/** Reads everything the popup shows: the stored state, then the paired daemon, or the leagues of an unpaired extension. */
export const loadPopup = async (deps: PopupDeps): Promise<PopupModel> => {
  let stored;
  try {
    const [pairing, tokenRefused, pending, settings, leagues] = await Promise.all([
      readPairing(),
      readTokenRefused(),
      readPending(deps.now()),
      readSettings(),
      readLeagues(),
    ]);
    stored = { pairing, tokenRefused, pending, settings, leagues };
  } catch {
    return UNREADABLE;
  }
  const { pairing, pending, settings } = stored;
  const { daemon, token } = await askDaemon(deps.client, pairing);
  // A 401 on the stored token removed the pairing inside the client (R8); any other answer leaves it as it is.
  const state = pairState({ pairing, tokenRefused: stored.tokenRefused }, token);
  let leagues = stored.leagues;
  let error: string | null = null;
  if (daemon?.kind === 'up') {
    leagues = statusLeagues(daemon.status);
    await writeLeagues(leagues).catch(() => {
      error = WRITE_REFUSED;
    });
  }
  // A pair request is what to act on: it is shown alone, and no list is read behind it.
  let section: LeagueSection = NO_LEAGUES;
  try {
    if (state !== 'paired' && pending === null) {
      section = await readLeagueSection(deps.leagueRefresh(), deps.now());
    }
  } catch {
    return UNREADABLE;
  }
  return {
    headline: pending !== null && state !== 'paired' ? 'Pairing requested' : HEADLINES[state],
    notes: pending === null ? notesOf(state, daemon) : [],
    request: pending === null ? null : requestOf(pending),
    ...section,
    link: state === 'not-paired' && pending === null ? PROGRAM_LINK : null,
    facts: state === 'paired' && daemon !== null ? daemonFacts(daemon, leagues) : [],
    buttons:
      state === 'paired' || (state === 'token-refused' && pending === null)
        ? [{ action: 'unpair', label: 'Unpair', name: 'Unpair' }]
        : [],
    autoExpandFilters: autoExpandOf(settings),
    settings: resolveSettings(settings),
    refusedSetting: null,
    error,
  };
};

// The stored request is the one the popup showed: same origin and same expiry (a newer pair always moves the expiry).
const isShown = (pending: ShownRequest, shown: ShownRequest | null): boolean =>
  shown?.origin === pending.origin && shown.expiresAt === pending.expiresAt;

// Runs one owner action, then reads the popup again; a refused write is shown on the fresh model.
const act = async (deps: PopupDeps, step: () => Promise<string | null>): Promise<PopupModel> => {
  let error: string | null;
  try {
    error = await step();
  } catch {
    error = WRITE_REFUSED;
  }
  const model = await loadPopup(deps);
  return error === null ? model : { ...model, error };
};

/**
 * Confirm: the pending pairing the popup showed becomes `ew.pairing` and the pending entry is removed (S32 R7, R16). A
 * request that expired or was replaced since it was shown writes nothing: a newer pair from another page must be read
 * by the user before it is confirmed.
 */
export const confirm = async (deps: PopupDeps, shown: ShownRequest | null): Promise<PopupModel> =>
  await act(deps, async () => {
    const pending = await readPending(deps.now());
    if (pending === null) {
      return REQUEST_EXPIRED;
    }
    if (!isShown(pending, shown)) {
      return REQUEST_CHANGED;
    }
    await writePairing({ origin: pending.origin, token: pending.token });
    await clearPending();
    return null;
  });

/** Reject: the pending entry is removed, nothing else is written. */
export const reject = async (deps: PopupDeps, shown: ShownRequest | null): Promise<PopupModel> =>
  await act(deps, async () => {
    // An expired request is already gone (readPending removed it); a replaced one is left for the user to read.
    const pending = await readPending(deps.now());
    if (pending === null) {
      return null;
    }
    if (!isShown(pending, shown)) {
      return REQUEST_CHANGED;
    }
    await clearPending();
    return null;
  });

/** Unpair: `ew.pairing` is removed (S32 R8). */
export const unpair = async (deps: PopupDeps): Promise<PopupModel> =>
  await act(deps, async () => {
    await clearPairing();
    return null;
  });

/**
 * One game's league of an unpaired extension, merged onto a fresh read; an emptied field goes back to the default. A name
 * no league can have is refused at its field, which keeps what was typed.
 */
export const pickLeague = async (deps: PopupDeps, pick: LeaguePick): Promise<PopupModel> => {
  const league = pick.league.trim();
  if (league !== '' && !LeagueIdSchema.safeParse(league).success) {
    const model = await loadPopup(deps);
    return {
      ...model,
      leagues: model.leagues.map((l) =>
        l.game === pick.game ? { ...l, value: pick.league, error: NO_LEAGUE_NAME } : l,
      ),
    };
  }
  return await act(deps, async () => {
    const picks = (await readLeaguePicks()) ?? { poe1: '', poe2: '' };
    await writeLeaguePicks({ ...picks, [pick.game]: league });
    return null;
  });
};

/** The switch, merged onto a fresh read of `ew.settings` so another window's write between open and click is kept. */
export const setAutoExpand = async (
  deps: PopupDeps,
  change: { readonly autoExpandFilters: boolean },
): Promise<PopupModel> =>
  await act(deps, async () => {
    await writeSettings(change);
    return null;
  });

/**
 * One setting of the form, merged onto a fresh read of `ew.settings` (S33 R10, AC9): two windows keep each other's
 * change. A refused write leaves the stored value, which the re-read model shows, and names the setting, so the form
 * says it under that control instead of the top alert.
 */
export const saveSetting = async (deps: PopupDeps, change: SettingChange): Promise<PopupModel> => {
  let refused = false;
  try {
    await writeSettings({ [change.key]: change.value });
  } catch {
    refused = true;
  }
  const model = await loadPopup(deps);
  return refused ? { ...model, refusedSetting: { key: change.key, text: WRITE_REFUSED } } : model;
};
