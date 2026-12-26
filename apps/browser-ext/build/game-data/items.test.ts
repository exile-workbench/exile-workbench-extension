// @layer unit. S33 R20: the item db out of the recorded game items, PoB's unique items and APT's names: whose class an item takes, which lines a term may come from and which it only avoids, on inline inputs.
import { describe, expect, it } from 'vitest';
import { buildItemDb, readGameItems, readTattoos, readUniques, type GameItems } from './items.ts';

const UNIQUES = `-- Item data (c) Grinding Gear Games

return {
-- Weapon: Bow
[[
Death's Harp
Death Bow
Variant: Pre 3.0.0
Variant: Current
Source: Drops from unique{The Shaper}
Selected Variant: 2
Requires Level 44, 107 Dex
Implicits: 1
{variant:1}(30-50)% increased Critical Strike Chance
{tags:attack}{variant:2}+50% to Global Critical Strike Multiplier
Limited to: 1
]],[[
Item Class: Jewels
Rarity: Unique
Mycelium Core
Cobalt Jewel
Item Level: 84
You have no Life Regeneration
]],
}
`;
/** PoB's file with enough other uniques to pass the reader's floor. */
const pobUniques = (): string =>
  UNIQUES + Array.from({ length: 1000 }, (_, i) => `[[\nFiller ${String(i)}\nDeath Bow\n]]`).join();

const GAME = {
  classHelp: { Jewel: ['Place into an allocated Jewel Socket.'] },
  help: ['Corrupted'],
  uniqueFlavour: { 'The Harvest': ['Reaped.'] },
  items: [
    { n: 'Death Bow', c: 'Bow', t: [], a: ['(30-50)% increased Critical Strike Chance'] },
    { n: 'Cobalt Jewel', c: 'Jewel', t: [], a: [] },
    { n: 'Arc', c: 'Active Skill Gem', t: [], a: [] },
    { n: 'Runegraft of Suffering', c: 'StackableCurrency', t: ['Right click.'], a: [] },
    { n: 'The Doctor', c: 'DivinationCard', t: ['Klopek the Cannibal'], a: ['Headhunter'] },
  ],
} as const satisfies GameItems;
const APT = [
  { name: 'Arc of Surging', gem: { transfigured: true, normalVariant: 'Arc' } },
  { name: 'The Harvest', unique: { base: 'Death Bow' } },
  { name: "Death's Harp", unique: { base: 'Death Bow' } },
  { name: 'No Such Base', unique: { base: 'Gone Bow' } },
] as const;
const FLAVOUR = `return {
	[2] = {
		id = "UniqueBow2a",
		name = "Filler 1",
		text = {
			"Shared.",
			"A blinding shriek.",
		},
	},
	[3] = {
		id = "UniqueBow2b",
		name = "Filler 1",
		text = {
			"Shared.",
			"Haunting screams.",
		},
	},
	[1] = {
		id = "UniqueBow1",
		name = "Death's Harp",
		text = {
			"Death's music",
			"",
			"^8is \\"sweet\\".",
		},
	},
}
`;
const TATTOOS = `return {
	["nodes"] = {
		["Runegraft of Suffering"] = {
			["MaximumConnected"] = 100, 
			["dn"] = "Runegraft of Suffering", 
			["icon"] = "Art/x.png", 
			["sd"] = {
				[1] = "50% increased \\"Damage\\"\\nwhile Ailing", 
				[2] = "Limited to 1", 
			}, 
		}, 
		["Gone Tattoo"] = {
			["dn"] = "Gone Tattoo", 
			["sd"] = {
				[1] = "4% increased Life", 
			}, 
		}, 
	},
}
`;

describe('readUniques', () => {
  it("keeps each unique's name and printed lines, without PoB's marks and notes, a note before the name included", () => {
    expect(readUniques(UNIQUES)).toEqual([
      {
        name: "Death's Harp",
        lines: [
          'Death Bow',
          '(30-50)% increased Critical Strike Chance',
          '+50% to Global Critical Strike Multiplier',
          'Limited to: 1',
        ],
      },
      { name: 'Mycelium Core', lines: ['Cobalt Jewel', 'You have no Life Regeneration'] },
    ]);
  });
});

describe('readTattoos', () => {
  it('reads each effect line under its item’s name, an escaped line break as two lines', () => {
    expect(readTattoos(TATTOOS)).toEqual({
      'Runegraft of Suffering': ['50% increased "Damage"', 'while Ailing', 'Limited to 1'],
      'Gone Tattoo': ['4% increased Life'],
    });
  });
});

describe('buildItemDb', () => {
  const texts = { flavour: FLAVOUR, tattoos: TATTOOS };
  const db = buildItemDb({ game: GAME, items: APT, uniques: pobUniques(), ...texts });

  it("a unique takes its base's class, its flavour is a term source without PoB's colour, its mods are avoid only", () => {
    expect(db["death's harp"]).toEqual({
      c: 'Bow',
      t: ["death's music", 'is "sweet".'],
      a: [
        '(30-50)% increased critical strike chance',
        '+50% to global critical strike multiplier',
        'limited to: 1',
      ],
    });
  });

  it('of a name with two flavours only the lines both print are a term source, the others are avoided', () => {
    expect(db['filler 1']).toEqual({
      c: 'Bow',
      t: ['shared.'],
      a: ['a blinding shriek.', 'haunting screams.'],
    });
  });

  it('a unique PoB does not list takes the recorded flavour, a gem variant its plain gem’s class', () => {
    expect(db['the harvest']).toEqual({ c: 'Bow', t: ['reaped.'], a: [] });
    expect(db['arc of surging']?.c).toBe('Active Skill Gem');
  });

  it('every item of a class avoids the line the game prints under that class, and a base item keeps its own lines apart', () => {
    expect(db['mycelium core']?.a).toContain('place into an allocated jewel socket.');
    expect(db['the doctor']).toEqual({
      c: 'DivinationCard',
      t: ['klopek the cannibal'],
      a: ['headhunter'],
    });
  });

  it('a runegraft avoids its effect from PoB, a tattoo the game no longer names is left out', () => {
    expect(db['runegraft of suffering']).toEqual({
      c: 'StackableCurrency',
      t: ['right click.'],
      a: ['50% increased "damage"', 'while ailing', 'limited to 1'],
    });
    expect(db['gone tattoo']).toBeUndefined();
  });

  it('a name whose base is no known item is left out, and a PoB file that reads as near nothing throws', () => {
    expect(db['no such base']).toBeUndefined();
    expect(() => buildItemDb({ game: GAME, items: APT, uniques: UNIQUES, ...texts })).toThrow(
      /gave 2 uniques \(floor 1000\)/u,
    );
  });
});

describe('readGameItems', () => {
  it('takes the recorded shape whole and refuses a malformed member naming it', () => {
    expect(readGameItems(GAME)).toEqual(GAME);
    expect(() => readGameItems([])).toThrow(/game-items\.json \(root\)/u);
    expect(() => readGameItems({ ...GAME, classHelp: { Jewel: 'x' } })).toThrow(
      /classHelp "Jewel"/u,
    );
    expect(() => readGameItems({ ...GAME, items: [{ n: 'A', c: 'B', t: [], a: [1] }] })).toThrow(
      /item 0/u,
    );
  });
});
