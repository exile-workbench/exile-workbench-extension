// S33 R1, R6, R9: the pobb.in page's one toast: the worker's answer to a search as text (PoB colour codes stripped, at most six unmatched lines and `+N more`), always set through textContent (`pts: src/content.ts:7-17`, `:114-124`, written new).
import { SearchAnswerSchema, type SearchAnswer } from '@exile-workbench/contracts/browser-ext';
import type { Clock } from '../../adapters/clock.ts';
import { stripColourCodes } from '../../lib/pob/colour-code.ts';

/** What a message to the worker came to: its answer, no answer (refused or the worker stopped), or a worker updated under the page. */
export type SendOutcome =
  | { readonly kind: 'answered'; readonly value: unknown }
  | { readonly kind: 'unanswered' }
  | { readonly kind: 'updated' };

/** pending, then info (a full success), warning (opened, some lines left out) or error; only errors are assertive. */
type Toast = { readonly tone: 'pending' | 'info' | 'warning' | 'error'; readonly text: string };

/** What a page says while its search runs: a paired extension waits for the program's bank, another one only opens. */
export const WAITING = {
  paired: {
    first: 'waiting for the bank',
    again: 'still waiting for the bank: one search at a time',
  },
  alone: {
    first: 'opening the search',
    again: 'still opening the last search: one at a time',
  },
} as const;
export type Waiting = (typeof WAITING)[keyof typeof WAITING];
/** The worker's answer to a search on a tab whose first search still runs (worker/search.ts). */
export const SEARCH_BUSY_TEXT = 'a search is already running in this tab';
export const NO_ANSWER_TEXT = 'no response, click again';
export const RELOAD_TEXT = 'Exile Workbench was updated: reload this page';
export const NO_BUILD_TEXT = 'Exile Workbench: this pobb.in address names no build';
const NOT_COUNTED_TEXT = 'opened without the bank: this search is not counted';

const SHOWN_UNMATCHED = 6;
const TOAST_MS = 6000;
const TOAST_ATTRIBUTE = 'data-ew-toast';

const linesWord = (count: number): string =>
  count === 1 ? '1 line was' : `${String(count)} lines were`;

const openedText = (answer: Extract<SearchAnswer, { kind: 'opened' }>): string => {
  const lines = answer.unmatched.map((line) => stripColourCodes(line).trim());
  const head =
    lines.length === 0
      ? `Opened "${answer.itemName}"`
      : [
          `Opened "${answer.itemName}". ${linesWord(lines.length)} not searched:`,
          ...lines.slice(0, SHOWN_UNMATCHED).map((line) => `- ${line}`),
          ...(lines.length > SHOWN_UNMATCHED
            ? [`- and ${String(lines.length - SHOWN_UNMATCHED)} more`]
            : []),
        ].join('\n');
  // `counted` is null with no program paired: there is no bank to speak of.
  const after = [answer.leagueNote, answer.counted === false ? NOT_COUNTED_TEXT : undefined];
  return [head, ...after.filter((line) => line !== undefined)].join('\n');
};

/** The toast a search's outcome shows; an answer of any other shape is not the worker's and reads as no answer. */
export const toastOf = (outcome: SendOutcome, waiting: Waiting = WAITING.alone): Toast => {
  if (outcome.kind === 'updated') {
    return { tone: 'error', text: RELOAD_TEXT };
  }
  const answer =
    outcome.kind === 'answered' ? SearchAnswerSchema.safeParse(outcome.value).data : undefined;
  if (answer === undefined) {
    return { tone: 'error', text: NO_ANSWER_TEXT };
  }
  if (answer.kind !== 'opened') {
    // The worker's busy refusal (a retry while its first search still runs) is a wait, not a failure.
    return answer.toast === SEARCH_BUSY_TEXT
      ? { tone: 'pending', text: waiting.again }
      : { tone: 'error', text: answer.toast };
  }
  // A search that left lines out found more than was asked for: a warning, still polite.
  return { tone: answer.unmatched.length === 0 ? 'info' : 'warning', text: openedText(answer) };
};

// Scoped to the shadow root: the page's CSS never reaches the toast and the toast's never leaks.
// The box is the only thing shown or hidden: empty, it has no padding, background or shadow, while the two regions in
// it stay rendered (never display:none), so assistive technology keeps tracking them.
const TOAST_CSS =
  ':host{all:initial}' +
  '.box{position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;border-radius:6px;' +
  'font:13px/1.4 sans-serif;color:#fff;white-space:pre-wrap}' +
  '.box.shown{padding:10px 14px;box-shadow:0 2px 8px rgba(0,0,0,.4)}' +
  '.shown.pending{background:#3a3a3a}.shown.info{background:#2d5a2d}.shown.warning{background:#7a4a00}' +
  '.shown.error{background:#a33}';

/** The page's one toast; its two live regions sit in a closed shadow root the page cannot reach. */
export type Toaster = {
  /** Shows `toast` in place of the last one; a pending toast stays until the next one replaces it. */
  readonly show: (toast: Toast) => void;
  /** The polite region (pending, info and warning) and the assertive one (errors), created with the toaster. */
  readonly regions: { readonly status: HTMLElement; readonly alert: HTMLElement };
};

const regionOf = (doc: Document, role: 'status' | 'alert'): HTMLElement => {
  const region = doc.createElement('div');
  region.setAttribute('role', role);
  region.setAttribute('aria-live', role === 'alert' ? 'assertive' : 'polite');
  region.setAttribute('aria-atomic', 'true');
  return region;
};

/**
 * The toast lives in a closed shadow root (as the poe.ninja button, pages/ninja/button.ts), so the page can neither read
 * the bank's answer nor detect the text. Two fixed live regions, a polite `status` and an assertive `alert`, exist from
 * the start and never leave the accessibility tree; a toast only sets the text of the region of its tone (a screen
 * reader announces a change to a region that already exists) and styles the box around them. A page that re-renders
 * its body drops the host: the next toast puts the same host back.
 */
export const createToaster = (doc: Document, clock: Pick<Clock, 'setTimeout'>): Toaster => {
  const host = doc.createElement('div');
  host.setAttribute(TOAST_ATTRIBUTE, '');
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = TOAST_CSS;
  const box = doc.createElement('div');
  box.className = 'box';
  const regions = { status: regionOf(doc, 'status'), alert: regionOf(doc, 'alert') };
  box.append(regions.status, regions.alert);
  root.append(style, box);
  doc.body.append(host);
  let shown = 0;
  return {
    show: (toast) => {
      if (!host.isConnected) {
        doc.body.append(host);
      }
      const at = ++shown;
      const [target, other] =
        toast.tone === 'error' ? [regions.alert, regions.status] : [regions.status, regions.alert];
      other.textContent = '';
      box.className = `box shown ${toast.tone}`;
      target.textContent = toast.text;
      if (toast.tone !== 'pending') {
        clock.setTimeout(() => {
          if (at === shown) {
            box.className = 'box';
            target.textContent = '';
          }
        }, TOAST_MS);
      }
    },
    regions,
  };
};
