// @layer unit. S33 R8, R14: the worker's PoE1 league from the daemon's /status, then the kept leagues, never rejecting.
import type { Status } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { createLeagues, type LeagueDeps } from './league.ts';

const ORIGIN = 'http://127.0.0.1:17860';
const PAIRING = { origin: ORIGIN, token: 'ab'.repeat(32) } as const;

const statusWith = (poe1League: string | undefined): Status => ({
  ok: true,
  version: '0.1.0',
  revision: '1638d16',
  protocol: 1,
  uptimeMs: 360_000,
  ready: true,
  config: {
    port: 17860,
    poe2League: 'Standard',
    accountName: '',
    ...(poe1League === undefined ? {} : { poe1League }),
  },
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

const up = (poe1League: string | undefined): Awaited<ReturnType<LeagueDeps['status']>> => ({
  kind: 'up',
  status: statusWith(poe1League),
});

const deps = (over: Partial<LeagueDeps>): LeagueDeps => ({
  status: async () => await Promise.resolve(up('Mercenaries')),
  readPairing: async () => await Promise.resolve(PAIRING),
  readLeagues: async () => await Promise.resolve({ poe1: 'Phrecia', poe2: '' }),
  ...over,
});

describe('worker leagues', () => {
  it("the daemon's league asks /status at the pairing's origin; unset reads '', unpaired and down read null, an unreadable store rejects", async () => {
    const asked: string[] = [];
    const leagues = createLeagues(
      deps({
        status: async (origin) => {
          asked.push(origin);
          return await Promise.resolve(up('Mercenaries'));
        },
      }),
    );

    expect(await leagues.daemon()).toBe('Mercenaries');
    expect(asked).toEqual([ORIGIN]);
    expect(
      await createLeagues(
        deps({ status: async () => await Promise.resolve(up(undefined)) }),
      ).daemon(),
    ).toBe('');
    expect(
      await createLeagues(deps({ readPairing: async () => await Promise.resolve(null) })).daemon(),
    ).toBeNull();
    expect(
      await createLeagues(
        deps({ status: async () => await Promise.resolve({ kind: 'down' as const }) }),
      ).daemon(),
    ).toBeNull();
    await expect(
      createLeagues(
        deps({ readPairing: async () => await Promise.reject(new Error('storage')) }),
      ).daemon(),
    ).rejects.toThrow('storage');
  });

  it("poe1 is the daemon's league, else the kept one, else '', and null when unpaired", async () => {
    expect(await createLeagues(deps({})).poe1()).toBe('Mercenaries');
    expect(
      await createLeagues(deps({ readPairing: async () => await Promise.resolve(null) })).poe1(),
    ).toBeNull();
    expect(
      await createLeagues(deps({ status: async () => await Promise.resolve(up('')) })).poe1(),
    ).toBe('Phrecia');
    expect(
      await createLeagues(
        deps({
          status: async () => await Promise.resolve(up('')),
          readLeagues: async () => await Promise.resolve(null),
        }),
      ).poe1(),
    ).toBe('');
  });
});
