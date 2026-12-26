// S33 Task 1 (D-S33-6, R20): checkSources, the check a game-data build runs before using the recorded sources (`sources/`, tracked in git): each listed file present and equal to its sha256 in `sources.sha256.json`.
import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** File name in the sources folder -> its recorded sha256 (lower-case hex), the shape of `sources.sha256.json`. */
export type SourceHashes = Readonly<Record<string, string>>;

/** Reads a whole file; `undefined` when it does not exist. The build passes the fs adapter's read, a test a fake. */
export type ReadBytes = (path: string) => Uint8Array | undefined;

/** `ok`, or the absent files (checked first), or the files whose bytes differ from the list; names sorted. */
export type SourcesCheck =
  'ok' | { readonly missing: readonly string[] } | { readonly changed: readonly string[] };

/** The lower-case hex sha256 of `data`. */
export const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** Checks every file `expected` lists under `dir`; a build answers "did not run" on anything but `ok`. */
export const checkSources = (
  dir: string,
  expected: SourceHashes,
  read: ReadBytes,
): SourcesCheck => {
  const names = Object.keys(expected).toSorted((a, b) => Number(a > b) - Number(a < b));
  if (names.length === 0) {
    throw new Error(
      'checkSources: no source file listed. Fix: pass the entries of sources.sha256.json.',
    );
  }
  const found = names.map((name) => ({ name, data: read(join(dir, name)) }));
  const missing = found.filter((f) => f.data === undefined).map((f) => f.name);
  const changed = found
    .filter((f) => f.data !== undefined && sha256(f.data) !== expected[f.name])
    .map((f) => f.name);
  // Missing wins: a changed file next to an absent one is not worth hashing about.
  let result: SourcesCheck = 'ok';
  if (changed.length > 0) {
    result = { changed };
  }
  if (missing.length > 0) {
    result = { missing };
  }
  return result;
};
