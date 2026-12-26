// The worker's client of the local daemon: every call bounded by a deadline, every failure a typed outcome, the token read from storage at call time and never logged.
import {
  BankGrantAnswerSchema,
  DaemonOriginSchema,
  NinjaPoe1DenseSchema,
  parseJson,
  StatusSchema,
} from '@exile-workbench/contracts';
import type {
  BankGrantRequest,
  BankObserveRequest,
  NinjaPoe1Dense,
  Status,
} from '@exile-workbench/contracts';
import type { StoredPairing } from '@exile-workbench/contracts/browser-ext';
import type { GrantOutcome } from './grant.ts';
import { readPairing, refusePairing } from './state.ts';

/** The bound of every daemon call but the grant. */
export const DAEMON_CALL_TIMEOUT_MS = 5000;

export type DaemonClientDeps = {
  readonly fetch: typeof globalThis.fetch;
  /** A signal that aborts after `ms`: `AbortSignal.timeout` in the worker, a hand-driven clock in tests. */
  readonly deadline: (ms: number) => AbortSignal;
  /** One debug line; it never holds a token, an origin or a header value. */
  readonly log: (line: string) => void;
};

/** A daemon that did not answer: a network error, or no answer within the bound. */
type Unreached = { readonly kind: 'down' } | { readonly kind: 'timeout' };

type StatusOutcome =
  | { readonly kind: 'up'; readonly status: Status }
  /** Not `http://127.0.0.1:<port>`, a non-200 answer, or a body the Status schema refuses. */
  | { readonly kind: 'not-daemon' }
  | Unreached;

type IdentitiesOutcome =
  | { readonly kind: 'ok' }
  /** 401: the token is refused; when it was the stored one, the pairing is removed. */
  | { readonly kind: 'unpaired' }
  | { readonly kind: 'refused'; readonly httpStatus: number }
  | { readonly kind: 'not-daemon' }
  | Unreached;

type ObserveOutcome =
  | { readonly kind: 'sent' }
  /** No pairing stored (nothing sent), or a 401 that removed it. */
  | { readonly kind: 'unpaired' }
  | { readonly kind: 'refused'; readonly httpStatus: number }
  /** The pairing could not be read from storage: nothing sent. */
  | { readonly kind: 'store-unreadable' }
  | Unreached;

/** The dense pass as the daemon answered it, or why there is none. */
export type DenseOutcome =
  | { readonly kind: 'read'; readonly dense: NinjaPoe1Dense }
  /** No pairing stored (nothing sent). */
  | { readonly kind: 'unpaired' }
  /** Any other HTTP answer (a 401 among them, which also removes the pairing), or a 200 the schema refused. */
  | { readonly kind: 'refused'; readonly httpStatus: number }
  | { readonly kind: 'store-unreadable' }
  | Unreached;

export type DaemonClient = {
  /** `GET /status`, the open route: no token is sent. */
  readonly status: (origin: string) => Promise<StatusOutcome>;
  /** `GET /bank/identities` with `token`: the pairing probe and a token check. */
  readonly identities: (origin: string, token: string) => Promise<IdentitiesOutcome>;
  /** `POST /bank/observe` to the stored pairing, never retried and never rejecting; the page never waits on it. */
  readonly observe: (body: BankObserveRequest) => Promise<ObserveOutcome>;
  /** `GET /ninja/poe1/dense?league=<league>` to the stored pairing with its token; never rejects. */
  readonly ninjaDense: (league: string) => Promise<DenseOutcome>;
  /**
   * `POST /bank/grant` to `pairing` with its token, bounded by the caller's `signal` (the grant's own 35000 ms,
   * not `DAEMON_CALL_TIMEOUT_MS`); a 401 also removes the pairing when it is the stored one. Never rejects.
   */
  readonly grant: (
    pairing: StoredPairing,
    body: BankGrantRequest,
    signal: AbortSignal,
  ) => Promise<GrantOutcome>;
};

type Reply =
  { readonly kind: 'answer'; readonly status: number; readonly text: string } | Unreached;
type Send = (url: string, init: RequestInit) => Promise<Reply>;
type SendUnder = (url: string, init: RequestInit, signal: AbortSignal) => Promise<Reply>;
type Log = DaemonClientDeps['log'];

const OK = 200;
const UNAUTHORIZED = 401;
const STORE_UNREADABLE = { kind: 'store-unreadable' } as const;

// One request under `signal`: the body is read under the same signal, any failure is a value. Chrome sends a worker's
// POST with `Origin: chrome-extension://<id>`, which the daemon allows, and its GET with no Origin.
const sendUnder =
  ({ fetch }: Pick<DaemonClientDeps, 'fetch'>): SendUnder =>
  async (url, init, signal) => {
    // `fetch` is called unbound: Chrome throws "Illegal invocation" when `this` is the deps object.
    try {
      const res = await fetch(url, { ...init, signal });
      return { kind: 'answer', status: res.status, text: await res.text() };
    } catch {
      // The error's text may name the URL; only its kind is kept.
      return signal.aborted ? { kind: 'timeout' } : { kind: 'down' };
    }
  };

// One request bounded by the client's own deadline.
const boundedSend =
  (deps: DaemonClientDeps): Send =>
  async (url, init) =>
    await sendUnder(deps)(url, init, deps.deadline(DAEMON_CALL_TIMEOUT_MS));

// A 401 removes the pairing only when it refused the stored token, so a pairing probe or a newer pairing survives.
// A storage failure here leaves the pairing; the next call meets the same 401 and tries again.
const dropPairingIf = async (token: string, log: Log): Promise<void> => {
  try {
    if ((await readPairing())?.token === token) {
      await refusePairing();
    }
  } catch {
    log('pairing removal failed: storage refused');
  }
};

const readStatus = async (send: Send, origin: string): Promise<StatusOutcome> => {
  if (!DaemonOriginSchema.safeParse(origin).success) {
    return { kind: 'not-daemon' };
  }
  const reply = await send(`${origin}/status`, { method: 'GET' });
  if (reply.kind !== 'answer') {
    return reply;
  }
  if (reply.status !== OK) {
    return { kind: 'not-daemon' };
  }
  const parsed = parseJson(reply.text, StatusSchema, 'Status');
  return parsed.ok ? { kind: 'up', status: parsed.value } : { kind: 'not-daemon' };
};

const readIdentities = async (
  { send, log }: { readonly send: Send; readonly log: Log },
  origin: string,
  token: string,
): Promise<IdentitiesOutcome> => {
  if (!DaemonOriginSchema.safeParse(origin).success) {
    return { kind: 'not-daemon' };
  }
  const reply = await send(`${origin}/bank/identities`, {
    method: 'GET',
    headers: { 'x-apt-token': token },
  });
  if (reply.kind !== 'answer') {
    return reply;
  }
  if (reply.status === UNAUTHORIZED) {
    await dropPairingIf(token, log);
    return { kind: 'unpaired' };
  }
  return reply.status === OK ? { kind: 'ok' } : { kind: 'refused', httpStatus: reply.status };
};

const postObserve = async (
  send: Send,
  log: Log,
  body: BankObserveRequest,
): Promise<ObserveOutcome> => {
  // Family and status only, never a header value.
  const event = `family=${body.family} status=${String(body.status)}`;
  let pairing;
  try {
    pairing = await readPairing();
  } catch {
    log(`observe dropped (storage unreadable): ${event}`);
    return STORE_UNREADABLE;
  }
  if (pairing === null) {
    return { kind: 'unpaired' };
  }
  const reply = await send(`${pairing.origin}/bank/observe`, {
    method: 'POST',
    headers: { 'x-apt-token': pairing.token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (reply.kind !== 'answer') {
    log(`observe dropped (${reply.kind}): ${event}`);
    return reply;
  }
  if (reply.status === UNAUTHORIZED) {
    await dropPairingIf(pairing.token, log);
    log(`observe dropped (token refused, pairing removed): ${event}`);
    return { kind: 'unpaired' };
  }
  if (reply.status !== OK) {
    log(`observe dropped (daemon ${String(reply.status)}): ${event}`);
    return { kind: 'refused', httpStatus: reply.status };
  }
  return { kind: 'sent' };
};

const postGrant = async (
  { send, log }: { readonly send: SendUnder; readonly log: Log },
  pairing: StoredPairing,
  { body, signal }: { readonly body: BankGrantRequest; readonly signal: AbortSignal },
): Promise<GrantOutcome> => {
  const reply = await send(
    `${pairing.origin}/bank/grant`,
    {
      method: 'POST',
      headers: { 'x-apt-token': pairing.token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    signal,
  );
  if (reply.kind !== 'answer') {
    return reply;
  }
  if (reply.status === UNAUTHORIZED) {
    await dropPairingIf(pairing.token, log);
    log('grant refused (token refused, pairing removed)');
    return { kind: 'refused', httpStatus: UNAUTHORIZED };
  }
  if (reply.status !== OK) {
    log(`grant refused (daemon ${String(reply.status)})`);
    return { kind: 'refused', httpStatus: reply.status };
  }
  const parsed = parseJson(reply.text, BankGrantAnswerSchema, 'BankGrantAnswer');
  return parsed.ok ? { kind: 'answer', answer: parsed.value } : { kind: 'refused', httpStatus: OK };
};

const readDense = async (send: Send, log: Log, league: string): Promise<DenseOutcome> => {
  let pairing;
  try {
    pairing = await readPairing();
  } catch {
    return STORE_UNREADABLE;
  }
  if (pairing === null) {
    return { kind: 'unpaired' };
  }
  const reply = await send(
    `${pairing.origin}/ninja/poe1/dense?league=${encodeURIComponent(league)}`,
    {
      method: 'GET',
      headers: { 'x-apt-token': pairing.token },
    },
  );
  if (reply.kind !== 'answer') {
    return reply;
  }
  if (reply.status === UNAUTHORIZED) {
    await dropPairingIf(pairing.token, log);
  }
  if (reply.status !== OK) {
    log(`ninja dense unread: daemon ${String(reply.status)}`);
    return { kind: 'refused', httpStatus: reply.status };
  }
  const parsed = parseJson(reply.text, NinjaPoe1DenseSchema, 'NinjaPoe1Dense');
  return parsed.ok ? { kind: 'read', dense: parsed.value } : { kind: 'refused', httpStatus: OK };
};

/** The daemon client of the stateless worker: each call reads what it needs from storage when it runs. */
export const createDaemonClient = (deps: DaemonClientDeps): DaemonClient => {
  const send = boundedSend(deps);
  return {
    status: async (origin) => await readStatus(send, origin),
    identities: async (origin, token) =>
      await readIdentities({ send, log: deps.log }, origin, token),
    observe: async (body) => await postObserve(send, deps.log, body),
    ninjaDense: async (league) => await readDense(send, deps.log, league),
    grant: async (pairing, body, signal) =>
      await postGrant({ send: sendUnder(deps), log: deps.log }, pairing, { body, signal }),
  };
};
