// @layer unit. S32 R11, R17, AC10, AC11: the tap's path-to-family map and its pacing header filter, pure functions over webRequest's values.
import { describe, expect, it } from 'vitest';
import { familyOf, pacingHeaders, shouldObserve } from './family.ts';

const HOST = 'www.pathofexile.com';
const GGG = `https://${HOST}`;

describe('familyOf', () => {
  it('the ten URLs of S32 AC10 answer search, search, fetch, exchange, history, trade-data, trade-data, skipped, skipped, skipped', () => {
    const urls = [
      `${GGG}/api/trade2/search/poe2/Standard`,
      `${GGG}/api/trade/search/Standard`,
      `${GGG}/api/trade2/fetch/a,b?query=q`,
      `${GGG}/api/trade/exchange/Standard`,
      `${GGG}/api/trade2/history/Standard`,
      `${GGG}/api/trade2/data/stats`,
      `${GGG}/api/leagues`,
      `${GGG}/api/leaguesss`,
      `${GGG}/trade/search/Standard`,
      `http://${HOST}/api/trade/search/x`,
    ];

    expect(urls.map(familyOf)).toEqual([
      'search',
      'search',
      'fetch',
      'exchange',
      'history',
      'trade-data',
      'trade-data',
      null,
      null,
      null,
    ]);
  });

  // The daemon's own request paths (packages/trade/src/client/game-paths.ts:27-32, paths.ts:10-15) with the family
  // its sender books each kind on (send.ts:103-113): the browser's answer to the same request lands on the same family.
  it("the daemon's own PoE1 and PoE2 request paths map to the family the daemon books them on", () => {
    const daemonPaths = [
      ['/api/trade/search/Standard', 'search'],
      ['/api/trade/fetch/a,b?query=q', 'fetch'],
      ['/api/trade/exchange/Standard', 'exchange'],
      ['/api/leagues?type=main&realm=pc', 'trade-data'],
      ['/api/trade/history/Standard', 'history'],
      ['/api/trade2/search/poe2/Standard', 'search'],
      ['/api/trade2/fetch/a?query=q', 'fetch'],
      ['/api/trade2/exchange/Standard', 'exchange'],
      ['/api/trade2/data/leagues', 'trade-data'],
      ['/api/trade2/data/items', 'trade-data'],
      ['/api/trade2/history/Standard', 'history'],
    ] as const;

    expect(daemonPaths.map(([path]) => familyOf(GGG + path))).toEqual(
      daemonPaths.map(([, family]) => family),
    );
  });

  it('another host, a port, a host suffix, a prefix without its slash, a dot-segment escape and an unparsable URL are skipped', () => {
    const urls = [
      `https://${HOST.slice('www.'.length)}/api/trade/search/x`,
      `https://${HOST}:8443/api/trade/search/x`,
      `https://${HOST}.evil.test/api/trade/search/x`,
      `${GGG}/api/trade`,
      `${GGG}/api/trade2`,
      `${GGG}/api/trade/../character-window/get-stash-items`,
      `${GGG}/API/trade/search/x`,
      'not a url',
    ];

    expect(urls.map(familyOf)).toEqual([null, null, null, null, null, null, null, null]);
  });

  it('a family prefix without its trailing slash and an inherited member name are other trade api paths, so they read trade-data', () => {
    expect(familyOf(`${GGG}/api/trade/search`)).toBe('trade-data');
    expect(familyOf(`${GGG}/api/trade2/constructor/x`)).toBe('trade-data');
    expect(familyOf(`${GGG}/api/trade/__proto__/x`)).toBe('trade-data');
  });
});

describe('pacingHeaders', () => {
  it('Set-Cookie is dropped, X-Rate-Limit-Ip is kept lower-cased, two x-rate-limit-account values are joined by a comma, and retry-after is kept', () => {
    const headers = [
      { name: 'Set-Cookie', value: 'POESESSID=secret' },
      { name: 'X-Rate-Limit-Ip', value: '5:10:60' },
      { name: 'x-rate-limit-account', value: '3:5:60' },
      { name: 'Content-Type', value: 'application/json' },
      { name: 'x-rate-limit-account', value: '30:300:1800' },
      { name: 'Retry-After', value: '60' },
    ];

    expect(pacingHeaders(headers)).toEqual({
      'x-rate-limit-ip': '5:10:60',
      'x-rate-limit-account': '3:5:60,30:300:1800',
      'retry-after': '60',
    });
  });

  it('a header with no text value (binaryValue only) is left out, never given a value', () => {
    expect(
      pacingHeaders([{ name: 'X-Rate-Limit-Ip' }, { name: 'X-Rate-Limit-Rules', value: 'Ip' }]),
    ).toEqual({
      'x-rate-limit-rules': 'Ip',
    });
  });

  it('no header, or none that paces, gives an empty map', () => {
    expect(pacingHeaders([])).toEqual({});
    expect(
      pacingHeaders([
        { name: 'retry-afterx', value: '1' },
        { name: 'x-rate', value: '1' },
      ]),
    ).toEqual({});
  });
});

describe('shouldObserve', () => {
  it('an empty map with 200 is skipped and an empty map with 429 is kept', () => {
    expect(shouldObserve(200, {})).toBe(false);
    expect(shouldObserve(429, {})).toBe(true);
  });

  it('a non-empty map is kept whatever the status', () => {
    expect(shouldObserve(200, { 'x-rate-limit-ip': '5:10:60' })).toBe(true);
    expect(shouldObserve(400, { 'retry-after': '60' })).toBe(true);
  });
});
