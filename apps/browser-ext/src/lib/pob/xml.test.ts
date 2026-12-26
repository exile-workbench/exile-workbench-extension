// @layer unit. S33 R3: the strict XML reader (no DOMParser in an MV3 service worker) and the PoB build read from it, on hand-written XML and the four copied builds.
import { readFixture } from '@exile-workbench/config/testing';
import type { PobBuild } from '@exile-workbench/contracts/browser-ext';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodePob } from './decode.ts';
import { MAX_XML_ATTRIBUTES, MAX_XML_NODES, parsePobXml, readXml, type XmlElement } from './xml.ts';

const codeOf = (n: number): string =>
  readFixture(`apps/browser-ext/test/fixtures/pobbin/build${String(n)}.pob.txt`).split('\n')[0] ??
  '';

const rootOf = (xml: string): XmlElement | null => {
  const read = readXml(xml);
  return read.ok ? read.value : null;
};

const buildOf = (xml: string): PobBuild | null => {
  const parsed = parsePobXml(xml);
  return parsed.ok ? parsed.value : null;
};

const pob = (body: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding>${body}</PathOfBuilding>`;

describe('readXml', () => {
  it('reads elements, attributes and text in order, decoding the five entities and character references', () => {
    const root = rootOf(
      `<?xml version="1.0"?><!-- a note --><A x="1 &amp; 2" y='&quot;q&apos;'>a&lt;b&gt;c&#65;&#x42;<B/><C z="&#x1F600;">t</C></A>`,
    );

    expect(root).toEqual({
      name: 'A',
      attrs: new Map([
        ['x', '1 & 2'],
        ['y', `"q'`],
      ]),
      children: [
        'a<b>cAB',
        { name: 'B', attrs: new Map(), children: [] },
        { name: 'C', attrs: new Map([['z', '\u{1F600}']]), children: ['t'] },
      ],
    });
  });

  it('refuses a DOCTYPE, an entity declaration, CDATA, an undeclared entity and malformed markup', () => {
    const refused = [
      '<!DOCTYPE A [<!ENTITY e "x">]><A>&e;</A>',
      '<A><!ENTITY e "x"></A>',
      '<A><![CDATA[x]]></A>',
      '<A>&e;</A>',
      '<A>a & b</A>',
      '<A x="&#0;"/>',
      '<A x="&#x110000;"/>',
      '<A></B>',
      '<A>',
      '<A/><B/>',
      'text<A/>',
      '<A x="1" x="2"/>',
      '<A x=1/>',
      '<A><?pi x?></A>',
      '',
      `${'<A>'.repeat(300)}${'</A>'.repeat(300)}`,
    ];

    for (const xml of refused) {
      expect(readXml(xml)).toEqual({ ok: false, error: 'malformed-xml' });
    }
  });

  it('refuses a document past the node cap (4 M empty elements) or the attribute cap, and reads one exactly at each cap', () => {
    // `n` nodes: the root and n - 1 empty children.
    const nodes = (n: number): string => `<A>${'<a/>'.repeat(n - 1)}</A>`;
    // Four attributes per element keeps the node count far under its cap; `extra` attributes ride on one more element.
    const attributes = (n: number, extra: string): string =>
      `<A>${'<a w="" x="" y="" z=""/>'.repeat(n / 4)}<b${extra}/></A>`;
    const refused = { ok: false, error: 'malformed-xml' };

    expect(readXml(nodes(4_000_000))).toEqual(refused);
    expect(readXml(nodes(MAX_XML_NODES + 1))).toEqual(refused);
    expect(readXml(nodes(MAX_XML_NODES)).ok).toBe(true);
    expect(readXml(attributes(MAX_XML_ATTRIBUTES, ' v=""'))).toEqual(refused);
    expect(readXml(attributes(MAX_XML_ATTRIBUTES, '')).ok).toBe(true);
  });
});

describe('parsePobXml', () => {
  it('the four copied builds parse, set titles without colour codes', async () => {
    const counts = [];
    for (const n of [1, 2, 3, 4]) {
      const xml = await decodePob(codeOf(n));
      const build = xml.ok ? buildOf(xml.value) : null;
      expect(build).not.toBeNull();
      counts.push([build?.itemSets.length, build?.specs.length, build?.skillSets.length]);
      const titles = [build?.itemSets, build?.specs, build?.skillSets].flatMap((sets) =>
        (sets ?? []).map((s) => s.title),
      );
      expect(titles.filter((t) => /\^(?:x[0-9A-Fa-f]{6}|\d)/u.test(t))).toEqual([]);
    }
    // Probed on the decoded XML: titled ItemSet, Spec and SkillSet elements of builds 1-3; build 4 has untitled ones.
    expect(counts.slice(0, 3)).toEqual([
      [9, 10, 8],
      [12, 17, 15],
      [7, 7, 7],
    ]);
  });

  it('answers not-a-pob-code for XML that is not a PoB build and for malformed XML', () => {
    expect(parsePobXml('<Other/>')).toEqual({ ok: false, error: 'not-a-pob-code' });
    expect(parsePobXml('<PathOfBuilding>')).toEqual({ ok: false, error: 'not-a-pob-code' });
  });

  it('reads items, item sets, specs and skills as pobb.in names them', () => {
    const build = buildOf(
      pob(
        `<Build mainSocketGroup="2"/>` +
          `<Tree activeSpec="2"><Spec title="^4Lvl &amp; 1" nodes="10,20"><Sockets><Socket nodeId="10" itemId="7"/><Socket nodeId="30" itemId="0"/></Sockets></Spec><Spec nodes=""/></Tree>` +
          `<Items activeItemSet="5"><Item id="7">\n\tRarity: RARE\n\tNew Item<ModRange id="1"/>\n\n\tCrimson Jewel\n</Item>` +
          `<ItemSet id="3" title=""><Slot name="Helmet" itemId="0"/><Slot name="Ring 1" itemId="7"/></ItemSet><ItemSet id="5"><Slot name="Ring 1" itemId="7"/></ItemSet></Items>` +
          `<Skills activeSkillSet="9"><SkillSet id="9"><Skill slot="Weapon 1" imbuedSupport="Added Fire Damage"><Gem nameSpec="Cleave" gemId="Metadata/Items/Gems/SkillGemCleave" skillId="Cleave" level="nil" quality="20" enabled="false"/><Gem nameSpec="Melee Physical Damage" skillId="SupportMeleePhysicalDamage" level="20"/></Skill><Skill label="x"/></SkillSet></Skills>`,
      ),
    );

    expect(build).toEqual({
      items: [{ id: 7, text: 'Rarity: RARE\nNew Item\nCrimson Jewel' }],
      itemSets: [
        { title: '', slots: [{ name: 'Ring 1', itemId: 7 }] },
        { title: '5', slots: [{ name: 'Ring 1', itemId: 7 }] },
      ],
      activeItemSet: 1,
      specs: [
        {
          title: 'Lvl & 1',
          nodes: [10, 20],
          sockets: [
            { nodeId: 10, itemId: 7 },
            { nodeId: 30, itemId: 0 },
          ],
        },
        { title: '<Default>', nodes: [], sockets: [] },
      ],
      activeSpec: 1,
      skillSets: [
        {
          title: '9',
          skills: [
            {
              slot: 'Weapon 1',
              gems: [
                {
                  name: 'Cleave',
                  skillId: 'Cleave',
                  gemId: 'Metadata/Items/Gems/SkillGemCleave',
                  level: 0,
                  quality: 20,
                  enabled: false,
                  support: false,
                },
                {
                  name: 'Melee Physical Damage',
                  skillId: 'SupportMeleePhysicalDamage',
                  gemId: null,
                  level: 20,
                  quality: 0,
                  enabled: true,
                  support: true,
                },
                {
                  name: 'Added Fire Damage',
                  skillId: null,
                  gemId: null,
                  level: 0,
                  quality: 0,
                  enabled: true,
                  support: true,
                },
              ],
            },
            { slot: null, gems: [] },
          ],
        },
      ],
      activeSkillSet: 0,
      mainSocketGroup: 2,
    });
  });

  it('a legacy build with skills straight under Skills reads as one untitled set; an absent active set is the first', () => {
    const build = buildOf(
      pob(
        `<Tree activeSpec="4"><Spec/></Tree><Skills><Skill><Gem nameSpec="Spell Echo"/></Skill></Skills>`,
      ),
    );

    expect(build?.skillSets).toEqual([
      {
        title: '',
        skills: [
          { slot: null, gems: [expect.objectContaining({ name: 'Spell Echo', support: false })] },
        ],
      },
    ]);
    expect([
      build?.activeSpec,
      build?.activeItemSet,
      build?.activeSkillSet,
      build?.mainSocketGroup,
    ]).toEqual([0, 0, 0, 0]);
  });
});

// A generated element tree, serialised with the five entities; two text runs never touch (the reader would join them).
type Tree = {
  readonly name: string;
  readonly attrs: readonly (readonly [string, string])[];
  readonly children: readonly (Tree | string)[];
};
const escapeXml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
const serialise = (tree: Tree): string => {
  const attrs = tree.attrs.map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
  const inner = tree.children
    .map((c) => (typeof c === 'string' ? escapeXml(c) : serialise(c)))
    .join('');
  return inner === '' ? `<${tree.name}${attrs}/>` : `<${tree.name}${attrs}>${inner}</${tree.name}>`;
};
const plain = (element: XmlElement): Tree => ({
  name: element.name,
  attrs: [...element.attrs],
  children: element.children.map((c) => (typeof c === 'string' ? c : plain(c))),
});
const countNodes = (element: XmlElement): number =>
  1 + element.children.reduce((n, c) => n + (typeof c === 'string' ? 1 : countNodes(c)), 0);
const xmlText = fc.string({ unit: 'grapheme', minLength: 1, maxLength: 12 });
const xmlName = fc.stringMatching(/^[A-Za-z_][\w.:-]{0,6}$/u);
const { tree: treeArb } = fc.letrec<{ tree: Tree }>((tie) => ({
  tree: fc.record({
    name: xmlName,
    attrs: fc.uniqueArray(fc.tuple(xmlName, fc.string({ maxLength: 8 })), {
      maxLength: 3,
      selector: ([k]) => k,
    }),
    children: fc
      .array(fc.oneof({ depthSize: 'small' }, xmlText, tie('tree')), { maxLength: 4 })
      .map((children) =>
        children.filter((c, i) => typeof c !== 'string' || typeof children[i - 1] !== 'string'),
      ),
  }),
}));

describe('readXml properties', () => {
  it('no string makes it throw, and an accepted one stays within the node cap', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (text) => {
        const read = readXml(text);
        expect(read.ok ? countNodes(read.value) <= MAX_XML_NODES : read.error).toSatisfy(
          (v: unknown) => v === true || v === 'malformed-xml',
        );
      }),
    );
  });

  it('a generated well-formed tree reads back as itself', () => {
    fc.assert(
      fc.property(treeArb, (tree) => {
        const read = readXml(serialise(tree));
        expect(read.ok ? plain(read.value) : read.error).toEqual(tree);
      }),
    );
  });
});
