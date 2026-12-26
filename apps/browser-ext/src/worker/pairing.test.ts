// @layer unit. S32 R7, AC6: the pairing handler over the real daemon client, a fake fetch, a hand-driven deadline clock and WXT's in-memory storage.
import type { Status } from '@exile-workbench/contracts';
import type { PairAnswer } from '@exile-workbench/contracts/browser-ext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createDaemonClient, type DaemonClientDeps } from './daemon-client.ts';
import { handlePair, type PairDeps } from './pairing.ts';
import { readPairing, readPending, writePairing } from './state.ts';

const TOKEN = 'ab'.repeat(32);
const OTHER = 'cd'.repeat(32);
const PORT = 17860;
const DAEMON = `http://127.0.0.1:${String(PORT)}`;
const START = 1_000_000;
const STORED = { origin: 'http://127.0.0.1:4000', token: OTHER } as const;

type Answer = { readonly status: number; readonly body: string } | 'hang' | 'refuse';
type Routes = { readonly status: Answer; readonly identities: Answer };

const status = (): Status => ({
  ok: true,
  version: '0.1.0',
  revision: '1638d16',
  protocol: 1,
  uptimeMs: 360_000,
  ready: true,
  config: { port: PORT, poe2League: 'Standard', poe1League: '', accountName: '' },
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

const UP = { status: 200, body: JSON.stringify(status()) } as const satisfies Answer;
const OK = { status: 200, body: '[]' } as const satisfies Answer;

// A world: a fetch answering per route, a deadline clock moved by hand, a wall clock for expiresAt, the log lines.
const setup = (routes: Routes) => {
  const calls: { readonly url: string; readonly token: string | null }[] = [];
  const pending: { readonly at: number; readonly controller: AbortController }[] = [];
  let elapsed = 0;
  const lines: string[] = [];
  const fetch: DaemonClientDeps['fetch'] = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const signal = init?.signal ?? null;
    calls.push({ url, token: new Headers(init?.headers).get('x-apt-token') });
    const answer = url.endsWith('/status') ? routes.status : routes.identities;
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
    return new Response(answer.body, { status: answer.status });
  };
  const log = (line: string): void => {
    lines.push(line);
  };
  const client = createDaemonClient({
    fetch,
    deadline: (ms) => {
      const controller = new AbortController();
      pending.push({ at: elapsed + ms, controller });
      return controller.signal;
    },
    log,
  });
  const deps: PairDeps = { client, now: () => START + elapsed, log };
  const advance = (ms: number): void => {
    elapsed += ms;
    for (const entry of pending) {
      if (entry.at <= elapsed && !entry.controller.signal.aborted) {
        entry.controller.abort(new DOMException('timeout', 'TimeoutError'));
      }
    }
  };
  return { calls, lines, deps, advance };
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) {
    await Promise.resolve();
  }
};

const storageSnapshot = async () => ({
  local: await browser.storage.local.get(null),
  session: await browser.storage.session.get(null),
  sync: await browser.storage.sync.get(null),
});

const pair = (token: string = TOKEN): unknown => ({ kind: 'pair', token });
const from = (origin: string | undefined) => (origin === undefined ? {} : { origin });

// The answer, the log and storage.sync hold no token.
const expectNoToken = async (answer: PairAnswer, lines: readonly string[]): Promise<void> => {
  expect(JSON.stringify(answer)).not.toContain(TOKEN);
  expect(lines.join('\n')).not.toContain(TOKEN);
  expect(JSON.stringify(await browser.storage.sync.get(null))).not.toContain(TOKEN);
};

describe('pairing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  beforeEach(async () => {
    fakeBrowser.reset();
    await writePairing(STORED);
  });

  it('(a) http://example.test answers foreign-origin and writes nothing', async () => {
    const before = await storageSnapshot();
    const origins = [
      'http://example.test',
      'https://127.0.0.1:17860',
      'http://127.0.0.1',
      'http://127.0.0.1.example.test:17860',
      'http://127.0.0.1:17860.example.test',
      'http://localhost:17860/',
      'http://LOCALHOST:17860',
      'http://[::1]:17860',
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
      'null',
      undefined,
    ];
    for (const origin of origins) {
      const world = setup({ status: UP, identities: OK });
      const answer = await handlePair(pair(), from(origin), world.deps);
      expect(answer).toEqual({ ok: false, reason: 'foreign-origin' });
      expect(world.calls).toEqual([]);
      await expectNoToken(answer, world.lines);
    }
    expect(await storageSnapshot()).toEqual(before);
  });

  it('(b) an extra member answers bad-message and writes nothing', async () => {
    const before = await storageSnapshot();
    const messages: unknown[] = [
      { kind: 'pair', token: 'x', y: 1 },
      { kind: 'pair', token: TOKEN, y: 1 },
      { kind: 'pair', token: 'x' },
      { kind: 'pair', token: TOKEN.toUpperCase() },
      { kind: 'pair' },
      { kind: 'hello', token: TOKEN },
      { token: TOKEN },
      [TOKEN],
      TOKEN,
      null,
      undefined,
    ];
    for (const message of messages) {
      const world = setup({ status: UP, identities: OK });
      const answer = await handlePair(message, from(DAEMON), world.deps);
      expect(answer).toEqual({ ok: false, reason: 'bad-message' });
      expect(world.calls).toEqual([]);
      await expectNoToken(answer, world.lines);
    }
    expect(await storageSnapshot()).toEqual(before);
  });

  it('(c) a /status 404 answers no-daemon, so does a body Status refuses or a refused connection, and nothing is written', async () => {
    const before = await storageSnapshot();
    const statuses: Answer[] = [
      { status: 404, body: 'not found' },
      { status: 200, body: '{"ok":true}' },
      'refuse',
    ];
    for (const answerOfStatus of statuses) {
      const world = setup({ status: answerOfStatus, identities: OK });
      const answer = await handlePair(pair(), from(DAEMON), world.deps);
      expect(answer).toEqual({ ok: false, reason: 'no-daemon' });
      expect(world.calls).toEqual([{ url: `${DAEMON}/status`, token: null }]);
      await expectNoToken(answer, world.lines);
    }
    expect(await storageSnapshot()).toEqual(before);
  });

  it('(d) a 401 on /bank/identities answers token-refused and writes nothing', async () => {
    const before = await storageSnapshot();
    const world = setup({ status: UP, identities: { status: 401, body: '' } });
    const answer = await handlePair(pair(), from(DAEMON), world.deps);
    expect(answer).toEqual({ ok: false, reason: 'token-refused' });
    expect(world.calls).toEqual([
      { url: `${DAEMON}/status`, token: null },
      { url: `${DAEMON}/bank/identities`, token: TOKEN },
    ]);
    expect(await storageSnapshot()).toEqual(before);
    await expectNoToken(answer, world.lines);
  });

  it('(e) a /status that never answers answers timeout at 5000 ms on a fake clock and writes nothing; so does /bank/identities', async () => {
    const before = await storageSnapshot();
    const hungStatus = setup({ status: 'hang', identities: OK });
    const answers: PairAnswer[] = [];
    const running = handlePair(pair(), from(DAEMON), hungStatus.deps).then((a) => {
      answers.push(a);
      return a;
    });
    await settle();
    hungStatus.advance(4999);
    await settle();
    expect(answers).toEqual([]);
    hungStatus.advance(1);
    expect(await running).toEqual({ ok: false, reason: 'timeout' });
    expect(hungStatus.calls.map((c) => c.url)).toEqual([`${DAEMON}/status`]);

    const hungIdentities = setup({ status: UP, identities: 'hang' });
    const second = handlePair(pair(), from(DAEMON), hungIdentities.deps);
    await settle();
    hungIdentities.advance(5000);
    expect(await second).toEqual({ ok: false, reason: 'timeout' });
    expect(await storageSnapshot()).toEqual(before);
  });

  it('(f) a valid pair answers ok true, writes the pending pairing with expiresAt now plus 120000, leaves ew.pairing unchanged, and the pending entry reads absent at 120000 ms', async () => {
    const world = setup({ status: UP, identities: OK });
    const answer = await handlePair(pair(), from(DAEMON), world.deps);
    expect(answer).toEqual({ ok: true });
    expect(await browser.storage.session.get(null)).toEqual({
      'ew.pairing.pending': { origin: DAEMON, token: TOKEN, expiresAt: START + 120_000 },
    });
    expect(await readPairing()).toEqual(STORED);
    expect(await readPending(START + 119_999)).toEqual({
      origin: DAEMON,
      token: TOKEN,
      expiresAt: START + 120_000,
    });
    expect(await readPending(START + 120_000)).toBeNull();
    await expectNoToken(answer, world.lines);
  });

  it('a localhost:<port> sender is read and stored as http://127.0.0.1:<port>', async () => {
    const world = setup({ status: UP, identities: OK });
    const answer = await handlePair(pair(), from(`http://localhost:${String(PORT)}`), world.deps);
    expect(answer).toEqual({ ok: true });
    expect(world.calls.map((c) => c.url)).toEqual([
      `${DAEMON}/status`,
      `${DAEMON}/bank/identities`,
    ]);
    expect((await readPending(START))?.origin).toBe(DAEMON);
  });

  it('a newer valid pair replaces the pending one', async () => {
    const first = setup({ status: UP, identities: OK });
    expect(await handlePair(pair(), from(DAEMON), first.deps)).toEqual({ ok: true });
    const second = setup({ status: UP, identities: OK });
    second.advance(60_000);
    expect(await handlePair(pair(OTHER), from('http://127.0.0.1:5000'), second.deps)).toEqual({
      ok: true,
    });
    expect(await readPending(START + 60_000)).toEqual({
      origin: 'http://127.0.0.1:5000',
      token: OTHER,
      expiresAt: START + 180_000,
    });
    expect(await readPairing()).toEqual(STORED);
  });

  it('a proven pair whose pending write the storage refuses answers storage-failed and leaves ew.pairing as it was', async () => {
    const { deps, lines } = setup({ status: UP, identities: OK });
    const refused = vi
      .spyOn(fakeBrowser.storage.session, 'set')
      .mockRejectedValue(new Error('QUOTA_BYTES quota exceeded'));
    const answer = await handlePair(pair(), from(DAEMON), deps);
    expect(answer).toEqual({ ok: false, reason: 'storage-failed' });
    expect(refused).toHaveBeenCalledTimes(1);
    expect(await readPending(START)).toBeNull();
    expect(await readPairing()).toEqual(STORED);
    await expectNoToken(answer, lines);
  });
});
