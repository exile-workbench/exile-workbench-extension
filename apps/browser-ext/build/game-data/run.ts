// The game-data step's composition root (S33 R20, AC18): wires the real disk into makeGameData for wxt.config.ts's build:before hook, so every `wxt build` (the package build and the e2e globalSetup) writes public/data/ first; a did-not-run outcome fails the build. Exports runGameData.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { makeGameData, requireGameData } from './make.ts';

export type RunGameDataOptions = {
  /** The extension package's root (WXT's `config.root`). */
  readonly appRoot: string;
  /** WXT's public folder: its `data/` is copied into the extension as-is. */
  readonly publicDir: string;
  readonly log: (line: string) => void;
};

/** Builds or skips public/data; throws (failing the build) when an input is missing or changed. */
export const runGameData = async (opts: RunGameDataOptions): Promise<void> => {
  const outcome = await makeGameData({
    repoRoot: resolve(opts.appRoot, '..', '..'),
    outDir: join(opts.publicDir, 'data'),
    log: opts.log,
    fs: {
      read: (path) => (existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined),
      write: async (path, text) => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
      },
    },
  });
  requireGameData(outcome);
};
