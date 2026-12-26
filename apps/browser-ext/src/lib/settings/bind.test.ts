// @layer unit. S33 R1, R2, AC2 (the model part): the click binding's canonical string, its conflicts and the trusted-event match, every button and modifier combination.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BARE_LEFT_CONFLICT,
  bindConflict,
  bindFromEvent,
  bindMatches,
  formatBind,
  parseBind,
  serializeBind,
  WIKI_LINK_CONFLICT,
  type Bind,
  type MouseEventLike,
} from './bind.ts';
import { resolveSettings } from './settings.ts';

const MODIFIER_SETS = [
  '',
  'ctrl+',
  'alt+',
  'shift+',
  'meta+',
  'ctrl+alt+',
  'ctrl+shift+',
  'ctrl+meta+',
  'alt+shift+',
  'alt+meta+',
  'shift+meta+',
  'ctrl+alt+shift+',
  'ctrl+alt+meta+',
  'ctrl+shift+meta+',
  'alt+shift+meta+',
  'ctrl+alt+shift+meta+',
] as const;

const BUTTONS = [0, 1, 2, 3, 4] as const;

const allCanonical = (): readonly string[] =>
  BUTTONS.flatMap((button) => MODIFIER_SETS.map((mods) => `${mods}mouse${String(button)}`));

const eventOf = (bind: Bind, trust: { readonly isTrusted: boolean }): MouseEventLike => ({
  button: bind.button,
  ctrlKey: bind.ctrl,
  altKey: bind.alt,
  shiftKey: bind.shift,
  metaKey: bind.meta,
  isTrusted: trust.isTrusted,
});

const parsed = (value: string): Bind => {
  const bind = parseBind(value);
  if (bind === null) {
    throw new Error(`${value} did not parse`);
  }
  return bind;
};

describe('bind', () => {
  it('mouse1 is the default, a bare left click and Ctrl or Cmd with left refuse with their conflict text, and ctrl+shift+mouse1 round-trips', () => {
    expect(resolveSettings(undefined).clickBind).toBe('mouse1');
    expect(parseBind('mouse1')).toEqual({
      button: 1,
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    });
    expect(bindConflict(parsed('mouse0'))).toBe(
      'A bare left click would open a trade tab while browsing a build',
    );
    expect(bindConflict(parsed('ctrl+mouse0'))).toBe(
      'This opens the pobb.in wiki page — pick another combination',
    );
    expect(bindConflict(parsed('meta+mouse0'))).toBe(
      'This opens the pobb.in wiki page — pick another combination',
    );
    expect(parseBind('ctrl+shift+mouse1')).toEqual({
      button: 1,
      ctrl: true,
      alt: false,
      shift: true,
      meta: false,
    });
    expect(serializeBind(parsed('ctrl+shift+mouse1'))).toBe('ctrl+shift+mouse1');
  });

  it('every one of the 80 canonical strings round-trips through parse and serialize', () => {
    const strings = allCanonical();

    expect(strings).toHaveLength(80);
    expect(strings.map((value) => serializeBind(parsed(value)))).toEqual(strings);
  });

  it('a left click conflicts with ctrl or meta held (wiki link) and bare (browsing); alt or shift alone frees it; other buttons never conflict', () => {
    const left = MODIFIER_SETS.map((mods) => bindConflict(parsed(`${mods}mouse0`)));

    expect(left).toEqual([
      BARE_LEFT_CONFLICT, // ''
      WIKI_LINK_CONFLICT, // ctrl
      null, // alt
      null, // shift
      WIKI_LINK_CONFLICT, // meta
      WIKI_LINK_CONFLICT, // ctrl+alt
      WIKI_LINK_CONFLICT, // ctrl+shift
      WIKI_LINK_CONFLICT, // ctrl+meta
      null, // alt+shift
      WIKI_LINK_CONFLICT, // alt+meta
      WIKI_LINK_CONFLICT, // shift+meta
      WIKI_LINK_CONFLICT, // ctrl+alt+shift
      WIKI_LINK_CONFLICT, // ctrl+alt+meta
      WIKI_LINK_CONFLICT, // ctrl+shift+meta
      WIKI_LINK_CONFLICT, // alt+shift+meta
      WIKI_LINK_CONFLICT, // ctrl+alt+shift+meta
    ]);
    const others = BUTTONS.filter((button) => button !== 0).flatMap((button) =>
      MODIFIER_SETS.map((mods) => bindConflict(parsed(`${mods}mouse${String(button)}`))),
    );
    expect(others).toHaveLength(64);
    expect(others.every((conflict) => conflict === null)).toBe(true);
  });

  it('a trusted event matches exactly its own combination out of all 80, and an untrusted event with the same keys matches none', () => {
    const binds = allCanonical().map(parsed);

    for (const bind of binds) {
      const trusted = eventOf(bind, { isTrusted: true });
      const matching = binds.filter((candidate) => bindMatches(candidate, trusted));
      expect(matching.map(serializeBind)).toEqual([serializeBind(bind)]);
      const synthetic = eventOf(bind, { isTrusted: false });
      expect(binds.filter((candidate) => bindMatches(candidate, synthetic))).toEqual([]);
    }
  });

  it('parseBind refuses a wrong order, a duplicate, an unknown part, a button past 4, a missing button and a non-string', () => {
    const refused = [
      'shift+ctrl+mouse1',
      'ctrl+ctrl+mouse1',
      'hyper+mouse1',
      'mouse5',
      'mouse-1',
      'ctrl+',
      'ctrl',
      '',
      'Mouse1',
      ' mouse1',
      'mouse1+ctrl',
      1,
      null,
      undefined,
      { button: 1 },
    ];

    expect(refused.map(parseBind)).toEqual(refused.map(() => null));
  });

  it('bindFromEvent reads the button and the four modifiers and refuses a button the canonical form cannot hold', () => {
    const event = {
      button: 2,
      ctrlKey: true,
      altKey: false,
      shiftKey: true,
      metaKey: false,
      isTrusted: true,
    };

    expect(bindFromEvent(event)).toEqual({
      button: 2,
      ctrl: true,
      alt: false,
      shift: true,
      meta: false,
    });
    expect(bindFromEvent({ ...event, button: 5 })).toBeNull();
    expect(bindFromEvent({ ...event, button: -1 })).toBeNull();
  });

  it('formatBind names the modifiers and the button in words', () => {
    expect(formatBind(parsed('mouse1'))).toBe('Middle');
    expect(formatBind(parsed('ctrl+alt+shift+meta+mouse3'))).toBe(
      'Ctrl + Alt + Shift + Cmd + Back',
    );
    expect(formatBind(parsed('shift+mouse0'))).toBe('Shift + Left');
  });
});

describe('bind properties', () => {
  it('every binding serialises to a string that parses back to it, and that string is the canonical one', () => {
    const bindArb = fc.record({
      button: fc.constantFrom(0, 1, 2, 3, 4),
      ctrl: fc.boolean(),
      alt: fc.boolean(),
      shift: fc.boolean(),
      meta: fc.boolean(),
    });
    fc.assert(
      fc.property(bindArb, (bind) => {
        const text = serializeBind(bind);
        const parsed = parseBind(text);
        expect([parsed, parsed === null ? null : serializeBind(parsed)]).toEqual([bind, text]);
      }),
    );
  });
});
