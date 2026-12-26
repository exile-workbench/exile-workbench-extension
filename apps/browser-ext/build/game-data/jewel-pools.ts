// The jewel pools (R20): which trade stat hashes each jewel family can roll, from PoB's ModJewel.lua, ModJewelAbyss.lua and ModJewelCluster.lua. Exports buildJewelPools, JEWEL_FILES. Output type in src/lib/game-data/tables.ts.
import type { JewelFamily, JewelPools } from '../../src/lib/game-data/tables.ts';

/** PoB's file per family, under `vendor/pob1/src/Data/`. */
export const JEWEL_FILES = {
  abyss: 'ModJewelAbyss.lua',
  jewel: 'ModJewel.lua',
  cluster: 'ModJewelCluster.lua',
} as const satisfies Record<JewelFamily, string>;

/**
 * Base tag sets as PoB's `src/Data/Bases/jewel.lua` lists them. A file is scoped to a mod domain, not a base
 * (ModJewelAbyss.lua carries Delve gear mods weighted 0 on every jewel tag), so only a mod with a positive
 * spawn weight on one of these sets belongs to the family.
 */
const BASE_TAGS = {
  abyss: [
    ['abyss_jewel', 'abyss_jewel_melee'],
    ['abyss_jewel', 'abyss_jewel_ranged'],
    ['abyss_jewel', 'abyss_jewel_caster'],
    ['abyss_jewel', 'abyss_jewel_summoner'],
  ],
  jewel: [
    ['jewel', 'strjewel', 'not_dex', 'not_int'],
    ['jewel', 'dexjewel', 'not_str', 'not_int'],
    ['jewel', 'intjewel', 'not_str', 'not_dex'],
    ['jewel', 'strjewel', 'dexjewel', 'intjewel'],
  ],
  cluster: [
    ['jewel', 'expansion_jewel_large'],
    ['jewel', 'expansion_jewel_medium'],
    ['jewel', 'expansion_jewel_small'],
  ],
} as const satisfies Record<JewelFamily, readonly (readonly string[])[]>;

/** A family pool smaller than this means PoB's Lua format drifted and the parser read near nothing. */
const POOL_FLOOR = 100;

type JewelMod = {
  readonly type: string;
  readonly keys: readonly string[];
  readonly vals: readonly number[];
  readonly hashes: readonly number[];
};

/** One generated single-line Lua entry -> its weights and trade hashes; the file is data, never evaluated. */
const parseModLine = (line: string): JewelMod | undefined => {
  const start = line.indexOf('tradeHashes = {');
  if (!/^\t\["[^"]+"\]/u.test(line) || start < 0) {
    return undefined;
  }
  const head = line.slice(0, start);
  const keys = [...(/weightKey = \{([^}]*)\}/u.exec(head)?.[1] ?? '').matchAll(/"([^"]*)"/gu)].map(
    (m) => m[1] ?? '',
  );
  const vals = (/weightVal = \{([^}]*)\}/u.exec(head)?.[1] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map(Number);
  return {
    type: /type = "([^"]*)"/u.exec(head)?.[1] ?? '',
    keys,
    vals,
    hashes: [...line.slice(start).matchAll(/\[(\d+)\] = \{/gu)].map((m) => Number(m[1])),
  };
};

const parseModFile = (text: string): readonly JewelMod[] =>
  text
    .split(/\r?\n/u)
    .filter((l) => l.startsWith('\t["'))
    .map(parseModLine)
    .filter((m) => m !== undefined);

/** GGG spawn weights: the first weightKey the item has wins, so a later `default` never overrides it. */
const spawnWeight = (mod: JewelMod, tags: ReadonlySet<string>): number => {
  const i = mod.keys.findIndex((k) => tags.has(k));
  return i < 0 ? 0 : (mod.vals[i] ?? 0);
};

/** Every tag set a base of the family presents; cluster notables are gated by the enchant's `affliction_*` tag. */
const profiles = (
  family: JewelFamily,
  mods: readonly JewelMod[],
): readonly ReadonlySet<string>[] => {
  const extras =
    family === 'cluster'
      ? [...new Set(mods.flatMap((m) => m.keys.filter((k) => k.includes('affliction'))))]
      : [];
  return BASE_TAGS[family].flatMap((tags) => [
    new Set(['default', ...tags]),
    ...extras.map((extra) => new Set(['default', ...tags, extra])),
  ]);
};

/** A corruption implicit weighs 0 everywhere (not in the crafting pool) yet is what a Vaal orb rolls. */
const reachable = (mod: JewelMod, tags: ReadonlySet<string>): boolean =>
  mod.type === 'Corrupted' || spawnWeight(mod, tags) > 0;

const poolOf = (family: JewelFamily, text: string): readonly number[] => {
  const mods = parseModFile(text);
  const hashes = new Set<number>();
  for (const tags of profiles(family, mods)) {
    for (const mod of mods.filter((m) => reachable(m, tags))) {
      mod.hashes.forEach((h) => hashes.add(h));
    }
  }
  if (hashes.size < POOL_FLOOR) {
    throw new Error(
      `game data: the ${family} pool of ${JEWEL_FILES[family]} has ${String(hashes.size)} hashes (floor ${String(POOL_FLOOR)}). Fix: PoB's Lua format changed; update parseModFile.`,
    );
  }
  return [...hashes].toSorted((a, b) => a - b);
};

/** The three PoB files' text -> the pools. */
export const buildJewelPools = (texts: Readonly<Record<JewelFamily, string>>): JewelPools => ({
  families: {
    abyss: poolOf('abyss', texts.abyss),
    jewel: poolOf('jewel', texts.jewel),
    cluster: poolOf('cluster', texts.cluster),
  },
});
