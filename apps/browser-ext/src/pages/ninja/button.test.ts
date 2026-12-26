// @layer unit. S33 R13, AC12: the "Create Filter" button on the recorded poe.ninja PoE1 economy page in happy-dom: exactly one, after the site's client-side navigation too, disabled with its reason on a tab with no rule, opened only by a trusted click, the observer off while the page is hidden.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pageMarkup from '../../../test/fixtures/ninja/page-poe1-economy.html?raw';
import type { SendOutcome } from '../pobbin/toast.ts';
import { BUTTON_ATTRIBUTE, runNinjaPage, type NinjaPageHandle } from './button.ts';

type Page = {
  readonly handle: NinjaPageHandle;
  readonly path: { pathname: string };
  readonly sent: ExtMessage[];
  /** The site's client-side navigation: the URL changes and the app renders the page anew. */
  readonly navigate: (pathname: string) => void;
};

const buttons = (): readonly Element[] => [...document.querySelectorAll(`[${BUTTON_ATTRIBUTE}]`)];

// A click as the browser makes it; happy-dom makes every event untrusted.
const click = (target: HTMLElement, { trusted }: { readonly trusted: boolean }): void => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'isTrusted', { value: trusted });
  target.dispatchEvent(event);
};

describe('Create Filter button', () => {
  const stops: (() => void)[] = [];

  const run = (pathname = '/poe1/economy/covens/currency'): Page => {
    const path = { pathname };
    const sent: ExtMessage[] = [];
    const handle = runNinjaPage({
      doc: document,
      location: path,
      win: window,
      clock: { setTimeout: () => () => undefined },
      copy: async () => {
        await Promise.resolve();
      },
      send: async (message): Promise<SendOutcome> => {
        sent.push(message);
        return await Promise.resolve({ kind: 'unanswered' });
      },
    });
    stops.push(handle.stop);
    const navigate = (to: string): void => {
      path.pathname = to;
      document.body.innerHTML = pageMarkup;
    };
    return { handle, path, sent, navigate };
  };

  beforeEach(() => {
    document.body.innerHTML = pageMarkup;
  });

  afterEach(() => {
    for (const stop of stops.splice(0)) {
      stop();
    }
  });

  it('the currency page holds exactly one button, and after a client-side navigation to the scarab tab exactly one again', async () => {
    const page = run();
    expect(buttons().map((b) => b.getAttribute(BUTTON_ATTRIBUTE))).toEqual(['covens/currency']);
    expect(buttons()[0]?.previousElementSibling?.querySelector('input')?.placeholder).toBe(
      'Filter by name',
    );

    page.navigate('/poe1/economy/covens/scarabs');
    await vi.waitFor(() => {
      expect(buttons().map((b) => b.getAttribute(BUTTON_ATTRIBUTE))).toEqual(['covens/scarabs']);
    });
    // The scarab tab is gone from the site (PROVENANCE.md): no rule, so the one button is disabled.
    expect(page.handle.button()?.getAttribute('aria-disabled')).toBe('true');

    page.navigate('/poe1/economy/covens/oils');
    await vi.waitFor(() => {
      expect(buttons().map((b) => b.getAttribute(BUTTON_ATTRIBUTE))).toEqual(['covens/oils']);
    });
    document.body.append(document.createElement('div'));
    await Promise.resolve();
    expect(buttons()).toHaveLength(1);
  });

  it('a tab change that keeps the toolbar replaces the button, never adds a second', async () => {
    const page = run();
    page.path.pathname = '/poe1/economy/covens/divination-cards';
    document.body.append(document.createElement('div'));
    await vi.waitFor(() => {
      expect(buttons().map((b) => b.getAttribute(BUTTON_ATTRIBUTE))).toEqual([
        'covens/divination-cards',
      ]);
    });
  });

  it('a tab with no category rule shows the button disabled with its reason and opens nothing', () => {
    const page = run('/poe1/economy/covens/scrying-orbs');
    const button = page.handle.button();
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    const reason = button?.getRootNode();
    expect(reason instanceof ShadowRoot ? reason.getElementById('reason')?.textContent : null).toBe(
      'Exile Workbench has no item rule for this poe.ninja tab',
    );
    if (button) {
      click(button, { trusted: true });
    }
    expect(page.handle.modal()).toBeNull();
    expect(page.sent).toEqual([]);
  });

  it('an untrusted click opens nothing; a trusted click opens the modal, Esc closes it and focus returns to the button', async () => {
    const page = run();
    const button = page.handle.button();
    expect(button).not.toBeNull();
    if (!button) {
      return;
    }
    click(button, { trusted: false });
    expect(page.handle.modal()).toBeNull();

    click(button, { trusted: true });
    const dialog = page.handle.modal()?.dialog;
    expect(dialog?.open).toBe(true);
    expect(dialog?.getAttribute('aria-labelledby')).toBe('ew-ninja-title');
    await vi.waitFor(() => {
      expect(page.sent).toEqual([{ kind: 'ninja-prices', tab: 'currency', leagueSlug: 'covens' }]);
    });

    dialog?.dispatchEvent(new Event('cancel', { cancelable: true }));
    dialog?.close();
    expect(page.handle.modal()).toBeNull();
    const root = button.getRootNode();
    expect(root instanceof ShadowRoot ? root.activeElement : null).toBe(button);
  });

  it('a hidden page stops observing, and showing it again restores the one button', async () => {
    const page = run();
    window.dispatchEvent(new Event('pagehide'));
    page.navigate('/poe1/economy/covens/oils');
    await Promise.resolve();
    await Promise.resolve();
    expect(buttons()).toHaveLength(0);

    window.dispatchEvent(new Event('pageshow'));
    expect(buttons().map((b) => b.getAttribute(BUTTON_ATTRIBUTE))).toEqual(['covens/oils']);
  });
});
