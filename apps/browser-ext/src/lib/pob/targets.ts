// S33 R3: the item or gem a pobb.in click landed on, resolved against the parsed build: the set from the page's selects, an equipped slot, a jewel socket in the page's deterministic order, a gem among the ones pobb.in renders.
import type { Result } from '@exile-workbench/contracts';
import type {
  PobBuild,
  PobGem,
  PobItem,
  PobSkillSet,
} from '@exile-workbench/contracts/browser-ext';

/** What the click landed on, as the page reports it: an equipped slot, or a socket or gem by index among `count`. */
export type ClickTarget =
  | { readonly slot: string }
  | { readonly socketIndex: number; readonly socketCount: number }
  | { readonly gemIndex: number; readonly gemCount: number };

/** One loadout `<select>` of the page: its option texts in DOM order and the selected text. */
export type PageSelect = {
  readonly name: string;
  readonly value: string;
  readonly options: readonly string[];
};

/** The header lines of an item's text, as PoB writes them. */
export type ItemHeader = {
  readonly rarity: string;
  readonly name: string | null;
  readonly baseType: string | null;
};

export type Resolved =
  | {
      readonly kind: 'item';
      readonly item: PobItem;
      readonly header: ItemHeader;
      /** The equipped slot clicked; null for a socket click. */
      readonly slot: string | null;
    }
  | { readonly kind: 'gem'; readonly gem: PobGem };

/**
 * Why nothing was found: `no-item` (an empty slot or socket, no such index), `out-of-sync` (the page's count is not
 * the build's), `granted-by-item` (a skill a unique grants: no gem to trade, `name` may be '').
 */
export type ResolveRefusal =
  | { readonly kind: 'no-item' }
  | { readonly kind: 'out-of-sync' }
  | { readonly kind: 'granted-by-item'; readonly name: string };

type Resolution = Result<Resolved, ResolveRefusal>;

// pobb.in's known gear slots (pasteofexile's pob/src/serde/model.rs): every other occupied slot of an item set
// (abyssal sockets) is a socket item on the page.
const KNOWN_GEAR_SLOTS: readonly string[] = [
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
  'Flask 1',
  'Flask 2',
  'Flask 3',
  'Flask 4',
  'Flask 5',
  'Charm 1',
  'Charm 2',
  'Charm 3',
] as const;
const SWAP_SLOTS: readonly string[] = ['Weapon 1 Swap', 'Weapon 2 Swap'] as const;
const WEAPON_SLOTS: readonly string[] = ['Weapon 1', 'Weapon 2'] as const;

const refuse = (error: ResolveRefusal): Resolution => ({ ok: false, error });

/** Rarity, name and base from an item's first lines: a magic item names no base (its affixed name holds it). */
export const itemHeader = (text: string): ItemHeader => {
  const lines = text.split('\n');
  const rarity = /^Rarity: (\w+)/u.exec(lines[0] ?? '')?.[1] ?? 'RARE';
  const second = lines[1] ?? null;
  switch (rarity) {
    case 'RARE':
    case 'UNIQUE':
    case 'RELIC':
      return { rarity, name: second, baseType: lines[2] ?? null };
    case 'MAGIC':
      return { rarity, name: second, baseType: null };
    default:
      return { rarity, name: null, baseType: second };
  }
};

/**
 * The kind word the pobb.in content script sends as a select's `name` when the page labels the select (recorded
 * 10.12.2026: `aria-label` "Select gear set", "Select tree", "Select skill set"; the page gives no `name` or `id`).
 */
export const SELECT_KIND = {
  itemSet: 'item-set',
  spec: 'tree-spec',
  skillSet: 'skill-set',
} as const;

type SelectKind = (typeof SELECT_KIND)[keyof typeof SELECT_KIND];

/**
 * The set the page selected among `titles`. A select named by its kind decides alone: option scoring cannot tell
 * the item-set, tree and skill-set selects apart when a build gives all three the same titles. Without one, the
 * old worker's rule: the select whose options cover the most titles wins (the first on a tie), if it covers at
 * least max(2, titles - 1), so a tree-spec select never picks an item set by a shared title; then its value names
 * the set. Null when no select qualifies or the value names no title.
 */
const pickedIndex = (
  kind: SelectKind,
  titles: readonly string[],
  selects: readonly PageSelect[],
): number | null => {
  const named = selects.find((select) => select.name === kind);
  if (named !== undefined) {
    const index = titles.indexOf(named.value.trim());
    return index === -1 ? null : index;
  }
  const known = new Set(titles);
  let best: PageSelect | null = null;
  let bestScore = 0;
  for (const select of selects) {
    const score = select.options.filter((option) => known.has(option.trim())).length;
    if (score > bestScore) {
      best = select;
      bestScore = score;
    }
  }
  if (best === null || bestScore < Math.max(2, titles.length - 1)) {
    return null;
  }
  const value = best.value.trim();
  const index = titles.indexOf(value);
  return index === -1 ? null : index;
};

const pick = <T extends { readonly title: string }>(
  sets: readonly T[],
  active: number,
  page: { readonly kind: SelectKind; readonly selects: readonly PageSelect[] },
): T | undefined =>
  sets[
    pickedIndex(
      page.kind,
      sets.map((set) => set.title),
      page.selects,
    ) ?? active
  ];

const compare = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

type SocketKey = { readonly itemId: number; readonly header: ItemHeader | null };

// pobb.in's tree jewel order (pasteofexile's pob_item_set.rs): cluster jewels, then uniques (relics count), then
// by base type, then name; equal keys keep the XML order (sort is stable).
const socketOrder = (a: SocketKey, b: SocketKey): number => {
  const cluster = (k: SocketKey): number =>
    Number(!(k.header?.baseType?.includes('Cluster Jewel') ?? false));
  const unique = (k: SocketKey): number =>
    Number(k.header?.rarity !== 'UNIQUE' && k.header?.rarity !== 'RELIC');
  const order = [
    cluster(a) - cluster(b),
    unique(a) - unique(b),
    compare(a.header?.baseType ?? '', b.header?.baseType ?? ''),
    compare(a.header?.name ?? '', b.header?.name ?? ''),
  ];
  return order.find((difference) => difference !== 0) ?? 0;
};

/** The page's socket icons in DOM order: the item set's gear sockets, then the spec's allocated tree sockets sorted. */
const socketItemIds = (
  build: PobBuild,
  items: ReadonlyMap<number, PobItem>,
  selects: readonly PageSelect[],
): number[] => {
  const set = pick(build.itemSets, build.activeItemSet, { kind: SELECT_KIND.itemSet, selects });
  const gear = (set?.slots ?? [])
    .filter((s) => !KNOWN_GEAR_SLOTS.includes(s.name))
    .map((s) => s.itemId);
  const spec = pick(build.specs, build.activeSpec, { kind: SELECT_KIND.spec, selects });
  const allocated = new Set(spec?.nodes ?? []);
  const tree = (spec?.sockets ?? [])
    .filter((socket) => allocated.has(socket.nodeId))
    .map((socket) => {
      const item = items.get(socket.itemId);
      return { itemId: socket.itemId, header: item === undefined ? null : itemHeader(item.text) };
    })
    .sort(socketOrder)
    .map((key) => key.itemId);
  return [...gear, ...tree];
};

/** The gems pobb.in renders for a skill set, in DOM order (pasteofexile's pob_gems.rs): a click names only an index. */
const renderedGems = (set: PobSkillSet, mainSocketGroup: number): PobGem[] =>
  set.skills.flatMap((skill, i) => {
    const swap = skill.slot !== null && SWAP_SLOTS.includes(skill.slot);
    const loneEnchant =
      skill.gems.length === 1 && (skill.gems[0]?.skillId?.startsWith('Enchant') ?? false);
    const inWeapon = skill.slot !== null && WEAPON_SLOTS.includes(skill.slot);
    const shown =
      !(swap && i + 1 !== mainSocketGroup) &&
      !loneEnchant &&
      skill.gems.length > 0 &&
      (inWeapon || skill.gems.some((gem) => !gem.support));
    return shown ? skill.gems.filter((gem) => gem.enabled) : [];
  });

const resolveGem = (
  build: PobBuild,
  target: { readonly gemIndex: number; readonly gemCount: number },
  selects: readonly PageSelect[],
): Resolution => {
  const set = pick(build.skillSets, build.activeSkillSet, { kind: SELECT_KIND.skillSet, selects });
  if (set === undefined) {
    return refuse({ kind: 'no-item' });
  }
  const gems = renderedGems(set, build.mainSocketGroup);
  // A stale page or a click racing a re-render: a wrong index would search a different gem.
  if (gems.length !== target.gemCount) {
    return refuse({ kind: 'out-of-sync' });
  }
  const gem = gems[target.gemIndex];
  if (gem === undefined) {
    return refuse({ kind: 'no-item' });
  }
  // PoB keeps a unique's granted skill (and an imbued support) as a gem with no gem id: it has no trade listing.
  if (gem.gemId === null || gem.gemId === '') {
    return refuse({ kind: 'granted-by-item', name: gem.name });
  }
  return gem.name === '' ? refuse({ kind: 'no-item' }) : { ok: true, value: { kind: 'gem', gem } };
};

const itemResolution = (item: PobItem | undefined, slot: string | null): Resolution =>
  item === undefined
    ? refuse({ kind: 'no-item' })
    : { ok: true, value: { kind: 'item', item, header: itemHeader(item.text), slot } };

/** The item or gem the click landed on, or why there is none. `selects` pick the item set, tree spec and skill set. */
export const resolveTarget = (
  build: PobBuild,
  target: ClickTarget,
  selects: readonly PageSelect[],
): Resolution => {
  if ('gemIndex' in target) {
    return resolveGem(build, target, selects);
  }
  const items = new Map(build.items.map((item) => [item.id, item]));
  if ('slot' in target) {
    // No swap redirect: pobb.in's doll always shows the main weapons, so the clicked slot is searched.
    const set = pick(build.itemSets, build.activeItemSet, { kind: SELECT_KIND.itemSet, selects });
    const itemId = set?.slots.find((s) => s.name === target.slot)?.itemId;
    return itemResolution(itemId === undefined ? undefined : items.get(itemId), target.slot);
  }
  const ids = socketItemIds(build, items, selects);
  if (ids.length !== target.socketCount) {
    return refuse({ kind: 'out-of-sync' });
  }
  const itemId = ids[target.socketIndex];
  return itemResolution(itemId === undefined ? undefined : items.get(itemId), null);
};
