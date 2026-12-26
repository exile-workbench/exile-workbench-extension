// The Hub's pair message (S32 R7): a loopback origin and a strict message, the daemon proved by /status and the token by /bank/identities, then only a pending pairing the user confirms in the popup.
import { parseWith } from '@exile-workbench/contracts';
import { PairMessageSchema } from '@exile-workbench/contracts/browser-ext';
import type { PairAnswer, PairRefusal } from '@exile-workbench/contracts/browser-ext';
import type { DaemonClient } from './daemon-client.ts';
import { writePending } from './state.ts';

export type PairDeps = {
  readonly client: Pick<DaemonClient, 'status' | 'identities'>;
  /** Wall-clock ms for the pending pairing's `expiresAt`, the same clock the popup reads it with. */
  readonly now: () => number;
  /** One debug line per refusal; it never holds the token. */
  readonly log: (line: string) => void;
};

/** What the worker knows of an external message's sender: only its origin is trusted (R7). */
export type PairSender = { readonly origin?: string | undefined };

// The Hub's own pages, on either loopback name; the port is read, the host is never reused.
const HUB_ORIGIN = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})$/u;

// Both reads go to 127.0.0.1 whatever loopback name the page used (R7), so the stored origin is the one state.ts accepts.
const daemonOrigin = (origin: string | undefined): string | null => {
  const port = origin === undefined ? undefined : HUB_ORIGIN.exec(origin)?.[1];
  return port === undefined ? null : `http://127.0.0.1:${port}`;
};

const statusRefusal = async (
  client: PairDeps['client'],
  origin: string,
): Promise<PairRefusal | null> => {
  const outcome = await client.status(origin);
  switch (outcome.kind) {
    case 'up':
      return null;
    case 'not-daemon':
    case 'down':
      return 'no-daemon';
    case 'timeout':
      return 'timeout';
  }
};

const identitiesRefusal = async (
  client: PairDeps['client'],
  origin: string,
  token: string,
): Promise<PairRefusal | null> => {
  const outcome = await client.identities(origin, token);
  switch (outcome.kind) {
    case 'ok':
      return null;
    // R7 asks for a 200: a 401 or any other answer leaves the token unproven.
    case 'unpaired':
    case 'refused':
      return 'token-refused';
    case 'not-daemon':
    case 'down':
      return 'no-daemon';
    case 'timeout':
      return 'timeout';
  }
};

// The first refusal of the four steps, in order; each later step runs only when the earlier ones passed.
const refusalOf = async (
  message: unknown,
  sender: PairSender,
  deps: PairDeps,
): Promise<PairRefusal | { readonly origin: string; readonly token: string }> => {
  const origin = daemonOrigin(sender.origin);
  if (origin === null) {
    return 'foreign-origin';
  }
  const parsed = parseWith(PairMessageSchema, 'PairMessage', message);
  if (!parsed.ok) {
    return 'bad-message';
  }
  const { token } = parsed.value;
  return (
    (await statusRefusal(deps.client, origin)) ??
    (await identitiesRefusal(deps.client, origin, token)) ?? { origin, token }
  );
};

/**
 * Answers the Hub's `pair` message from `chrome.runtime.onMessageExternal`. A refusal writes nothing; success writes
 * only `ew.pairing.pending` (a newer pair replaces it), never `ew.pairing`: the popup's Confirm does (R7, R16).
 * The answer never carries the token. A storage refusal of the pending write answers `storage-failed`.
 */
export const handlePair = async (
  message: unknown,
  sender: PairSender,
  deps: PairDeps,
): Promise<PairAnswer> => {
  const result = await refusalOf(message, sender, deps);
  if (typeof result === 'string') {
    deps.log(`pair refused: ${result}`);
    return { ok: false, reason: result };
  }
  // A refused write is an answer the Hub shows, not a failure of the handler.
  return await writePending(result, deps.now()).then(
    (): PairAnswer => ({ ok: true }),
    (): PairAnswer => {
      deps.log('pair refused: storage-failed');
      return { ok: false, reason: 'storage-failed' };
    },
  );
};
