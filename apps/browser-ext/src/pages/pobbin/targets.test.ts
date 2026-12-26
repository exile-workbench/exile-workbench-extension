// @layer unit. S33 R1, R9, AC8: what a pobb.in click lands on, the build id, the loadout selects and the toast text, on the recorded pobb.in page in happy-dom.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SELECT_KIND } from '../../lib/pob/targets.ts';
import pageMarkup from '../../../test/fixtures/pobbin/page-poe1.html?raw';
import { buildIdOf, selectsOf, targetOf } from './targets.ts';
import { createToaster, NO_ANSWER_TEXT, RELOAD_TEXT, toastOf } from './toast.ts';

const at = (selector: string, index = 0, root: ParentNode = document): Element => {
  const element = root.querySelectorAll(selector).item(index);
  expect(element).not.toBeNull();
  return element;
};

// Not on the recorded page (its selected loadout holds no jewel, and a tooltip exists only while hovered): tree jewel
// sockets and a tooltip's gem copy are added by hand in the old extension's shape (`pts: src/content.ts:31-61`).
const UNRECORDED_SOCKETS = `<section class="tree">${'<img class="item socket" alt="" />'.repeat(3)}</section>`;
const UNRECORDED_TOOLTIP =
  '<div class="tooltip"><div data-gem-id="Metadata/Items/Gems/SkillGemGroundSlam">Ground Slam</div></div>';

describe('targetOf', () => {
  beforeEach(() => {
    document.body.innerHTML = pageMarkup + UNRECORDED_SOCKETS;
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('an equipped item answers its PoB slot name, a socket its index among the page sockets, a gem its index in the sidebar', () => {
    expect(targetOf({ target: at('img.body_armour') }, document)).toEqual({ slot: 'Body Armour' });
    expect(targetOf({ target: at('img.flask5') }, document)).toEqual({ slot: 'Flask 5' });
    expect(targetOf({ target: at('img.item.socket', 2) }, document)).toEqual({
      socketIndex: 2,
      socketCount: 3,
    });
    expect(targetOf({ target: at('.columns-2xs [data-gem-id]', 4) }, document)).toEqual({
      gemIndex: 4,
      gemCount: 13,
    });
  });

  it("an unknown slot class, a heading, the gem column's label row, the document, no target and a socket past the message bound answer null", () => {
    at('div.inventory').insertAdjacentHTML('beforeend', '<img class="item unknown-slot" alt="" />');
    expect(targetOf({ target: at('img.unknown-slot') }, document)).toBeNull();
    expect(targetOf({ target: at('h2') }, document)).toBeNull();
    expect(targetOf({ target: at('.columns-2xs span.text-yellow-400') }, document)).toBeNull();
    expect(targetOf({ target: document }, document)).toBeNull();
    expect(targetOf({ target: null }, document)).toBeNull();
    const tree = at('section.tree');
    tree.innerHTML = '<img class="item socket" alt="" />'.repeat(65);
    expect(targetOf({ target: at('img.item.socket', 0) }, document)).toBeNull();
  });

  it("a sidebar gem counts only the sidebar's gems, so the tooltip's copy outside it never shifts the index", () => {
    document.body.insertAdjacentHTML('afterbegin', UNRECORDED_TOOLTIP);
    expect(targetOf({ target: at('.columns-2xs [data-gem-id]', 0) }, document)).toEqual({
      gemIndex: 0,
      gemCount: 13,
    });
  });
});

describe('buildIdOf', () => {
  it('a 5 to 90 character id of [A-Za-z0-9_-], or a user paste /u/<user>/<id>, with an optional trailing slash answers it (pts: src/lib/slots.ts:14-19)', () => {
    expect(buildIdOf('/Y_3ewEaMyAOW')).toEqual({ buildId: 'Y_3ewEaMyAOW' });
    expect(buildIdOf('/abcde/')).toEqual({ buildId: 'abcde' });
    expect(buildIdOf(`/${'a'.repeat(90)}`)).toEqual({ buildId: 'a'.repeat(90) });
    expect(buildIdOf('/u/some_User-1/abcdef')).toEqual({ buildId: 'abcdef', user: 'some_User-1' });
    expect(buildIdOf('/u/someone/abcdef/')).toEqual({ buildId: 'abcdef', user: 'someone' });
  });

  it('the root, a short or a 91-character id, another character, a user the message cannot carry and the site pages answer null, never a cut id', () => {
    for (const path of [
      '/',
      '',
      '/abcd',
      `/${'a'.repeat(91)}`,
      `/u/someone/${'a'.repeat(91)}`,
      `/u/${'u'.repeat(65)}/abcdef`,
      '/u/some.one/abcdef',
      '/u//abcdef',
      '/u/someone/abcd',
      '/abc.de',
      '/abcde/raw',
      '/login',
      '/settings',
      '/api-x1',
      '/pob-x1',
      '/abc%20de',
    ]) {
      expect(buildIdOf(path)).toBeNull();
    }
  });
});

describe('selectsOf', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("on the recorded page each select is named by its kind from the page's aria-label, its selected text and every option text in DOM order keep the title's inner spaces", () => {
    document.body.innerHTML = pageMarkup;

    expect(selectsOf(document)).toEqual([
      {
        name: 'loadout',
        value: 'Lvl 01-30 {1}',
        options: [
          'Custom',
          'Lvl 01-30 {1}',
          'Lvl 31-40 {2} RF Start',
          'Lvl 41-60  {3}',
          'Lvl 61-80 {4}',
          'Lvl 81-90 {5}',
          'Lvl 90 Going Block Based {6}',
          'Lvl 95+ Small Cluster For Malevolence {8}',
          'Lvl 100 25% Effect Cluster Optimizing Build {9}',
          'Lvl 100 Cogwork Ring  {10}',
        ],
      },
      {
        name: SELECT_KIND.itemSet,
        value: 'Level 1-30 {1}',
        options: [
          'Level 1-30 {1}',
          'Level 31-40 {2}',
          'Level 41-60 {3}',
          'Level 61-80 {4}',
          'Level 80-90 {5}',
          'Level 90 Going Block Based {6,7}',
          'Lvl 90 Setting up Archdemon Crown {8}',
          'Lvl 90+ Annihilation Approach {9}',
          'Lvl 90 Cogwork + Kalandra {10}',
        ],
      },
      {
        name: SELECT_KIND.skillSet,
        value: 'Level 1-30 {1}',
        options: [
          'Level 1-30 {1}',
          'Level 31-40 {2}',
          'Level 41-60 {3}',
          'Level 61-80 {4,5}',
          'Level 90 Block Based {6,7}',
          'Level 90+ Setting up Malevolence {8}',
          'Level 95+  {9}',
          'Level 95+ Adding Unbound Ailment {10}',
        ],
      },
      {
        name: SELECT_KIND.spec,
        value: 'Lvl 01-30 {1}',
        options: [
          'CHECK POB NOTES FOR INFORMATION',
          'Lvl 01-30 {1}',
          'Lvl 31-40 {2} RF Start',
          'Lvl 41-60  {3}',
          'Lvl 61-80 {4}',
          'Lvl 81-90 {5}',
          'Lvl 90 Going Block Based {6}',
          'Lvl 95+ Small Cluster For Malevolence {8}',
          'Lvl 100 25% Effect Cluster Optimizing Build {9}',
          'Lvl 100 Cogwork Ring  {10}',
        ],
      },
    ]);
  });

  it('a select the page does not label takes its name, folded and bounded, control characters folded to a space', () => {
    document.body.innerHTML = pageMarkup;
    const spec = at('select[aria-label="Select tree"]');
    spec.removeAttribute('aria-label');
    spec.setAttribute('name', `t\u0000${'n'.repeat(80)}`);
    at('option', 3, spec).replaceChildren('Lvl 41-60\n\u0007 {3}');

    expect(selectsOf(document)[3]).toMatchObject({
      name: `t ${'n'.repeat(62)}`,
      value: 'Lvl 01-30 {1}',
    });
    expect(selectsOf(document)[3]?.options[3]).toBe('Lvl 41-60  {3}');
  });

  it('a select with no name takes its position, empty option texts are left out, a select with no selected text or over 64 options is not sent, and at most 16 are sent', () => {
    document.body.innerHTML = [
      '<select><option> </option><option selected>A</option></select>',
      '<select name="empty"></select>',
      '<select name="blank"><option selected></option><option>B</option></select>',
      `<select name="long">${'<option>o</option>'.repeat(65)}</select>`,
      '<select name="s"><option>v\n2</option></select>'.repeat(20),
    ].join('');

    const selects = selectsOf(document);

    expect(selects).toHaveLength(16);
    expect(selects[0]).toEqual({ name: 'select 1', value: 'A', options: ['A'] });
    expect(selects[1]).toEqual({ name: 's', value: 'v 2', options: ['v 2'] });
  });
});
describe('toast', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('seven unmatched lines with colour codes show six stripped lines and +1 more, and an updated worker shows the reload text', () => {
    const unmatched = Array.from({ length: 7 }, (_, i) => `^xFF0000mod ${String(i + 1)}^7`);

    const opened = toastOf({
      kind: 'answered',
      value: { kind: 'opened', itemName: 'Doom Veil', unmatched, counted: true },
    });
    const updated = toastOf({ kind: 'updated' });

    expect(opened).toEqual({
      tone: 'warning',
      text: [
        'Opened "Doom Veil". 7 lines were not searched:',
        '- mod 1',
        '- mod 2',
        '- mod 3',
        '- mod 4',
        '- mod 5',
        '- mod 6',
        '- and 1 more',
      ].join('\n'),
    });
    expect(updated).toEqual({ tone: 'error', text: RELOAD_TEXT });
    expect(RELOAD_TEXT).toBe('Exile Workbench was updated: reload this page');
  });

  it('a search that left one line out is a warning in the polite region, named in the singular; a full match is a plain success', () => {
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    const partial = toastOf({
      kind: 'answered',
      value: { kind: 'opened', itemName: 'X', unmatched: ['mod a'], counted: true },
    });
    const full = toastOf({
      kind: 'answered',
      value: { kind: 'opened', itemName: 'X', unmatched: [], counted: true },
    });

    toaster.show(partial);

    expect(partial).toEqual({
      tone: 'warning',
      text: 'Opened "X". 1 line was not searched:\n- mod a',
    });
    expect(full).toEqual({ tone: 'info', text: 'Opened "X"' });
    expect([toaster.regions.status.textContent, toaster.regions.alert.textContent]).toEqual([
      partial.text,
      '',
    ]);
  });

  it("the worker's busy refusal (a retry while its first search still runs) reads as the polite still-waiting toast, never a red error", () => {
    expect(
      toastOf({
        kind: 'answered',
        value: { kind: 'failed', toast: 'a search is already running in this tab' },
      }),
    ).toEqual({ tone: 'pending', text: 'still opening the last search: one at a time' });
  });

  it('with no program paired an open says nothing of a bank, and names the league it assumed on its own line', () => {
    const opened = { kind: 'opened', itemName: 'Gale Band', unmatched: [], counted: null };
    const assumed = { ...opened, leagueNote: 'Searched in Standard.' };

    expect(toastOf({ kind: 'answered', value: opened })).toEqual({
      tone: 'info',
      text: 'Opened "Gale Band"',
    });
    expect(toastOf({ kind: 'answered', value: assumed }).text).toBe(
      'Opened "Gale Band"\nSearched in Standard.',
    );
  });

  it('an uncounted open says so, a failure shows its text, and no answer or an answer of another shape asks to click again', () => {
    expect(
      toastOf({
        kind: 'answered',
        value: { kind: 'opened', itemName: 'X', unmatched: [], counted: false },
      }).text,
    ).toBe('Opened "X"\nopened without the bank: this search is not counted');
    expect(
      toastOf({ kind: 'answered', value: { kind: 'failed', toast: 'the bank did not answer' } }),
    ).toEqual({ tone: 'error', text: 'the bank did not answer' });
    expect(toastOf({ kind: 'unanswered' })).toEqual({ tone: 'error', text: NO_ANSWER_TEXT });
    expect(toastOf({ kind: 'answered', value: { kind: 'opened' } })).toEqual({
      tone: 'error',
      text: NO_ANSWER_TEXT,
    });
  });

  it('both live regions exist and are rendered from the start, before any toast: a polite status and an assertive alert, empty', () => {
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    const { status, alert } = toaster.regions;

    expect([
      [status.getAttribute('role'), status.getAttribute('aria-live'), status.textContent],
      [alert.getAttribute('role'), alert.getAttribute('aria-live'), alert.textContent],
    ]).toEqual([
      ['status', 'polite', ''],
      ['alert', 'assertive', ''],
    ]);
    expect([status.isConnected, status.closest('[hidden]'), alert.closest('[hidden]')]).toEqual([
      true,
      null,
      null,
    ]);
  });

  it('the toast shows page text as text, never as markup, in the region of its tone, and a new toast replaces the last one', () => {
    const timers: number[] = [];
    const clock = {
      setTimeout: (_run: () => void, ms: number) => {
        timers.push(ms);
        return () => undefined;
      },
    };
    const toaster = createToaster(document, clock);
    const { status, alert } = toaster.regions;
    toaster.show({ tone: 'pending', text: 'waiting' });
    expect([status.textContent, alert.textContent]).toEqual(['waiting', '']);

    toaster.show({ tone: 'error', text: '<img src=x onerror=alert(1)>' });

    expect(document.querySelectorAll('[data-ew-toast]')).toHaveLength(1);
    expect([status.textContent, alert.textContent]).toEqual(['', '<img src=x onerror=alert(1)>']);
    expect(alert.children).toHaveLength(0);
    expect(timers).toEqual([6000]);
  });

  it("the toast sits in a closed shadow root: the page's DOM holds an empty host and no way into its text", () => {
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    toaster.show({ tone: 'info', text: 'Opened "Doom Veil"' });

    const host = document.querySelector('[data-ew-toast]');
    expect([host?.textContent, host?.shadowRoot, host?.children.length]).toEqual(['', null, 0]);
    expect(toaster.regions.status.getRootNode()).toBeInstanceOf(ShadowRoot);
  });

  it('the toast empties when its own timer runs, never when an older toast timer runs after a newer toast, and its region stays in place', () => {
    const timers: (() => void)[] = [];
    const toaster = createToaster(document, {
      setTimeout: (run: () => void) => {
        timers.push(run);
        return () => undefined;
      },
    });
    const { status } = toaster.regions;
    toaster.show({ tone: 'info', text: 'first' });
    toaster.show({ tone: 'info', text: 'second' });

    timers[0]?.();
    expect(status.textContent).toBe('second');
    timers[1]?.();
    expect([status.textContent, status.isConnected, status.closest('[hidden]')]).toEqual([
      '',
      true,
      null,
    ]);
  });
});
