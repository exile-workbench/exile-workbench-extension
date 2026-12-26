// @layer module. S33 R12, AC11: the PoE2 search pipeline (decode, PoB2 XML, resolve, the PoE1 reader and matcher over PoE2's cut text and EE2's tables, the trade2 query and URL) over the recorded PoE2 pobb.in build, pinned to the hand-reviewed golden (test/fixtures/golden/poe2/REVIEW.md); PoB2's text rules and PoE2's matcher rules by hand-made lines. The golden block skips, by name, where a vendor/ submodule is not filled; a missing or changed tracked recorded source fails.
import { readFixture } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import type { PobBuild } from '@exile-workbench/contracts/browser-ext';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGameDataInMemory, vendorFilled } from '../../../test/game-data.ts';
import { isObject } from '../../../test/golden-builds.ts';
import type { BaseTypes, StatsTable } from '../game-data/tables.ts';
import { resolveSettings } from '../settings/settings.ts';
import { createStatsDb } from '../stats/db.ts';
import { createFallbackDb } from '../stats/fallback.ts';
import { parseItemText } from '../stats/item-lines.ts';
import { matchMods } from '../stats/match.ts';
import { TRADE_SITE_ORIGIN } from '../../worker/family.ts';
import { decodePob } from './decode.ts';
import {
  buildPoe2Search,
  POE2_DIALECT,
  POE2_STAT_RULES,
  poe2ItemText,
  type Poe2Tables,
} from './poe2.ts';
import { resolveTarget, type ClickTarget, type PageSelect } from './targets.ts';
import { tradeUrl } from './url.ts';
import { parsePobXml } from './xml.ts';

const LEAGUE = 'Standard';
const NO_POOLS = { families: { abyss: [], jewel: [], cluster: [] } } as const;
// The one select the recorded page sends (`pages/pobbin/game.test.ts` reads it off the page).
const SELECTS = [
  { name: 'item-set', value: 'Default', options: ['Default'] },
] as const satisfies readonly PageSelect[];
const SLOTS = [
  'Weapon 1',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
] as const;
// The recorded page: 8 jewel sockets, 13 gem rows (`test/fixtures/pobbin/poe2/PROVENANCE.md`).
const targets = (): readonly ClickTarget[] => [
  ...SLOTS.map((slot) => ({ slot })),
  ...Array.from({ length: 8 }, (_, socketIndex) => ({ socketIndex, socketCount: 8 })),
  ...Array.from({ length: 13 }, (_, gemIndex) => ({ gemIndex, gemCount: 13 })),
];

const recordedBuild = async (): Promise<PobBuild> => {
  const code = readFixture('apps/browser-ext/test/fixtures/pobbin/poe2/build-poe2.pob.txt').split(
    '\n',
  )[0];
  const xml = await decodePob(code ?? '');
  const build = xml.ok ? parsePobXml(xml.value, POE2_DIALECT) : xml;
  if (!build.ok) {
    throw new Error('the recorded PoE2 build does not read');
  }
  return build.value;
};

/** One target's outcome as the golden file holds it. */
const entryOf = (build: PobBuild, tables: Poe2Tables, target: ClickTarget): unknown => {
  const settings = resolveSettings(undefined);
  const resolved = resolveTarget(build, target, SELECTS);
  if (!resolved.ok) {
    return { target, error: resolved.error.kind };
  }
  const built = buildPoe2Search(resolved.value, tables, settings);
  if (built.kind !== 'built') {
    return { target, error: built.kind };
  }
  const url = tradeUrl('poe2', LEAGUE, built.query);
  return {
    target,
    url: url.ok ? url.value : url.error.kind,
    query: built.query,
    itemName: built.itemName,
    unmatched: built.unmatched,
  };
};

// The step's own output (makeGameData, tested in build/game-data): only its outline is checked here.
const isTable = (value: unknown): value is StatsTable =>
  isObject(value) && 'entries' in value && Array.isArray(value.entries);
const isBases = (value: unknown): value is BaseTypes =>
  isObject(value) && 'flask' in value && Array.isArray(value.flask);

// Only an unfilled vendor/ submodule skips; a missing or changed tracked recorded source fails buildGameDataInMemory.
const vendored = vendorFilled();

describe.runIf(vendored)('PoE2 search', () => {
  let tables: Poe2Tables;
  let build: PobBuild;

  beforeAll(async () => {
    const data = await buildGameDataInMemory();
    const stats = parseJsonText(data.output('poe2-stats.json') ?? '');
    const bases = parseJsonText(data.output('poe2-base-types.json') ?? '');
    if (!stats.ok || !bases.ok || !isTable(stats.value) || !isBases(bases.value)) {
      throw new Error('the PoE2 tables were not built');
    }
    tables = {
      baseTypes: bases.value,
      db: createStatsDb(stats.value, NO_POOLS, POE2_STAT_RULES),
      fallback: createFallbackDb({ result: [] }),
    };
    build = await recordedBuild();
  });

  // One rare of `base` holding `line` as its only explicit (`Implicits: 1` first: as its implicit), clicked in `slot`:
  // its filter ids and its unmatched lines.
  const searchLine = (base: string, line: string, slot: string): unknown => {
    const body = line.startsWith('Implicits: ') ? line : `Implicits: 0\n${line}`;
    const built = buildPoe2Search(
      {
        kind: 'item',
        item: { id: 1, text: `Rarity: RARE\nTest Name\n${base}\n${body}` },
        header: { rarity: 'RARE', name: 'Test Name', baseType: base },
        slot,
      },
      tables,
      resolveSettings(undefined),
    );
    return built.kind === 'built'
      ? { ids: built.query.query.stats[0]?.filters.map((f) => f.id), unmatched: built.unmatched }
      : built.kind;
  };

  it('a trap is a weapon: its accuracy and critical hit lines take the local ids', () => {
    expect(searchLine('Lead Trap', '+50 to Accuracy Rating', 'Weapon 1')).toEqual({
      ids: ['explicit.stat_691932474'],
      unmatched: [],
    });
    expect(searchLine('Lead Trap', '30% increased Critical Hit Chance', 'Weapon 1')).toEqual({
      ids: ['explicit.stat_2375316951'],
      unmatched: [],
    });
  });

  it('a line of one text and several trade ids is left unmatched, never searched by one of them', () => {
    const line = '25% more Spell Damage';
    expect(searchLine('Bone Wand', line, 'Weapon 1')).toEqual({ ids: [], unmatched: [line] });
  });

  // Hand-written ids; each line number is the `select` record of vendor/ee2/renderer/public/data/en/stats.ndjson
  // that decides it (EE2's `_resolveTranslation`, parser/stat-translations.ts:414-432; its item classes meta.ts:69-117).
  it('an item-class-gated line takes the id EE2 resolves for the base class: Focus, Buckler, Shield, Targe are ARMOUR, Quiver is no WEAPON, Sceptre is exact', () => {
    const local = { ids: ['explicit.stat_4052037485'], unmatched: [] }; // :2489 ARMOUR -> local_energy_shield
    expect(searchLine('Tasalian Focus', '+50 to maximum Energy Shield', 'Weapon 2')).toEqual(local);
    expect(searchLine('Ancient Buckler', '+50 to maximum Energy Shield', 'Weapon 2')).toEqual(
      local,
    );
    expect(searchLine('Aged Tower Shield', '+50 to maximum Energy Shield', 'Weapon 2')).toEqual(
      local,
    );
    // EE2 aa52f640 gives Avian Targe the item class Targe, in meta.ts ARMOUR since df4fc932.
    expect(searchLine('Avian Targe', '+50 to maximum Energy Shield', 'Weapon 2')).toEqual(local);
    // EE2's data and enum spell the class CrestShield, an ARMOUR member (66029a3d).
    expect(
      searchLine('Blacksteel Crest Shield', '+50 to maximum Energy Shield', 'Weapon 2'),
    ).toEqual(local);
    // :2501 test "Sceptre" -> local_spirit_+%
    expect(searchLine('Omen Sceptre', '30% increased Spirit', 'Weapon 1')).toEqual({
      ids: ['explicit.stat_3984865854'],
      unmatched: [],
    });
    // :2508 WEAPON -> local_accuracy_rating for a one-hand mace and a two-hand sword; a Quiver takes the global twin
    expect(searchLine('Akoyan Club', '+100 to Accuracy Rating', 'Weapon 1')).toEqual({
      ids: ['explicit.stat_691932474'],
      unmatched: [],
    });
    // Ancient Greatblade left the table at EE2 aa52f640; Claymore is a Two Hand Sword there.
    expect(searchLine('Claymore', '+100 to Accuracy Rating', 'Weapon 1')).toEqual({
      ids: ['explicit.stat_691932474'],
      unmatched: [],
    });
    expect(searchLine('Primed Quiver', '+100 to Accuracy Rating', 'Weapon 2')).toEqual({
      ids: ['explicit.stat_803737631'],
      unmatched: [],
    });
    // :2502 test "Shield": a shield's Mana on Kill is stat_1030153674, a Sapphire's the ungated stat_1604736568
    expect(
      searchLine('Aged Tower Shield', 'Recover 2% of maximum Mana on Kill', 'Weapon 2'),
    ).toEqual({
      ids: ['explicit.stat_1030153674'],
      unmatched: [],
    });
  });

  // Review T5: mod text, base and slot, and the trade id, each id read by hand off the named line of
  // vendor/ee2/renderer/public/data/en/stats.ndjson (`implicit.` where the line is the item's implicit).
  it.each([
    ['Ashen Staff', 'Weapon 1', '50% increased Fire Damage', 'explicit.stat_3962278098'], // :373
    [
      'Ashen Staff',
      'Weapon 1',
      'Gain 20% of Damage as Extra Fire Damage',
      'explicit.stat_3015669065',
    ], // :1422
    ['Ancestral Tiara', 'Helmet', '+50 to maximum Energy Shield', 'explicit.stat_4052037485'], // :2489 ARMOUR
    ['Ancestral Tiara', 'Helmet', '+60 to maximum Mana', 'explicit.stat_1050105434'], // :110
    ['Ancestral Tiara', 'Helmet', '80% increased Energy Shield', 'explicit.stat_4015621042'], // :345
    [
      "Adherent's Raiment",
      'Body Armour',
      'Implicits: 1\n10% increased maximum Mana',
      'implicit.stat_2748665614',
    ], // :593
    [
      'Absent Amulet',
      'Amulet',
      'Implicits: 1\n+1 to Level of all Corrupted Skill Gems',
      'implicit.stat_2251279027',
    ], // :63
    ['Abyssal Signet', 'Ring 1', '+10% to all Elemental Resistances', 'explicit.stat_2901986750'], // :731
    [
      "Adherent's Raiment",
      'Body Armour',
      '90% increased Armour and Energy Shield',
      'explicit.stat_3321629045',
    ], // :215
    ['Adherent Cuffs', 'Gloves', '25% increased Critical Damage Bonus', 'explicit.stat_3556824919'], // :277
    ['Adherent Leggings', 'Boots', '30% increased Movement Speed', 'explicit.stat_2250533757'], // :2516
    ['Absent Amulet', 'Amulet', '+30 to Spirit', 'explicit.stat_3981240776'], // :2484 the ungated (global) member
    ['Absent Amulet', 'Amulet', '15% increased Cast Speed', 'explicit.stat_2891184298'], // :251
    ['Abyssal Signet', 'Ring 1', '20% increased Rarity of Items found', 'explicit.stat_3917489142'], // :2505 default
    ['Diamond', 'Jewel 1', '10% increased Ignite Magnitude', 'explicit.stat_3791899485'], // :397
  ])('%s in %s: %s -> %s', (...row) => {
    const [base, slot, line, id] = row;
    expect(searchLine(base, line, slot)).toEqual({ ids: [id], unmatched: [] });
  });

  it('a base the PoE2 item table does not know leaves a class-gated line unmatched with the reason, never a guessed id', () => {
    expect(searchLine('Made Up Focus', '+50 to maximum Energy Shield', 'Weapon 2')).toEqual({
      ids: [],
      unmatched: [
        '+50 to maximum Energy Shield',
        'Made Up Focus is not in the PoE2 item table: lines that depend on its item class were not searched',
      ],
    });
  });

  it('a base the PoE2 item table does not know adds no reason when no class-gated line was refused: an unmatched line the table never words gets none', () => {
    expect(searchLine('Made Up Focus', 'A line no PoE2 table words at all', 'Weapon 2')).toEqual({
      ids: [],
      unmatched: ['A line no PoE2 table words at all'],
    });
  });

  it(`a recorded PoE2 pobb.in build's item yields a URL starting ${TRADE_SITE_ORIGIN}/trade2/search/poe2/<poe2League>?q= whose query equals the hand-reviewed golden`, () => {
    const golden = parseJsonText(
      readFixture('apps/browser-ext/test/fixtures/golden/poe2/build-poe2.golden.json'),
    );
    const entries = targets().map((target) => entryOf(build, tables, target));
    // The provenance member is the fixture rule's (packages/config/fitness/browser-ext.ts), not part of the pin.
    const pinned =
      golden.ok && typeof golden.value === 'object' && golden.value !== null
        ? Object.fromEntries(Object.entries(golden.value).filter(([key]) => key !== 'provenance'))
        : null;
    expect(pinned).toEqual({ league: LEAGUE, entries });
    const helmet = entries[1];
    const url = typeof helmet === 'object' && helmet !== null && 'url' in helmet ? helmet.url : '';
    expect(String(url).startsWith(`${TRADE_SITE_ORIGIN}/trade2/search/poe2/${LEAGUE}?q=`)).toBe(
      true,
    );
  });
});

describe('PoB2 item text', () => {
  it('drops rune, socket, spirit and granted-skill lines, lowers Implicits by the dropped implicit lines, and marks an enchant line', () => {
    const text = [
      'Rarity: RARE',
      'Oblivion Pole',
      'Roaring Staff',
      'Sockets: S S',
      'Rune: Greater Desert Rune',
      'Spirit: 100',
      'Implicits: 3',
      '{enchant}{rune}Gain 20% of Damage as Extra Fire Damage',
      'Grants Skill: Level 18 Unleash',
      '{enchant}Allocates Gem Enthusiast',
      '{tags:caster}{desecrated}+38 to Intelligence',
      'Sanctified',
    ].join('\n');

    const cut = poe2ItemText(text);
    const parsed = parseItemText(cut.text);

    expect(cut.runeLines).toEqual(['Gain 20% of Damage as Extra Fire Damage']);
    expect(parsed.mods).toEqual([
      { text: 'Allocates Gem Enthusiast', implicit: true, fractured: false, crafted: true },
      { text: '+38 to Intelligence', implicit: false, fractured: false, crafted: false },
    ]);
  });

  // Review T4: PoB2 keeps a unique's flavour in Data/FlavourText.lua, keyed by the unique's name; a pasted item's
  // flavour lands among its explicit lines (Classes/Item.lua BuildRaw writes explicitModLines with no marker).
  it("drops a unique's own flavour lines, as PoB2's flavour table names them, and keeps every other line", () => {
    const text = [
      'Rarity: UNIQUE',
      'Megalomaniac',
      'Diamond',
      'Implicits: 2',
      '{unscalable}{enchant}Allocates Forthcoming',
      '{unscalable}{enchant}Allocates Roil',
      "If you're going to act like you're better",
      'than everyone else, make sure you are.',
      'Corrupted',
    ].join('\n');
    const flavour = [
      "If you're going to act like you're better",
      'than everyone else, make sure you are.',
    ];

    const parsed = parseItemText(poe2ItemText(text, flavour).text);

    expect(parsed.mods.map((m) => m.text)).toEqual(['Allocates Forthcoming', 'Allocates Roil']);
  });
});

describe('PoB2 item text, any text', () => {
  it('keeps only input lines (an enchant one marked), never a negative Implicits count, and drops only no-mod or rune lines', () => {
    const line = fc.oneof(
      fc.constantFrom(
        'Implicits: 2',
        'Implicits: 0',
        'Rune: Iron Rune',
        '{enchant}{rune}+10% to Fire Resistance',
        '{enchant}Allocates Roil',
        'Grants Skill: Level 1 Spark',
        '+20 to maximum Life',
      ),
      fc.string({ maxLength: 40 }),
    );
    fc.assert(
      fc.property(fc.array(line, { maxLength: 30 }), (lines) => {
        const text = lines.join('\n');
        const input = text.split('\n').map((l) => l.trim());
        const cut = poe2ItemText(text);
        for (const out of cut.text === '' ? [] : cut.text.split('\n')) {
          const count = /^Implicits: (-?\d+)$/u.exec(out)?.[1];
          if (count !== undefined) {
            expect(Number(count)).toBeGreaterThanOrEqual(0);
          } else {
            expect(input).toContain(out.replace(/^\{crafted\}(?=.*\{enchant\})/u, ''));
          }
        }
        expect(cut.runeLines.length).toBeLessThanOrEqual(input.length);
      }),
    );
  });
});

describe('PoE2 gem name', () => {
  it("a PoE2 support gem's shown name is the query's type, with no PoE1 ' Support' suffix", () => {
    const built = buildPoe2Search(
      {
        kind: 'gem',
        gem: {
          name: "Atziri's Impatience",
          skillId: 'SupportAtzirisImpatiencePlayer',
          gemId: 'Metadata/Items/Gem/SupportGemAtzirisImpatience',
          level: 1,
          quality: 0,
          enabled: true,
          support: true,
        },
      },
      {
        baseTypes: { flask: [], other: [] },
        db: createStatsDb({ maxLines: 1, entries: [] }, NO_POOLS, POE2_STAT_RULES),
        fallback: createFallbackDb({ result: [] }),
      },
      resolveSettings(undefined),
    );

    expect(built.kind === 'built' && [built.itemName, built.query.query.type]).toEqual([
      "Atziri's Impatience",
      "Atziri's Impatience",
    ]);
  });
});

describe('PoE2 refusals', () => {
  it('a PoE2 timeless jewel is refused in words, never searched', () => {
    const text = 'Rarity: UNIQUE\nHeroic Tragedy\nTimeless Jewel\nImplicits: 0\nCorrupted';
    const built = buildPoe2Search(
      {
        kind: 'item',
        item: { id: 1, text },
        header: { rarity: 'UNIQUE', name: 'Heroic Tragedy', baseType: 'Timeless Jewel' },
        slot: null,
      },
      {
        baseTypes: { flask: [], other: [] },
        db: createStatsDb({ maxLines: 1, entries: [] }, NO_POOLS, POE2_STAT_RULES),
        fallback: createFallbackDb({ result: [] }),
      },
      resolveSettings(undefined),
    );

    expect(built).toEqual({ kind: 'not-supported', what: 'PoE2 timeless jewels' });
  });
});

describe('PoE2 matcher rules', () => {
  const table: StatsTable = {
    maxLines: 1,
    entries: [
      {
        matchers: [{ str: '#% increased Area of Effect' }],
        ids: { explicit: ['explicit.stat_280731498'] },
      },
    ],
  };
  const options = (rules: 'poe1' | 'poe2') => ({
    db:
      rules === 'poe2'
        ? createStatsDb(table, NO_POOLS, POE2_STAT_RULES)
        : createStatsDb(table, NO_POOLS),
    fallback: createFallbackDb({ result: [] }),
    settings: { useItemValues: true, matchFractured: false },
    item: { slot: 'Helmet', baseType: 'Ancestral Tiara', name: null },
  });

  it("a PoE1 alias never rewrites a PoE2 line: 'Area of Effect of Area Skills' matches on PoE1 rules only", () => {
    const line = [
      {
        text: '6% increased Area of Effect of Area Skills',
        implicit: false,
        fractured: false,
        crafted: false,
      },
    ];

    expect(matchMods(line, options('poe1')).filters.map((f) => f.id)).toEqual([
      'explicit.stat_280731498',
    ]);
    expect(matchMods(line, options('poe2'))).toEqual({
      filters: [],
      unmatched: ['6% increased Area of Effect of Area Skills'],
    });
  });
});
