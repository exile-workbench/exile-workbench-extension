// @layer unit. S33 R4, R12: tradeUrl, the PoE1 and PoE2 search URLs with the league and the query encoded, the length bound.
import { describe, expect, it } from 'vitest';
import { TRADE_SITE_ORIGIN } from '../../worker/family.ts';
import type { TradeQuery } from './query.ts';
import { MAX_TRADE_URL_CHARS, tradeUrl } from './url.ts';

const query = (type: string): TradeQuery => ({
  query: { status: { option: 'securable' }, type, stats: [{ type: 'and', filters: [] }] },
  sort: { price: 'asc' },
});

const urlLength = (type: string): number => {
  const url = tradeUrl('poe1', 'Standard', query(type));
  return url.ok ? url.value.length : -1;
};

describe('tradeUrl', () => {
  it(`poe1 builds ${TRADE_SITE_ORIGIN}/trade/search/<league>?q=<json> with the league encoded`, () => {
    const q = query('Spell Echo Support');

    const url = tradeUrl('poe1', 'Hardcore Settlers #1', q);

    const json =
      '{"query":{"status":{"option":"securable"},"type":"Spell Echo Support","stats":[{"type":"and","filters":[]}]},"sort":{"price":"asc"}}';
    expect(url).toEqual({
      ok: true,
      value: `${TRADE_SITE_ORIGIN}/trade/search/Hardcore%20Settlers%20%231?q=${encodeURIComponent(json)}`,
    });
    const parsed = new URL(url.ok ? url.value : 'about:blank');
    expect(parsed.pathname).toBe('/trade/search/Hardcore%20Settlers%20%231');
    expect(parsed.searchParams.get('q')).toBe(json);
  });

  it(`poe2 builds ${TRADE_SITE_ORIGIN}/trade2/search/poe2/<league>?q=<json> with the league encoded (S33 R12)`, () => {
    const url = tradeUrl('poe2', 'Dawn of the Hunt', query('Spark'));

    const json =
      '{"query":{"status":{"option":"securable"},"type":"Spark","stats":[{"type":"and","filters":[]}]},"sort":{"price":"asc"}}';
    expect(url).toEqual({
      ok: true,
      value: `${TRADE_SITE_ORIGIN}/trade2/search/poe2/Dawn%20of%20the%20Hunt?q=${encodeURIComponent(json)}`,
    });
  });

  it("a league that is not a LeagueId ('..', '', a control character, a slash) is refused for both games, never put in the path", () => {
    for (const game of ['poe1', 'poe2'] as const) {
      for (const league of ['..', '', 'Stand\u0007ard', 'a/b']) {
        expect(tradeUrl(game, league, query('Spark'))).toEqual({
          ok: false,
          error: { kind: 'bad-league' },
        });
      }
    }
  });

  it('a URL one character past the bound is refused with its length, one at the bound is built', () => {
    const fixed = urlLength('');

    const atBound = tradeUrl('poe1', 'Standard', query('a'.repeat(MAX_TRADE_URL_CHARS - fixed)));
    const past = tradeUrl('poe1', 'Standard', query('a'.repeat(MAX_TRADE_URL_CHARS - fixed + 1)));

    expect(atBound.ok ? atBound.value.length : 0).toBe(MAX_TRADE_URL_CHARS);
    expect(past).toEqual({
      ok: false,
      error: { kind: 'too-long', length: MAX_TRADE_URL_CHARS + 1 },
    });
  });
});
