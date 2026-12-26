// @layer unit. S33 R4: parseItemText reads PoB's item text into its header, mod lines with tags and roll fractions, and the item flags; inline cases per rule, then every item of the four copied builds.
import { readFixture } from '@exile-workbench/config/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodePob } from '../pob/decode.ts';
import { parsePobXml } from '../pob/xml.ts';
import { parseItemText, stripTags } from './item-lines.ts';

const item = (...lines: string[]): string => lines.join('\n');

describe('parseItemText', () => {
  it('splits implicits from explicits by the Implicits count and keeps each tag as a flag with the range fraction', () => {
    const parsed = parseItemText(
      item(
        'Rarity: RARE',
        'Doom Clasp',
        'Stygian Vise',
        'Item Level: 86',
        'Implicits: 1',
        '{crafted}{range:0.5}Has (1-2) Abyssal Sockets',
        '{fractured}{range:0.25}+(80-90) to maximum Life',
        '{crafted}+25% to Cold Resistance',
        'Corrupted',
      ),
    );
    expect(parsed).toEqual({
      rarity: 'RARE',
      name: 'Doom Clasp',
      baseType: 'Stygian Vise',
      mods: [
        {
          text: 'Has (1-2) Abyssal Sockets',
          implicit: true,
          fractured: false,
          crafted: true,
          fraction: 0.5,
        },
        {
          text: '+(80-90) to maximum Life',
          implicit: false,
          fractured: true,
          crafted: false,
          fraction: 0.25,
        },
        { text: '+25% to Cold Resistance', implicit: false, fractured: false, crafted: true },
      ],
      corrupted: true,
      synthesised: false,
      influences: [],
      quality: null,
      itemLevel: 86,
      links: 0,
    });
  });

  it("drops the game's property lines an imported item keeps among its mods: a flask's or charm's state, a weapon's printed numbers and the foil mark", () => {
    const explicit = '25% increased Critical Hit Chance';
    const textsOf = (...lines: string[]) =>
      parseItemText(
        item('Rarity: UNIQUE', 'A Name', 'A Base', 'Implicits: 0', ...lines, explicit),
      ).mods.map((mod) => mod.text);

    // PoE1 flasks and PoE2 flasks and charms as two live pobb.in builds carry them (13.12.2026).
    expect(
      textsOf(
        'Lasts 8.20 Seconds',
        'Consumes 29 of 65 Charges on use',
        'Currently has 65 Charges',
        'Recovers 1980 Life over 3 Seconds',
        'Recovers 67 Mana every 2 Seconds',
        'Foil Unique (Celestial Ruby)',
      ),
    ).toEqual([explicit]);
    expect(
      textsOf(
        'Lightning Damage: 2-30',
        'Critical Hit Chance: 15.27%',
        'Critical Strike Chance: 6.50%',
        'Attacks per Second: 1.58',
      ),
    ).toEqual([explicit]);
    // A mod that only starts like one stays.
    expect(textsOf('Recovers 5% of Life over 3 Seconds when you Block')).toEqual([
      'Recovers 5% of Life over 3 Seconds when you Block',
      explicit,
    ]);
  });

  it('drops the lines of an unselected variant on any of the variant axes, flags included', () => {
    const parsed = parseItemText(
      item(
        'Rarity: UNIQUE',
        'Militant Faith',
        'Timeless Jewel',
        'Selected Variant: 2',
        'Selected Alt Variant: 5',
        'Implicits: 0',
        '{variant:1}Carved to glorify 2000 new faithful',
        '{variant:2,3}Carved to glorify 4000 new faithful',
        '{variant:5}1% increased Totem Damage per 10 Devotion',
        '{variant:6}Corrupted',
      ),
    );
    expect(parsed.mods.map((m) => m.text)).toEqual([
      'Carved to glorify 4000 new faithful',
      '1% increased Totem Damage per 10 Devotion',
    ]);
    expect(parsed.corrupted).toBe(false);
  });

  it("rejoins a line wrapped after you've and lowers the Implicits count by each join inside it", () => {
    const parsed = parseItemText(
      item(
        'Rarity: MAGIC',
        'Seething Divine Life Flask of Staunching',
        'Implicits: 3',
        "Enchant line when you've",
        'been Hit Recently',
        'Recovers 10% Life',
        '{range:1}Immunity to Bleeding during Flask Effect',
      ),
    );
    expect(parsed.name).toBe('Seething Divine Life Flask of Staunching');
    expect(parsed.baseType).toBeNull();
    expect(parsed.mods.map((m) => [m.text, m.implicit])).toEqual([
      ["Enchant line when you've been Hit Recently", true],
      ['Recovers 10% Life', true],
      ['Immunity to Bleeding during Flask Effect', false],
    ]);
  });

  it('keeps a mod worded Key: value, drops metadata, flag, note and pre-marker lines, and reads quality, links and influences', () => {
    const parsed = parseItemText(
      item(
        'Rarity: RARE',
        'Grim Coil',
        'Large Cluster Jewel',
        'Shaper Item',
        'Searing Exarch Item',
        'Quality (Elemental Modifiers): +20%',
        'Sockets: R-R-G B-B',
        'Synthesised Item',
        'Implicits: 1',
        'Added Small Passive Skills grant: 12% increased Fire Damage',
        'Cluster Jewel Node Count: 8',
        'Radius: Large',
        '^1note for later',
        'Mirrored',
        '1 Added Passive Skill is Prodigious Defence',
      ),
    );
    expect(parsed.mods.map((m) => [m.text, m.implicit])).toEqual([
      ['Added Small Passive Skills grant: 12% increased Fire Damage', true],
      ['1 Added Passive Skill is Prodigious Defence', false],
    ]);
    expect(parsed.influences).toEqual(['Shaper Item', 'Searing Exarch Item']);
    expect(parsed.quality).toBe(20);
    expect(parsed.links).toBe(3);
    expect(parsed.synthesised).toBe(true);
  });

  it('reads every mod line as explicit when the item has no Implicits marker, and a normal item names its base', () => {
    const parsed = parseItemText(
      item('Rarity: NORMAL', 'Iron Ring', 'Quality: +12%', 'Adds 1 to 4 Physical Damage'),
    );
    expect(parsed).toMatchObject({
      rarity: 'NORMAL',
      name: null,
      baseType: 'Iron Ring',
      quality: 12,
    });
    expect(parsed.mods).toEqual([
      { text: 'Adds 1 to 4 Physical Damage', implicit: false, fractured: false, crafted: false },
    ]);
  });

  it('reads every item of the four copied builds: implicits first, each mod a tag-free line of its text, none twice beyond the text', async () => {
    let items = 0;
    for (const n of [1, 2, 3, 4]) {
      const code =
        readFixture(`apps/browser-ext/test/fixtures/pobbin/build${String(n)}.pob.txt`).split(
          '\n',
        )[0] ?? '';
      const xml = await decodePob(code);
      const build = xml.ok ? parsePobXml(xml.value) : null;
      expect(build?.ok).toBe(true);
      for (const { text } of build?.ok === true ? build.value.items : []) {
        items++;
        const parsed = parseItemText(text);
        const cleaned = text.split('\n').map(stripTags);
        const firstExplicit = parsed.mods.findIndex((m) => !m.implicit);
        const bad = parsed.mods.filter(
          (m, i) =>
            m.text.includes('{') ||
            (firstExplicit !== -1 && i > firstExplicit && m.implicit) ||
            (!cleaned.includes(m.text) && !m.text.includes("you've ")) ||
            parsed.mods.filter((o) => o.text === m.text).length >
              cleaned.filter((l) => l === m.text).length,
        );
        expect(bad, `build${String(n)}: ${text.split('\n')[1] ?? ''}`).toEqual([]);
      }
    }
    expect(items).toBeGreaterThan(200);
  });
});

describe('parseItemText properties', () => {
  it('no list of lines makes it throw, and every kept mod is one input line with its tags stripped', () => {
    // A line ending "you've" joins the next one (PoB's wrap); kept out so every mod maps to one line.
    const line = fc.string({ maxLength: 40 }).filter((l) => !l.trim().endsWith("you've"));
    fc.assert(
      fc.property(fc.array(line, { maxLength: 12 }), (lines) => {
        const stripped = lines.map((l) => stripTags(l.trim()));
        const mods = parseItemText(lines.join('\n')).mods.map((m) => m.text);
        expect(mods.filter((m) => !stripped.includes(m))).toEqual([]);
      }),
    );
  });
});
