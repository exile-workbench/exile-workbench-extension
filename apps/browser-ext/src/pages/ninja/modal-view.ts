// S33 R13: the poe.ninja modal's DOM pieces: one element builder that sets text through textContent only (never innerHTML), the price and unit formatting, and the shadow root's style sheet (light and dark, scoped so the site's CSS and ours never meet).
import type {
  NinjaFilterAnswer,
  NinjaPricesAnswer,
  NinjaUnit,
} from '@exile-workbench/contracts/browser-ext';
import { leagueMismatchText, PROGRAM_LINK, UNAVAILABLE_TEXT } from '../../lib/ninja/prices.ts';
import { NO_ANSWER_TEXT, RELOAD_TEXT, type SendOutcome } from '../pobbin/toast.ts';

type Child = Node | string;

/** Makes elements of doc with attributes and children; strings become text nodes. */
export type Make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Readonly<Record<string, string>>,
  ...children: readonly Child[]
) => HTMLElementTagNameMap[K];

export const elementsOf =
  (doc: Document): Make =>
  (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  };

/** A price, short: 1.2k, 350, 12.5, 0.45. */
export const fmt = (value: number): string => {
  if (value >= 1000) {
    return `${String(Math.round(value / 100) / 10)}k`;
  }
  if (value >= 100) {
    return String(Math.round(value));
  }
  return value >= 10 ? value.toFixed(1) : value.toFixed(2);
};

export const UNIT_LABEL = {
  chaos: 'chaos',
  divine: 'divine',
  exalted: 'exalted',
  mirror: 'mirror',
} as const satisfies Readonly<Record<NinjaUnit, string>>;

/** The page's colour scheme: its computed `color-scheme`, else the system's. */
export const schemeOf = (doc: Document): 'light' | 'dark' => {
  const view = doc.defaultView;
  const declared = view?.getComputedStyle(doc.documentElement).colorScheme ?? '';
  if (/\bdark\b/u.test(declared) && !/\blight\b/u.test(declared)) {
    return 'dark';
  }
  if (/\blight\b/u.test(declared) && !/\bdark\b/u.test(declared)) {
    return 'light';
  }
  return view?.matchMedia('(prefers-color-scheme: dark)').matches === true ? 'dark' : 'light';
};

export type Listed = Extract<NinjaPricesAnswer, { kind: 'priced' | 'unpriced' }>;
export type Item = { readonly name: string; readonly chaos: number | null };
export type Built = Extract<NinjaFilterAnswer, { kind: 'built' }>;

export const unitKey = (value: string): NinjaUnit =>
  value === 'divine' || value === 'exalted' || value === 'mirror' ? value : 'chaos';

export const outcomeText = (outcome: SendOutcome): string | null => {
  switch (outcome.kind) {
    case 'answered':
      return null;
    case 'unanswered':
      return NO_ANSWER_TEXT;
    case 'updated':
      return RELOAD_TEXT;
  }
};

export const notListedText = (answer: Exclude<NinjaPricesAnswer, Listed>): string =>
  answer.kind === 'league-mismatch'
    ? leagueMismatchText(answer.pageLeague, answer.daemonLeague)
    : UNAVAILABLE_TEXT[answer.reason];

/** The link to the program where the answer is that none is paired, else nothing. */
export const programLink = (h: Make, answer: NinjaPricesAnswer): readonly Node[] =>
  answer.kind === 'unavailable' && answer.reason === 'unpaired'
    ? [
        h(
          'a',
          { href: PROGRAM_LINK.href, target: '_blank', rel: 'noopener noreferrer' },
          PROGRAM_LINK.text,
        ),
      ]
    : [];

/**
 * The lowest floor at which the selection is part 1 alone: part 1 is the most valuable slice that fits, so the floor is
 * its cheapest price strictly above every selected name outside it; null when no floor does it.
 */
export const fitFloor = (parts: Built['parts'], selected: readonly Item[]): number | null => {
  const first = new Set(parts[0]?.names ?? []);
  const priceOf = (item: Item): number => item.chaos ?? 0;
  const outside = selected.filter((i) => !first.has(i.name.toLowerCase())).map(priceOf);
  const ceiling = Math.max(0, ...outside);
  const inside = selected
    .filter((i) => first.has(i.name.toLowerCase()))
    .map(priceOf)
    .filter((c) => c > ceiling);
  return inside.length === 0 ? null : Math.min(...inside);
};

// `all: initial` on the host stops the site's inherited styles at the shadow boundary; the dialog sits in the top
// layer, so opening it moves nothing on the page.
export const MODAL_CSS = `
:host { all: initial; }
:host { --bg: #ffffff; --fg: #1a1a1a; --muted: #555b66; --line: #c9ced6; --accent: #1f5fbf; --warn: #8a4b00; --code: #f2f4f7; }
:host([data-scheme='dark']) { --bg: #1d2026; --fg: #eceff4; --muted: #b4bac4; --line: #454b56; --accent: #8ab4ff; --warn: #ffc169; --code: #2a2e36; }
dialog { color-scheme: light dark; background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: 8px;
  padding: 16px; width: min(720px, calc(100vw - 32px)); max-height: calc(100vh - 48px); box-sizing: border-box;
  font: 14px/1.4 system-ui, sans-serif; overflow: hidden; }
dialog[open] { display: flex; flex-direction: column; }
.head { flex: none; }
.scroll { flex: 1 1 auto; min-height: 0; overflow: auto; }
dialog::backdrop { background: rgb(0 0 0 / 0.45); }
h2 { font-size: 18px; margin: 0 0 8px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
label { display: inline-flex; gap: 6px; align-items: center; }
input[type='number'] { width: 7em; }
input, select, button { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 4px 8px; }
input[type='checkbox'] { padding: 0; }
button { cursor: pointer; }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
a { color: var(--accent); }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.note { color: var(--muted); margin: 6px 0; }
.warn { color: var(--warn); margin: 6px 0; }
ul.items { list-style: none; margin: 8px 0; padding: 0; max-height: 40vh; overflow: auto; border: 1px solid var(--line); border-radius: 4px; }
ul.items li { display: flex; justify-content: space-between; gap: 12px; padding: 2px 8px; }
ul.items li .price { color: var(--muted); font-variant-numeric: tabular-nums; }
.part { margin: 8px 0; }
.part code { display: block; background: var(--code); padding: 6px 8px; border-radius: 4px; overflow-wrap: anywhere; font: 13px/1.4 ui-monospace, monospace; }
.close { margin-left: auto; }
`;
