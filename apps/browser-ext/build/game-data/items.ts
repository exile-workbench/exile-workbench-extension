// The item db (R20): every PoE1 item name with its class, its own lines and its avoid-only lines, from the recorded game items (sources/game-items.json), PoB's unique items, flavour texts and tattoos and APT's item names. Exports buildItemDb, readGameItems, readTattoos, readUniques, UNIQUE_FILES. Output type in src/lib/game-data/tables.ts.
import type { ItemDb } from '../../src/lib/game-data/tables.ts';
import { isRecord, isStringArray, stringAt, type JsonRecord } from './json-shape.ts';
import { readFlavours } from './poe2.ts';

/** PoB's unique items, one file a slot, under `vendor/pob1/src/Data/Uniques/` (graft.lua is empty; of Special/ only race.lua is a list). */
export const UNIQUE_FILES = [
  ...['amulet.lua', 'axe.lua', 'belt.lua', 'body.lua', 'boots.lua', 'bow.lua', 'claw.lua'],
  ...['dagger.lua', 'fishing.lua', 'flask.lua', 'gloves.lua', 'helmet.lua', 'jewel.lua'],
  ...['mace.lua', 'quiver.lua', 'ring.lua', 'shield.lua', 'staff.lua', 'sword.lua'],
  ...['tincture.lua', 'wand.lua', 'Special/race.lua'],
] as const;

type Item = ItemDb[string];
type NamedItem = Item & { readonly n: string };

/** `sources/game-items.json`, written by scripts/gen-ext-items.mjs. */
export type GameItems = {
  /** Item class -> the lines the game prints under the items of it. */
  readonly classHelp: Readonly<Record<string, readonly string[]>>;
  /** Every line an item popup can print whatever the item. */
  readonly help: readonly string[];
  /** Unique -> its flavour, where PoB's FlavourText.lua has none. */
  readonly uniqueFlavour: Readonly<Record<string, readonly string[]>>;
  readonly items: readonly NamedItem[];
};

const shapeError = (at: string): Error =>
  new Error(
    `game data: game-items.json ${at} has the wrong shape. Fix: restore it from git, or record it again (sources/provenance.md).`,
  );

const readItem = (item: unknown, at: number): NamedItem => {
  const { n, c, t, a } = isRecord(item) ? item : {};
  if (typeof n !== 'string' || typeof c !== 'string' || !isStringArray(t) || !isStringArray(a)) {
    throw shapeError(`item ${String(at)}`);
  }
  return { n, c, t, a };
};

const readLineLists = (value: unknown, at: string): Readonly<Record<string, readonly string[]>> => {
  if (!isRecord(value)) {
    throw shapeError(at);
  }
  const lists = Object.entries(value).map(([name, lines]) => {
    if (!isStringArray(lines)) {
      throw shapeError(`${at} "${name}"`);
    }
    return [name, lines] as const;
  });
  return Object.fromEntries(lists);
};

/** The recorded game items, checked entry by entry (the stash regex trusts them whole). */
export const readGameItems = (value: unknown): GameItems => {
  const { classHelp, help, uniqueFlavour, items } = isRecord(value) ? value : {};
  if (!isStringArray(help) || !Array.isArray(items)) {
    throw shapeError('(root)');
  }
  return {
    classHelp: readLineLists(classHelp, 'classHelp'),
    help,
    uniqueFlavour: readLineLists(uniqueFlavour, 'uniqueFlavour'),
    items: items.map(readItem),
  };
};

/** A unique as PoB writes it: its name and every printed line after it, its base among them. */
type Unique = { readonly name: string; readonly lines: readonly string[] };

// PoB's own notes on an item, `<label>: ...`, which the game does not print.
const NOTES: readonly string[] = [
  ...['Variant', 'Implicits', 'Source', 'League', 'Upgrade', 'Version', 'Crafted', 'Sockets'],
  ...['LevelReq', 'Item Level', 'Item Class', 'Rarity', 'Prefix', 'Suffix'],
] as const;
const isNote = (line: string): boolean =>
  NOTES.includes(line.split(':', 1)[0] ?? '') ||
  /^(?:Selected|Has Alt) .*Variant|^Requires Level \d/u.test(line);

/** PoB's `[[ ... ]]` blocks: marks like `{variant:1}` dropped, notes left out. */
export const readUniques = (lua: string): readonly Unique[] =>
  lua
    .split('[[')
    .slice(1)
    .map((block) => {
      const [name = '', ...rest] = (block.split(']]')[0] ?? '')
        .split('\n')
        .map((line) => line.replaceAll(/\{[^{}]*\}/gu, '').trim())
        .filter((line) => line !== '' && !isNote(line));
      return { name, lines: rest };
    });

// PoB's Data/TattooPassives.lua: an entry's `["dn"]` is the item's name, its numbered strings are its effect and limits.
const TATTOO_LINE = /^\t*\[(?:("dn")|\d+)\] = "((?:[^"\\]|\\.)*)",?\s*$/u;

/** Each tattoo's and runegraft's effect, which the game's item tables do not carry. */
export const readTattoos = (lua: string): Readonly<Record<string, readonly string[]>> => {
  const effects: Record<string, string[]> = {};
  let name = '';
  for (const line of lua.split('\n')) {
    const [, isName, text = ''] = TATTOO_LINE.exec(line) ?? [];
    const lines = text.split(String.raw`\n`).map((l) => l.replaceAll(/\\(.)/gu, '$1'));
    if (isName !== undefined) {
      name = text;
    } else if (text !== '') {
      effects[name] = [...(effects[name] ?? []), ...lines];
    }
  }
  return effects;
};

type ItemDbInputs = {
  readonly game: GameItems;
  /** APT's items.ndjson records. */
  readonly items: readonly JsonRecord[];
  /** PoB's UNIQUE_FILES, joined. */
  readonly uniques: string;
  /** PoB's Data/FlavourText.lua. */
  readonly flavour: string;
  /** PoB's Data/TattooPassives.lua. */
  readonly tattoos: string;
};

/** Fewer uniques than this means PoB's format drifted and the reader saw near nothing. */
const UNIQUE_FLOOR = 1000;

/** An APT unique's base or a gem variant's plain gem: the item whose class it shares. */
const kinOf = (item: JsonRecord): string | undefined => {
  const { unique, gem } = item;
  if (isRecord(unique)) {
    return stringAt(unique, 'base');
  }
  return isRecord(gem) ? stringAt(gem, 'normalVariant') : undefined;
};

/** The uniques and the gem variants, which the game's base items do not name; one whose base is unknown is left out. */
const variantsOf = (
  { game, items, uniques, flavour }: ItemDbInputs,
  classOf: (name: string) => string | undefined,
): readonly NamedItem[] => {
  const fromPob = readFlavours(flavour);
  const named = (name: string, base: string | undefined, a: readonly string[]): NamedItem[] => {
    const c = base === undefined ? undefined : classOf(base);
    // One record a flavour: an item prints one of them (Windshriek has two).
    const texts = fromPob[name] ?? [game.uniqueFlavour[name] ?? []];
    return c === undefined ? [] : texts.map((t) => ({ n: name, c, t, a }));
  };
  const pob = readUniques(uniques).flatMap(({ name, lines }) => {
    const base = lines.find((line) => classOf(line) !== undefined);
    return named(
      name,
      base,
      lines.filter((line) => line !== base),
    );
  });
  if (pob.length < UNIQUE_FLOOR) {
    throw new Error(
      `game data: PoB's Data/Uniques gave ${String(pob.length)} uniques (floor ${String(UNIQUE_FLOOR)}). Fix: PoB's format changed; update readUniques.`,
    );
  }
  return [...pob, ...items.flatMap((i) => named(stringAt(i, 'name') ?? '', kinOf(i), []))];
};

/** PoB colours a line with `^8` or `^xAABBCC`, which the game does not print. */
const COLOUR = /\^(?:x[0-9a-f]{6}|\d)/giu;

const lower = (...lines: readonly (readonly string[])[]): readonly string[] => [
  ...new Set(
    lines
      .flat()
      .map((line) => line.replaceAll(COLOUR, '').trim().toLowerCase())
      .filter((line) => line !== ''),
  ),
];

/** Two records of one name: a copy prints either, so only a line of both is a term source and the rest is avoided. */
const merged = (held: Item, item: Item): Item => {
  const t = held.t.filter((line) => item.t.includes(line));
  const either = [...held.t, ...item.t].filter((line) => !t.includes(line));
  return { c: held.c, t, a: lower(held.a, item.a, either) };
};

/** Lower-cased name -> the item. */
export const buildItemDb = (inputs: ItemDbInputs): ItemDb => {
  const { game } = inputs;
  const classes = new Map(game.items.map((item) => [item.n.toLowerCase(), item.c]));
  const variants = variantsOf(inputs, (name) => classes.get(name.toLowerCase()));
  const db = new Map<string, Item>();
  for (const { n, c, t, a } of [...variants, ...game.items]) {
    const name = n.toLowerCase();
    const item = { c, t: lower(t), a: lower(game.classHelp[c] ?? [], a) };
    const held = db.get(name);
    db.set(name, held === undefined ? item : merged(held, item));
  }
  for (const [n, effect] of Object.entries(readTattoos(inputs.tattoos))) {
    const held = db.get(n.toLowerCase());
    if (held !== undefined) {
      db.set(n.toLowerCase(), { ...held, a: lower(held.a, effect) });
    }
  }
  return Object.fromEntries(db);
};
