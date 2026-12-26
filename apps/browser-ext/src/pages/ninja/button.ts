// S33 R13, AC12: the poe.ninja economy page's one "Create Filter" button, kept exactly one across the site's client-side navigation by a mutation observer (no polling) that disconnects while the page is hidden; a trusted click opens the modal, a tab with no category rule shows the button disabled with its reason.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import type { Clock } from '../../adapters/clock.ts';
import { UNAVAILABLE_TEXT } from '../../lib/ninja/prices.ts';
import { economyPathOf, NINJA_TABS, tabRule, type EconomyPath } from '../../lib/ninja/tabs.ts';
import type { SendOutcome } from '../pobbin/toast.ts';
import { NinjaModal } from './modal.ts';
import { elementsOf, type Make } from './modal-view.ts';

/**
 * The anchor: the page's name filter input, found by its `data-search-shortcut="local"` attribute (the site's keyboard
 * shortcut hook). Its placeholder changed once already ("Filter by Name" -> "Filter by name") and its classes are build
 * hashes; the attribute carries behaviour, so it survives a copy or style change.
 */
const ANCHOR_SELECTOR = 'input[data-search-shortcut="local"]';
export const BUTTON_ATTRIBUTE = 'data-ew-ninja-button';

const BUTTON_CSS = `
:host { all: initial; display: inline-flex; align-items: center; gap: 6px; font: 14px/1.4 system-ui, sans-serif; }
button { font: inherit; padding: 4px 10px; border-radius: 4px; border: 1px solid #6b7280; background: #2563eb; color: #ffffff; cursor: pointer; }
button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
button[aria-disabled='true'] { background: #6b7280; cursor: not-allowed; }
.reason { color: #9ca3af; font-size: 12px; }
`;

export type NinjaPageDeps = {
  readonly doc: Document;
  /** Read at every check: the site changes its path without a page load. */
  readonly location: { readonly pathname: string };
  /** The page's window: `pagehide` / `pageshow` disconnect and reconnect the observer. */
  readonly win: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly send: (message: ExtMessage) => Promise<SendOutcome>;
  readonly clock: Pick<Clock, 'setTimeout'>;
  readonly copy: (text: string) => Promise<void>;
};

const labelOf = (tab: string): string => {
  const tabs: Readonly<Record<string, { readonly label: string }>> = NINJA_TABS;
  return Object.hasOwn(tabs, tab) ? (tabs[tab]?.label ?? tab) : tab;
};

/** The page's button keeper (state owner): the current path, the one button, the open modal. */
class NinjaPage {
  readonly #deps: NinjaPageDeps;
  readonly #h: Make;
  readonly #observer: MutationObserver;
  #path: EconomyPath | null = null;
  #modal: NinjaModal | null = null;
  #button: HTMLButtonElement | null = null;

  constructor(deps: NinjaPageDeps) {
    this.#deps = deps;
    this.#h = elementsOf(deps.doc);
    this.#observer = new MutationObserver(() => {
      this.check();
    });
  }

  start(): () => void {
    const hide = (): void => {
      this.#observer.disconnect();
    };
    const show = (): void => {
      this.#observe();
      this.check();
    };
    this.#deps.win.addEventListener('pagehide', hide);
    this.#deps.win.addEventListener('pageshow', show);
    show();
    return () => {
      hide();
      this.#deps.win.removeEventListener('pagehide', hide);
      this.#deps.win.removeEventListener('pageshow', show);
      this.#modal?.close();
    };
  }

  #observe(): void {
    this.#observer.observe(this.#deps.doc.documentElement, { childList: true, subtree: true });
  }

  /** One button after the anchor for an economy tab, none elsewhere; a path change closes the open modal. */
  check(): void {
    const { doc } = this.#deps;
    const path = economyPathOf(this.#deps.location.pathname);
    if (path?.tab !== this.#path?.tab || path?.leagueSlug !== this.#path?.leagueSlug) {
      this.#modal?.close();
    }
    this.#path = path;
    const anchor = doc.querySelector(ANCHOR_SELECTOR)?.parentElement ?? null;
    const buttons = [...doc.querySelectorAll(`[${BUTTON_ATTRIBUTE}]`)];
    const key = path === null ? '' : `${path.leagueSlug}/${path.tab}`;
    const keep =
      path !== null &&
      anchor !== null &&
      buttons.length === 1 &&
      buttons[0]?.getAttribute(BUTTON_ATTRIBUTE) === key &&
      anchor.nextElementSibling === buttons[0];
    if (keep) {
      return;
    }
    for (const button of buttons) {
      button.remove();
    }
    if (path !== null && anchor !== null) {
      anchor.after(this.#make(path, key));
    }
  }

  #make(path: EconomyPath, key: string): HTMLElement {
    const host = this.#h('span', { [BUTTON_ATTRIBUTE]: key });
    const root = host.attachShadow({ mode: 'closed' });
    const button = this.#h('button', { type: 'button' }, 'Create Filter');
    this.#button = button;
    root.append(this.#h('style', {}, BUTTON_CSS), button);
    this.#arm(root, button, path);
    return host;
  }

  /** Disabled with its reason for a tab with no category rule, else a trusted click opens the modal. */
  #arm(root: ShadowRoot, button: HTMLButtonElement, path: EconomyPath): void {
    if (tabRule(path.tab) === null) {
      button.setAttribute('aria-disabled', 'true');
      button.setAttribute('aria-describedby', 'reason');
      root.append(this.#h('span', { class: 'reason', id: 'reason' }, UNAVAILABLE_TEXT['no-rule']));
      return;
    }
    button.addEventListener('click', (event) => {
      // A page script's synthetic click never opens it (S33 D-S33-4's rule, on this page too).
      if (!event.isTrusted || this.#modal !== null) {
        return;
      }
      this.#open(path, button);
    });
  }

  #open(path: EconomyPath, button: HTMLButtonElement): void {
    const modal = new NinjaModal({
      doc: this.#deps.doc,
      path,
      label: labelOf(path.tab),
      send: this.#deps.send,
      clock: this.#deps.clock,
      copy: this.#deps.copy,
      onClosed: () => {
        this.#modal = null;
        if (button.isConnected) {
          button.focus();
        }
      },
    });
    this.#modal = modal;
    modal.open().catch(() => {
      modal.close();
    });
  }

  /** The open modal, null when none (tests and screenshots). */
  get modal(): NinjaModal | null {
    return this.#modal;
  }

  /** The current button inside its closed root, null when none is on the page (tests and screenshots). */
  get button(): HTMLButtonElement | null {
    return this.#button?.isConnected === true ? this.#button : null;
  }
}

export type NinjaPageHandle = {
  readonly stop: () => void;
  readonly modal: () => NinjaModal | null;
  readonly button: () => HTMLButtonElement | null;
};

/** Starts the page; the handle stops it (the content script keeps it for the page's life). */
export const runNinjaPage = (deps: NinjaPageDeps): NinjaPageHandle => {
  const page = new NinjaPage(deps);
  return { stop: page.start(), modal: () => page.modal, button: () => page.button };
};
