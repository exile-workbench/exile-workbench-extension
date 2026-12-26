// @layer unit. S33 R20: the worker's bundled data is read on first use only, once per worker lifetime, and a failed read is retried by the next caller.
import { describe, expect, it } from 'vitest';
import { createGameData, type GameDataDeps } from './game-data.ts';

const TABLES = {
  'base-types.json': { flask: ['Divine Life Flask'], other: ['Vaal Regalia'] },
  'stats.json': { maxLines: 1, entries: [] },
  'jewel-pools.json': { families: { abyss: [], jewel: [], cluster: [] } },
  'stats-fallback.json': { result: [] },
  'item-db.json': {},
  'noise-corpus.json': ['rarity: currency'],
} as const;

const urlText = (input: Parameters<GameDataDeps['fetch']>[0]): string =>
  input instanceof Request ? input.url : input.toString();

// A fetch over the table map that records each file asked for; `fail` answers 404 for the listed files once each.
const world = (fail: string[] = []) => {
  const asked: string[] = [];
  const fetch: GameDataDeps['fetch'] = async (input) => {
    const file = urlText(input).replace('ext:/data/', '');
    asked.push(file);
    const failing = fail.indexOf(file);
    if (failing !== -1) {
      fail.splice(failing, 1);
      return new Response('', { status: 404 });
    }
    const table = Object.entries(TABLES).find(([name]) => name === file)?.[1] ?? null;
    return await Promise.resolve(new Response(JSON.stringify(table)));
  };
  return { asked, data: createGameData({ fetch, url: (file) => `ext:/data/${file}` }) };
};

const ordinal = (a: string, b: string): number => Number(a > b) - Number(a < b);

describe('worker game data', () => {
  it('reads nothing at creation, the four search tables once for two searches, and the stash tables only when asked', async () => {
    const w = world();

    expect(w.asked).toEqual([]);
    const [first, second] = await Promise.all([w.data.search(), w.data.search()]);

    expect(first).toBe(second);
    expect(first.baseTypes).toEqual(TABLES['base-types.json']);
    expect(w.asked.toSorted(ordinal)).toEqual([
      'base-types.json',
      'jewel-pools.json',
      'stats-fallback.json',
      'stats.json',
    ]);
    await w.data.stash();
    expect(w.asked.slice(4).toSorted(ordinal)).toEqual(['item-db.json', 'noise-corpus.json']);
  });

  it('a file that fails rejects that call, and the next call reads again and succeeds', async () => {
    const w = world(['stats.json']);

    await expect(w.data.search()).rejects.toThrow('stats.json answered HTTP 404');
    const data = await w.data.search();

    expect(data.baseTypes).toEqual(TABLES['base-types.json']);
    expect(w.asked.filter((f) => f === 'stats.json')).toHaveLength(2);
  });

  it('the PoE2 base types load with their classes and flavour; a stale file without them or a malformed member is refused naming the file', async () => {
    const poe2With = (baseTypes: unknown) =>
      createGameData({
        fetch: async (input) => {
          const file = urlText(input);
          const body = file === 'poe2-base-types.json' ? baseTypes : { maxLines: 1, entries: [] };
          return await Promise.resolve(new Response(JSON.stringify(body)));
        },
        url: (file) => file,
      });
    const base = { flask: [], other: ['Iron Greaves'] };
    const good = { ...base, classes: { 'Iron Greaves': 'Boots' }, flavour: { Atziri: ['a line'] } };
    const refused = /poe2-base-types\.json is not the table the build writes/u;

    const loaded = await poe2With(good).search('poe2');
    expect(loaded.baseTypes).toEqual(good);
    await expect(poe2With(base).search('poe2')).rejects.toThrow(refused);
    await expect(
      poe2With({ ...good, classes: { 'Iron Greaves': 3 } }).search('poe2'),
    ).rejects.toThrow(refused);
    await expect(
      poe2With({ ...good, flavour: { Atziri: 'a line' } }).search('poe2'),
    ).rejects.toThrow(refused);
  });

  it('a file that is not the table the build writes rejects naming it', async () => {
    const data = createGameData({
      fetch: async () => await Promise.resolve(new Response('{"entries":"no"}')),
      url: (file) => file,
    });

    await expect(data.stash()).rejects.toThrow(/is not the table the build writes/u);
  });
});
