// S33 R15: the model of PoE1's stash search (a case-insensitive regex per line of the whole Ctrl+C block, a space ANDs terms unless the query is quote-wrapped) and the universal lines every item prints, which every pattern must miss (`pts: src/lib/item-text.ts`, written new).

/** The PoE1 search field's length (`pts:` design spec iteration 10; poe.re's RegexResultBox agrees). */
export const FIELD_LENGTH = 250;

// Labels the Ctrl+C block prints before a value, lower-cased (awakened-poe-trade's client strings, GGG's item API
// property names, PoB's catalyst qualities). A label the game does not print only over-bans.
const LABELS = [
  ...['item level', 'level', 'stack size', 'quality', 'experience', 'str', 'dex', 'int', 'class'],
  ...[
    'map tier',
    'area level',
    'monster level',
    'item quantity',
    'item rarity',
    'monster pack size',
  ],
  ...['more maps', 'more scarabs', 'more currency', 'more divination cards', 'map area'],
  ...['armour', 'evasion rating', 'energy shield', 'ward', 'chance to block', 'physical damage'],
  ...[
    'elemental damage',
    'chaos damage',
    'critical strike chance',
    'attacks per second',
    'weapon range',
  ],
  ...['limited to', 'radius', 'memory strands', 'talisman tier', 'corpse level', 'intangibility'],
  ...['wings revealed', 'heist target', 'charge', 'mercenary level', 'cost', 'reservation'],
  ...[
    'cost & reservation multiplier',
    'mana multiplier',
    'cast time',
    'cooldown time',
    'souls per use',
  ],
  ...['effectiveness of added damage', 'attack damage'],
  ...[
    ...['attack', 'attribute', 'caster', 'critical', 'defence', 'elemental', 'elemental damage'],
    ...['life and mana', 'physical and chaos', 'physical and chaos damage', 'prefix', 'resistance'],
    ...['speed', 'suffix'],
  ].map((kind) => `quality (${kind} modifiers)`),
] as const;

// What may follow `label: ` (1 stands for any number) and what the game appends to a value.
const VALUE_FORMS = [
  ...['1', '1%', '+1%', '1-1', '1/1', '1.1', '1.1%', '1 (max)', '1-1, 1-1', '1 mana', '1 life'],
  ...['1% mana', '1% life', '1.1 sec', '1.1 metres', '1 metre'],
] as const;
const VALUE_TAILS = ['', ' (augmented)', ' (unmet)', ' (augmented) (unmet)'] as const;

// Property lines written as a sentence (flasks, Vaal gems, heist contracts).
const HEIST_JOBS = [
  ...['lockpicking', 'brute force', 'perception', 'demolition', 'counter-thaumaturgy'],
  ...['trap disarmament', 'agility', 'deception', 'engineering'],
] as const;
const SENTENCES = [
  ...['currently has 1 charges', 'consumes 1 of 1 charges on use', 'lasts 1 seconds'],
  ...['recovers 1 life over 1 seconds', 'recovers 1 mana over 1 seconds', 'can store 1 use'],
  'can store 1 uses',
  ...HEIST_JOBS.map((job) => `requires ${job} (level 1)`),
] as const;

// The hyphenless trade tags of poe.ninja's currency tab a price note (`~b/o 5 alch`) can name. A hyphenated tag is left
// out: banning it made patterns up to 26 characters longer (`pts:` measured), so its fragments stay legal.
const PRICE_TAGS = [
  ...['alch', 'alt', 'annul', 'aug', 'bauble', 'blessed', 'chance', 'chaos', 'chrome', 'divine'],
  ...['exalted', 'fusing', 'gcp', 'jewellers', 'mirror', 'portal', 'regal', 'regret', 'scour'],
  ...['scrap', 'transmute', 'vaal', 'whetstone', 'wisdom'],
] as const;

/**
 * Carrier lines for the property, requirement and note blocks. The avoid set bans every substring of a line, so one line
 * per fragment is enough: `level: N` for N in 0-9999 bans every number up to four digits and every piece of one.
 * Known limits: a label other than `level` joined to a number (`t: 23`) and punctuation beside a number (`20%`) stay
 * legal; both carry a space or a symbol the term cost already penalises.
 */
const propertyLines = (): readonly string[] => [
  ...Array.from({ length: 10_000 }, (_, n) => `level: ${String(n)}`),
  ...Array.from({ length: 1000 }, (_, n) => `cast time: ${(n / 100).toFixed(2)} sec`),
  ...LABELS.flatMap((label) => [`${label}: 1`, `${label}: +1%`]),
  ...VALUE_FORMS.flatMap((form) => VALUE_TAILS.map((tail) => `level: ${form}${tail}`)),
  ...PRICE_TAGS.flatMap((tag) => [`note: ~b/o 1 ${tag}`, `note: ~price 1 ${tag}`]),
  'note: ~b/o 1/2 chaos',
  'note: ~price 1.5 divine',
  ...SENTENCES,
];

const ITEM_CLASSES = [
  ...['stackable currency', 'divination cards', 'map fragments', 'maps', 'jewels', 'abyss jewels'],
  ...[
    'skill gems',
    'support gems',
    'rings',
    'amulets',
    'belts',
    'body armours',
    'helmets',
    'gloves',
  ],
  ...[
    'boots',
    'shields',
    'quivers',
    'life flasks',
    'mana flasks',
    'hybrid flasks',
    'utility flasks',
  ],
  ...[
    'tinctures',
    'claws',
    'daggers',
    'wands',
    'one hand swords',
    'two hand swords',
    'one hand axes',
  ],
  ...[
    'two hand axes',
    'one hand maces',
    'two hand maces',
    'bows',
    'staves',
    'sceptres',
    'fishing rods',
  ],
  ...[
    'warstaves',
    'relics',
    'contracts',
    'blueprints',
    'heist tools',
    'incubators',
    'metamorph samples',
  ],
  ...[
    'currency',
    'quest items',
    'misc map items',
    'atlas region upgrade items',
    'sanctified relics',
  ],
] as const;
const RARITIES = [
  ...['normal', 'magic', 'rare', 'unique', 'currency', 'gem', 'divination card', 'quest item'],
  'relic',
] as const;

/**
 * Lines any item prints whatever it is, lower-cased with values filled in (`Stack Size:` alone would not ban `1/2`).
 * Avoided in both scopes: the game reads the whole block, and a term out of `Item Class: Stackable Currency` lights the
 * whole tab. Over-banning costs a character, under-banning lights everything.
 */
export const UNIVERSAL_LINES: readonly string[] = [
  ...ITEM_CLASSES.map((c) => `item class: ${c}`),
  ...RARITIES.map((r) => `rarity: ${r}`),
  '--------',
  ...propertyLines(),
  ...['requirements:', 'requires level 68, 155 str, 155 dex, 155 int', 'requires level 1'],
  ...['sockets: r-g-b-w', 'radius: small', 'radius: medium', 'radius: large', 'radius: very large'],
  ...['radius: variable', 'cast time: instant'],
  ...['corrupted', 'unidentified', 'mirrored', 'split', 'superior', 'synthesised item'],
  ...['fractured item', 'searing exarch item', 'eater of worlds item', 'shaper item', 'elder item'],
  ...['crusader item', 'redeemer item', 'hunter item', 'warlord item', 'replica', 'veiled'],
  ...['league: standard', 'shift click to unstack.', 'right click to drink.'],
  ...['place into an allocated jewel socket.', 'can be used in a personal map device.'],
  'travel to this map by using it in a personal map device. maps can only be used once.',
] as const;

/** One item's Ctrl+C block in parts, top to bottom. */
export type ItemBlock = {
  readonly itemClass: string;
  readonly rarity: string;
  readonly name: string;
  readonly properties: readonly string[];
  readonly description: readonly string[];
  readonly flavour: readonly string[];
  readonly note: string;
};

/** The Ctrl+C block as the search reads it: lower-cased lines, `--------` between non-empty blocks. */
export const renderItemBlock = (item: ItemBlock): readonly string[] =>
  [
    [`Item Class: ${item.itemClass}`, `Rarity: ${item.rarity}`, item.name],
    item.properties,
    item.description,
    item.flavour,
    [item.note],
  ]
    .filter((block) => block.length > 0)
    .flatMap((block, at) => (at === 0 ? block : ['--------', ...block]))
    .map((line) => line.toLowerCase());

/** A query's AND-ed terms: the whole body when wrapped in quotes at both ends, else split on spaces. */
const termsOf = (query: string): readonly string[] =>
  query.length > 1 && query.startsWith('"') && query.endsWith('"')
    ? [query.slice(1, -1)]
    : query.split(' ').filter((term) => term !== '');

const compile = (term: string): RegExp | undefined => {
  try {
    return new RegExp(term, 'iu');
  } catch {
    return undefined; // an invalid query highlights nothing in game either
  }
};

/**
 * Whether the game's search highlights an item: every term must match some line on its own. The space rule is the one
 * part no primary source states (community tools quote their output), so the generator quotes and never relies on it.
 */
export const gameSearchMatches = (query: string, itemLines: readonly string[]): boolean => {
  const terms = termsOf(query).map(compile);
  return (
    terms.length > 0 &&
    terms.every((re) => re !== undefined && itemLines.some((line) => re.test(line)))
  );
};
