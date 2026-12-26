// The golden output of the old extension (fixtures/golden/CAPTURE.md) read beside its decoded build, and each golden target turned into the click the page reports (target and selects); shared by the resolver's test and the golden parity test.
import { readFixture } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import { undecoratedName } from '@exile-workbench/contracts/foulborn';
import type { PobBuild } from '@exile-workbench/contracts/browser-ext';
import { expect } from 'vitest';
import { decodePob } from '../src/lib/pob/decode.ts';
import { searchItemName } from '../src/lib/pob/item-name.ts';
import type { ClickTarget, PageSelect, Resolved } from '../src/lib/pob/targets.ts';
import { parsePobXml } from '../src/lib/pob/xml.ts';
import { resolveSettings } from '../src/lib/settings/settings.ts';

// The golden files are untrusted JSON to a test: read field by field, a missing one fails the read.
const readOwn = (value: object, key: string): unknown => {
  const own: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return own;
};
export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, key)
    ? readOwn(value, key)
    : undefined;
export const str = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new Error(`golden: expected a string, got ${typeof value}`);
  }
  return value;
};
export const num = (value: unknown): number => {
  if (typeof value !== 'number') {
    throw new Error(`golden: expected a number, got ${typeof value}`);
  }
  return value;
};
export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

export type GoldenEntry = {
  readonly kind: string;
  readonly target: unknown;
  readonly url: string | null;
  /** The parsed `q` of `url`, as the golden file holds it; null on a refusal. */
  readonly query: unknown;
  readonly itemName: string | null;
  readonly unmatched: readonly string[];
  /** The old extension's refusal message; null when it searched. */
  readonly error: string | null;
};

export const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;

/**
 * The golden query of a Foulborn unique as the trade site takes it (fixtures/golden/NOTES.md): the undecorated name
 * and `foulborn_item` true, last in `misc_filters`; any other query is answered as it came.
 */
export const foulbornSearch = (query: unknown): unknown => {
  const inner = field(query, 'query');
  const name = field(inner, 'name');
  if (!isObject(query) || !isObject(inner) || typeof name !== 'string') {
    return query;
  }
  const bare = undecoratedName(name);
  if (bare === name) {
    return query;
  }
  const filters = field(inner, 'filters');
  const misc = field(field(filters, 'misc_filters'), 'filters');
  const withFoulborn = {
    filters: { ...(isObject(misc) ? misc : {}), foulborn_item: { option: 'true' } },
  };
  return {
    ...query,
    query: {
      ...inner,
      name: bare,
      filters: { ...(isObject(filters) ? filters : {}), misc_filters: withFoulborn },
    },
  };
};

export type GoldenBuild = {
  readonly build: PobBuild;
  readonly league: string;
  readonly entries: readonly GoldenEntry[];
};

/** Build `n`'s code (line 1 of its `.pob.txt`; line 2 is provenance) decoded and parsed, with its golden file. */
export const loadGoldenBuild = async (n: number): Promise<GoldenBuild> => {
  const code =
    readFixture(`apps/browser-ext/test/fixtures/pobbin/build${String(n)}.pob.txt`).split('\n')[0] ??
    '';
  const xml = await decodePob(code);
  const build = xml.ok ? parsePobXml(xml.value) : null;
  const golden = parseJsonText(
    readFixture(`apps/browser-ext/test/fixtures/golden/build${String(n)}.golden.json`),
  );
  if (build?.ok !== true || !golden.ok) {
    throw new Error(`build ${String(n)} or its golden file does not read`);
  }
  const entries = list(field(golden.value, 'entries')).map((entry) => {
    const url = field(entry, 'url');
    const itemName = field(entry, 'itemName');
    const error = field(entry, 'error');
    return {
      kind: str(field(field(entry, 'target'), 'kind')),
      target: field(entry, 'target'),
      url: url === null ? null : str(url),
      query: field(entry, 'query'),
      itemName: itemName === null ? null : str(itemName),
      unmatched: list(field(entry, 'unmatched')).map(str),
      error: error === undefined ? null : str(error),
    };
  });
  return { build: build.value, league: str(field(golden.value, 'league')), entries };
};

// One select of the page, built the way the page reports it: the build's titles of one kind as options, `value`
// selected. `golden` is the option list the old extension saw at capture time: it must be that same list.
const selectOf = (titles: readonly string[], value: string, golden: unknown): PageSelect[] => {
  const goldenSelect = list(golden)[0];
  if (goldenSelect === undefined) {
    return [];
  }
  expect(list(field(goldenSelect, 'options')).map(str)).toEqual(titles);
  expect(str(field(goldenSelect, 'selected'))).toBe(value);
  return [{ name: 'select 1', value, options: titles }];
};

/** The click the page reports for a golden target: the target and the page's select of its kind. */
export const wireOf = (
  { build, entries }: GoldenBuild,
  entry: GoldenEntry,
): { readonly target: ClickTarget; readonly selects: PageSelect[] } => {
  const t = entry.target;
  const selects = field(t, 'selects');
  switch (entry.kind) {
    case 'slot':
      return {
        target: { slot: str(field(t, 'slot')) },
        selects: selectOf(
          build.itemSets.map((s) => s.title),
          str(field(t, 'set')),
          selects,
        ),
      };
    case 'socket': {
      const specIndex = num(field(t, 'specIndex'));
      // The capture clicked every allocated tree socket of a spec, after the item set's gear sockets (CAPTURE.md):
      // the last index of a spec is the page's socket count less one.
      const socketCount =
        Math.max(
          ...entries
            .filter((e) => e.kind === 'socket' && field(e.target, 'specIndex') === specIndex)
            .map((e) => num(field(e.target, 'socketIndex'))),
        ) + 1;
      return {
        target: { socketIndex: num(field(t, 'socketIndex')), socketCount },
        selects: selectOf(
          build.specs.map((s) => s.title),
          str(field(t, 'spec')),
          selects,
        ),
      };
    }
    default:
      return {
        target: { gemIndex: num(field(t, 'gemIndex')), gemCount: num(field(t, 'gemCount')) },
        selects: selectOf(
          build.skillSets.map((s) => s.title),
          str(field(t, 'skillSet')),
          selects,
        ),
      };
  }
};

/**
 * The names that identify what the resolver found, for the resolver's own tests (no game data): a gem by the worker's
 * name rule (searchItemName, default settings); an item by its raw header, its name and its base as PoB wrote them.
 * The worker's printed item name needs the game data (item-name.test.ts checks it); here the golden's printed name
 * must be one of the header's own words. A Timeless Jewel's header keeps PoB's "<seed>; <variant>" suffix, so callers
 * compare a timeless jewel by prefix.
 */
export const headerNames = (resolved: Resolved): readonly string[] =>
  resolved.kind === 'gem'
    ? [searchItemName({ kind: 'gem', gem: resolved.gem, settings: resolveSettings(undefined) })]
    : [resolved.header.name, resolved.header.baseType].filter((n) => n !== null);
