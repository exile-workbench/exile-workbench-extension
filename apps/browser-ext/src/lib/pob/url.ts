// S33 R4, R12: the trade site's search URL for a built query, `/trade/search/<league>?q=<json>` for PoE1, `/trade2/search/poe2/<league>?q=<json>` for PoE2.
import { LeagueIdSchema, type Game, type Result } from '@exile-workbench/contracts';
import { TRADE_SITE_ORIGIN } from '../../worker/family.ts';
import type { TradeQuery } from './query.ts';

/**
 * Chrome's longest URL (2 MiB, Chromium's `kMaxURLChars`). The longest URL the trade page itself accepts is not known:
 * neither the old extension nor its docs name one; the longest golden URL is 1433 characters.
 */
export const MAX_TRADE_URL_CHARS = 2 * 1024 * 1024;

/**
 * `bad-league`: the league is not a contracts `LeagueId` (`..` would normalise the path, a slash or control character
 * would leave it); `too-long`: past `MAX_TRADE_URL_CHARS`, the tab would not open it.
 */
export type TradeUrlRefusal =
  { readonly kind: 'bad-league' } | { readonly kind: 'too-long'; readonly length: number };

// The site's search page per game; PoE2's is S33 R12's (`packages/trade/src/client/paths.ts:10`, the API's
// `/api/trade2/search/poe2/`).
const SEARCH_PAGE = {
  poe1: '/trade/search/',
  poe2: '/trade2/search/poe2/',
} as const satisfies Readonly<Record<Game, string>>;

/** The search URL with the league and the query JSON percent-encoded (`pts: src/lib/query-build.ts:156-157`, written new). */
export const tradeUrl = (
  game: Game,
  league: string,
  query: TradeQuery,
): Result<string, TradeUrlRefusal> => {
  const id = LeagueIdSchema.safeParse(league);
  if (!id.success) {
    return { ok: false, error: { kind: 'bad-league' } };
  }
  const url = `${TRADE_SITE_ORIGIN}${SEARCH_PAGE[game]}${encodeURIComponent(id.data)}?q=${encodeURIComponent(JSON.stringify(query))}`;
  return url.length > MAX_TRADE_URL_CHARS
    ? { ok: false, error: { kind: 'too-long', length: url.length } }
    : { ok: true, value: url };
};
