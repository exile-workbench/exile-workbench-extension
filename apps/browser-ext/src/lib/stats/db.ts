// S33 R4: the stats-table pass of the matcher (Factory: createStatsDb builds the matcher index once per table): PoB-to-trade wording aliases, negation, implied values, (Local) ids by item class, jewel pools and the live-verified id overrides (pts: src/lib/stat-db.ts, written new).
import type {
  JewelFamily,
  JewelPools,
  StatEntry,
  StatIds,
  StatMatcher,
  StatsTable,
} from '../game-data/tables.ts';

/** The item classes that decide which id a local-or-global wording means. */
export type ItemCategory = 'armour' | 'weapon' | 'jewel' | 'other';

/** A stats-table hit: `maxOnly` = the trade site matches this stat by `value.max` only. */
export type DbHit = { readonly id: string; readonly value?: number; readonly maxOnly: boolean };

/** One line or several joined lines to match, with the context that picks among a bucket's ids. */
export type DbQuery = {
  readonly text: string;
  /** PoB's roll of the first line; absent = the midpoint of each "(a-b)". */
  readonly fraction: number | undefined;
  readonly preferred: string;
  readonly category: ItemCategory;
  readonly family: JewelFamily | null;
  /** The base's item class from the game's base table (PoE2: EE2's `craftable.category`); absent when unknown. */
  readonly itemClass?: string | undefined;
  /** A unique (or relic): EE2's rarity fallback of a class-gated entry. */
  readonly unique?: boolean;
};

type Candidate = {
  readonly matcher: StatMatcher;
  readonly entry: StatEntry;
  readonly regex: RegExp;
};

/**
 * One game's matcher rules as data (S33 R12): the group order, the live-verified id and group overrides, the
 * PoB-to-trade wording aliases, the trigger-craft cooldown pair, and the jewel pool and implicit section of a base.
 * PoE1's are this file's constants; PoE2 passes its own table, so no rule of one game fires on the other.
 */
export type StatRules = {
  readonly groupOrder: readonly string[];
  readonly groupOverrides: Readonly<Record<string, readonly string[]>>;
  readonly idOverrides: Readonly<Record<string, string>>;
  readonly aliases: readonly (readonly [RegExp, string])[];
  readonly cooldown: { readonly stat: string; readonly eightSeconds: string } | null;
  /** The PoB mod pool a jewel base rolls from; null = no pool restriction. */
  readonly jewelFamily: (baseType: string | null) => JewelFamily | null;
  /** The group an item's implicit lines prefer (a PoE1 cluster jewel's are enchants). */
  readonly implicitSection: (baseType: string | null) => string;
  /**
   * The ids a class-gated (`sel`) entry takes for the queried item, or null when the game's rule refuses to pick
   * (the line then stays unmatched).
   */
  readonly pickIds: (entry: StatEntry, query: DbQuery) => StatIds | null;
  /** The uniques whose support line is a random roll, searched by its `indexable_support_*` id (matchMods). */
  readonly randomSupportUniques: readonly string[];
};

/**
 * PoE1's uniques whose "Socketed Gems are Supported by Level # <gem>" line is a rolled variant, one per support gem: PoB
 * generates them from its gem list (vendor/pob1/src/Data/Uniques/Special/Generated.lua:36-37, 44-45 name them, 70-75
 * add the lines). The item's name is the only signal the build carries: its PoB text holds the rolled line alone.
 */
const POE1_RANDOM_SUPPORT_UNIQUES: readonly string[] = [
  'Forbidden Shako',
  'Replica Forbidden Shako',
] as const;

/** The stats table indexed by folded wording, and the jewel pools as sets: build once, match many. */
export type StatsDb = {
  readonly rules: StatRules;
  readonly maxLines: number;
  readonly index: ReadonlyMap<string, readonly Candidate[]>;
  /** Each trade id's first table entry: its position in the table and its first matcher's wording. */
  readonly placeById: ReadonlyMap<string, { readonly order: number; readonly wording: string }>;
  readonly pools: Readonly<Record<JewelFamily, ReadonlySet<number>>>;
};

// APT's resolve.test name per item class: the `sel` gate a class opens.
const CATEGORY_TEST = { armour: 'ARMOUR', weapon: 'WEAPON' } as const satisfies Partial<
  Record<ItemCategory, string>
>;

// Explicit first (most mods), pseudo last (an aggregate: right only when nothing else is there).
const GROUP_ORDER: readonly string[] = [
  'explicit',
  'enchant',
  'implicit',
  'crafted',
  'fractured',
  'pseudo',
] as const;

// Live-verified on the trade site: stat_4079888060 ("# Added Passive Skills are Jewel Sockets") answers only as enchant.
const GROUP_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  stat_4079888060: ['enchant'],
} as const;

// Live-verified ids for wordings GGG lists under several ids: the id that has listings. ("#% increased Movement Speed
// if you haven't been Hit Recently": stat_1177358866 is the boots family with listings.) A fixed support line's
// indexable id is matchMods' rule (fixedSupportId), not an entry here.
const ID_OVERRIDES: Readonly<Record<string, string>> = {
  'explicit.stat_308396001': 'explicit.stat_1177358866',
} as const;

// The trigger-spell bench craft: stat_1582781759 indexes only the old 4 s rolls and matches only by value.max; an
// 8 s roll is stat_3079007202, whose value is the trigger chance (live-verified in the old extension).
const COOLDOWN_STAT = 'stat_1582781759';
const COOLDOWN_8S_STAT = 'stat_3079007202';

// PoB wordings the trade text spells differently; applied to the item's lines, never to the table.
const ALIASES: readonly (readonly [RegExp, string])[] = [
  [/during Flask Effect/giu, 'during Effect'],
  [/Trigger a Socketed Spell when you Use a Skill/giu, 'Trigger a Socketed Spell on Using a Skill'],
  // PoB drops "Raised" before these two forms only; "maximum number of Spectres" keeps its wording.
  [/(?<!Raised )\bSpectres(?= have\b|')/giu, 'Raised Spectres'],
  [
    /Critical Strike Chance for Spells per Raised Spectre/giu,
    'Spell Critical Strike Chance per Raised Spectre',
  ],
  [/\bArea of Effect of Area Skills\b/giu, 'Area of Effect'],
] as const;

const ABYSS_EYES: readonly string[] = [
  'Murderous Eye Jewel',
  'Searching Eye Jewel',
  'Ghastly Eye Jewel',
  'Hypnotic Eye Jewel',
] as const;

/** The PoB1 mod pool a jewel base rolls from; null for anything else. */
const poe1JewelFamily = (baseType: string | null): JewelFamily | null => {
  if (baseType === null || baseType === '') {
    return null;
  }
  if (baseType.endsWith('Cluster Jewel')) {
    return 'cluster';
  }
  if (ABYSS_EYES.includes(baseType)) {
    return 'abyss';
  }
  return baseType.endsWith('Jewel') ? 'jewel' : null;
};

/** PoE1's rules: the constants above; a cluster jewel's implicits (passive count, sockets, grants) are enchants in game. */
const POE1_STAT_RULES = {
  groupOrder: GROUP_ORDER,
  groupOverrides: GROUP_OVERRIDES,
  idOverrides: ID_OVERRIDES,
  aliases: ALIASES,
  cooldown: { stat: COOLDOWN_STAT, eightSeconds: COOLDOWN_8S_STAT },
  jewelFamily: poe1JewelFamily,
  implicitSection: (baseType: string | null): string =>
    (baseType ?? '').includes('Cluster Jewel') ? 'enchant' : 'implicit',
  // PoE1: the old extension's two gates (APT's ARMOUR and WEAPON tests by slot class); no gate = the entry's own ids.
  pickIds: (entry: StatEntry, query: DbQuery): StatIds => {
    const test: string | undefined =
      query.category === 'armour' || query.category === 'weapon'
        ? CATEGORY_TEST[query.category]
        : undefined;
    return entry.sel?.find((s) => s.cat === test) ?? entry;
  },
  randomSupportUniques: POE1_RANDOM_SUPPORT_UNIQUES,
} as const satisfies StatRules;

const NUMBER = '([+-]?\\d+(?:\\.\\d+)?)';
const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/gu;

const decimals = (text: string): number => text.split('.')[1]?.length ?? 0;

/**
 * PoB's "(a-b)" resolved: with the roll fraction the item's own value a + f*(b-a) rounded half-up to the bounds'
 * decimals (PoB's applyRange), without it the unrounded midpoint.
 */
export const resolveRanges = (text: string, fraction: number | undefined): string =>
  text.replace(RANGE, (_whole, a: string, b: string) => {
    const lo = Number(a);
    const hi = Number(b);
    if (fraction === undefined) {
      return String((lo + hi) / 2);
    }
    const power = 10 ** Math.max(decimals(a), decimals(b));
    return String(Math.floor((lo + fraction * (hi - lo)) * power + 0.5) / power);
  });

const isLetter = (c: string | undefined): boolean =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
const isDigitOrUnderscore = (c: string | undefined): boolean =>
  c !== undefined && ((c >= '0' && c <= '9') || c === '_');

/**
 * Every word's trailing 's' made optional both ways, inside an already escaped pattern: "Sockets" and "Socket"
 * both become "Sockets?". A letter run glued to a digit or '_' is not a word and stays.
 */
export const optionalPlurals = (pattern: string): string => {
  let out = '';
  for (let i = 0; i < pattern.length;) {
    if (!isLetter(pattern[i])) {
      out += pattern[i] ?? '';
      i++;
      continue;
    }
    let end = i;
    while (isLetter(pattern[end])) {
      end++;
    }
    const word = pattern.slice(i, end);
    const singular = word.endsWith('s') || word.endsWith('S') ? word.slice(0, -1) : word;
    out += isDigitOrUnderscore(pattern[end]) ? word : `${singular}s?`;
    i = end;
  }
  return out;
};

/** Every id whose first table entry has the same wording as `id`'s (a merge keeps them in separate entries), table order. */
export const sameWordingIds = (db: StatsDb, id: string): readonly string[] => {
  const wording = db.placeById.get(id)?.wording;
  return wording === undefined
    ? []
    : [...db.placeById].filter(([, place]) => place.wording === wording).map(([other]) => other);
};

/**
 * Of ids GGG's list words alike, the one the table lists first when the table holds two or more of them under one
 * wording (APT's `trivial-merge`, e.g. stats.ndjson:2381 merges `stat_3251705960` and `stat_1740200922`); else
 * undefined, and the list's own order stands.
 */
export const mergedFirstId = (db: StatsDb, ids: readonly string[]): string | undefined => {
  const placed = ids.flatMap((id) => {
    const place = db.placeById.get(id);
    return place === undefined ? [] : [{ id, ...place }];
  });
  const first = placed.toSorted((a, b) => a.order - b.order)[0];
  const merged = placed.filter((p) => p.wording === first?.wording).length >= 2;
  return merged ? first?.id : undefined;
};

/**
 * `text` as a regex literal, escaping only characters that are syntax in every regex flavour: the stash search's
 * escapes each spend one of the field's 250 characters.
 */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

// Lossy on purpose (literal numbers fold too): a bucket hit is only a candidate until its regex matches.
const foldKey = (text: string): string =>
  text
    .split('\n')
    .map((line) =>
      line
        .replace(RANGE, '#')
        .replace(/[+-]?\d+(?:\.\d+)?/gu, '#')
        .replace(/[+-]#/gu, '#')
        .replace(/#+/gu, '#')
        // PoB pluralizes the noun after a count ("# Charges"), the trade text does not.
        .replace(/#\s+([A-Za-z]+?)s\b/gu, '# $1')
        .toLowerCase()
        .replace(/[ \t]+/gu, ' ')
        .trim(),
    )
    .join('\n');

// '#' (with the table's sign marker) captures a number; every other number stays literal, so "a # second Cooldown"
// and a fixed-cooldown twin with the same folded key stay apart.
const matcherRegex = (str: string): RegExp =>
  new RegExp(
    `^${str
      .split(/[+-]?#/u)
      .map((part) => optionalPlurals(escapeRegex(part)))
      .join(NUMBER)}$`,
    'iu',
  );

/** The stats table's index (every matcher form under its folded key) and the pools: built once per table. */
const placesOf = (table: StatsTable): StatsDb['placeById'] => {
  const placeById = new Map<string, { readonly order: number; readonly wording: string }>();
  for (const [order, entry] of table.entries.entries()) {
    const wording = entry.matchers[0]?.str ?? '';
    for (const id of Object.values(entry.ids).flat()) {
      if (!placeById.has(id)) {
        placeById.set(id, { order, wording });
      }
    }
  }
  return placeById;
};

export const createStatsDb = (
  table: StatsTable,
  pools: JewelPools,
  rules: StatRules = POE1_STAT_RULES,
): StatsDb => {
  const index = new Map<string, Candidate[]>();
  for (const entry of table.entries) {
    for (const matcher of entry.matchers) {
      // GGG's "Passage" trailing line is never rendered by PoB, and PoB may render a wrapped matcher as one line.
      const forms = new Set([matcher.str, matcher.str.replace(/\nPassage$/u, '')]);
      for (const form of [...forms]) {
        if (form.includes('\n')) {
          forms.add(form.replaceAll('\n', ' '));
        }
      }
      for (const form of forms) {
        const key = foldKey(form);
        const bucket = index.get(key) ?? [];
        bucket.push({ matcher, entry, regex: matcherRegex(form) });
        index.set(key, bucket);
      }
    }
  }
  // A literal matcher names one exact roll: tried before a templated sibling (stable sort keeps the rest in order).
  for (const bucket of index.values()) {
    bucket.sort(
      (a, b) => Number(a.matcher.str.includes('#')) - Number(b.matcher.str.includes('#')),
    );
  }
  return {
    rules,
    maxLines: table.maxLines,
    index,
    placeById: placesOf(table),
    pools: {
      abyss: new Set(pools.families.abyss),
      jewel: new Set(pools.families.jewel),
      cluster: new Set(pools.families.cluster),
    },
  };
};

type Scope = { readonly preferred: string; readonly family: JewelFamily | null };

const pickId = (db: StatsDb, ids: StatIds['ids'], scope: Scope): string | undefined => {
  const anyId = Object.values(ids)[0]?.[0] ?? '';
  const statKey = anyId.slice(anyId.indexOf('.') + 1);
  const order = db.rules.groupOverrides[statKey] ?? [
    scope.preferred,
    ...db.rules.groupOrder.filter((g) => g !== scope.preferred),
  ];
  for (const group of order) {
    const id = ids[group]?.[0];
    if (id === undefined) {
      continue;
    }
    // A live-verified override wins over the pool outright.
    const override = db.rules.idOverrides[id];
    if (override !== undefined) {
      return override;
    }
    const hash = /stat_(\d+)/u.exec(id)?.[1];
    if (scope.family === null || (hash !== undefined && db.pools[scope.family].has(Number(hash)))) {
      return id;
    }
  }
  return undefined;
};

const carriesGroup = (entry: StatEntry, group: string): boolean =>
  entry.ids[group] !== undefined || (entry.sel?.some((s) => s.ids[group] !== undefined) ?? false);

const hitOf = (
  candidate: Candidate,
  captures: readonly string[],
  chosen: {
    readonly ids: StatIds;
    readonly id: string;
    readonly cooldown: StatRules['cooldown'];
  },
): DbHit => {
  const { ids, id, cooldown } = chosen;
  if (ids.nv !== undefined) {
    return { id, maxOnly: false };
  }
  let value = candidate.matcher.val;
  if (value === undefined && captures.length > 0) {
    value = captures.map(Number).reduce((a, b) => a + b, 0) / captures.length;
  }
  // `neg` turns "reduced" onto the table's "increased" orientation; `inv` turns it back where GGG spells it reduced.
  if (value !== undefined && (candidate.matcher.neg !== undefined) !== (ids.inv !== undefined)) {
    value = -value;
  }
  if (cooldown !== null && id.includes(cooldown.stat)) {
    return value === 8
      ? { id: id.replace(cooldown.stat, cooldown.eightSeconds), maxOnly: false }
      : { id, ...(value === undefined ? {} : { value }), maxOnly: true };
  }
  return { id, ...(value === undefined ? {} : { value }), maxOnly: false };
};

type Pass = {
  readonly bucket: readonly Candidate[];
  readonly resolved: string;
  readonly query: DbQuery;
  /** Only candidates carrying the line's own group: the first refusal. */
  readonly ownGroupOnly: boolean;
  /** The pool restriction of this pass; null = none. */
  readonly family: JewelFamily | null;
};

const matchInBucket = (db: StatsDb, pass: Pass): DbHit | null => {
  const { query } = pass;
  for (const candidate of pass.bucket) {
    if (pass.ownGroupOnly && !carriesGroup(candidate.entry, query.preferred)) {
      continue;
    }
    const hit = candidate.regex.exec(pass.resolved);
    if (hit === null) {
      continue;
    }
    // A `sel` entry: one wording, other ids on an item class (local versus global); the game's rule picks.
    const ids = db.rules.pickIds(candidate.entry, query);
    if (ids === null) {
      continue;
    }
    const id = pickId(db, ids.ids, { preferred: query.preferred, family: pass.family });
    if (id !== undefined) {
      return hitOf(candidate, hit.slice(1), { ids, id, cooldown: db.rules.cooldown });
    }
  }
  return null;
};

/**
 * The stats-table hit for one line (or several joined lines), or null. A candidate carrying the line's own group
 * gets the first refusal; on a jewel every pass runs first restricted to the ids its family's pool can roll.
 */
export const matchDb = (db: StatsDb, query: DbQuery): DbHit | null => {
  const text = db.rules.aliases.reduce((out, [re, to]) => out.replace(re, to), query.text);
  const bucket = db.index.get(foldKey(text));
  if (bucket === undefined) {
    return null;
  }
  const resolved = resolveRanges(text, query.fraction);
  for (const family of query.family === null ? [null] : [query.family, null]) {
    for (const ownGroupOnly of [true, false]) {
      const hit = matchInBucket(db, { bucket, resolved, query, ownGroupOnly, family });
      if (hit !== null) {
        return hit;
      }
    }
  }
  return null;
};
