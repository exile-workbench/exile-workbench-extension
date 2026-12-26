// S33 R3, R4, R8, R12: the worker's answer to a pobb.in click: the build read once from pobb.in's /raw, the clicked item or gem resolved, its PoE1 or PoE2 trade query built for the daemon's league of that game (unpaired: the user's own, own-league.ts), then the grant (grant.ts, one family limiter for both games); every failure a plain-text toast and no grant.
import { LeagueIdSchema, type Game, type Result } from '@exile-workbench/contracts';
import {
  CONTROL_CHARACTERS_ALL,
  type ExtMessage,
  type SearchAnswer,
  type StoredLeagues,
} from '@exile-workbench/contracts/browser-ext';
import type { BaseTypes } from '../lib/game-data/tables.ts';
import { decodePob } from '../lib/pob/decode.ts';
import { buildGemQuery } from '../lib/pob/gem-query.ts';
import { searchItemName } from '../lib/pob/item-name.ts';
import { buildPoe2Search, POE2_DIALECT } from '../lib/pob/poe2.ts';
import { buildItemQuery, queryItemOf, type TradeQuery } from '../lib/pob/query.ts';
import { resolveTarget, type Resolved, type ResolveRefusal } from '../lib/pob/targets.ts';
import { tradeUrl } from '../lib/pob/url.ts';
import { parsePobXml } from '../lib/pob/xml.ts';
import { resolveSettings, type Settings } from '../lib/settings/settings.ts';
import type { StatsDb } from '../lib/stats/db.ts';
import type { FallbackDb } from '../lib/stats/fallback.ts';
import { parseItemText } from '../lib/stats/item-lines.ts';
import { matchMods } from '../lib/stats/match.ts';
import type { MatchItem, MatchOptions } from '../lib/stats/types.ts';
import { SEARCH_BUSY_TEXT } from '../pages/pobbin/toast.ts';
import { grantAndOpen, type GrantDeps } from './grant.ts';
import type { OwnLeague } from './own-league.ts';

export type SearchMessage = Extract<ExtMessage, { kind: 'search' }>;

/** The members of `runtime.MessageSender` the search reads; the sender's page was checked by the router (S33 R18). */
export type SearchSender = {
  readonly tab?:
    | {
        readonly id?: number | undefined;
        readonly index: number;
        readonly windowId?: number | undefined;
      }
    | undefined;
};

/** The bundled tables a search reads, the matcher's indexes built once from them. */
export type SearchData = {
  readonly baseTypes: BaseTypes;
  readonly db: StatsDb;
  readonly fallback: FallbackDb;
};

export type SearchDeps = {
  /** The worker's `fetch`, for pobb.in's /raw only. */
  readonly fetch: typeof globalThis.fetch;
  /** A signal that aborts after `ms`: `AbortSignal.timeout` in the worker. */
  readonly deadline: (ms: number) => AbortSignal;
  /** The game's tables and built indexes; the caller keeps one promise per game per worker lifetime (PoE2's lazily). */
  readonly loadData: (game: Game) => Promise<SearchData>;
  /** `ew.settings` as stored (`readSettings`); a rejection answers a toast. */
  readonly storedSettings: () => Promise<unknown>;
  /**
   * `/status` `config.poe1League` or `config.poe2League` (5000 ms bound): '' when unset, null when the daemon did not
   * answer; never rejects.
   */
  readonly daemonLeague: (game: Game) => Promise<string | null>;
  /** `state.ts` `readLeagues`. */
  readonly storedLeagues: () => Promise<StoredLeagues | null>;
  /** `own-league.ts` `leagueForClick`: null while a program is paired, whose league wins. */
  readonly ownLeague: (game: Game) => Promise<OwnLeague | null>;
  /** The tab ids with a search pending: one per worker lifetime, so a click on a busy tab answers at once. */
  readonly inFlight: Set<number>;
  readonly grant: GrantDeps;
};

/** R3: one read, no retry. */
const RAW_TIMEOUT_MS = 10_000;
const POBBIN_ORIGIN = 'https://pobb.in';
// decodePob refuses a code over 8 Mi characters; a code is ASCII, so 1 KiB over that is only whitespace or junk.
const RAW_CAP_BYTES = 8 * 1024 * 1024 + 1024;
const HTTP_OK = 200;
// The contract's bounds of an opened answer (`SearchAnswerSchema`).
const MAX_NAME_CHARS = 256;
const MAX_LINE_CHARS = 512;
const MAX_LINES = 64;

const SEARCH_TOAST = {
  busy: SEARCH_BUSY_TEXT,
  noTab: 'the click came from no tab',
  noLeague: 'set the PoE1 league in Exile Workbench',
  noLeaguePoe2: 'set the PoE2 league in Exile Workbench',
  notPob2: "pobb.in's answer is not a PoE2 Path of Building build",
  noStorage: "the extension's storage could not be read: click again",
  noSettings: "the extension's settings could not be read",
  noData: "the extension's game data did not load",
  pobbinDown: 'pobb.in did not answer',
  notPob: "pobb.in's answer is not a Path of Building build",
  noItem: 'no item in this build at the clicked place',
  outOfSync: 'the page and the build are out of sync: reload the page',
  grantedByItem: 'this skill is granted by an item: there is no gem to search',
  nothing: 'nothing to search: this item has no base, name or matched mod',
  tooLong: 'the search is too long to open as a trade URL',
} as const;

const failed = (toast: string): SearchAnswer => ({ kind: 'failed', toast });
const POBBIN_DOWN = { kind: 'down' } as const;
const NOT_POB = { kind: 'not-pob' } as const;

// A toast and an answer are plain text the content script sets with textContent; still no control character, and
// within the contract's bounds.
const plain = (text: string, max: number): string =>
  text.replace(CONTROL_CHARACTERS_ALL, ' ').trim().slice(0, max);

const refusalToast = (refusal: ResolveRefusal): string => {
  switch (refusal.kind) {
    case 'no-item':
      return SEARCH_TOAST.noItem;
    case 'out-of-sync':
      return SEARCH_TOAST.outOfSync;
    case 'granted-by-item': {
      const name = plain(refusal.name, MAX_NAME_CHARS);
      return name === ''
        ? SEARCH_TOAST.grantedByItem
        : `${name} is granted by an item: there is no gem to search`;
    }
  }
};

type Raw =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'http'; readonly status: number }
  | typeof POBBIN_DOWN
  | typeof NOT_POB;

// The body read in chunks and stopped at the cap, so a huge answer never lands in memory whole.
const readCapped = async (res: Response): Promise<Raw> => {
  if (res.body === null) {
    return { kind: 'text', text: '' };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > RAW_CAP_BYTES) {
      await reader.cancel();
      return NOT_POB;
    }
    chunks.push(value);
  }
  const decoder = new TextDecoder();
  return { kind: 'text', text: chunks.map((c) => decoder.decode(c, { stream: true })).join('') };
};

/**
 * R3: one GET, no cookies, bounded by `RAW_TIMEOUT_MS` body included. `redirect: 'error'` refuses every redirect,
 * so no other origin is ever asked; the content type is not read, the decoder judges the text.
 */
const fetchRaw = async (message: SearchMessage, deps: SearchDeps): Promise<Raw> => {
  const path =
    message.user === undefined
      ? `/${message.buildId}/raw`
      : `/u/${message.user}/${message.buildId}/raw`;
  const signal = deps.deadline(RAW_TIMEOUT_MS);
  try {
    const res = await deps.fetch(`${POBBIN_ORIGIN}${path}`, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      signal,
    });
    if (res.status !== HTTP_OK) {
      await res.body?.cancel();
      return { kind: 'http', status: res.status };
    }
    return await readCapped(res);
  } catch {
    // A network error, a refused redirect or the bound passing: the error's text may name the URL.
    return POBBIN_DOWN;
  }
};

type League = { readonly name: string; readonly note?: string };
type Ready = { readonly league: League; readonly settings: Settings; readonly data: SearchData };
type Readiness = Result<Ready, string>;

const refuse = (toast: string): Readiness => ({ ok: false, error: toast });

// Unpaired: the user's own league, with the words for one he did not pick.
const ownLeague = ({ league, gone, assumed }: OwnLeague): League => {
  if (gone !== null) {
    return {
      name: league,
      note: `The trade site no longer lists ${gone}: searched in ${league}.`,
    };
  }
  return assumed
    ? {
        name: league,
        note: `Searched in ${league}. To choose your league, click the Exile Workbench icon in the browser's toolbar.`,
      }
    : { name: league };
};

// R8 (R12 for PoE2): the daemon's league of the build's game, else the last one kept.
const leagueOf = async (deps: SearchDeps, game: Game): Promise<League | null> => {
  const own = await deps.ownLeague(game);
  if (own !== null) {
    return ownLeague(own);
  }
  const fromDaemon = await deps.daemonLeague(game);
  if (fromDaemon !== null && fromDaemon !== '') {
    return { name: fromDaemon };
  }
  const kept = (await deps.storedLeagues())?.[game] ?? '';
  return kept === '' ? null : { name: kept };
};

const noLeagueToast = (game: Game): string =>
  game === 'poe2' ? SEARCH_TOAST.noLeaguePoe2 : SEARCH_TOAST.noLeague;

// Everything a search needs besides the build, each read failing closed with its own toast before pobb.in is asked.
// A league that is not a contracts LeagueId (`..`, a slash, a control character) is no league (S33 R8, R12).
const prepare = async (deps: SearchDeps, game: Game): Promise<Readiness> => {
  let league;
  try {
    league = await leagueOf(deps, game);
  } catch {
    return refuse(SEARCH_TOAST.noStorage);
  }
  if (league === null || !LeagueIdSchema.safeParse(league.name).success) {
    return refuse(noLeagueToast(game));
  }
  let settings;
  try {
    settings = resolveSettings(await deps.storedSettings());
  } catch {
    return refuse(SEARCH_TOAST.noSettings);
  }
  try {
    return { ok: true, value: { league, settings, data: await deps.loadData(game) } };
  } catch {
    return refuse(SEARCH_TOAST.noData);
  }
};

type Built = {
  readonly query: TradeQuery;
  readonly itemName: string;
  readonly unmatched: readonly string[];
};

const buildQuery = (resolved: Resolved, data: SearchData, settings: Settings): Built | null => {
  if (resolved.kind === 'gem') {
    return {
      query: buildGemQuery(resolved.gem, settings),
      itemName: searchItemName({ kind: 'gem', gem: resolved.gem, settings }),
      unmatched: [],
    };
  }
  const parsed = parseItemText(resolved.item.text);
  const item = queryItemOf(parsed, data.baseTypes, settings);
  // The resolved magic base decides the item class, as the old matcher read it.
  const matchItem: MatchItem = { slot: resolved.slot, baseType: item.baseType, name: item.name };
  const options: MatchOptions = { db: data.db, fallback: data.fallback, settings, item: matchItem };
  const match = matchMods(parsed.mods, options);
  const query = buildItemQuery(item, match, settings);
  if (!query.ok) {
    return null;
  }
  return {
    query: query.value,
    itemName: searchItemName({ kind: 'item', item }),
    unmatched: match.unmatched,
  };
};

// S33 R12: the PoE2 query, or a PoE2 kind refused in words.
const poe2Built = (
  resolved: Resolved,
  data: SearchData,
  settings: Settings,
): Built | { readonly toast: string } | null => {
  const built = buildPoe2Search(resolved, data, settings);
  switch (built.kind) {
    case 'built':
      return built;
    case 'nothing-to-search':
      return null;
    case 'not-supported':
      return { toast: `${built.what} are not supported yet: nothing was searched` };
  }
};

const opened = (
  built: Built,
  result: Pick<Extract<SearchAnswer, { kind: 'opened' }>, 'counted' | 'leagueNote'>,
): SearchAnswer => {
  const itemName = plain(built.itemName, MAX_NAME_CHARS);
  return {
    kind: 'opened',
    itemName: itemName === '' ? 'item' : itemName,
    unmatched: built.unmatched
      .map((line) => plain(line, MAX_LINE_CHARS))
      .filter((line) => line !== '')
      .slice(0, MAX_LINES),
    counted: result.counted,
    ...(result.leagueNote === undefined ? {} : { leagueNote: result.leagueNote }),
  };
};

const rawFailure = (raw: Exclude<Raw, { kind: 'text' }>): SearchAnswer => {
  switch (raw.kind) {
    case 'http':
      return failed(`pobb.in answered HTTP ${String(raw.status)}: the build was not read`);
    case 'down':
      return failed(SEARCH_TOAST.pobbinDown);
    case 'not-pob':
      return failed(SEARCH_TOAST.notPob);
  }
};

const searchTab = async (
  message: SearchMessage,
  senderTab: { readonly index: number; readonly windowId?: number | undefined },
  deps: SearchDeps,
): Promise<SearchAnswer> => {
  const { game } = message;
  const ready = await prepare(deps, game);
  if (!ready.ok) {
    return failed(ready.error);
  }
  const { league, settings, data } = ready.value;
  const raw = await fetchRaw(message, deps);
  if (raw.kind !== 'text') {
    return rawFailure(raw);
  }
  const xml = await decodePob(raw.text);
  // S33 R12: a PoE2 page's build is read as PoB2's export, so a PoB1 build behind it is refused, never searched.
  const dialect = game === 'poe2' ? POE2_DIALECT : undefined;
  const build = xml.ok ? parsePobXml(xml.value, dialect) : xml;
  if (!build.ok) {
    return failed(game === 'poe2' ? SEARCH_TOAST.notPob2 : SEARCH_TOAST.notPob);
  }
  const resolved = resolveTarget(build.value, message.target, message.selects);
  if (!resolved.ok) {
    return failed(refusalToast(resolved.error));
  }
  const built =
    game === 'poe2'
      ? poe2Built(resolved.value, data, settings)
      : buildQuery(resolved.value, data, settings);
  if (built === null) {
    return failed(SEARCH_TOAST.nothing);
  }
  if ('toast' in built) {
    return failed(built.toast);
  }
  const url = tradeUrl(game, league.name, built.query);
  if (!url.ok) {
    return failed(url.error.kind === 'too-long' ? SEARCH_TOAST.tooLong : noLeagueToast(game));
  }
  const result = await grantAndOpen(url.value, senderTab, deps.grant);
  return result.kind === 'opened'
    ? opened(built, { counted: result.counted, leagueNote: league.note })
    : failed(result.toast);
};

/**
 * S33 R3-R8: the answer to one `search` from a pobb.in tab (the router checked its sender). One search per tab at a
 * time: a click while one is pending answers `SEARCH_TOAST.busy` at once and sends nothing.
 */
export const handleSearch = async (
  message: SearchMessage,
  sender: SearchSender,
  deps: SearchDeps,
): Promise<SearchAnswer> => {
  const tab = sender.tab;
  if (tab?.id === undefined) {
    return failed(SEARCH_TOAST.noTab);
  }
  if (deps.inFlight.has(tab.id)) {
    return failed(SEARCH_TOAST.busy);
  }
  deps.inFlight.add(tab.id);
  try {
    return await searchTab(message, tab, deps);
  } finally {
    deps.inFlight.delete(tab.id);
  }
};
