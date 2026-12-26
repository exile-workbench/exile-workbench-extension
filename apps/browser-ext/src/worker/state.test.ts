// @layer unit. S32 R8, data: the pairing, the pending pairing and the leagues read from WXT's in-memory browser storage through strict parsers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  clearPairing,
  clearPending,
  onPendingChanged,
  readTokenRefused,
  refusePairing,
  PENDING_PAIRING_TTL_MS,
  readLeagues,
  readPairing,
  readPending,
  writeLeagues,
  writePairing,
  writePending,
} from './state.ts';

const TOKEN = 'ab'.repeat(32);
const ORIGIN = 'http://127.0.0.1:17860';

describe('pairing state', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('readPairing parses ew.pairing with the strict schema, a malformed value reads unpaired, and a pending pairing past its expiresAt reads absent', async () => {
    expect(await readPairing()).toBeNull();

    await writePairing({ origin: ORIGIN, token: TOKEN });
    expect(await browser.storage.local.get('ew.pairing')).toEqual({
      'ew.pairing': { origin: ORIGIN, token: TOKEN },
    });
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });

    const malformed: readonly unknown[] = [
      { origin: ORIGIN, token: TOKEN, extra: 1 },
      { origin: ORIGIN, token: TOKEN.toUpperCase() },
      { origin: ORIGIN, token: TOKEN.slice(1) },
      { origin: 'http://localhost:17860', token: TOKEN },
      { origin: 'http://127.0.0.1:17860/', token: TOKEN },
      { origin: 'https://127.0.0.1:17860', token: TOKEN },
      { origin: 'http://evil.test:17860', token: TOKEN },
      { token: TOKEN },
      'text',
      [ORIGIN, TOKEN],
      null,
    ];
    for (const value of malformed) {
      await browser.storage.local.set({ 'ew.pairing': value });
      expect(await readPairing()).toBeNull();
    }

    await writePending({ origin: ORIGIN, token: TOKEN }, 1_000);
    expect(PENDING_PAIRING_TTL_MS).toBe(120_000);
    expect(await browser.storage.session.get('ew.pairing.pending')).toEqual({
      'ew.pairing.pending': { origin: ORIGIN, token: TOKEN, expiresAt: 121_000 },
    });
    expect(await browser.storage.local.get('ew.pairing.pending')).toEqual({});
    expect(await readPending(1_000)).toEqual({ origin: ORIGIN, token: TOKEN, expiresAt: 121_000 });
    expect(await readPending(120_999)).toEqual({
      origin: ORIGIN,
      token: TOKEN,
      expiresAt: 121_000,
    });
    expect(await readPending(121_000)).toBeNull();

    await browser.storage.session.set({
      'ew.pairing.pending': { origin: ORIGIN, token: TOKEN, expiresAt: '121000' },
    });
    expect(await readPending(1_000)).toBeNull();
  });

  it('clearPairing and clearPending remove only their own key', async () => {
    await writePairing({ origin: ORIGIN, token: TOKEN });
    await writePending({ origin: 'http://127.0.0.1:4000', token: TOKEN }, 0);

    await clearPending();
    expect(await readPending(0)).toBeNull();
    expect(await readPairing()).toEqual({ origin: ORIGIN, token: TOKEN });

    await writePending({ origin: 'http://127.0.0.1:4000', token: TOKEN }, 0);
    await clearPairing();
    expect(await readPairing()).toBeNull();
    expect(await readPending(0)).toEqual({
      origin: 'http://127.0.0.1:4000',
      token: TOKEN,
      expiresAt: 120_000,
    });
  });

  it('a refused pairing is remembered until the extension is paired again or unpaired by its user', async () => {
    const pairing = { origin: ORIGIN, token: TOKEN };
    await writePairing(pairing);
    expect(await readTokenRefused()).toBe(false);

    await refusePairing();
    expect([await readPairing(), await readTokenRefused()]).toEqual([null, true]);
    await writePairing(pairing);
    expect(await readTokenRefused()).toBe(false);

    await refusePairing();
    await clearPairing();
    expect(await readTokenRefused()).toBe(false);
  });

  it('readPending that read an expired entry keeps a newer one written before its delete', async () => {
    await writePending({ origin: 'http://127.0.0.1:4000', token: TOKEN }, 0);

    // The read starts on the expired entry; the newer pair is written while it is in flight, before its delete.
    const read = readPending(130_000);
    await writePending({ origin: ORIGIN, token: TOKEN }, 125_000);

    expect(await read).toBeNull();
    expect(await browser.storage.session.get('ew.pairing.pending')).toEqual({
      'ew.pairing.pending': { origin: ORIGIN, token: TOKEN, expiresAt: 245_000 },
    });
  });

  it('onPendingChanged hears a pending write and clear, never a pairing or leagues write', async () => {
    const heard: string[] = [];
    onPendingChanged(() => {
      heard.push('pending');
    });

    await writePending({ origin: ORIGIN, token: TOKEN }, 0);
    await writePairing({ origin: ORIGIN, token: TOKEN });
    await writeLeagues({ poe1: 'Standard', poe2: 'Standard' });
    await clearPending();

    await vi.waitFor(() => {
      expect(heard).toEqual(['pending', 'pending']);
    });
  });

  it('readPending deletes an expired entry from storage, and keeps one that has not expired', async () => {
    await writePending({ origin: ORIGIN, token: TOKEN }, 0);

    expect(await readPending(119_999)).not.toBeNull();
    expect(await browser.storage.session.get('ew.pairing.pending')).not.toEqual({});

    expect(await readPending(120_000)).toBeNull();
    expect(await browser.storage.session.get('ew.pairing.pending')).toEqual({});
  });

  it('a newer writePending replaces the older one', async () => {
    await writePending({ origin: 'http://127.0.0.1:4000', token: TOKEN }, 0);
    await writePending({ origin: ORIGIN, token: 'cd'.repeat(32) }, 50_000);

    expect(await readPending(60_000)).toEqual({
      origin: ORIGIN,
      token: 'cd'.repeat(32),
      expiresAt: 170_000,
    });
  });

  it('writePairing and writePending refuse a value the strict schema would not read back, naming the key and never the token', async () => {
    const badToken = 'zz'.repeat(32);
    const refused = await writePairing({ origin: ORIGIN, token: badToken }).then(
      () => null,
      (e: unknown) => e,
    );

    expect(refused).toBeInstanceOf(Error);
    expect(String(refused)).toContain('ew.pairing');
    expect(String(refused)).not.toContain(badToken);
    await expect(writePairing({ origin: 'http://evil.test:1', token: TOKEN })).rejects.toThrow(
      'ew.pairing',
    );
    await expect(writePending({ origin: ORIGIN, token: 'short' }, 0)).rejects.toThrow(
      'ew.pairing.pending',
    );
    expect(await browser.storage.local.get(null)).toEqual({});
    expect(await browser.storage.session.get(null)).toEqual({});
  });

  it('readLeagues and writeLeagues keep the last { poe1, poe2 } in ew.leagues', async () => {
    expect(await readLeagues()).toBeNull();

    await writeLeagues({ poe1: '', poe2: 'Rise of the Abyssal' });
    expect(await browser.storage.local.get('ew.leagues')).toEqual({
      'ew.leagues': { poe1: '', poe2: 'Rise of the Abyssal' },
    });
    expect(await readLeagues()).toEqual({ poe1: '', poe2: 'Rise of the Abyssal' });

    await browser.storage.local.set({ 'ew.leagues': { poe1: 'Standard' } });
    expect(await readLeagues()).toBeNull();
    await browser.storage.local.set({ 'ew.leagues': { poe1: 'a', poe2: 'b', poe3: 'c' } });
    expect(await readLeagues()).toBeNull();
  });
});
