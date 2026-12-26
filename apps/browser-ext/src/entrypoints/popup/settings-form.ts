// The popup's settings form (S33 R10, R2): one native control per `STORED_SETTINGS` row, in the table's order, inside a `details` closed by default so the pairing state stays the first thing seen; the click binding is recorded by pressing it. DOM only: it shows the resolved settings and reports each change, popup-view writes it. Exports FOCUS_KEY, element, settingsForm.
import { STORED_SETTINGS } from '@exile-workbench/contracts/browser-ext';
import {
  bindConflict,
  bindFromEvent,
  formatBind,
  parseBind,
  serializeBind,
} from '../../lib/settings/bind.ts';
import { SETTING_LABELS, type Settings } from '../../lib/settings/settings.ts';
import type { RefusedSetting, SettingChange } from './popup-view.ts';

/** Names a control across re-renders, so the focus follows it. */
export const FOCUS_KEY = 'data-focus-key';

/** A new element with its text (a text node, never HTML) and class. */
export const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text: string | null,
  className: string | null,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (text !== null) {
    node.textContent = text;
  }
  if (className !== null) {
    node.className = className;
  }
  return node;
};

export type SettingsFormState = {
  readonly settings: Settings;
  /** A save the browser refused: its text shows under that setting's control. */
  readonly refused: RefusedSetting | null;
  /** Whether the `details` renders open: a re-render keeps what the user left. */
  readonly open: boolean;
  readonly onChange: (change: SettingChange) => void;
};

type SettingKey = keyof Settings;
type Report = SettingsFormState['onChange'];

const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(STORED_SETTINGS, key);
const SETTING_KEYS: readonly SettingKey[] = Object.keys(STORED_SETTINGS).filter(isSettingKey);

const CAPTURE_TEXT = 'Press the click you want';
// Every event of a mouse press after its mousedown: while recording, none may reach the control under the pointer.
const PRESS_TAIL = ['click', 'auxclick', 'contextmenu'] as const;

const idOf = (key: SettingKey): string => `setting-${key}`;

const labelFor = (key: SettingKey): HTMLLabelElement => {
  const label = element('label', SETTING_LABELS[key].label, null);
  label.htmlFor = idOf(key);
  label.id = `${idOf(key)}-label`;
  return label;
};

const controlOf = <T extends HTMLElement>(node: T, key: SettingKey): T => {
  node.setAttribute('id', idOf(key));
  node.setAttribute(FOCUS_KEY, idOf(key));
  return node;
};

const toggleRow = (
  key: SettingKey,
  value: { readonly checked: boolean },
  report: Report,
): HTMLElement => {
  const input = controlOf(element('input', null, null), key);
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = value.checked;
  // A switch answers Enter as well as Space (APG switch pattern); a native checkbox only answers Space.
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    report({ key, value: input.checked });
  });
  const row = element('div', null, 'setting toggle');
  row.append(labelFor(key), input);
  return row;
};

const selectRow = (
  key: SettingKey,
  choice: { readonly options: readonly string[]; readonly value: string },
  report: Report,
): HTMLElement => {
  const labels = SETTING_LABELS[key];
  const names = new Map<string, string>('options' in labels ? Object.entries(labels.options) : []);
  const select = controlOf(element('select', null, null), key);
  for (const value of choice.options) {
    const option = element('option', names.get(value) ?? value, null);
    option.value = value;
    option.selected = value === choice.value;
    select.append(option);
  }
  select.addEventListener('change', () => {
    report({ key, value: select.value });
  });
  const row = element('div', null, 'setting select');
  row.append(labelFor(key), select);
  return row;
};

const swallow = (event: Event): void => {
  event.preventDefault();
  event.stopPropagation();
};

// The rest of the press that ended a recording (its click, auxclick, context menu) is swallowed until the next
// mousedown: without it a recorded right click opens the menu and a recorded Shift+Left toggles the switch under it.
const swallowPressTail = (): void => {
  const tail = (event: Event): void => {
    swallow(event);
  };
  const end = (): void => {
    for (const type of PRESS_TAIL) {
      window.removeEventListener(type, tail, true);
    }
    window.removeEventListener('mousedown', end, true);
  };
  for (const type of PRESS_TAIL) {
    window.addEventListener(type, tail, true);
  }
  window.addEventListener('mousedown', end, true);
};

type Recorder = { readonly start: () => void; readonly stop: () => void };

type RecorderParts = {
  /** A click on it with no mouse press (Enter or Space on the focused button) stops the recording. */
  readonly cancel: HTMLElement;
  readonly onPress: (event: MouseEvent) => void;
  /** Runs once per recording, however it ended. */
  readonly onStop: () => void;
};

// A click a key made: no mouse press came before it (`detail` 0), so it is the user's Enter or Space on `cancel`.
const isKeyClickOn = (event: Event, cancel: HTMLElement): boolean =>
  event.type === 'click' &&
  event instanceof MouseEvent &&
  event.detail === 0 &&
  event.target instanceof Node &&
  cancel.contains(event.target);

// Window-level listeners in the capture phase, so a press is read before anything in the popup reacts to it; each
// mousedown goes to `onPress`, Esc or a key click on `cancel` stops.
const createRecorder = ({ cancel, onPress, onStop }: RecorderParts): Recorder => {
  let active = false;
  const handle = (event: Event): void => {
    if (event.type === 'keydown') {
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        swallow(event);
        stop();
      }
      return;
    }
    swallow(event);
    if (isKeyClickOn(event, cancel)) {
      stop();
    } else if (event.type === 'mousedown' && event instanceof MouseEvent) {
      onPress(event);
    }
  };
  const types = ['mousedown', 'keydown', ...PRESS_TAIL] as const;
  function stop(): void {
    if (!active) {
      return;
    }
    active = false;
    for (const type of types) {
      window.removeEventListener(type, handle, true);
    }
    onStop();
  }
  const start = (): void => {
    if (active) {
      return;
    }
    active = true;
    for (const type of types) {
      window.addEventListener(type, handle, true);
    }
  };
  return { start, stop };
};

type BindParts = {
  readonly button: HTMLButtonElement;
  readonly show: (shown: {
    readonly recording: boolean;
    readonly text: string;
    readonly conflict?: string;
  }) => void;
};

// The binding as plain text with a secondary Change button beside it, and the conflict line under them (the button's
// description, announced when it changes).
const bindParts = (key: SettingKey, row: HTMLElement): BindParts => {
  const value = element('span', null, 'bind-value');
  value.id = `${idOf(key)}-value`;
  value.setAttribute('aria-live', 'polite');
  const button = controlOf(element('button', null, null), key);
  button.type = 'button';
  button.setAttribute('aria-label', 'Change click binding');
  const hint = element('p', null, 'hint conflict');
  hint.id = `${idOf(key)}-hint`;
  hint.setAttribute('aria-live', 'polite');
  button.setAttribute('aria-describedby', hint.id);
  const line = element('div', null, 'bind-line');
  line.append(value, button);
  row.append(labelFor(key), line, hint);
  return {
    button,
    show: (shown) => {
      value.textContent = shown.recording ? CAPTURE_TEXT : shown.text;
      button.textContent = shown.recording ? 'Cancel' : 'Change';
      button.setAttribute('aria-label', shown.recording ? 'Cancel' : 'Change click binding');
      hint.textContent = shown.conflict ?? '';
      hint.hidden = shown.conflict === undefined;
    },
  };
};

/**
 * The click binding: the binding as text and a Change button that records the next mouse press with its modifiers;
 * Esc, Tab or Cancel (now the button's text) ends it, and a conflicting press shows its text and keeps recording, so
 * nothing conflicting is ever reported (S33 R2, AC2).
 */
const bindRow = (key: SettingKey, stored: string, report: Report): HTMLElement => {
  const row = element('div', null, 'setting bind-row');
  const { button, show } = bindParts(key, row);
  const storedBind = parseBind(stored);
  let shown = storedBind === null ? stored : formatBind(storedBind);
  const recorder = createRecorder({
    cancel: button,
    onPress: (event) => {
      const pressed = bindFromEvent(event);
      if (pressed === null) {
        return;
      }
      const onButton = event.target instanceof Node && button.contains(event.target);
      const conflict =
        onButton && serializeBind(pressed) === 'mouse0' ? null : bindConflict(pressed);
      if (conflict !== null) {
        show({ recording: true, text: shown, conflict });
        return;
      }
      // The click that closes this press must not reach the control under the pointer, nor restart the recording.
      swallowPressTail();
      if (!onButton || serializeBind(pressed) !== 'mouse0') {
        shown = formatBind(pressed);
        report({ key, value: serializeBind(pressed) });
      }
      recorder.stop();
    },
    onStop: () => {
      show({ recording: false, text: shown });
    },
  });
  button.addEventListener('click', () => {
    recorder.start();
    show({ recording: true, text: shown });
  });
  button.addEventListener('blur', recorder.stop);
  show({ recording: false, text: shown });
  return row;
};

const controlRow = (key: SettingKey, state: SettingsFormState): HTMLElement => {
  const row = STORED_SETTINGS[key];
  const value = state.settings[key];
  if (row.kind === 'toggle') {
    return toggleRow(key, { checked: value === true }, state.onChange);
  }
  if ('options' in row) {
    return selectRow(key, { options: row.options, value: String(value) }, state.onChange);
  }
  return bindRow(key, String(value), state.onChange);
};

// A refused save is said under its own control (the top alert stays for the pairing actions), as its description.
const rowOf = (key: SettingKey, state: SettingsFormState): HTMLElement => {
  const row = controlRow(key, state);
  if (state.refused?.key !== key) {
    return row;
  }
  const alert = element('p', state.refused.text, 'hint conflict refused');
  alert.id = `${idOf(key)}-refused`;
  alert.setAttribute('role', 'alert');
  row.append(alert);
  const control = row.querySelector(`[id="${idOf(key)}"]`);
  const described = control?.getAttribute('aria-describedby');
  control?.setAttribute(
    'aria-describedby',
    described === null || described === undefined ? alert.id : `${described} ${alert.id}`,
  );
  return row;
};

/** The form: a `details` named Settings holding one row per stored setting. */
export const settingsForm = (state: SettingsFormState): HTMLDetailsElement => {
  const details = element('details', null, 'settings');
  details.open = state.open;
  const rows = element('div', null, 'rows');
  rows.append(...SETTING_KEYS.map((key) => rowOf(key, state)));
  details.append(element('summary', 'Settings', null), rows);
  return details;
};
