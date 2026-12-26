// S33 R8, R14: the PoE1 league the worker's page handlers use: the daemon's `/status` at the stored pairing's origin, and for the poe.ninja page the last leagues the popup kept when the daemon names none. Exports createLeagues.
import type { Game } from '@exile-workbench/contracts';
import type { StoredLeagues, StoredPairing } from '@exile-workbench/contracts/browser-ext';
import type { DaemonClient } from './daemon-client.ts';

export type LeagueDeps = {
  readonly status: DaemonClient['status'];
  /** `state.ts` `readPairing`. */
  readonly readPairing: () => Promise<StoredPairing | null>;
  /** `state.ts` `readLeagues`. */
  readonly readLeagues: () => Promise<StoredLeagues | null>;
};

export type Leagues = {
  /**
   * `config.poe1League` (PoE1, the default) or `config.poe2League` (S33 R12) of a daemon that answered (`''` when
   * unset); null when unpaired or the daemon did not answer. Rejects only when storage is unreadable: the caller
   * answers its own toast.
   */
  readonly daemon: (game?: Game) => Promise<string | null>;
  /** The daemon's league, else the kept one, else `''`; null when unpaired. Rejects only when storage is unreadable. */
  readonly poe1: () => Promise<string | null>;
};

export const createLeagues = (deps: LeagueDeps): Leagues => {
  const daemon = async (game: Game = 'poe1'): Promise<string | null> => {
    const pairing = await deps.readPairing();
    if (pairing === null) {
      return null;
    }
    const outcome = await deps.status(pairing.origin);
    if (outcome.kind !== 'up') {
      return null;
    }
    const { config } = outcome.status;
    return game === 'poe2' ? config.poe2League : (config.poe1League ?? '');
  };
  return {
    daemon,
    poe1: async () => {
      if ((await deps.readPairing()) === null) {
        return null;
      }
      const fromDaemon = await daemon();
      if (fromDaemon !== null && fromDaemon !== '') {
        return fromDaemon;
      }
      return (await deps.readLeagues())?.poe1 ?? '';
    },
  };
};
