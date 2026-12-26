// @layer unit. S32 R8, R12, AC7, AC13: the daemon client over a fake fetch and a hand-driven deadline clock; the pairing lives in WXT's in-memory storage.
import type { Status } from '@exile-workbench/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  createDaemonClient,
  DAEMON_CALL_TIMEOUT_MS,
  type DaemonClientDeps,
} from './daemon-client.ts';
import { readPairing, writePairing } from './state.ts';
import { fakeDeadlines } from '../../test/fake-deadlines.ts';

const TOKEN = 'ab'.repeat(32);
const ORIGIN = 'http://127.0.0.1:17860';
const PACING = { 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '1:10:0' } as const;

type Call = {
  readonly url: string;
  readonly method: string;
  readonly token: string | null;
  readonly contentType: string | null;
  readonly body: string | null;
  readonly signal: AbortSignal | null;
};

type Answer = { readonly status: number; readonly body: string } | 'hang' | 'refuse';

// A fetch that records each call and answers from the queue; 'hang' never answers until its signal aborts.
const fakeFetch = (answers: Answer[]) => {
  const calls: Call[] = [];
  const fetch: DaemonClientDeps['fetch'] = async (input, init) => {
    const headers = new Headers(init?.headers);
    const signal = init?.signal ?? null;
    calls.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method ?? 'GET',
      token: headers.get('x-apt-token'),
      contentType: headers.get('content-type'),
      body: typeof init?.body === 'string' ? init.body : null,
      signal,
    });
    const answer = answers.shift() ?? 'refuse';
    if (answer === 'refuse') {
      throw new TypeError('Failed to fetch');
    }
    if (answer === 'hang') {
      return await new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
        });
      });
    }
    return new Response(answer.body, { status: answer.status });
  };
  return { fetch, calls };
};

const status = (): Status => ({
  ok: true,
  version: '0.1.0',
  revision: '1638d16',
  protocol: 1,
  uptimeMs: 360_000,
  ready: true,
  config: { port: 17860, poe2League: 'Standard', poe1League: '', accountName: '' },
  session: true,
  store: null,
  modules: [],
  workers: [],
  ninja: null,
  liquidity: null,
  budget: null,
  paused: null,
  game: { running: null, reportedAtMs: null },
  contracts: { violations: {} },
});

const OBSERVE = { family: 'search', origin: 'browser', status: 200, headers: PACING } as const;

const setup = (answers: Answer[]) => {
  const fetch = fakeFetch(answers);
  const clock = fakeDeadlines();
  const lines: string[] = [];
  const deps: DaemonClientDeps = {
    fetch: fetch.fetch,
    deadline: clock.deadline,
    log: (line) => {
      lines.push(line);
    },
  };
  return { ...fetch, clock, lines, deps };
};

// Lets the client's awaited storage reads and the fake fetch settle without any timer.
const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) {
    await Promise.resolve();
  }
};

describe('daemon client', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('a 401 on any call removes ew.pairing and answers unpaired, and a second call after a simulated worker restart reads the stored pairing again', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup([
      { status: 200, body: '{"ok":true,"observed":true,"burned":1}' },
      { status: 200, body: '{"ok":true,"observed":true,"burned":2}' },
      { status: 401, body: '{"error":"unauthorized"}' },
    ]);

    expect(await createDaemonClient(world.deps).observe(OBSERVE)).toEqual({ kind: 'sent' });
    // A worker restart: a new client, nothing carried over but storage.
    const restarted = createDaemonClient(world.deps);
    expect(await restarted.observe(OBSERVE)).toEqual({ kind: 'sent' });
    expect(world.calls.map((c) => [c.method, c.url, c.token])).toEqual([
      ['POST', `${ORIGIN}/bank/observe`, TOKEN],
      ['POST', `${ORIGIN}/bank/observe`, TOKEN],
    ]);
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });

    expect(await restarted.observe(OBSERVE)).toEqual({ kind: 'unpaired' });
    expect(await readPairing()).toBeNull();
    expect(await restarted.observe(OBSERVE)).toEqual({ kind: 'unpaired' });
    expect(world.calls).toHaveLength(3);
    expect(world.lines.join('\n')).not.toContain(TOKEN);
  });

  it('a 401 on identities with the stored token removes ew.pairing; a 401 on another token leaves it', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const other = 'cd'.repeat(32);
    const world = setup([
      { status: 401, body: '' },
      { status: 401, body: '' },
    ]);
    const client = createDaemonClient(world.deps);

    expect(await client.identities('http://127.0.0.1:4000', other)).toEqual({ kind: 'unpaired' });
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });
    expect(await client.identities(ORIGIN, TOKEN)).toEqual({ kind: 'unpaired' });
    expect(await readPairing()).toBeNull();
    expect(world.calls.map((c) => [c.method, c.url, c.token])).toEqual([
      ['GET', 'http://127.0.0.1:4000/bank/identities', other],
      ['GET', `${ORIGIN}/bank/identities`, TOKEN],
    ]);
  });

  it('an observe to a server that never answers is dropped at 5000 ms on a fake clock with one debug line holding family and status and no header value', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup(['hang']);
    const client = createDaemonClient(world.deps);

    const outcome = client.observe({ ...OBSERVE, status: 429 });
    await settle();
    expect(world.calls).toHaveLength(1);
    expect(world.clock.requested).toEqual([DAEMON_CALL_TIMEOUT_MS]);
    expect(DAEMON_CALL_TIMEOUT_MS).toBe(5000);
    expect(world.calls[0]?.signal?.aborted).toBe(false);

    world.clock.advance(4999);
    await settle();
    expect(world.lines).toEqual([]);

    world.clock.advance(1);
    expect(await outcome).toEqual({ kind: 'timeout' });
    expect(world.lines).toEqual(['observe dropped (timeout): family=search status=429']);
    expect(world.calls).toHaveLength(1);
    const logged = world.lines.join('\n');
    for (const value of [...Object.values(PACING), TOKEN, ORIGIN]) {
      expect(logged).not.toContain(value);
    }
  });

  it('an observe sends the body as JSON with the stored token, and a daemon that is down is dropped once with one line and never retried', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup(['refuse']);
    const client = createDaemonClient(world.deps);

    expect(await client.observe(OBSERVE)).toEqual({ kind: 'down' });
    expect(
      world.calls.map(({ url, method, token, contentType, body }) => ({
        url,
        method,
        token,
        contentType,
        body,
      })),
    ).toEqual([
      {
        url: `${ORIGIN}/bank/observe`,
        method: 'POST',
        token: TOKEN,
        contentType: 'application/json',
        body: JSON.stringify(OBSERVE),
      },
    ]);
    expect(world.calls[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(world.lines).toEqual(['observe dropped (down): family=search status=200']);
  });

  it('unpaired, an observe sends nothing and logs nothing', async () => {
    const world = setup([]);

    expect(await createDaemonClient(world.deps).observe(OBSERVE)).toEqual({ kind: 'unpaired' });
    expect(world.calls).toEqual([]);
    expect(world.lines).toEqual([]);
  });

  it('an observe the daemon refuses with another status is dropped with one line naming the daemon status', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup([{ status: 400, body: '{"error":"too large"}' }]);

    expect(await createDaemonClient(world.deps).observe(OBSERVE)).toEqual({
      kind: 'refused',
      httpStatus: 400,
    });
    expect(world.lines).toEqual(['observe dropped (daemon 400): family=search status=200']);
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });
  });

  it('status reads the open route with no token, parses it with the contracts Status schema, and answers each failure as a value', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup([
      { status: 200, body: JSON.stringify(status()) },
      { status: 404, body: 'not found' },
      { status: 200, body: '{"ok":true}' },
      { status: 200, body: 'not json' },
      'refuse',
      'hang',
    ]);
    const client = createDaemonClient(world.deps);

    expect(await client.status(ORIGIN)).toEqual({ kind: 'up', status: status() });
    expect(await client.status(ORIGIN)).toEqual({ kind: 'not-daemon' });
    expect(await client.status(ORIGIN)).toEqual({ kind: 'not-daemon' });
    expect(await client.status(ORIGIN)).toEqual({ kind: 'not-daemon' });
    expect(await client.status(ORIGIN)).toEqual({ kind: 'down' });
    const hung = client.status(ORIGIN);
    await settle();
    world.clock.advance(DAEMON_CALL_TIMEOUT_MS);
    expect(await hung).toEqual({ kind: 'timeout' });

    expect(world.calls.every((c) => c.token === null && c.method === 'GET')).toBe(true);
    expect(world.calls[0]?.url).toBe(`${ORIGIN}/status`);
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });
  });

  it('identities answers ok on 200, refused on another status, down and timeout as values, and never calls an origin off 127.0.0.1', async () => {
    const world = setup([{ status: 200, body: '{}' }, { status: 500, body: '' }, 'refuse', 'hang']);
    const client = createDaemonClient(world.deps);

    expect(await client.identities(ORIGIN, TOKEN)).toEqual({ kind: 'ok' });
    expect(await client.identities(ORIGIN, TOKEN)).toEqual({ kind: 'refused', httpStatus: 500 });
    expect(await client.identities(ORIGIN, TOKEN)).toEqual({ kind: 'down' });
    const hung = client.identities(ORIGIN, TOKEN);
    await settle();
    world.clock.advance(DAEMON_CALL_TIMEOUT_MS);
    expect(await hung).toEqual({ kind: 'timeout' });

    for (const origin of ['http://evil.test:80', 'http://localhost:17860', 'https://127.0.0.1:1']) {
      expect(await client.identities(origin, TOKEN)).toEqual({ kind: 'not-daemon' });
      expect(await client.status(origin)).toEqual({ kind: 'not-daemon' });
    }
    expect(world.calls).toHaveLength(4);
    expect(world.clock.requested).toEqual([5000, 5000, 5000, 5000]);
  });
});

describe('daemon client ninja dense', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('reads GET /ninja/poe1/dense?league=<league> with the stored token; a 401 removes ew.pairing; unpaired sends nothing', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    const world = setup([{ status: 401, body: '' }]);
    const client = createDaemonClient(world.deps);

    expect(await client.ninjaDense('Hardcore Covens')).toEqual({
      kind: 'refused',
      httpStatus: 401,
    });
    expect(world.calls.map((c) => [c.method, c.url, c.token])).toEqual([
      ['GET', `${ORIGIN}/ninja/poe1/dense?league=Hardcore%20Covens`, TOKEN],
    ]);
    expect(await fakeBrowser.storage.local.get(null)).toEqual({ 'ew.tokenRefused': true });
    expect(await client.ninjaDense('Hardcore Covens')).toEqual({ kind: 'unpaired' });
    expect(world.calls).toHaveLength(1);
  });
});

describe('daemon client grant', () => {
  const PAIRING = { origin: ORIGIN, token: TOKEN } as const;
  const CLICK = { family: 'search', origin: 'browser-ext', priority: 'click' } as const;

  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('posts the click body as JSON with the token to /bank/grant and answers the parsed grant, a refusal with its waitMs, under the caller signal only', async () => {
    const world = setup([
      { status: 200, body: '{"granted":true}' },
      { status: 200, body: '{"granted":false,"waitMs":4200}' },
    ]);
    const client = createDaemonClient(world.deps);
    const signal = new AbortController().signal;

    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({
      kind: 'answer',
      answer: { granted: true },
    });
    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({
      kind: 'answer',
      answer: { granted: false, waitMs: 4200 },
    });
    expect(
      world.calls.map(({ url, method, token, contentType, body }) => ({
        url,
        method,
        token,
        contentType,
        body,
      })),
    ).toEqual(
      [0, 1].map(() => ({
        url: `${ORIGIN}/bank/grant`,
        method: 'POST',
        token: TOKEN,
        contentType: 'application/json',
        body: JSON.stringify(CLICK),
      })),
    );
    expect(world.calls.every((c) => c.signal === signal)).toBe(true);
    expect(world.clock.requested).toEqual([]);
  });

  it('a 401 removes the stored pairing and answers refused; a 500 and a 200 body the schema refuses answer refused and keep it; a refused connection answers down', async () => {
    await writePairing(PAIRING);
    const world = setup([
      { status: 500, body: '' },
      { status: 200, body: '{"granted":"yes"}' },
      'refuse',
      { status: 401, body: '{"error":"unauthorized"}' },
    ]);
    const client = createDaemonClient(world.deps);
    const signal = new AbortController().signal;

    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({
      kind: 'refused',
      httpStatus: 500,
    });
    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({
      kind: 'refused',
      httpStatus: 200,
    });
    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({ kind: 'down' });
    expect(await readPairing()).toEqual(PAIRING);
    expect(await client.grant(PAIRING, CLICK, signal)).toEqual({
      kind: 'refused',
      httpStatus: 401,
    });
    expect(await readPairing()).toBeNull();
    expect(world.lines.join('\n')).not.toContain(TOKEN);
  });

  it('a grant that never answers resolves timeout when the caller signal aborts, never rejecting', async () => {
    const world = setup(['hang']);
    const controller = new AbortController();

    const outcome = createDaemonClient(world.deps).grant(PAIRING, CLICK, controller.signal);
    await settle();
    controller.abort(new DOMException('timeout', 'TimeoutError'));

    expect(await outcome).toEqual({ kind: 'timeout' });
  });
});
