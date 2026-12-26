// The bank tap, the worker's webRequest handlers over the trade-API answers the user's own pages got; it reads only the url, the status and the pacing headers, and reports them through the daemon client.
import type { Browser } from 'wxt/browser';
import type { DaemonClient } from './daemon-client.ts';
import { familyOf, pacingHeaders, shouldObserve } from './family.ts';

/**
 * The event filter of both listeners, the three `api` host permissions of the manifest; the one place naming the GGG
 * API. Chrome grants a host permission for the whole host whatever its path, so only this filter keeps other pages out.
 */
export const TRADE_API_URLS = [
  'https://www.pathofexile.com/api/trade/*',
  'https://www.pathofexile.com/api/trade2/*',
  'https://www.pathofexile.com/api/leagues*',
] as const;

export type TradeHeadersDeps = {
  readonly client: DaemonClient;
  /** `browser.runtime.id`: a request the extension itself started is not the user's page spend. */
  readonly extensionId: string;
};

/** The members of webRequest's details the tap reads; cookies, bodies and every other header never reach it. */
type TradeAnswer = Pick<
  Browser.webRequest.OnHeadersReceivedDetails,
  'url' | 'statusCode' | 'initiator'
> & {
  readonly responseHeaders?:
    readonly { readonly name: string; readonly value?: string | undefined }[] | undefined;
};

/**
 * `onHeadersReceived`: one observe per kept answer, to the stored pairing only (unpaired, the client sends nothing).
 * Never rejects; the listener does not await it, so the page's request never waits on the daemon.
 */
export const onTradeHeaders = async (
  details: TradeAnswer,
  deps: TradeHeadersDeps,
): Promise<void> => {
  if (details.initiator === `chrome-extension://${deps.extensionId}`) {
    return;
  }
  const family = familyOf(details.url);
  if (family === null) {
    return;
  }
  const headers = pacingHeaders(details.responseHeaders ?? []);
  if (!shouldObserve(details.statusCode, headers)) {
    return;
  }
  const sent = Object.entries(headers).filter((e): e is [string, string] => e[1] !== undefined);
  await deps.client.observe({
    family,
    origin: 'browser',
    status: details.statusCode,
    headers: Object.fromEntries(sent),
  });
};
