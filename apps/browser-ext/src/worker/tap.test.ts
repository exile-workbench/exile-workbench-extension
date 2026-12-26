// @layer unit. S32 R11, R12, AC11, AC13 (the unit part): the tap over the real daemon client, a fake fetch, a hand-driven deadline clock and WXT's in-memory storage.
import { BankObserveRequestSchema, parseJson } from '@exile-workbench/contracts';
import type { BankObserveRequest } from '@exile-workbench/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  createDaemonClient,
  DAEMON_CALL_TIMEOUT_MS,
  type DaemonClientDeps,
} from './daemon-client.ts';
import { writePairing } from './state.ts';
import { onTradeHeaders, TRADE_API_URLS, type TradeHeadersDeps } from './tap.ts';
import { TRADE_SITE_ORIGIN as GGG } from './family.ts';

const TOKEN = 'cd'.repeat(32);
const DAEMON = 'http://127.0.0.1:17860';
const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const SEARCH_URL = `${GGG}/api/trade2/search/poe2/Standard`;

type Answer = 'ok' | 'hang' | 'refuse';
type Sent = { readonly url: string; readonly token: string | null; readonly body: unknown };

// A fetch that records each call; 'hang' answers only by its signal's abort.
const harness = (answer: Answer = 'ok') => {
  const sent: Sent[] = [];
  const lines: string[] = [];
  const signals: { readonly ms: number; readonly controller: AbortController }[] = [];
  const fetch: DaemonClientDeps['fetch'] = async (input, init) => {
    const signal = init?.signal ?? null;
    const body =
      typeof init?.body === 'string'
        ? parseJson(init.body, BankObserveRequestSchema, 'BankObserveRequest')
        : null;
    sent.push({
      url: input instanceof Request ? input.url : input.toString(),
      token: new Headers(init?.headers).get('x-apt-token'),
      body: body?.ok === true ? body.value : body,
    });
    if (answer === 'refuse') {
      throw new TypeError('Failed to fetch');
    }
    if (answer === 'hang') {
      return await new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('timeout', 'TimeoutError'));
        });
      });
    }
    return new Response('{"ok":true,"observed":true,"burned":0}', { status: 200 });
  };
  const client = createDaemonClient({
    fetch,
    deadline: (ms) => {
      const controller = new AbortController();
      signals.push({ ms, controller });
      return controller.signal;
    },
    log: (line) => lines.push(line),
  });
  const deps: TradeHeadersDeps = { client, extensionId: EXTENSION_ID };
  // Every deadline the client asked for runs out.
  const expire = (): void => {
    for (const { controller } of signals) {
      controller.abort(new DOMException('timeout', 'TimeoutError'));
    }
  };
  return { sent, lines, signals, deps, expire };
};

const event = (over: {
  readonly url?: string;
  readonly statusCode?: number;
  readonly initiator?: string;
  readonly responseHeaders?: readonly { readonly name: string; readonly value?: string }[];
}) => ({
  url: over.url ?? SEARCH_URL,
  statusCode: over.statusCode ?? 200,
  initiator: over.initiator ?? GGG,
  responseHeaders: [...(over.responseHeaders ?? [])],
});

const PACED = [
  { name: 'Set-Cookie', value: 'POESESSID=0000; path=/' },
  { name: 'X-Rate-Limit-Ip', value: '5:10:60' },
  { name: 'x-rate-limit-account', value: '3:5:60' },
  { name: 'x-rate-limit-account', value: '8:10:60' },
  { name: 'Content-Type', value: 'application/json' },
] as const;

describe('tap', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("a kept event while paired posts one observe with origin browser, the family, the status and the filtered headers; unpaired it posts nothing; an event whose initiator is the extension's own origin posts nothing", async () => {
    const unpaired = harness();
    await onTradeHeaders(event({ responseHeaders: PACED }), unpaired.deps);
    expect(unpaired.sent).toEqual([]);

    await writePairing({ origin: DAEMON, token: TOKEN });
    const paired = harness();
    await onTradeHeaders(event({ responseHeaders: PACED }), paired.deps);
    await onTradeHeaders(
      event({ responseHeaders: PACED, initiator: `chrome-extension://${EXTENSION_ID}` }),
      paired.deps,
    );

    expect(paired.sent).toEqual([
      {
        url: `${DAEMON}/bank/observe`,
        token: TOKEN,
        body: {
          family: 'search',
          origin: 'browser',
          status: 200,
          headers: { 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-account': '3:5:60,8:10:60' },
        } satisfies BankObserveRequest,
      },
    ]);
  });

  it('an answer with no pacing header and status 200 posts nothing; with status 429 it posts one observe with empty headers', async () => {
    await writePairing({ origin: DAEMON, token: TOKEN });
    const h = harness();
    const plain = [{ name: 'Content-Type', value: 'application/json' }];

    await onTradeHeaders(event({ statusCode: 200, responseHeaders: plain }), h.deps);
    await onTradeHeaders(
      event({ url: `${GGG}/api/trade/fetch/a,b`, statusCode: 429, responseHeaders: plain }),
      h.deps,
    );

    expect(h.sent.map((s) => s.body)).toEqual([
      { family: 'fetch', origin: 'browser', status: 429, headers: {} },
    ]);
  });

  it('a url outside the trade API posts nothing', async () => {
    await writePairing({ origin: DAEMON, token: TOKEN });
    const h = harness();

    await onTradeHeaders(
      event({ url: `${GGG}/trade/search/Standard`, responseHeaders: PACED }),
      h.deps,
    );

    expect(h.sent).toEqual([]);
  });

  it('a daemon that never answers is dropped at the 5000 ms bound with one debug line holding the family and the status and no header value', async () => {
    await writePairing({ origin: DAEMON, token: TOKEN });
    const h = harness('hang');

    const observed = onTradeHeaders(event({ statusCode: 200, responseHeaders: PACED }), h.deps);
    await expect.poll(() => h.signals.length).toBe(1);
    h.expire();
    await observed;

    expect(h.signals.map((s) => s.ms)).toEqual([DAEMON_CALL_TIMEOUT_MS]);
    expect(h.sent).toHaveLength(1);
    expect(h.lines).toEqual(['observe dropped (timeout): family=search status=200']);
    expect(h.lines.join('\n')).not.toMatch(/5:10:60|3:5:60|POESESSID|x-rate-limit/u);
  });

  it('a daemon that is down is dropped once, never retried', async () => {
    await writePairing({ origin: DAEMON, token: TOKEN });
    const h = harness('refuse');

    await onTradeHeaders(event({ statusCode: 429, responseHeaders: PACED }), h.deps);

    expect(h.sent).toHaveLength(1);
    expect(h.lines).toEqual(['observe dropped (down): family=search status=429']);
  });

  it('the event filter names exactly the three API patterns of S32 R2', () => {
    expect(TRADE_API_URLS).toEqual([
      `${GGG}/api/trade/*`,
      `${GGG}/api/trade2/*`,
      `${GGG}/api/leagues*`,
    ]);
  });
});
