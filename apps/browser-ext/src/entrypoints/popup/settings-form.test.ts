// @layer unit. S33 R10, R2, AC9 (the write part), AC2 (the popup part): the popup's settings form over WXT's in-memory storage, written through popup-view's saveSetting as main.ts wires it.
// @vitest-environment happy-dom
import { STORED_SETTINGS } from '@exile-workbench/contracts/browser-ext';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { BARE_LEFT_CONFLICT, WIKI_LINK_CONFLICT } from '../../lib/settings/bind.ts';
import { SETTING_LABELS } from '../../lib/settings/settings.ts';
import { createDaemonClient } from '../../worker/daemon-client.ts';
import {
  loadPopup,
  saveSetting,
  type PopupDeps,
  type PopupModel,
  type SettingChange,
} from './popup-view.ts';
import { settingsForm } from './settings-form.ts';

// The daemon is down: the form reads and writes storage only.
const depsOf = (): PopupDeps => ({
  client: createDaemonClient({
    fetch: async () => await Promise.reject(new TypeError('Failed to fetch')),
    deadline: () => new AbortController().signal,
    log: () => undefined,
  }),
  now: () => 1_000_000,
  leagueRefresh: () => 'done',
});

// One popup window: its form as rendered from a fresh load, its writes collected so a test can await them.
// `shown` is the model to render, as main.ts renders the one a save answered; a fresh load when absent.
const openWindow = async (shown?: PopupModel) => {
  const deps = depsOf();
  const model = shown ?? (await loadPopup(deps));
  const writes: Promise<Awaited<ReturnType<typeof saveSetting>>>[] = [];
  const settings = model.settings;
  if (settings === null) {
    throw new Error('settings unreadable');
  }
  const form = settingsForm({
    settings,
    refused: model.refusedSetting,
    open: true,
    onChange: (change: SettingChange) => {
      writes.push(saveSetting(deps, change));
    },
  });
  document.body.append(form);
  return { form, writes };
};

// The control a visible `<label for>` with exactly this text names, inside this window's form.
const control = (form: HTMLElement, label: string): HTMLElement => {
  const tag = [...form.querySelectorAll('label')].find((node) => node.textContent === label);
  const node = tag === undefined ? null : form.querySelector<HTMLElement>(`[id="${tag.htmlFor}"]`);
  if (node === null) {
    throw new Error(`no control labelled ${label}`);
  }
  return node;
};

const select = (form: HTMLElement, label: string): HTMLSelectElement => {
  const node = control(form, label);
  if (!(node instanceof HTMLSelectElement)) {
    throw new TypeError(`${label} is not a select`);
  }
  return node;
};

const press = (init: MouseEventInit): void => {
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ...init }));
};

const stored = async (): Promise<unknown> =>
  (await browser.storage.sync.get('ew.settings'))['ew.settings'];

describe('settings form', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    document.body.replaceChildren();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('one control per SETTINGS row, two windows writing two settings one after the other keep both, and a rejected storage.sync write shows its message', async () => {
    const first = await openWindow();
    const second = await openWindow();

    // One control per row, each named by its label, in the table's order.
    const controls = [...first.form.querySelectorAll('input, select, button')];
    expect(controls).toHaveLength(Object.keys(STORED_SETTINGS).length);
    const tags = Object.entries(STORED_SETTINGS).map(([key, row]) => {
      const label = Object.entries(SETTING_LABELS).find(([k]) => k === key)?.[1].label ?? '';
      return [control(first.form, label).tagName, row.kind];
    });
    expect(tags).toEqual(
      Object.values(STORED_SETTINGS).map((row) => [
        { toggle: 'INPUT', select: 'SELECT', bind: 'BUTTON' }[row.kind],
        row.kind,
      ]),
    );
    expect(controls.map((node) => node.id)).toEqual(
      Object.keys(STORED_SETTINGS).map((key) => `setting-${key}`),
    );
    const listing = select(first.form, 'Listing type');
    expect([...listing.options].map((o) => o.textContent)).toEqual([
      'Instant Buyout',
      'Instant Buyout and In Person',
      'In Person (Online)',
      'Any',
    ]);
    expect(listing.value).toBe('securable');
    expect(first.form.querySelector('#setting-clickBind-value')?.textContent).toBe('Middle');

    // Window one changes the listing type, then window two, opened before it, flips a switch.
    listing.value = 'any';
    listing.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.all(first.writes);
    control(second.form, 'Use item values as min').click();
    await Promise.all(second.writes);

    expect(await stored()).toEqual({ listingMode: 'any', useItemValues: false });

    // A refused write: the message, and the control back at the stored value.
    vi.spyOn(browser.storage.sync, 'set').mockRejectedValueOnce(new Error('quota exceeded'));
    const third = await openWindow();
    control(third.form, 'Min quality').click();
    const [refused] = await Promise.all(third.writes);

    // Inline under the control whose save failed, never the top alert; the control back at the stored value.
    expect(refused?.error).toBeNull();
    expect(refused?.refusedSetting).toEqual({
      key: 'minQuality',
      text: 'The browser refused to save the change. Try again.',
    });
    expect(await stored()).toEqual({ listingMode: 'any', useItemValues: false });
    if (refused === undefined) {
      throw new Error('no answer to the refused save');
    }
    const after = await openWindow(refused);
    const minQuality = control(after.form, 'Min quality');
    expect(minQuality).toHaveProperty('checked', false);
    const alerts = [...after.form.querySelectorAll('[role="alert"]')];
    expect(alerts.map((node) => node.textContent)).toEqual([
      'The browser refused to save the change. Try again.',
    ]);
    expect(alerts[0]?.parentElement).toBe(minQuality.parentElement);
    expect(minQuality.getAttribute('aria-describedby')).toBe(alerts[0]?.id);
  });

  it('the binding control refuses a bare left click with the conflict text and keeps the stored value', async () => {
    await browser.storage.sync.set({ 'ew.settings': { clickBind: 'shift+mouse2' } });
    const { form, writes } = await openWindow();
    // The binding as plain text, and a secondary Change button named for what it changes.
    const bind = control(form, 'Click binding');
    const value = form.querySelector('#setting-clickBind-value');
    expect(value?.tagName).toBe('SPAN');
    expect(value?.textContent).toBe('Shift + Right');
    expect(bind.textContent).toBe('Change');
    expect(bind.getAttribute('aria-label')).toBe('Change click binding');

    bind.click();
    expect(value?.textContent).toBe('Press the click you want');
    expect(bind.textContent).toBe('Cancel');
    press({ button: 0 });
    expect(form.textContent).toContain(BARE_LEFT_CONFLICT);
    press({ button: 0, ctrlKey: true });
    expect(form.textContent).toContain(WIKI_LINK_CONFLICT);
    expect(writes).toHaveLength(0);
    expect(await stored()).toEqual({ clickBind: 'shift+mouse2' });

    // Esc leaves the capture with the stored binding shown.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(value?.textContent).toBe('Shift + Right');
    expect(bind.textContent).toBe('Change');
    expect(form.textContent).not.toContain(WIKI_LINK_CONFLICT);

    // Cancel by keyboard (Enter or Space on the focused button clicks it with no mouse press) ends a recording too.
    bind.click();
    bind.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(bind.textContent).toBe('Change');
    expect(value?.textContent).toBe('Shift + Right');

    // A free press is saved in canonical form.
    bind.click();
    press({ button: 1, ctrlKey: true, shiftKey: true });
    await Promise.all(writes);

    expect(value?.textContent).toBe('Ctrl + Shift + Middle');
    expect(await stored()).toEqual({ clickBind: 'ctrl+shift+mouse1' });
  });
});
