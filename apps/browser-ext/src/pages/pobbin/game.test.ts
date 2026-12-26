// @layer unit. S33 R12: the game of a pobb.in build page, read from the recorded PoE2 and PoE1 pages in happy-dom, and the PoE2 page's clicks the content script refuses with a toast.
import type { ExtMessage } from '@exile-workbench/contracts/browser-ext';
import { afterEach, describe, expect, it, vi } from 'vitest';
import poe1Markup from '../../../test/fixtures/pobbin/page-poe1.html?raw';
import poe2Markup from '../../../test/fixtures/pobbin/poe2/page-poe2.html?raw';
import { gameOf } from './game.ts';
import { runPobbinPage } from './pobbin-page.ts';
import { poe2Unsupported, targetOf } from './targets.ts';
import { createToaster, type SendOutcome } from './toast.ts';

const at = (selector: string, index = 0): Element => {
  const element = document.querySelectorAll(selector).item(index);
  expect(element).not.toBeNull();
  return element;
};

const press = (element: Element): void => {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 });
  Object.defineProperty(event, 'isTrusted', { value: true });
  element.dispatchEvent(event);
};

describe('the PoE2 page script', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("sends game poe2 with the recorded page's slot, and an unrecorded PoE2 slot toasts not supported yet and sends nothing", async () => {
    document.body.innerHTML = poe2Markup;
    const sent: ExtMessage[] = [];
    const toaster = createToaster(document, { setTimeout: () => () => undefined });
    const stop = await runPobbinPage({
      doc: document,
      location: { pathname: '/v5UTJqS57JbX' },
      toaster,
      clock: { setTimeout: () => () => undefined },
      send: async (message) => {
        sent.push(message);
        return Promise.resolve<SendOutcome>(
          message.kind === 'hello'
            ? { kind: 'answered', value: { autoExpandFilters: true, clickBind: 'mouse1' } }
            : { kind: 'unanswered' },
        );
      },
    });
    press(at('img.helmet'));
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toMatchObject({
      kind: 'search',
      game: 'poe2',
      buildId: 'v5UTJqS57JbX',
      target: { slot: 'Helmet' },
      selects: [{ name: 'item-set', value: 'Default', options: ['Default'] }],
    });
    at('.inventory').insertAdjacentHTML('beforeend', '<img class="item charm1" alt="Stone Charm">');
    press(at('img.charm1'));
    // A refusal: the assertive region carries it, the polite one stays empty.
    expect([toaster.regions.alert.textContent, toaster.regions.status.textContent]).toEqual([
      'this PoE2 item slot is not supported yet: nothing was searched',
      '',
    ]);
    expect(sent).toHaveLength(2);
    stop();
  });
});

describe('game of the page', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('the recorded PoE2 page reads poe2 and the PoE1 page reads poe1', () => {
    document.body.innerHTML = poe2Markup;
    expect(gameOf(document)).toBe('poe2');
    document.body.innerHTML = poe1Markup;
    expect(gameOf(document)).toBe('poe1');
  });

  it("the PoE1 page with its recorded pob:// open link reads poe1, and a page whose PoE2 link is gone but whose title is PoE2's reads poe2", () => {
    // The PoE1 recording dropped the link (PROVENANCE.md names it: `pob://pobbin/<id>`).
    document.body.innerHTML = `${poe1Markup}<a href="pob://pobbin/7vZ0sp0OUsV-">Open</a>`;
    expect(gameOf(document)).toBe('poe1');
    document.body.innerHTML = poe1Markup;
    document.title = 'Level 97 Crit Flameblast Gemling Legionnaire [PoE 2]';
    expect(gameOf(document)).toBe('poe2');
    document.title = '';
  });

  it("a PoE2 page's flask row (flask1 and flask5 the flasks, flask2 to flask4 the charms between them) answers PoB2's slots, and the PoE1 page its five flasks", () => {
    // Read live on two PoE2 builds, 13.12.2026 (test/fixtures/pobbin/poe2/PROVENANCE.md); the recorded page has no flask.
    const row = [1, 2, 3, 4, 5]
      .map((n) => `<img class="item flask${String(n)}" alt="" />`)
      .join('');
    const slotsOf = (markup: string) => {
      document.body.innerHTML = markup;
      at('.inventory').innerHTML = row;
      return [...document.querySelectorAll('img.item')].map((target) =>
        targetOf({ target }, document),
      );
    };
    expect(slotsOf(poe2Markup)).toEqual([
      { slot: 'Flask 1' },
      { slot: 'Charm 1' },
      { slot: 'Charm 2' },
      { slot: 'Charm 3' },
      { slot: 'Flask 2' },
    ]);
    expect(slotsOf(poe1Markup)).toEqual([
      { slot: 'Flask 1' },
      { slot: 'Flask 2' },
      { slot: 'Flask 3' },
      { slot: 'Flask 4' },
      { slot: 'Flask 5' },
    ]);
  });

  it("the recorded PoE2 page's gear, jewel sockets and gems resolve as on PoE1, and a PoE2 item of an unrecorded slot class answers not supported yet", () => {
    document.body.innerHTML = poe2Markup;
    expect(targetOf({ target: at('img.weapon1') }, document)).toEqual({ slot: 'Weapon 1' });
    expect(targetOf({ target: at('img.belt') }, document)).toEqual({ slot: 'Belt' });
    expect(targetOf({ target: at('img.item.socket', 3) }, document)).toEqual({
      socketIndex: 3,
      socketCount: 8,
    });
    expect(targetOf({ target: at('.columns-2xs [data-gem-id]', 6) }, document)).toEqual({
      gemIndex: 6,
      gemCount: 13,
    });
    expect(poe2Unsupported({ target: at('img.weapon1') })).toBeNull();
    at('.inventory').insertAdjacentHTML('beforeend', '<img class="item charm1" alt="Stone Charm">');
    const charm = at('img.charm1');
    expect(targetOf({ target: charm }, document)).toBeNull();
    expect(poe2Unsupported({ target: charm })).toBe(
      'this PoE2 item slot is not supported yet: nothing was searched',
    );
  });
});
