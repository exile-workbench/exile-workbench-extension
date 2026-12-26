// @layer module. S33 Task 3 (R20, AC18): the game-data step over an in-memory disk (built, skipped, did-not-run), the stats table and jewel pools over the vendored APT and PoB files, and a whole build over the tracked recorded sources. A missing or changed recorded source fails (never skips); the two vendor-backed blocks skip, by name in the report, where a vendor/ submodule is not filled.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseJsonText } from '@exile-workbench/contracts';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  buildGameDataInMemory,
  copyRecordedSources,
  readRepoBytes,
  repoRoot,
  sourceCopiesLeft,
  vendorFilled,
  type SourcesDamage,
} from '../../test/game-data.ts';
import { UNIQUE_FILES } from './items.ts';
import { buildJewelPools } from './jewel-pools.ts';
import { isRecord, parseNdjson } from './json-shape.ts';
import { GAME_DATA_FILES, makeGameData, requireGameData, type GameDataOutcome } from './make.ts';
import { POE2_GAME_DATA_FILES } from './poe2.ts';
import { checkSources } from './sources-check.ts';
import type { StatEntry } from '../../src/lib/game-data/tables.ts';
import { buildStatsTable } from './stats.ts';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const parsed = (bytes: Uint8Array | undefined): unknown => {
  const result = parseJsonText(dec(bytes));
  return result.ok ? result.value : result.error;
};
const sizeOf = (value: unknown): number => {
  if (Array.isArray(value)) {
    return value.length;
  }
  return typeof value === 'object' && value !== null ? Object.keys(value).length : -1;
};

const SOURCES = 'apps/browser-ext/build/game-data/sources';
const LIST = 'apps/browser-ext/build/game-data/sources.sha256.json';
const STATS = 'vendor/apt/renderer/public/data/en/stats.ndjson';
const ITEMS = 'vendor/apt/renderer/public/data/en/items.ndjson';
const POE2_STATS = 'vendor/ee2/renderer/public/data/en/stats.ndjson';
const POE2_ITEMS = 'vendor/ee2/renderer/public/data/en/items.ndjson';
const OUR_ITEMS = 'packages/game-data/data/poe2/ee2-supplement-items.ndjson';
const OUR_STATS = 'packages/game-data/data/poe2/ee2-supplement-stats.ndjson';
const MERGE = 'packages/game-data/build/supplement.ts';
const UNIQUES_DIR = 'vendor/pob1/src/Data/Uniques';
const EMPTY_LUA = [
  ...['vendor/pob1/src/Data/FlavourText.lua', 'vendor/pob1/src/Data/TattooPassives.lua'],
  'vendor/pob2/src/Data/FlavourText.lua',
] as const;
const LUA = ['ModJewel.lua', 'ModJewelAbyss.lua', 'ModJewelCluster.lua'].map(
  (f) => `vendor/pob1/src/Data/${f}`,
);

// A synthetic repo: just enough of each input to pass the step's floors (20 flasks, 500 bases, 100 hashes a pool).
const luaText = (): string =>
  Array.from(
    { length: 120 },
    (_, i) =>
      `\t["Mod${String(i)}"] = { type = "Prefix", affix = "", "x", weightKey = { "jewel", "abyss_jewel", "default", }, weightVal = { 100, 100, 0 }, tradeHashes = { [${String(1000 + i)}] = { "x" }, } },`,
  ).join('\n');
const itemsText = (): string =>
  [
    ...Array.from({ length: 25 }, (_, i) => ({
      name: `Flask ${String(i)}`,
      namespace: 'ITEM',
      craftable: { category: 'Flask' },
    })),
    ...Array.from({ length: 510 }, (_, i) => ({ name: `Base ${String(i)}`, namespace: 'ITEM' })),
  ]
    .map((r) => JSON.stringify(r))
    .join('\n');
// EE2's floors (S33 R12): 15 flasks and charms, 1000 other bases.
const poe2ItemsText = (): string =>
  [
    ...Array.from({ length: 16 }, (_, i) => ({
      name: `Charm ${String(i)}`,
      namespace: 'ITEM',
      craftable: { category: 'Charm' },
    })),
    ...Array.from({ length: 1001 }, (_, i) => ({ name: `Base ${String(i)}`, namespace: 'ITEM' })),
  ]
    .map((r) => JSON.stringify(r))
    .join('\n');
const fallbackText = (): string =>
  JSON.stringify({
    result: ['explicit', 'implicit', 'crafted', 'enchant', 'fractured', 'pseudo'].map((id) => ({
      id,
      label: id,
      entries: [{ id: `${id}.stat_1`, text: '#% increased Speed', type: id }],
    })),
  });
const gameItems = (line: string): string =>
  JSON.stringify({
    classHelp: {},
    help: [],
    uniqueFlavour: {},
    items: [
      { n: 'A Card', c: 'DivinationCard', t: [line], a: [] },
      { n: 'Plain Bow', c: 'Bow', t: [], a: [] },
    ],
  });
// PoB's uniques pass their floor of 1000 over the slot files together.
const uniquesText = (file: string): string =>
  Array.from({ length: 50 }, (_, i) => `[[\n${file} ${String(i)}\nPlain Bow\n]]`).join(',');
const recorded = (): Record<string, string> => ({
  'stats-fallback.json': fallbackText(),
  'game-items.json': gameItems('Line one'),
  'noise-extra.json': JSON.stringify(['rooster fiend']),
});

const REPO = join('C:', 'repo');
const OUT = join(REPO, 'apps', 'browser-ext', 'src', 'public', 'data');
const at = (rel: string): string => join(REPO, rel);

type World = {
  readonly files: Map<string, Uint8Array>;
  readonly writes: string[];
  readonly logs: string[];
};
const listOf = (sources: Readonly<Record<string, string>>): string =>
  JSON.stringify(Object.fromEntries(Object.entries(sources).map(([n, t]) => [n, sha256(enc(t))])));
const world = (): World => {
  const sources = recorded();
  const files = new Map<string, Uint8Array>([
    [
      at(STATS),
      enc(
        '{"ref":"#% increased Speed","matchers":[{"string":"#% increased Speed"}],"trade":{"ids":{"explicit":["explicit.stat_1"]}}}',
      ),
    ],
    [at(ITEMS), enc(itemsText())],
    [
      at(POE2_STATS),
      enc(
        '{"ref":"# to Spirit","matchers":[{"string":"# to Spirit"}],"trade":{"ids":{"explicit":["explicit.stat_2"]}}}',
      ),
    ],
    [at(POE2_ITEMS), enc(poe2ItemsText())],
    ...EMPTY_LUA.map((p): [string, Uint8Array] => [at(p), enc('return {\n}\n')]),
    [
      at(OUR_ITEMS),
      enc(
        '{"name":"Monastic Garb","refName":"Monastic Garb","namespace":"ITEM","craftable":{"category":"Body Armour"}}\n',
      ),
    ],
    [at(MERGE), enc('export {};\n')],
    [
      at(OUR_STATS),
      enc(
        '{"ref":"# to Stealth","matchers":[{"string":"# to Stealth"}],"trade":{"ids":{"explicit":["explicit.stat_3"]}}}\n',
      ),
    ],
    ...LUA.map((p): [string, Uint8Array] => [at(p), enc(luaText())]),
    ...UNIQUE_FILES.map((f): [string, Uint8Array] => [
      at(`${UNIQUES_DIR}/${f}`),
      enc(uniquesText(f)),
    ]),
    ...Object.entries(sources).map(([n, t]): [string, Uint8Array] => [
      at(`${SOURCES}/${n}`),
      enc(t),
    ]),
    [at(LIST), enc(listOf(sources))],
  ]);
  return { files, writes: [], logs: [] };
};
const run = async (w: World): Promise<GameDataOutcome> => {
  w.writes.splice(0);
  return await makeGameData({
    repoRoot: REPO,
    outDir: OUT,
    log: (line) => w.logs.push(line),
    fs: {
      read: (path) => w.files.get(path),
      write: async (path, text) => {
        w.files.set(path, enc(text));
        w.writes.push(path);
        await Promise.resolve();
      },
    },
  });
};
/** Rewrites one recorded source, its sha256 line left as it was. */
const editSource = (w: World, name: string, text: string): void => {
  w.files.set(at(`${SOURCES}/${name}`), enc(text));
};
/** Rewrites sources.sha256.json from the sources as they are now (what re-recording a source does). */
const relist = (w: World): void => {
  const sources = Object.fromEntries(
    Object.keys(recorded()).map((n) => [n, dec(w.files.get(at(`${SOURCES}/${n}`)))]),
  );
  w.files.set(at(LIST), enc(listOf(sources)));
};

describe('game data', () => {
  it('a second run with unchanged vendored and source files builds nothing and logs skipped, one changed source byte rebuilds, and the output holds stats, stats-fallback, base-types, jewel-pools, noise-corpus and item-db', async () => {
    const w = world();

    expect(await run(w)).toBe('built');
    expect(await run(w)).toBe('skipped');
    expect(w.writes).toEqual([]);
    expect(w.logs.at(-1)).toMatch(/^game data: skipped/u);

    // One byte: the matcher's "Speed" becomes "Speee", still valid JSON.
    w.files.set(at(STATS), enc(dec(w.files.get(at(STATS))).replace('Speed"}', 'Speee"}')));
    expect(await run(w)).toBe('built');
    expect(await run(w)).toBe('skipped');
    editSource(w, 'game-items.json', gameItems('Other'));
    relist(w);
    expect(await run(w)).toBe('built');

    expect(GAME_DATA_FILES).toEqual([
      'stats.json',
      'stats-fallback.json',
      'base-types.json',
      'jewel-pools.json',
      'noise-corpus.json',
      'item-db.json',
    ]);
    expect(w.writes).toEqual(
      [...GAME_DATA_FILES, ...POE2_GAME_DATA_FILES, '.inputs-hash'].map((f) => join(OUT, f)),
    );
    expect(parsed(w.files.get(join(OUT, 'noise-corpus.json')))).toContain('other');
  });

  it('the PoE2 tables hold our supplement bases and stats beside EE2 rows, and a changed supplement or merge rebuilds', async () => {
    const w = world();
    await run(w);

    const bases = dec(w.files.get(join(OUT, 'poe2-base-types.json')));
    expect(bases).toContain('"Monastic Garb":"Body Armour"');
    expect(bases).toContain('"Charm 0":"Charm"');
    const stats = dec(w.files.get(join(OUT, 'poe2-stats.json')));
    expect(stats).toContain('explicit.stat_3');
    expect(stats).toContain('explicit.stat_2');
    w.files.set(at(OUR_STATS), enc(dec(w.files.get(at(OUR_STATS))).replace('stat_3', 'stat_4')));
    expect(await run(w)).toBe('built');
    w.files.set(at(MERGE), enc('export { };\n'));
    expect(await run(w)).toBe('built');
  });

  it('the item db holds the recorded items and PoB’s uniques, and a changed uniques file rebuilds', async () => {
    const w = world();
    await run(w);
    const bow = `${UNIQUES_DIR}/bow.lua`;

    expect(parsed(w.files.get(join(OUT, 'item-db.json')))).toMatchObject({
      'a card': { c: 'DivinationCard', t: ['line one'], a: [] },
      'bow.lua 7': { c: 'Bow', t: [], a: [] },
    });
    w.files.set(at(bow), enc(uniquesText('Harp')));
    expect(await run(w)).toBe('built');
    expect(dec(w.files.get(join(OUT, 'item-db.json')))).toContain('"harp 7"');
  });

  it('a changed vendored PoB file rebuilds, and a deleted output rebuilds even with the hash unchanged', async () => {
    const w = world();
    await run(w);

    const [jewelLua = ''] = LUA;
    w.files.set(at(jewelLua), enc(`${luaText()}\n`));
    expect(await run(w)).toBe('built');
    w.files.delete(join(OUT, 'item-db.json'));
    expect(await run(w)).toBe('built');
    expect(await run(w)).toBe('skipped');
  });

  it('an output edited by hand (its bytes no longer the ones the step wrote) rebuilds even with the inputs unchanged, and the rebuild restores them', async () => {
    const w = world();
    await run(w);
    const path = join(OUT, 'item-db.json');
    const written = w.files.get(path);

    w.files.set(path, enc('{"edited":true}'));

    expect(await run(w)).toBe('built');
    expect(w.files.get(path)).toEqual(written);
    expect(await run(w)).toBe('skipped');
  });

  it('did-not-run fails the extension build naming every file and its fix, built and skipped pass', () => {
    const missing = { notRun: { missing: [`${SOURCES}/game-items.json`, STATS] } } as const;
    const changed = { notRun: { changed: [`${SOURCES}/game-items.json`] } } as const;

    expect(requireGameData('built')).toBe('built');
    expect(requireGameData('skipped')).toBe('skipped');
    expect(() => requireGameData(missing)).toThrow(
      new RegExp(
        `^game data did not run, so the extension is not built: missing: ${SOURCES}/game-items.json, ${STATS}\\. Fix: vendor files: git submodule update --init :/vendor/apt :/vendor/pob1 :/vendor/pob2 :/vendor/ee2; recorded sources: they are tracked in git, restore them: git checkout HEAD -- :/${SOURCES} :/${LIST}`,
        'u',
      ),
    );
    expect(() => requireGameData(changed)).toThrow(
      /changed \(sha256 differs\): .*game-items\.json\. Fix: recorded sources: they are tracked in git, restore them: git checkout HEAD -- :\/\S+ :\/\S+; a source re-recorded on purpose: its sha256 in .*sources\.sha256\.json and its row in .*provenance\.md/u,
    );
  });

  it('a recorded source byte changed without its sha256 line answers did-not-run naming it, writes nothing and logs it', async () => {
    const w = world();
    editSource(w, 'game-items.json', '{}');

    expect(await run(w)).toEqual({ notRun: { changed: [`${SOURCES}/game-items.json`] } });
    expect(w.writes).toEqual([]);
    expect(w.logs).toEqual([`game data: did not run, changed: ${SOURCES}/game-items.json`]);
  });

  it('an absent recorded source, sha256 list or vendor file answers did-not-run naming it, never built or skipped', async () => {
    const noSource = world();
    noSource.files.delete(at(`${SOURCES}/game-items.json`));
    const noList = world();
    noList.files.delete(at(LIST));
    const noVendor = world();
    noVendor.files.delete(at(LUA[2] ?? ''));

    expect(await run(noSource)).toEqual({ notRun: { missing: [`${SOURCES}/game-items.json`] } });
    expect(await run(noList)).toEqual({ notRun: { missing: [LIST] } });
    expect(await run(noVendor)).toEqual({ notRun: { missing: [LUA[2]] } });
    expect([...noSource.writes, ...noList.writes, ...noVendor.writes]).toEqual([]);
  });

  it('a build that throws on a drifted input writes no hash, so the next run builds again', async () => {
    const w = world();
    w.files.set(at(ITEMS), enc('{"name":"Only One","namespace":"ITEM"}'));

    await expect(run(w)).rejects.toThrow(/items\.ndjson gave 0 flask and 1 other bases/u);
    expect(w.files.has(join(OUT, '.inputs-hash'))).toBe(false);
  });
});

const disk = (rel: string): string => dec(readRepoBytes(join(repoRoot(), rel)));
const VENDOR_PRESENT = vendorFilled();

// The recorded sources are tracked in git: a checkout without one, or with one changed, is broken and fails here,
// whether or not vendor/ is filled; never a skip.
describe('the tracked recorded sources', () => {
  const damaged = async (damage: SourcesDamage): Promise<string> => {
    const copy = await copyRecordedSources(damage);
    onTestFinished(copy.remove);
    return copy.root;
  };

  it('a copy whose damage fails removes its temp folder and rethrows', async () => {
    const before = sourceCopiesLeft();

    await expect(copyRecordedSources({ drop: 'no-such-source.json' })).rejects.toThrow(
      /no-such-source\.json/u,
    );
    expect(sourceCopiesLeft()).toEqual(before);
  });

  it('a root with no vendor/ files reads as not filled, so the vendor-backed blocks skip there', async () => {
    const root = await damaged({ appendTo: 'game-items.json' });

    expect(vendorFilled(root)).toBe(false);
  });

  it('every file sources.sha256.json lists is in this checkout with that sha256', () => {
    const list = parsed(readRepoBytes(join(repoRoot(), LIST)));
    const hashes = isRecord(list)
      ? Object.fromEntries(Object.entries(list).map(([n, h]) => [n, String(h)]))
      : {};

    expect(new Set(Object.keys(hashes))).toEqual(new Set(Object.keys(recorded())));
    expect(checkSources(join(repoRoot(), SOURCES), hashes, readRepoBytes)).toBe('ok');
  });

  it('a checkout missing one recorded source fails the real-data suites before any table, naming the file', async () => {
    const root = await damaged({ drop: 'game-items.json' });

    await expect(buildGameDataInMemory(root)).rejects.toThrow(
      `game data did not run, so the extension is not built: missing: ${SOURCES}/game-items.json.`,
    );
  });

  it('a recorded source one byte off its sha256 fails the real-data suites, naming the file', async () => {
    const root = await damaged({ appendTo: 'game-items.json' });

    await expect(buildGameDataInMemory(root)).rejects.toThrow(
      `game data did not run, so the extension is not built: changed (sha256 differs): ${SOURCES}/game-items.json.`,
    );
  });
});

// vendor/ holds submodules a fresh worktree has not filled: skipped there, never passed.
describe.skipIf(!VENDOR_PRESENT)('game data', () => {
  it("the stats table from vendor/apt's stats.ndjson keeps the negation, multi-line and (Local) entries of a sampled set of five stats, and the jewel pools hold the families of ModJewel.lua, ModJewelAbyss.lua and ModJewelCluster.lua", () => {
    const table = buildStatsTable(parseNdjson(disk(STATS), STATS), { result: [] });
    const byId = (id: string): readonly StatEntry[] =>
      table.entries.filter((e) => Object.values(e.ids).some((ids) => ids.includes(id)));

    // Negation: "Lose # Life when you Block" is the reduced wording of the gain stat.
    expect(byId('explicit.stat_762600725')[0]?.matchers).toContainEqual({
      str: 'Lose # Life when you Block',
      neg: 1,
    });
    // Multi-line: one matcher spans two lines, and the join window covers it.
    expect(byId('explicit.stat_3938603844')[0]?.matchers[0]?.str).toBe(
      '# to # added Cold Damage\nPlayers and their Minions have # to # added Cold Damage',
    );
    expect(table.maxLines).toBeGreaterThanOrEqual(2);
    // (Local): "#% increased Armour" is the global id by default and the local one on armour.
    const armour = byId('explicit.stat_2866361420')[0]?.sel;
    expect(armour?.map((s) => [s.cat, s.ids['explicit']])).toEqual([
      ['ARMOUR', ['explicit.stat_1062208444']],
    ]);
    // Implied 100 %: the bare wording of the impale chance carries its value, gated on weapons.
    const impale = byId('explicit.stat_3739863694')[0];
    expect(impale?.matchers).toContainEqual({
      str: 'Impale Enemies on Hit with Attacks',
      val: 100,
    });
    expect(impale?.sel?.[0]?.cat).toBe('WEAPON');
    // A pipe option id stays one id.
    expect(byId('enchant.stat_3599615742|25970')[0]?.ids).toEqual({
      enchant: ['enchant.stat_3599615742|25970'],
    });

    const [jewel, abyss, cluster] = LUA.map(disk);
    const pools = buildJewelPools({
      jewel: jewel ?? '',
      abyss: abyss ?? '',
      cluster: cluster ?? '',
    });
    for (const family of ['jewel', 'abyss', 'cluster'] as const) {
      expect(pools.families[family].length).toBeGreaterThanOrEqual(100);
      // A corruption implicit weighs 0 everywhere and still belongs to every family.
      expect(pools.families[family]).toContain(2923486259);
    }
  });
});

// The recorded sources are tracked (checked above); only an unfilled vendor/ skips this block.
describe.skipIf(!VENDOR_PRESENT)('game data on the recorded sources', () => {
  it('builds every table from the real inputs, then skips with the inputs unchanged', async () => {
    const data = await buildGameDataInMemory();

    expect(data.outcome).toBe('built');
    expect(await data.again()).toBe('skipped');
    const size = (f: string): number => {
      const text = data.output(f);
      return sizeOf(parsed(text === undefined ? undefined : enc(text)));
    };
    expect(size('noise-corpus.json')).toBeGreaterThan(20_000);
    // 4381 recorded items, the rest PoB's uniques and APT's gem variants.
    expect(size('item-db.json')).toBeGreaterThan(5900);
    expect(size('stats.json')).toBe(2);
  });

  it("the noise corpus holds the captured beasts APT's item list lacks, from the recorded supplement", async () => {
    const data = await buildGameDataInMemory();
    const corpus = parsed(enc(data.output('noise-corpus.json') ?? ''));
    const beasts = [
      'fathom screamer',
      'infested tunnelfiend',
      'rooster fiend',
      'tunnelfiend',
      "merveil's chosen",
    ];

    expect(beasts.filter((b) => !(Array.isArray(corpus) && corpus.includes(b)))).toEqual([]);
  });
});
