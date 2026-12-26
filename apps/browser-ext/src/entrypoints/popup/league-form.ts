// The popup's league fields of an extension with no paired program: per game a select over the trade site's list, or a text field with Save where that list is missing. DOM only: league-view decides the league, popup-view stores the pick. Exports leagueFields.
import type { LeagueChoice, LeaguePick, LeagueSection } from './league-view.ts';
import { element, FOCUS_KEY } from './settings-form.ts';

type OnPick = (pick: LeaguePick) => void;
type Field = {
  /** The labelled control, which a note or an error describes. */
  readonly control: HTMLElement;
  /** What the row holds under its label. */
  readonly body: HTMLElement;
};

const listField = ({ game, options, value }: LeagueChoice, onPick: OnPick): Field => {
  const select = element('select', null, null);
  select.append(
    ...options.map((league) => {
      const option = element('option', league, null);
      option.value = league;
      option.selected = league === value;
      return option;
    }),
  );
  select.addEventListener('change', () => {
    onPick({ game, league: select.value });
  });
  return { control: select, body: select };
};

// Enter and Save both take what the field holds, so the league it already shows can be confirmed.
const textField = ({ game, value }: LeagueChoice, onPick: OnPick): Field => {
  const input = element('input', null, null);
  input.type = 'text';
  input.value = value;
  input.autocomplete = 'off';
  input.spellcheck = false;
  const save = element('button', 'Save', null);
  save.type = 'submit';
  save.setAttribute(FOCUS_KEY, `league-${game}-save`);
  const form = element('form', null, 'typed');
  form.append(input, save);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onPick({ game, league: input.value });
  });
  return { control: input, body: form };
};

// While the site's list is read the field only holds its place.
const waitingField = ({ value }: LeagueChoice): Field => {
  const input = element('input', null, null);
  input.type = 'text';
  input.value = value;
  input.disabled = true;
  return { control: input, body: input };
};

const messageOf = ({ note, error }: LeagueChoice): HTMLElement | null => {
  const text = error ?? note;
  if (text === null) {
    return null;
  }
  const message = element('p', text, error === null ? 'hint conflict' : 'hint conflict refused');
  if (error !== null) {
    message.setAttribute('role', 'alert');
  }
  return message;
};

const leagueRow = (choice: LeagueChoice, field: Field): HTMLElement => {
  const { control, body } = field;
  control.id = `league-${choice.game}`;
  control.setAttribute(FOCUS_KEY, control.id);
  const label = element('label', choice.label, null);
  label.htmlFor = control.id;
  const row = element('div', null, 'league');
  row.append(label, body);
  const message = messageOf(choice);
  if (message !== null) {
    message.id = `${control.id}-message`;
    control.setAttribute('aria-describedby', message.id);
    row.append(message);
  }
  return row;
};

const fieldOf = (choice: LeagueChoice, section: LeagueSection, onPick: OnPick): Field => {
  if (choice.options.length > 0) {
    return listField(choice, onPick);
  }
  return section.leaguesReading ? waitingField(choice) : textField(choice, onPick);
};

/** The section of both games' league fields, with the one hint under them. */
export const leagueFields = (state: LeagueSection, onPick: OnPick): HTMLElement => {
  const section = element('section', null, 'leagues');
  section.setAttribute('aria-label', 'Leagues');
  section.append(...state.leagues.map((l) => leagueRow(l, fieldOf(l, state, onPick))));
  if (state.leaguesHint !== null) {
    section.append(element('p', state.leaguesHint, 'hint'));
  }
  return section;
};
