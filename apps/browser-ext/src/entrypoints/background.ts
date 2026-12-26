// The extension's service worker, its composition root (S32 R7, R11-R14, S33 R3-R8, R13, R14, R18): registers every listener synchronously when the worker starts and wires the daemon client, the bundled game data, the clock and the log into the handlers; what it keeps lives only as long as the worker (S32 R8): the data promises and the tabs with a search pending.
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createDaemonClient, type DaemonClient } from '../worker/daemon-client.ts';
import { createGameData } from '../worker/game-data.ts';
import { createLeagues } from '../worker/league.ts';
import { handleContentMessage, type ContentHandlers } from '../worker/messages.ts';
import { createNinjaPrices } from '../worker/ninja-prices.ts';
import { leagueForClick } from '../worker/own-league.ts';
import { handlePair } from '../worker/pairing.ts';
import { handleSearch } from '../worker/search.ts';
import { readNinjaChoices, readSettings, writeNinjaChoices } from '../worker/settings.ts';
import { readLeagues, readPairing, readTokenRefused } from '../worker/state.ts';
import { onTradeHeaders, TRADE_API_URLS } from '../worker/tap.ts';

// The worker's debug lines: the handlers never put a token, an origin or a header value in one.
const debug = (line: string): void => {
  console.debug(`[ew] ${line}`);
};

// Chrome throws "Illegal invocation" when `fetch` runs with `this` set to a deps object, and a handler calls
// `deps.fetch(...)`: every unit gets this unbound wrapper.
const fetchUnbound: typeof globalThis.fetch = async (input, init) =>
  await globalThis.fetch(input, init);
const deadline = (ms: number): AbortSignal => AbortSignal.timeout(ms);

// S33 R3-R8, R13, R14: the page handlers; the game data is read on the first message that needs it.
const createHandlers = (client: DaemonClient): ContentHandlers => {
  // The extension's own origin (`runtime.getURL('/')`, whose typing exists only in WXT's generated types).
  const dataRoot = `chrome-extension://${browser.runtime.id}/`;
  const gameData = createGameData({
    fetch: fetchUnbound,
    url: (file) => new URL(`data/${file}`, dataRoot).href,
  });
  const leagues = createLeagues({ status: client.status, readPairing, readLeagues });
  const inFlight = new Set<number>();
  const ninja = createNinjaPrices({
    dense: client.ninjaDense,
    poe1League: leagues.poe1,
    choices: { read: readNinjaChoices, write: writeNinjaChoices },
    stashData: gameData.stash,
    log: debug,
  });
  return {
    search: async (message, sender) =>
      await handleSearch(message, sender, {
        fetch: fetchUnbound,
        deadline,
        loadData: gameData.search,
        storedSettings: readSettings,
        daemonLeague: leagues.daemon,
        storedLeagues: readLeagues,
        ownLeague: async (game) =>
          await leagueForClick(game, {
            fetch: fetchUnbound,
            deadline,
            now: () => Date.now(),
            locks: navigator.locks,
          }),
        inFlight,
        grant: {
          readPairing,
          tokenRefused: readTokenRefused,
          grant: client.grant,
          createTab: async (props) => await browser.tabs.create(props),
          deadline,
        },
      }),
    ninja,
  };
};

export default defineBackground(() => {
  const client = createDaemonClient({ fetch: fetchUnbound, deadline, log: debug });
  const extensionId = browser.runtime.id;
  const handlers = createHandlers(client);

  // R11: the tap. Not awaited: the page's own request never waits on the daemon (R12). onErrorOccurred is not
  // registered: a request with no HTTP answer sends nothing (R13), so a listener would only wake the worker.
  browser.webRequest.onHeadersReceived.addListener(
    (details) => {
      onTradeHeaders(details, { client, extensionId }).catch(() => {
        debug('tap event dropped: the handler failed');
      });
      return undefined;
    },
    { urls: [...TRADE_API_URLS] },
    ['responseHeaders'],
  );

  // R7: the Hub page's pair message; the answer goes back through sendResponse, so the channel stays open.
  browser.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    handlePair(message, sender, { client, now: () => Date.now(), log: debug }).then(
      sendResponse,
      () => {
        debug('pair unanswered: the handler failed');
      },
    );
    return true;
  });

  // R14, S33 R18: the content scripts' messages, the sendResponse built per event.
  browser.runtime.onMessage.addListener((message, sender, sendResponse) =>
    handleContentMessage(message, sender, { extensionId, log: debug, sendResponse, handlers }),
  );
});
