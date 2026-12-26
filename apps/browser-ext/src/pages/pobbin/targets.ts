// S33 R1: what a click on a pobb.in build page landed on (an equipped item, a tree jewel socket or a gem), the PoE2 clicks the page cannot search yet, the page's build id and its loadout selects; pure reads of the page DOM, which is hostile input (`pts: src/content.ts:19-69`, `src/lib/slots.ts`, written new).
import { CONTROL_CHARACTERS_ALL, type ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { SELECT_KIND } from '../../lib/pob/targets.ts';
import { gameOf } from './game.ts';

type SearchMessage = Extract<ExtMessage, { kind: 'search' }>;
type SearchTarget = SearchMessage['target'];
type PageSelect = SearchMessage['selects'][number];

// pobb.in's equipment class on `img.item` -> the PoB XML slot name (`pts: src/lib/slots.ts:2-7`).
const SLOT_CLASSES = {
  weapon1: 'Weapon 1',
  weapon2: 'Weapon 2',
  helmet: 'Helmet',
  body_armour: 'Body Armour',
  gloves: 'Gloves',
  boots: 'Boots',
  amulet: 'Amulet',
  ring1: 'Ring 1',
  ring2: 'Ring 2',
  belt: 'Belt',
  flask1: 'Flask 1',
  flask2: 'Flask 2',
  flask3: 'Flask 3',
  flask4: 'Flask 4',
  flask5: 'Flask 5',
} as const satisfies Readonly<Record<string, string>>;

// A PoE2 build's charms sit between its two flasks in the same five classes (read live on two builds, 13.12.2026,
// `test/fixtures/pobbin/poe2/PROVENANCE.md`).
const POE2_SLOT_CLASSES = {
  ...SLOT_CLASSES,
  flask2: 'Charm 1',
  flask3: 'Charm 2',
  flask4: 'Charm 3',
  flask5: 'Flask 2',
} as const satisfies Readonly<Record<string, string>>;

const slotOf = (item: Element, doc: Document): string | undefined =>
  Object.entries(gameOf(doc) === 'poe2' ? POE2_SLOT_CLASSES : SLOT_CLASSES).find(([slotClass]) =>
    item.classList.contains(slotClass),
  )?.[1];

const ITEM = 'img.item';
// Tree jewels carry no identity: their document order is the order the worker resolves against (read live on five builds,
// 13.12.2026, `test/fixtures/pobbin/PROVENANCE.md`).
const SOCKET = 'img.item.socket';
// pobb.in's own gem tooltip hook, recorded on every gem row inside the one `.columns-2xs`; the tooltip injects copies
// at hover time (`pts: src/content.ts:35-44`, not recorded), so gems are counted inside that wrapper only.
const GEM = '[data-gem-id]';
const GEM_SIDEBAR = '.columns-2xs';

// The `search` message's bounds (contracts `messages.ts`): a target past them is not sent.
const MAX_SOCKETS = 64;
const MAX_GEMS = 128;
const MAX_SELECTS = 16;
const MAX_SELECT_NAME = 64;
const MAX_OPTIONS = 64;
const MAX_OPTION_TEXT = 128;

const indexed = (
  element: Element,
  all: NodeListOf<Element>,
  max: number,
): { readonly index: number; readonly count: number } | null => {
  const index = [...all].indexOf(element);
  return index >= 0 && all.length <= max ? { index, count: all.length } : null;
};

/** The pobb.in element a mouse event landed on, or null for anything that is not an item, a socket or a gem. */
export const targetOf = (
  event: { readonly target: EventTarget | null },
  doc: Document,
): SearchTarget | null => {
  const element = event.target instanceof Element ? event.target : null;
  const gem = element?.closest(GEM) ?? null;
  if (gem !== null) {
    const at = indexed(gem, (gem.closest(GEM_SIDEBAR) ?? doc).querySelectorAll(GEM), MAX_GEMS);
    return at === null ? null : { gemIndex: at.index, gemCount: at.count };
  }
  const item = element?.closest(ITEM) ?? null;
  if (item === null) {
    return null;
  }
  if (item.matches(SOCKET)) {
    const at = indexed(item, doc.querySelectorAll(SOCKET), MAX_SOCKETS);
    return at === null ? null : { socketIndex: at.index, socketCount: at.count };
  }
  const slot = slotOf(item, doc);
  return slot === undefined ? null : { slot };
};

/** The toast of a PoE2 click on an item the page maps to no PoB slot (any slot class not recorded). */
const POE2_UNSUPPORTED_SLOT_TEXT = 'this PoE2 item slot is not supported yet: nothing was searched';

/**
 * On a PoE2 page, the toast for a press on an `img.item` that `targetOf` cannot map (its slot class is not among the
 * recorded ones), so the click is refused in plain words instead of passing silently; null for every other press.
 */
export const poe2Unsupported = (event: { readonly target: EventTarget | null }): string | null => {
  const element = event.target instanceof Element ? event.target : null;
  const item = element?.closest(ITEM) ?? null;
  if (item === null || element?.ownerDocument === undefined) {
    return null;
  }
  return targetOf(event, element.ownerDocument) === null ? POE2_UNSUPPORTED_SLOT_TEXT : null;
};

// pobb.in's id rule is 5 to 90 of [A-Za-z0-9_-], and a user paste lives at `/u/<user>/<id>` (`pts: src/lib/slots.ts:9-19`,
// whose worker fetched `https://pobb.in/<the whole match>/raw`). A longer id is refused, never cut; a user name past the
// message's alphabet (1 to 64 of [A-Za-z0-9_-]) is refused too, where the old script took any text without a slash.
const BUILD_PATH = /^\/(?:u\/([A-Za-z0-9_-]{1,64})\/)?([A-Za-z0-9_-]{5,90})\/?$/u;
const SITE_PAGE = /^(?:login|settings|api|pob)\b/u;

/** The build the page path names (its id, and its user for a user paste), or null for a path that is not one build. */
export const buildIdOf = (
  pathname: string,
): { readonly buildId: string; readonly user?: string } | null => {
  const match = BUILD_PATH.exec(pathname);
  const user = match?.[1];
  const buildId = match?.[2];
  if (buildId === undefined) {
    return null;
  }
  if (user !== undefined) {
    return { buildId, user };
  }
  return SITE_PAGE.test(buildId) ? null : { buildId };
};
// Page text is folded to one line: a run of control characters becomes one space. Inner spaces stay: a set title
// may hold two in a row (recorded: "Lvl 41-60  {3}"), and the worker matches titles exactly.
const oneLine = (text: string, max: number): string =>
  text.replace(CONTROL_CHARACTERS_ALL, ' ').trim().slice(0, max).trimEnd();

// pobb.in labels its loadout selects and gives them no `name` or `id` (recorded 10.12.2026); the label becomes the
// kind word the worker prefers over option scoring.
const KIND_BY_LABEL = {
  'Select loadout': 'loadout',
  'Select gear set': SELECT_KIND.itemSet,
  'Select tree': SELECT_KIND.spec,
  'Select skill set': SELECT_KIND.skillSet,
} as const satisfies Readonly<Record<string, string>>;

const kindOf = (label: string | null): string =>
  Object.entries(KIND_BY_LABEL).find(([text]) => text === label)?.[1] ?? '';

// A select's name: its kind from the page's label, else its `name`, else its `id`, else its position (1-based).
const nameOf = (select: HTMLSelectElement, position: number): string =>
  [kindOf(select.getAttribute('aria-label')), select.name, select.id]
    .map((text) => oneLine(text, MAX_SELECT_NAME))
    .find((text) => text !== '') ?? `select ${String(position + 1)}`;

// An option's text as the page shows it, folded to one line; an empty text is left out, as the old script did.
const optionTexts = (select: HTMLSelectElement): string[] =>
  [...select.options]
    .map((option) => oneLine(option.textContent, MAX_OPTION_TEXT))
    .filter((text) => text !== '');

/**
 * The page's loadout `<select>`s (loadout, item set, skill set, tree spec): each one's name (its kind from the page's
 * label, else `name`, else `id`, else its position), its selected option's text and every option's text in page order; the worker picks the select whose
 * options match the build's set titles (`pts: src/content.ts:19-27`, `src/lib/search.ts:131-160`). A select with
 * no selected text, or with more options than the message carries, is not sent: it cannot name a set.
 */
export const selectsOf = (doc: Document): PageSelect[] =>
  [...doc.querySelectorAll('select')]
    .map((select, position) => ({
      name: nameOf(select, position),
      value: oneLine(select.selectedOptions.item(0)?.textContent ?? '', MAX_OPTION_TEXT),
      options: optionTexts(select),
    }))
    .filter(
      (select) =>
        select.value !== '' &&
        select.options.length <= MAX_OPTIONS &&
        select.options.includes(select.value),
    )
    .slice(0, MAX_SELECTS);
