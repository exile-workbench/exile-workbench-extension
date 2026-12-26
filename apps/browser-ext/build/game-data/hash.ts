// The inputs hash of the game-data step (R20, AC18): one sha256 over the format version and every input file's path and bytes (the vendored files' own bytes, so no submodule pin is read). Exports inputsHash.
import { createHash } from 'node:crypto';

/** Raised when an output's shape or a rule changes, so a build with unchanged inputs still rebuilds after a code change. */
const FORMAT_VERSION = 'game-data 6';

export type HashedFile = { readonly path: string; readonly bytes: Uint8Array };

/** Order-independent over `files` (sorted by path); each part is length-prefixed so two inputs never concatenate alike. */
export const inputsHash = (files: readonly HashedFile[]): string => {
  const hash = createHash('sha256');
  const part = (data: Uint8Array | string): void => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    hash.update(`${String(bytes.length)}:`);
    hash.update(bytes);
  };
  part(FORMAT_VERSION);
  for (const file of files.toSorted((a, b) => Number(a.path > b.path) - Number(a.path < b.path))) {
    part(file.path);
    part(file.bytes);
  }
  return hash.digest('hex');
};
