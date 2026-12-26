// S33 R3: the PoB build XML read without DOMParser (an MV3 service worker has none): a small strict XML reader that refuses a DOCTYPE, CDATA, processing instructions past the prolog and every entity but the five predefined ones, then the PoB model pobb.in renders from, parsed by the contracts schema.
import { parseWith, type Result } from '@exile-workbench/contracts';
import { PobBuildSchema } from '@exile-workbench/contracts/browser-ext';
import type {
  PobBuild,
  PobGem,
  PobItem,
  PobItemSet,
  PobSkill,
  PobSkillSet,
  PobSocket,
  PobTreeSpec,
} from '@exile-workbench/contracts/browser-ext';
import { stripColourCodes } from './colour-code.ts';

export type XmlElement = {
  readonly name: string;
  readonly attrs: ReadonlyMap<string, string>;
  readonly children: readonly XmlNode[];
};
type XmlNode = XmlElement | string;

type OpenElement = {
  readonly name: string;
  readonly attrs: Map<string, string>;
  readonly children: XmlNode[];
};

// Far deeper than PoB's own nesting (5 levels); a hostile document cannot drive the walks below into the stack limit.
const MAX_DEPTH = 256;
/**
 * Nodes (elements and text runs) and attributes one document may hold. The largest recorded build (build2, 674,115
 * bytes) holds 10,463 nodes and 16,240 attributes (measured 10.12.2026): about ten times that. Without the caps a
 * 16 MB document of `<a/>` cost 1.1 GB of heap; the inflate cap (decode.ts) bounds the attribute bytes.
 */
export const MAX_XML_NODES = 100_000;
export const MAX_XML_ATTRIBUTES = 200_000;
const PREDEFINED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as const;

const isPredefined = (ref: string): ref is keyof typeof PREDEFINED =>
  Object.hasOwn(PREDEFINED, ref);

// A character reference names a Unicode scalar value: no NUL, no surrogate, nothing past U+10FFFF.
const refChar = (ref: string): string | null => {
  if (isPredefined(ref)) {
    return PREDEFINED[ref];
  }
  const m = /^#(?:x([0-9A-Fa-f]{1,6})|(\d{1,7}))$/u.exec(ref);
  if (m === null) {
    return null;
  }
  const code = m[1] === undefined ? Number.parseInt(m[2] ?? '', 10) : Number.parseInt(m[1], 16);
  const scalar = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return scalar ? String.fromCodePoint(code) : null;
};

const decodeRefs = (raw: string): string | null => {
  let out = '';
  let at = 0;
  for (;;) {
    const amp = raw.indexOf('&', at);
    if (amp === -1) {
      return out + raw.slice(at);
    }
    const semi = raw.indexOf(';', amp);
    const ch = semi === -1 ? null : refChar(raw.slice(amp + 1, semi));
    if (ch === null) {
      return null;
    }
    out += raw.slice(at, amp) + ch;
    at = semi + 1;
  }
};

/** The reader's state over one text: the position, the open elements and the root once closed. */
class XmlReader {
  readonly #text: string;
  readonly #stack: OpenElement[] = [];
  readonly #patterns = {
    name: /[A-Za-z_][\w.:-]*/uy,
    attr: /\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/uy,
    tagEnd: /\s*(\/?)>/uy,
  };
  #pos = 0;
  #nodes = 0;
  #attributes = 0;
  #root: XmlElement | null = null;

  constructor(text: string) {
    this.#text = text;
  }

  read(): XmlElement | null {
    this.#skipProlog();
    while (this.#pos < this.#text.length) {
      if (!this.#step()) {
        return null;
      }
    }
    return this.#stack.length === 0 ? this.#root : null;
  }

  #skipProlog(): void {
    if (this.#text.charCodeAt(0) === 0xfeff) {
      this.#pos = 1;
    }
    if (/^<\?xml\s/u.test(this.#text.slice(this.#pos, this.#pos + 6))) {
      const end = this.#text.indexOf('?>', this.#pos);
      this.#pos = end === -1 ? this.#pos : end + 2;
    }
  }

  #step(): boolean {
    const lt = this.#text.indexOf('<', this.#pos);
    const end = lt === -1 ? this.#text.length : lt;
    if (end > this.#pos && !this.#addText(this.#text.slice(this.#pos, end))) {
      return false;
    }
    this.#pos = end;
    return lt === -1 || this.#markup();
  }

  #markup(): boolean {
    const at = this.#pos;
    if (this.#text.startsWith('<!--', at)) {
      const close = this.#text.indexOf('-->', at + 4);
      this.#pos = close + 3;
      return close !== -1;
    }
    if (this.#text.startsWith('</', at)) {
      return this.#closeTag();
    }
    // A DOCTYPE, an entity declaration, CDATA or a processing instruction fails here: no tag name starts with ! or ?.
    return this.#openTag();
  }

  #addText(raw: string): boolean {
    const parent = this.#stack.at(-1);
    if (parent === undefined) {
      return raw.trim() === '';
    }
    const text = decodeRefs(raw);
    if (text === null || ++this.#nodes > MAX_XML_NODES) {
      return false;
    }
    parent.children.push(text);
    return true;
  }

  #sticky(which: 'name' | 'attr' | 'tagEnd', at: number): RegExpExecArray | null {
    const re = this.#patterns[which];
    re.lastIndex = at;
    return re.exec(this.#text);
  }

  #openTag(): boolean {
    const name = this.#sticky('name', this.#pos + 1);
    if (name === null || ++this.#nodes > MAX_XML_NODES) {
      return false;
    }
    const attrs = new Map<string, string>();
    let at = this.#pos + 1 + name[0].length;
    for (let m = this.#sticky('attr', at); m !== null; m = this.#sticky('attr', at)) {
      const value = decodeRefs(m[2] ?? m[3] ?? '');
      const key = m[1] ?? '';
      if (value === null || attrs.has(key) || ++this.#attributes > MAX_XML_ATTRIBUTES) {
        return false;
      }
      attrs.set(key, value);
      at += m[0].length;
    }
    const end = this.#sticky('tagEnd', at);
    if (end === null) {
      return false;
    }
    this.#pos = at + end[0].length;
    const element: OpenElement = { name: name[0], attrs, children: [] };
    if (end[1] === '/') {
      return this.#attach(element);
    }
    this.#stack.push(element);
    return this.#stack.length <= MAX_DEPTH;
  }

  #closeTag(): boolean {
    const name = this.#sticky('name', this.#pos + 2);
    const end = name === null ? null : this.#sticky('tagEnd', this.#pos + 2 + name[0].length);
    const open = this.#stack.pop();
    if (name === null || end === null || end[1] === '/' || open?.name !== name[0]) {
      return false;
    }
    this.#pos += 2 + name[0].length + end[0].length;
    return this.#attach(open);
  }

  #attach(element: XmlElement): boolean {
    const parent = this.#stack.at(-1);
    if (parent !== undefined) {
      parent.children.push(element);
      return true;
    }
    if (this.#root !== null) {
      return false;
    }
    this.#root = element;
    return true;
  }
}

/** The document's root element, or `malformed-xml` for anything that is not one well-formed element this reader accepts. */
export const readXml = (text: string): Result<XmlElement, 'malformed-xml'> => {
  const root = new XmlReader(text).read();
  return root === null ? { ok: false, error: 'malformed-xml' } : { ok: true, value: root };
};

const isElement = (node: XmlNode): node is XmlElement => typeof node !== 'string';

// Every descendant named `name`, in document order.
const descendants = (element: XmlElement, name: string): XmlElement[] => {
  const found: XmlElement[] = [];
  const walk = (at: XmlElement): void => {
    for (const child of at.children.filter(isElement)) {
      if (child.name === name) {
        found.push(child);
      }
      walk(child);
    }
  };
  walk(element);
  return found;
};

const textOf = (element: XmlElement): string =>
  element.children.map((child) => (isElement(child) ? textOf(child) : child)).join('');

// PoB colour codes ("^x7F7F7F", "^4") show in PoB but not in pobb.in's select options.
const stripColour = (text: string): string => stripColourCodes(text).trim();

/** An id attribute: a decimal of at most 9 digits, else null. */
const idOf = (value: string | undefined): number | null =>
  value !== undefined && /^\d{1,9}$/u.test(value) ? Number(value) : null;

// PoB writes "nil" for an unset number.
const numberOf = (value: string | undefined): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

// The label pobb.in shows for a set: its title, else (ItemSet, SkillSet) its id, a Spec "<Default>".
const titleOf = (element: XmlElement, fallback?: string): string => {
  const title = element.attrs.get('title');
  return title === undefined ? (fallback ?? element.attrs.get('id') ?? '') : stripColour(title);
};

// The position of the set whose id the container names, 0 when it names none or one that is absent.
const activeIndex = (sets: readonly XmlElement[], id: string | undefined): number =>
  id === undefined
    ? 0
    : Math.max(
        0,
        sets.findIndex((set) => set.attrs.get('id') === id),
      );

const itemOf = (element: XmlElement): PobItem | null => {
  const id = idOf(element.attrs.get('id'));
  const lines = textOf(element)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return id === null ? null : { id, text: lines.join('\n') };
};

// One entry per slot name, the last one winning; an empty slot (item 0) is no entry.
const itemSetOf = (element: XmlElement): PobItemSet => {
  const slots = new Map<string, number>();
  for (const slot of descendants(element, 'Slot')) {
    const name = slot.attrs.get('name') ?? '';
    const itemId = idOf(slot.attrs.get('itemId'));
    if (name !== '' && itemId !== null && itemId !== 0) {
      slots.set(name, itemId);
    }
  }
  return { title: titleOf(element), slots: [...slots].map(([name, itemId]) => ({ name, itemId })) };
};

const specOf = (element: XmlElement): PobTreeSpec => {
  const sockets: PobSocket[] = [];
  for (const socket of descendants(element, 'Socket')) {
    const nodeId = idOf(socket.attrs.get('nodeId'));
    const itemId = idOf(socket.attrs.get('itemId'));
    if (nodeId !== null && itemId !== null) {
      sockets.push({ nodeId, itemId });
    }
  }
  const nodes = (element.attrs.get('nodes') ?? '').split(',').map(idOf);
  return {
    title: titleOf(element, '<Default>'),
    nodes: nodes.filter((node) => node !== null),
    sockets,
  };
};

const filled = (value: string | null): value is string => value !== null && value !== '';

/** What differs between PoB1's and PoB2's export: the root element and the gem id prefix of a support gem. */
export type PobDialect = {
  readonly root: string;
  readonly supportGemId: RegExp;
};

/** PoB1's export; pasteofexile's Gem::is_support prefix, pobb.in's own rule. */
const POE1_DIALECT = {
  root: 'PathOfBuilding',
  supportGemId: /^Metadata\/Items\/Gems\/Support/u,
} as const satisfies PobDialect;

const isSupport = (
  dialect: PobDialect,
  { gemId, skillId, name }: { gemId: string | null; skillId: string | null; name: string },
): boolean => {
  if (filled(gemId)) {
    return dialect.supportGemId.test(gemId);
  }
  if (filled(skillId)) {
    return skillId.startsWith('Support') || skillId.endsWith('Support');
  }
  return name.includes('Support');
};

const gemOf = (dialect: PobDialect, element: XmlElement): PobGem => {
  const name = element.attrs.get('nameSpec') ?? '';
  const skillId = element.attrs.get('skillId') ?? null;
  const gemId = element.attrs.get('gemId') ?? null;
  return {
    name,
    skillId,
    gemId,
    level: numberOf(element.attrs.get('level')),
    quality: numberOf(element.attrs.get('quality')),
    enabled: element.attrs.get('enabled') !== 'false',
    support: isSupport(dialect, { gemId, skillId, name }),
  };
};

// pobb.in appends an item-imbued support as a gem of its own, so it takes a click index on the page.
const skillOf = (dialect: PobDialect, element: XmlElement): PobSkill => {
  const gems = descendants(element, 'Gem').map((gem) => gemOf(dialect, gem));
  const imbued = element.attrs.get('imbuedSupport') ?? '';
  const imbuedGem: PobGem[] =
    imbued === ''
      ? []
      : [
          {
            name: imbued,
            skillId: null,
            gemId: null,
            level: 0,
            quality: 0,
            enabled: true,
            support: true,
          },
        ];
  return { slot: element.attrs.get('slot') ?? null, gems: [...gems, ...imbuedGem] };
};

const skillSetOf = (dialect: PobDialect, element: XmlElement, title: string): PobSkillSet => ({
  title,
  skills: descendants(element, 'Skill').map((skill) => skillOf(dialect, skill)),
});

// A legacy build keeps its skills straight under <Skills>: pobb.in shows them as one untitled set.
const skillSetsOf = (
  dialect: PobDialect,
  root: XmlElement,
): Pick<PobBuild, 'skillSets' | 'activeSkillSet'> => {
  const skills = descendants(root, 'Skills')[0];
  if (skills === undefined) {
    return { skillSets: [], activeSkillSet: 0 };
  }
  const sets = descendants(skills, 'SkillSet');
  return sets.length === 0
    ? { skillSets: [skillSetOf(dialect, skills, '')], activeSkillSet: 0 }
    : {
        skillSets: sets.map((set) => skillSetOf(dialect, set, titleOf(set))),
        activeSkillSet: activeIndex(sets, skills.attrs.get('activeSkillSet')),
      };
};

// <Tree activeSpec> is 1-based; out of range is the first.
const activeSpecOf = (root: XmlElement, count: number): number => {
  const active = idOf(descendants(root, 'Tree')[0]?.attrs.get('activeSpec')) ?? 0;
  return active >= 1 && active <= count ? active - 1 : 0;
};

/**
 * The build pobb.in renders, or `not-a-pob-code` when the XML is malformed, not a build of `dialect`'s PoB (PoB1 by
 * default; S33 R12 passes PoB2's), or past the schema's bounds.
 */
export const parsePobXml = (
  xml: string,
  dialect: PobDialect = POE1_DIALECT,
): Result<PobBuild, 'not-a-pob-code'> => {
  const read = readXml(xml);
  if (!read.ok || read.value.name !== dialect.root) {
    return { ok: false, error: 'not-a-pob-code' };
  }
  const root = read.value;
  const itemSets = descendants(root, 'ItemSet');
  const specs = descendants(root, 'Spec');
  const parsed = parseWith(PobBuildSchema, 'PobBuild', {
    items: descendants(root, 'Item')
      .map(itemOf)
      .filter((item) => item !== null),
    itemSets: itemSets.map(itemSetOf),
    activeItemSet: activeIndex(itemSets, descendants(root, 'Items')[0]?.attrs.get('activeItemSet')),
    specs: specs.map(specOf),
    activeSpec: activeSpecOf(root, specs.length),
    ...skillSetsOf(dialect, root),
    mainSocketGroup: numberOf(descendants(root, 'Build')[0]?.attrs.get('mainSocketGroup')),
  });
  return parsed.ok ? parsed : { ok: false, error: 'not-a-pob-code' };
};
