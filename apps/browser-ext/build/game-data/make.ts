// makeGameData (R20, AC18): the build step that turns the vendored APT and PoB files and the recorded sources into the extension's bundled data/, skipped while the inputs hash is unchanged. Reads and writes go through the passed fs port.
import { join } from 'node:path';
import { SUPPLEMENT_FILES, withSupplement } from '@exile-workbench/game-data/build-supplement';
import { buildBaseTypes } from './base-types.ts';
import { inputsHash, type HashedFile } from './hash.ts';
import { buildItemDb, readGameItems, UNIQUE_FILES } from './items.ts';
import { buildJewelPools, JEWEL_FILES } from './jewel-pools.ts';
import { isRecord, parseJsonFile, parseNdjson } from './json-shape.ts';
import { buildNoiseCorpus, readNoiseExtra } from './noise.ts';
import { buildPoe2Tables, POE2_GAME_DATA_FILES } from './poe2.ts';
import { checkSources, sha256, type ReadBytes, type SourceHashes } from './sources-check.ts';
import { buildFallbackStats, buildStatsTable } from './stats.ts';

/** The disk as the step sees it: the build wires node:fs (Task 14), a test an in-memory map. */
type GameDataFs = {
  readonly read: ReadBytes;
  /** Writes the whole file, creating its folder. */
  readonly write: (path: string, text: string) => Promise<void>;
};

export type MakeGameDataOptions = {
  /** The repository root (absolute). */
  readonly repoRoot: string;
  /** Where the JSON files go: WXT's public `data/` folder. */
  readonly outDir: string;
  readonly log: (line: string) => void;
  readonly fs: GameDataFs;
};

/** Did not run: the named repo-relative inputs are absent, or a recorded source differs from its sha256. Never a success. */
type GameDataNotRun = {
  readonly notRun:
    { readonly missing: readonly string[] } | { readonly changed: readonly string[] };
};
export type GameDataOutcome = 'built' | 'skipped' | GameDataNotRun;

/** Every file the step writes into `outDir` (besides `.inputs-hash`). */
export const GAME_DATA_FILES = [
  'stats.json',
  'stats-fallback.json',
  'base-types.json',
  'jewel-pools.json',
  'noise-corpus.json',
  'item-db.json',
] as const;
type GameDataFile = (typeof GAME_DATA_FILES)[number];
/** Every file the step writes: the PoE1 tables, then their PoE2 twins (S33 R12). */
const ALL_FILES = [...GAME_DATA_FILES, ...POE2_GAME_DATA_FILES] as const;
type AnyFile = (typeof ALL_FILES)[number];

const HASH_FILE = '.inputs-hash';
const APT_DATA = 'vendor/apt/renderer/public/data/en';
const POB_DATA = 'vendor/pob1/src/Data';
const EE2_DATA = 'vendor/ee2/renderer/public/data/en';
const SOURCES_DIR = 'apps/browser-ext/build/game-data/sources';
const SOURCES_LIST = 'apps/browser-ext/build/game-data/sources.sha256.json';
/** Every vendored file the step reads, repo-relative: tests gate their real-data blocks on all of them. */
export const VENDOR_FILES = {
  stats: `${APT_DATA}/stats.ndjson`,
  items: `${APT_DATA}/items.ndjson`,
  jewel: `${POB_DATA}/${JEWEL_FILES.jewel}`,
  abyss: `${POB_DATA}/${JEWEL_FILES.abyss}`,
  cluster: `${POB_DATA}/${JEWEL_FILES.cluster}`,
  flavour: `${POB_DATA}/FlavourText.lua`,
  tattoos: `${POB_DATA}/TattooPassives.lua`,
  poe2Stats: `${EE2_DATA}/stats.ndjson`,
  poe2Items: `${EE2_DATA}/items.ndjson`,
  poe2Flavour: 'vendor/pob2/src/Data/FlavourText.lua',
} as const;
/** PoB's unique items, read as one text. */
const uniques = (): readonly string[] => UNIQUE_FILES.map((f) => `${POB_DATA}/Uniques/${f}`);
// Our rows under EE2's (S6 R14, amended 13.12.2026), so the extension reads the items the daemon reads, less the stats
// its matcher cannot search (poe2.ts searchableStats). The merge itself shapes the tables, so it is an input too.
const POE2_OURS = SUPPLEMENT_FILES;
const POE2_MERGE = 'packages/game-data/build/supplement.ts';
type VendorKey = keyof typeof VENDOR_FILES;
const SOURCE_FILES = ['stats-fallback.json', 'game-items.json', 'noise-extra.json'] as const;
type SourceName = (typeof SOURCE_FILES)[number];

type Inputs = {
  readonly vendor: Readonly<Record<VendorKey, string>>;
  /** PoB's unique items, joined. */
  readonly uniques: string;
  readonly sources: Readonly<Record<SourceName, unknown>>;
  readonly hashed: readonly HashedFile[];
};

const text = (bytes: Uint8Array): string => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

const readList = (opts: MakeGameDataOptions): SourceHashes | undefined => {
  const bytes = opts.fs.read(join(opts.repoRoot, SOURCES_LIST));
  if (bytes === undefined) {
    return undefined;
  }
  const list = parseJsonFile(text(bytes), SOURCES_LIST);
  if (!isRecord(list) || !Object.values(list).every((v) => typeof v === 'string')) {
    throw new Error(
      `game data: ${SOURCES_LIST} is not a file-name to sha256 map. Fix: restore it from git.`,
    );
  }
  return Object.fromEntries(Object.entries(list).map(([k, v]) => [k, String(v)]));
};

/** The recorded sources against their sha256 list: undefined when every one is present and equal. */
const checkRecorded = (opts: MakeGameDataOptions): GameDataNotRun | undefined => {
  const list = readList(opts);
  if (list === undefined) {
    return { notRun: { missing: [SOURCES_LIST] } };
  }
  const checked = checkSources(join(opts.repoRoot, SOURCES_DIR), list, opts.fs.read);
  if (checked === 'ok') {
    return undefined;
  }
  const named = (names: readonly string[]): readonly string[] =>
    names.map((n) => `${SOURCES_DIR}/${n}`);
  return 'missing' in checked
    ? { notRun: { missing: named(checked.missing) } }
    : { notRun: { changed: named(checked.changed) } };
};

/** Reads every input or names what is missing; the recorded sources are checked against their sha256 first. */
const readInputs = (opts: MakeGameDataOptions): Inputs | GameDataNotRun => {
  const refused = checkRecorded(opts);
  if (refused !== undefined) {
    return refused;
  }
  const paths: readonly string[] = [
    ...Object.values(VENDOR_FILES),
    ...uniques(),
    ...Object.values(POE2_OURS),
    POE2_MERGE,
    ...SOURCE_FILES.map((n) => `${SOURCES_DIR}/${n}`),
    SOURCES_LIST,
  ];
  const hashed = paths.flatMap((path) => {
    const bytes = opts.fs.read(join(opts.repoRoot, path));
    return bytes === undefined ? [] : [{ path, bytes }];
  });
  const missing = paths.filter((p) => !hashed.some((f) => f.path === p));
  if (missing.length > 0) {
    return { notRun: { missing } };
  }
  const textOf = (path: string): string =>
    text(hashed.find((f) => f.path === path)?.bytes ?? new Uint8Array());
  const poe2 = withSupplement(
    { items: textOf(VENDOR_FILES.poe2Items), stats: textOf(VENDOR_FILES.poe2Stats) },
    { items: textOf(POE2_OURS.items), stats: textOf(POE2_OURS.stats) },
  );
  const source = (name: SourceName): unknown =>
    parseJsonFile(textOf(`${SOURCES_DIR}/${name}`), name);
  return {
    vendor: {
      stats: textOf(VENDOR_FILES.stats),
      items: textOf(VENDOR_FILES.items),
      jewel: textOf(VENDOR_FILES.jewel),
      abyss: textOf(VENDOR_FILES.abyss),
      cluster: textOf(VENDOR_FILES.cluster),
      flavour: textOf(VENDOR_FILES.flavour),
      tattoos: textOf(VENDOR_FILES.tattoos),
      poe2Stats: poe2.stats,
      poe2Items: poe2.items,
      poe2Flavour: textOf(VENDOR_FILES.poe2Flavour),
    },
    uniques: uniques().map(textOf).join('\n'),
    sources: {
      'stats-fallback.json': source('stats-fallback.json'),
      'game-items.json': source('game-items.json'),
      'noise-extra.json': source('noise-extra.json'),
    },
    hashed,
  };
};

/** The six PoE1 tables and the PoE2 twins, each serialised compactly. */
const buildTables = (inputs: Inputs): Readonly<Record<AnyFile, unknown>> => {
  const fallback = inputs.sources['stats-fallback.json'];
  const items = parseNdjson(inputs.vendor.items, VENDOR_FILES.items);
  const game = readGameItems(inputs.sources['game-items.json']);
  const { flavour, tattoos } = inputs.vendor;
  const itemDb = buildItemDb({ game, items, uniques: inputs.uniques, flavour, tattoos });
  return {
    'stats.json': buildStatsTable(parseNdjson(inputs.vendor.stats, VENDOR_FILES.stats), fallback),
    'stats-fallback.json': buildFallbackStats(fallback),
    'base-types.json': buildBaseTypes(items),
    'jewel-pools.json': buildJewelPools(inputs.vendor),
    'noise-corpus.json': buildNoiseCorpus({
      fallback,
      items,
      game,
      itemDb,
      extra: readNoiseExtra(inputs.sources['noise-extra.json']),
    }),
    'item-db.json': itemDb,
    ...buildPoe2Tables({
      stats: parseNdjson(inputs.vendor.poe2Stats, VENDOR_FILES.poe2Stats),
      items: parseNdjson(inputs.vendor.poe2Items, VENDOR_FILES.poe2Items),
      flavour: inputs.vendor.poe2Flavour,
    }),
  } satisfies Record<GameDataFile, unknown>;
};

// The hash file: the inputs hash, then each output's sha256 and name, so an output edited or truncated after the step
// wrote it fails the skip as surely as a changed input.
const stamp = (hash: string, outputs: readonly (readonly [string, string])[]): string =>
  [hash, ...outputs.map(([file, sum]) => `${sum}  ${file}`)].join('\n');

const upToDate = (opts: MakeGameDataOptions, hash: string): boolean => {
  const stored = opts.fs.read(join(opts.outDir, HASH_FILE));
  if (stored === undefined) {
    return false;
  }
  const outputs = ALL_FILES.map((f) => {
    const bytes = opts.fs.read(join(opts.outDir, f));
    return [f, bytes === undefined ? '' : sha256(bytes)] as const;
  });
  return text(stored) === stamp(hash, outputs);
};

// `:/` roots a pathspec at the repository top, so each command works from any folder of the checkout.
const VENDOR_FIX =
  'git submodule update --init :/vendor/apt :/vendor/pob1 :/vendor/pob2 :/vendor/ee2';
const SOURCES_FIX =
  `they are tracked in git, restore them: git checkout HEAD -- :/${SOURCES_DIR} :/${SOURCES_LIST}; ` +
  `a source re-recorded on purpose: its sha256 in ${SOURCES_LIST} and its row in ${SOURCES_DIR}/provenance.md`;

/**
 * Three outcomes (R20): built and skipped pass; did-not-run fails the extension build with a message naming every file
 * and how to get it, so no extension is ever built without its data.
 */
export const requireGameData = (outcome: GameDataOutcome): 'built' | 'skipped' => {
  if (typeof outcome === 'string') {
    return outcome;
  }
  const [why, names] =
    'missing' in outcome.notRun
      ? ['missing', outcome.notRun.missing]
      : ['changed (sha256 differs)', outcome.notRun.changed];
  const fixes = [
    ...(names.some((n) => n.startsWith('vendor/')) ? [`vendor files: ${VENDOR_FIX}`] : []),
    ...(names.some((n) => !n.startsWith('vendor/')) ? [`recorded sources: ${SOURCES_FIX}`] : []),
  ];
  throw new Error(
    `game data did not run, so the extension is not built: ${why}: ${names.join(', ')}. Fix: ${fixes.join('; ')}.`,
  );
};

/** Builds the bundled game data, or skips it while the inputs hash and every output are in place. */
export const makeGameData = async (opts: MakeGameDataOptions): Promise<GameDataOutcome> => {
  const inputs = readInputs(opts);
  if ('notRun' in inputs) {
    const [why, names] =
      'missing' in inputs.notRun
        ? ['missing', inputs.notRun.missing]
        : ['changed', inputs.notRun.changed];
    opts.log(`game data: did not run, ${why}: ${names.join(', ')}`);
    return inputs;
  }
  const hash = inputsHash(inputs.hashed);
  if (upToDate(opts, hash)) {
    opts.log(`game data: skipped, inputs unchanged (${hash.slice(0, 12)})`);
    return 'skipped';
  }
  const tables = buildTables(inputs);
  const outputs: (readonly [string, string])[] = [];
  for (const file of ALL_FILES) {
    const json = JSON.stringify(tables[file]);
    await opts.fs.write(join(opts.outDir, file), json);
    outputs.push([file, sha256(new TextEncoder().encode(json))]);
  }
  // Last: a step cut off half-way leaves the old hash, so the next run builds again.
  await opts.fs.write(join(opts.outDir, HASH_FILE), stamp(hash, outputs));
  opts.log(`game data: built ${String(ALL_FILES.length)} files (${hash.slice(0, 12)})`);
  return 'built';
};
