// @layer unit. S33 Task 1 (D-S33-6, R20): the local game-data sources are checked against their recorded sha256 before a build uses them; a fake reader stands in for the disk.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSources, type ReadBytes } from './sources-check.ts';

const DIR = join('apps', 'browser-ext', 'build', 'game-data', 'sources');
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const sha256 = (text: string): string => createHash('sha256').update(bytes(text)).digest('hex');

// Two recorded files and their hashes, in the shape of `sources.sha256.json`.
const EXPECTED = {
  'game-items.json': sha256('{"a":1}'),
  'stats-fallback.json': sha256('{"b":2}'),
} as const;
const readerOver =
  (files: Readonly<Record<string, string>>): ReadBytes =>
  (path) => {
    const name = Object.keys(files).find((n) => join(DIR, n) === path);
    return name === undefined ? undefined : bytes(files[name] ?? '');
  };

describe('checkSources', () => {
  it('every listed file present with its recorded hash answers ok', () => {
    const read = readerOver({ 'game-items.json': '{"a":1}', 'stats-fallback.json': '{"b":2}' });

    expect(checkSources(DIR, EXPECTED, read)).toBe('ok');
  });

  it('an absent file is named in missing, sorted, before any hash is compared', () => {
    expect(checkSources(DIR, EXPECTED, readerOver({ 'game-items.json': 'changed bytes' }))).toEqual(
      {
        missing: ['stats-fallback.json'],
      },
    );
    expect(checkSources(DIR, EXPECTED, readerOver({}))).toEqual({
      missing: ['game-items.json', 'stats-fallback.json'],
    });
  });

  it('a present file whose bytes differ from the recorded hash is named in changed', () => {
    const read = readerOver({ 'game-items.json': '{"a":1}', 'stats-fallback.json': '{"b":3}' });

    expect(checkSources(DIR, EXPECTED, read)).toEqual({ changed: ['stats-fallback.json'] });
  });

  it('an empty list is a refusal, never ok: a build with nothing to check has not checked', () => {
    expect(() => checkSources(DIR, {}, readerOver({}))).toThrow(/no source file listed/u);
  });
});
