// The test side's disk for the game-data step (S33 Task 3, R20): repoRoot, onDisk, readRepoBytes and buildGameDataInMemory, so tests build the real tables through makeGameData (vendor/ and the tracked recorded sources), never through a second loader.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { appendFile, cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  makeGameData,
  requireGameData,
  VENDOR_FILES,
  type GameDataOutcome,
} from '../build/game-data/make.ts';
import type { ReadBytes } from '../build/game-data/sources-check.ts';

/** The repository root (absolute). */
export const repoRoot = (): string => fileURLToPath(new URL('../../../', import.meta.url));

/** True when the repo-relative file exists (a vendor/ submodule may be unfilled in a worktree). */
export const onDisk = (repoRel: string): boolean => existsSync(join(repoRoot(), repoRel));

/** True when every vendored file the game-data step reads is under `root`: the one gate of the real-data blocks. */
export const vendorFilled = (root: string = repoRoot()): boolean =>
  Object.values(VENDOR_FILES).every((path) => existsSync(join(root, path)));

const COPY_PREFIX = 'ew-sources-';

/** The temp folders copyRecordedSources left under the OS temp folder, by name. */
export const sourceCopiesLeft = (): readonly string[] =>
  readdirSync(tmpdir()).filter((name) => name.startsWith(COPY_PREFIX));

/** The whole file, or undefined when it does not exist. */
export const readRepoBytes: ReadBytes = (path) =>
  existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;

const SOURCES_DIR = 'apps/browser-ext/build/game-data/sources';
const SOURCES_LIST = 'apps/browser-ext/build/game-data/sources.sha256.json';

/** What a broken checkout lacks: one recorded source deleted, or one byte appended to it. */
export type SourcesDamage = { readonly drop: string } | { readonly appendTo: string };

export type SourcesCopy = {
  /** A temp repo root holding only the recorded sources folder and its sha256 list, the damage applied. */
  readonly root: string;
  readonly remove: () => Promise<void>;
};

/** Copies the tracked recorded sources into a temp repo root and damages the copy; the checkout is never touched. */
export const copyRecordedSources = async (damage: SourcesDamage): Promise<SourcesCopy> => {
  const root = await mkdtemp(join(tmpdir(), COPY_PREFIX));
  const remove = async (): Promise<void> => {
    await rm(root, { recursive: true, force: true });
  };
  try {
    await cp(join(repoRoot(), SOURCES_DIR), join(root, SOURCES_DIR), { recursive: true });
    await cp(join(repoRoot(), SOURCES_LIST), join(root, SOURCES_LIST));
    await ('drop' in damage
      ? rm(join(root, SOURCES_DIR, damage.drop))
      : appendFile(join(root, SOURCES_DIR, damage.appendTo), ' '));
  } catch (error) {
    await remove();
    throw error;
  }
  return { root, remove };
};

export type InMemoryGameData = {
  readonly outcome: GameDataOutcome;
  /** An output file's text by its name in `data/` (`stats.json`), or undefined when it was not written. */
  readonly output: (name: string) => string | undefined;
  /** Runs the step again over the same disk and the same written outputs. */
  readonly again: () => Promise<GameDataOutcome>;
};

/**
 * Runs makeGameData over the repo at `root` (the real one by default) with every write kept in memory: nothing lands
 * on disk. A did-not-run (a recorded source missing or changed, a vendor file missing) throws naming the files, as the
 * extension build does, so every suite on the real tables fails on a broken checkout instead of skipping.
 */
export const buildGameDataInMemory = async (
  root: string = repoRoot(),
): Promise<InMemoryGameData> => {
  const written = new Map<string, string>();
  const outDir = join(root, 'apps', 'browser-ext', 'in-memory-data');
  const run = async (): Promise<GameDataOutcome> =>
    await makeGameData({
      repoRoot: root,
      outDir,
      log: () => undefined,
      fs: {
        read: (path) => {
          const text = written.get(path);
          return text === undefined ? readRepoBytes(path) : new TextEncoder().encode(text);
        },
        write: async (path, text) => {
          written.set(path, text);
          await Promise.resolve();
        },
      },
    });
  const outcome = requireGameData(await run());
  return { outcome, output: (name) => written.get(join(outDir, name)), again: run };
};
