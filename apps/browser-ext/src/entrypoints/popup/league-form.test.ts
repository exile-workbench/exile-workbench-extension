// @layer unit. The popup's league fields of an unpaired extension: a select over the trade site's list, a text field where the list is missing, the note of a league that is gone.
// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { leagueFields } from './league-form.ts';
import type { LeagueChoice, LeaguePick, LeagueSection } from './league-view.ts';

const SELECT = {
  game: 'poe1',
  label: 'PoE1 league',
  value: 'Covens',
  options: ['Covens', 'Standard'],
  note: null,
  error: null,
} as const satisfies LeagueChoice;
const TYPED = {
  game: 'poe2',
  label: 'PoE2 league',
  value: 'Standard',
  options: [],
  note: null,
  error: null,
} as const satisfies LeagueChoice;

const render = (choice: LeagueChoice, over: Partial<LeagueSection> = {}) => {
  const picks: LeaguePick[] = [];
  const form = leagueFields(
    { leagues: [choice], leaguesHint: null, leaguesReading: false, ...over },
    (pick) => {
      picks.push(pick);
    },
  );
  document.body.append(form);
  return { form, picks };
};

const labelOf = (form: HTMLElement, control: Element | null): string | undefined =>
  [...form.querySelectorAll('label')].find((l) => l.htmlFor === control?.id)?.textContent;

const change = (control: HTMLSelectElement | null, value: string): void => {
  if (control === null) {
    throw new Error('no league control');
  }
  const edited = control;
  edited.value = value;
  edited.dispatchEvent(new Event('change'));
};

describe('league fields', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('a list is a labelled select on the league in use, and a pick reports its game', () => {
    const { form, picks } = render(SELECT);
    const select = form.querySelector('select');

    expect(labelOf(form, select)).toBe('PoE1 league');
    expect(select?.value).toBe('Covens');
    expect([...form.querySelectorAll('option')].map((o) => o.value)).toEqual(SELECT.options);
    change(select, 'Standard');
    expect(picks).toEqual([{ game: 'poe1', league: 'Standard' }]);
  });

  it('no list is a labelled text field holding the league in use; Save reports what it holds, the unchanged league too', () => {
    const { form, picks } = render(TYPED);
    const input = form.querySelector('input');

    expect([input?.type, input?.value, labelOf(form, input)]).toEqual([
      'text',
      'Standard',
      'PoE2 league',
    ]);
    const save = form.querySelector('button');
    expect(save?.textContent).toBe('Save');
    save?.click();
    if (input !== null) {
      input.value = 'Dawn';
    }
    save?.click();
    expect(picks).toEqual([
      { game: 'poe2', league: 'Standard' },
      { game: 'poe2', league: 'Dawn' },
    ]);
  });

  it('a text field waits while the list is being read', () => {
    const { form } = render(TYPED, { leaguesReading: true });
    expect(form.querySelector('input')?.disabled).toBe(true);
    expect(form.querySelector('button')).toBeNull();
  });

  it('a refused name is said at its field, which keeps what was typed', () => {
    const { form } = render({ ...TYPED, value: 'a/b', error: 'That is no league name.' });
    const input = form.querySelector('input');
    const alert = form.querySelector('[role="alert"]');
    expect([input?.value, alert?.textContent]).toEqual(['a/b', 'That is no league name.']);
    expect(input?.getAttribute('aria-describedby')).toBe(alert?.id);
  });

  it('the note of a league that is gone describes its field', () => {
    const { form } = render({ ...SELECT, note: 'Allflame is gone' });
    const id = form.querySelector('select')?.getAttribute('aria-describedby') ?? '';
    expect(form.querySelector(`[id="${id}"]`)?.textContent).toBe('Allflame is gone');
  });
});
