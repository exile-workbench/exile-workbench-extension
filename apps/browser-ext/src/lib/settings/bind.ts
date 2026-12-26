// S33 R1, R2: the click binding, a mouse button with modifiers stored as one canonical string; pure functions over an event-like value, so page code, the popup and tests share one rule (`pts: src/lib/bind.ts`, written new).

/** DOM `MouseEvent.button`: 0 left, 1 middle, 2 right, 3 back, 4 forward. */
type MouseButton = 0 | 1 | 2 | 3 | 4;

/** A mouse combination the search trigger is bound to. */
export type Bind = {
  readonly button: MouseButton;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
};

/** The slice of a `MouseEvent` the binding reads; `isTrusted` false marks a page-made (synthetic) event. */
export type MouseEventLike = {
  readonly button: number;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly isTrusted: boolean;
};

// The canonical order of the stored string (S33 R2): ctrl, alt, shift, meta, then `mouse<button>`.
const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'] as const;
type Modifier = (typeof MODIFIERS)[number];

const MODIFIER_LABELS = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Cmd' } as const;

// Indexed by `MouseEvent.button`: a physical "Mouse 4" is button 3, so the number never reaches the user.
const BUTTON_LABELS = ['Left', 'Middle', 'Right', 'Back', 'Forward'] as const;

const isMouseButton = (button: number): button is MouseButton =>
  Number.isInteger(button) && button >= 0 && button < BUTTON_LABELS.length;

const isModifier = (part: string): part is Modifier =>
  MODIFIERS.some((modifier) => modifier === part);

/** The pobb.in wiki link owns Ctrl or Cmd with a left click on the very elements the search targets. */
export const WIKI_LINK_CONFLICT = 'This opens the pobb.in wiki page — pick another combination';
/** A bare left click would fire on every ordinary click while the user browses a build. */
export const BARE_LEFT_CONFLICT = 'A bare left click would open a trade tab while browsing a build';

/** The canonical string: the set modifiers in `ctrl+alt+shift+meta` order, then `mouse<button>`. */
export const serializeBind = (bind: Bind): string =>
  [...MODIFIERS.filter((modifier) => bind[modifier]), `mouse${String(bind.button)}`].join('+');

/** The binding a canonical string names, or null for anything else (wrong order, a duplicate, an unknown part, a button past 4). */
export const parseBind = (value: unknown): Bind | null => {
  if (typeof value !== 'string') {
    return null;
  }
  const parts = value.split('+');
  const button = Number(/^mouse([0-4])$/.exec(parts.at(-1) ?? '')?.[1]);
  const modifiers = parts.slice(0, -1);
  if (!isMouseButton(button) || !modifiers.every(isModifier)) {
    return null;
  }
  const bind: Bind = {
    button,
    ctrl: modifiers.includes('ctrl'),
    alt: modifiers.includes('alt'),
    shift: modifiers.includes('shift'),
    meta: modifiers.includes('meta'),
  };
  // Only the exact canonical form parses: re-serializing refuses a wrong order and a duplicate in one check,
  // so string equality stays a valid binding comparison.
  return serializeBind(bind) === value ? bind : null;
};

/** The binding as the user reads it, such as `Ctrl + Shift + Middle`. */
export const formatBind = (bind: Bind): string =>
  [
    ...MODIFIERS.filter((modifier) => bind[modifier]).map((modifier) => MODIFIER_LABELS[modifier]),
    BUTTON_LABELS[bind.button],
  ].join(' + ');

/** The binding an event presses, or null for a button the canonical form cannot hold. */
export const bindFromEvent = (event: MouseEventLike): Bind | null =>
  isMouseButton(event.button)
    ? {
        button: event.button,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
      }
    : null;

/** True only for a trusted event pressing exactly the binding: the button and every modifier, none extra. */
export const bindMatches = (bind: Bind, event: MouseEventLike): boolean =>
  event.isTrusted &&
  event.button === bind.button &&
  event.ctrlKey === bind.ctrl &&
  event.altKey === bind.alt &&
  event.shiftKey === bind.shift &&
  event.metaKey === bind.meta;

/** Why the binding cannot be stored, or null when it is free (S33 R2). */
export const bindConflict = (bind: Bind): string | null => {
  if (bind.button !== 0) {
    return null;
  }
  if (bind.ctrl || bind.meta) {
    return WIKI_LINK_CONFLICT;
  }
  return bind.alt || bind.shift ? null : BARE_LEFT_CONFLICT;
};
