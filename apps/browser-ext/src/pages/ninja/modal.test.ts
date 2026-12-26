// @layer unit. S33 R13, R14, AC12, AC13: the "Create Filter" modal in happy-dom over a worker double that runs the real generator on empty tables (so every part is the anchored names): one build per pause, numbered parts, raise the floor to one paste, Copy with its confirmation, the inseparable names, the no-price and league-mismatch texts.
import type {
  ExtMessage,
  NinjaFilterAnswer,
  NinjaPricesAnswer,
  StoredNinjaChoices,
} from '@exile-workbench/contracts/browser-ext';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCategoryFilter, prepareStashRegexData } from '../../lib/stash-regex/filter.ts';
import type { SendOutcome } from '../pobbin/toast.ts';
import { NinjaModal } from './modal.ts';

const CHOICES = {
  minChaos: 1,
  maxChaos: null,
  unit: 'chaos',
  avoid: 'tab',
} as const satisfies StoredNinjaChoices;

// Twelve names at 120, 110 ... 10 chaos, and twelve below the floor the terms must avoid.
const WORDS = [
  'Amber',
  'Basalt',
  'Cobalt',
  'Dune',
  'Ember',
  'Frost',
  'Garnet',
  'Hollow',
  'Ivory',
  'Jade',
  'Kelp',
  'Lumen',
] as const;
const OTHERS = [
  'Mist',
  'Nadir',
  'Onyx',
  'Pyre',
  'Quartz',
  'Rune',
  'Slate',
  'Thorn',
  'Umber',
  'Vale',
  'Wisp',
  'Zephyr',
] as const;
const ITEMS = WORDS.map((word, i) => ({ name: `${word} Sigil`, chaos: 120 - i * 10 }));
const CHEAP = OTHERS.map((word) => ({ name: `${word} Sigil`, chaos: 0.5 }));
const PRICED = {
  kind: 'priced',
  league: 'Covens',
  items: [...ITEMS, ...CHEAP],
  rates: { divine: 100 },
  choices: CHOICES,
} as const satisfies NinjaPricesAnswer;

type Timers = { readonly flush: () => void; readonly pending: () => number };

const fakeClock = (): Timers & {
  readonly setTimeout: (run: () => void, ms: number) => () => void;
} => {
  const timers = new Set<() => void>();
  return {
    setTimeout: (run) => {
      timers.add(run);
      return () => {
        timers.delete(run);
      };
    },
    flush: () => {
      const due = [...timers];
      timers.clear();
      for (const run of due) {
        run();
      }
    },
    pending: () => timers.size,
  };
};

type Opened = {
  readonly modal: NinjaModal;
  readonly clock: Timers;
  readonly filters: Extract<ExtMessage, { kind: 'ninja-filter' }>[];
  readonly copied: string[];
  readonly closed: { count: number };
};

// Empty tables leave no line to avoid, so the cover terms are a few characters each: a 24-character field makes a
// dozen of them two pastes, as the real 250-character field does with a real tab's avoid set.
const FIELD = 24;
const DATA = prepareStashRegexData({ itemDb: {}, noiseCorpus: [] });

// The worker double: prices answers `prices`; a filter runs the real generator over the priced names.
const open = async (
  prices: NinjaPricesAnswer,
  filter?: (message: Extract<ExtMessage, { kind: 'ninja-filter' }>) => NinjaFilterAnswer,
): Promise<Opened> => {
  const clock = fakeClock();
  const filters: Extract<ExtMessage, { kind: 'ninja-filter' }>[] = [];
  const copied: string[] = [];
  const closed = { count: 0 };
  const names = prices.kind === 'priced' ? prices.items.map((i) => i.name) : [];
  const generated = (message: Extract<ExtMessage, { kind: 'ninja-filter' }>): NinjaFilterAnswer => {
    const built = buildCategoryFilter({
      names,
      selected: new Set(message.selected),
      scope: message.choices.avoid,
      data: DATA,
      budget: FIELD,
    });
    return {
      kind: 'built',
      parts: built.parts.map(({ part, pattern, names: n, overBudget }) => ({
        part,
        pattern,
        names: n,
        overBudget,
      })),
      ambiguous: built.ambiguous,
      inseparable: built.inseparable,
    };
  };
  const modal = new NinjaModal({
    doc: document,
    path: { leagueSlug: 'covens', tab: 'currency' },
    label: 'Currency',
    clock,
    copy: async (text) => {
      copied.push(text);
      await Promise.resolve();
    },
    onClosed: () => {
      closed.count += 1;
    },
    send: async (message): Promise<SendOutcome> => {
      await Promise.resolve();
      if (message.kind === 'ninja-prices') {
        return { kind: 'answered', value: prices };
      }
      if (message.kind === 'ninja-filter') {
        filters.push(message);
        return { kind: 'answered', value: (filter ?? generated)(message) };
      }
      return { kind: 'unanswered' };
    },
  });
  await modal.open();
  return { modal, clock, filters, copied, closed };
};

const texts = (root: ParentNode, selector: string): string[] =>
  [...root.querySelectorAll(selector)].map((n) => n.textContent);

// The accessible names of the output's groups (a screen reader's way to tell the parts apart).
const groupNames = (root: ParentNode): (string | null)[] =>
  [...root.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label'));

const buttonNamed = (root: ParentNode, pattern: RegExp): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((b) => pattern.test(b.textContent));

// A pause passes, the worker answers.
const settle = async (opened: Opened, expectation: () => void): Promise<void> => {
  opened.clock.flush();
  await vi.waitFor(expectation);
};

describe('modal', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('raising the floor makes the output fit one paste; each part is a group named by its heading', async () => {
    const opened = await open(PRICED);
    const { dialog } = opened.modal;
    await settle(opened, () => {
      expect(texts(dialog, '.part strong')[0]).toMatch(/^Part 1 of [2-9]$/u);
    });
    expect(opened.filters[0]?.selected).toEqual(ITEMS.map((i) => i.name));
    expect(groupNames(dialog)).toEqual(texts(dialog, '.part strong'));

    buttonNamed(dialog, /^Raise the floor/u)?.click();
    await settle(opened, () => {
      expect(texts(dialog, '.part strong')).toEqual(['Regex']);
    });
    expect(groupNames(dialog)).toEqual(['Regex']);
    const pattern = texts(dialog, '.part code')[0] ?? '';
    expect(pattern.length).toBeLessThanOrEqual(FIELD);
    const floor = opened.filters.at(-1)?.choices.minChaos ?? 0;
    expect(opened.filters.at(-1)?.selected).toEqual(
      ITEMS.filter((i) => i.chaos >= floor).map((i) => i.name),
    );
    expect(dialog.querySelector<HTMLInputElement>('input[aria-label="Lowest price"]')?.value).toBe(
      String(floor),
    );
    expect(buttonNamed(dialog, /^Raise the floor/u)).toBeUndefined();
  });

  it('asks the worker once per pause, never per keystroke', async () => {
    const opened = await open(PRICED);
    const { dialog } = opened.modal;
    await settle(opened, () => {
      expect(opened.filters).toHaveLength(1);
    });
    const min = dialog.querySelector<HTMLInputElement>('input[aria-label="Lowest price"]');
    for (const value of ['5', '50', '55']) {
      if (min) {
        min.value = value;
        min.dispatchEvent(new Event('input'));
      }
    }
    expect(opened.clock.pending()).toBe(1);
    await settle(opened, () => {
      expect(opened.filters).toHaveLength(2);
    });
    expect(opened.filters[1]?.choices.minChaos).toBe(55);
    expect(opened.filters[1]?.selected).toHaveLength(7);
  });

  it('shows prices in the chosen unit, unticks one item, copies with a visible confirmation', async () => {
    const opened = await open(PRICED);
    const { dialog } = opened.modal;
    await settle(opened, () => {
      expect(opened.filters).toHaveLength(1);
    });
    const unit = dialog.querySelector<HTMLSelectElement>('select[aria-label="Price unit"]');
    expect([...(unit?.options ?? [])].map((o) => o.value)).toEqual(['chaos', 'divine']);
    if (unit) {
      unit.value = 'divine';
      unit.dispatchEvent(new Event('change'));
    }
    expect(texts(dialog, 'ul.items .price')[0]).toBe('1.20 divine');

    const first = dialog.querySelector<HTMLInputElement>('ul.items input[type="checkbox"]');
    if (first) {
      first.checked = false;
      first.dispatchEvent(new Event('change'));
    }
    await settle(opened, () => {
      expect(opened.filters.at(-1)?.selected).not.toContain(ITEMS[0]?.name);
    });
    expect(opened.filters.at(-1)?.choices.unit).toBe('divine');

    buttonNamed(dialog, /^Copy/u)?.click();
    await vi.waitFor(() => {
      expect(texts(dialog, '.part [role="status"]')[0]).toBe('Copied');
    });
    expect(opened.copied).toEqual([texts(dialog, '.part code')[0]]);
  });

  it('names the inseparable pair and the names matched whole', async () => {
    const opened = await open(PRICED, () => ({
      kind: 'built',
      parts: [{ part: 1, pattern: '"^the hoarder$"', names: ['the hoarder'], overBudget: false }],
      ambiguous: ['the hoarder'],
      inseparable: [{ selected: 'the hoarder', unselected: 'the gambler', line: 'the hoarder' }],
    }));
    await settle(opened, () => {
      expect(texts(opened.modal.dialog, 'p.warn')).toContain(
        'Inseparable: "the gambler" prints "the hoarder" like "the hoarder", so it lights up too.',
      );
    });
    expect(texts(opened.modal.dialog, 'p.note')).toContain(
      'Matched by the whole name only: the hoarder',
    );
  });

  it('a tab with no block says no daemon price for this tab and lists its names to tick, with no price range', async () => {
    const opened = await open({
      kind: 'unpriced',
      league: 'Covens',
      names: ['astral lich'],
      choices: CHOICES,
    });
    const { dialog } = opened.modal;
    expect(texts(dialog, '[role="status"]')).toContain(
      'no daemon price for this tab: tick the items by hand',
    );
    expect(dialog.querySelector('input[aria-label="Lowest price"]')).toBeNull();
    expect(texts(dialog, 'ul.items label')).toEqual(['astral lich']);
    opened.clock.flush();
    expect(texts(dialog, 'p.note')).toContain('Nothing selected');
  });

  it('a page league other than the daemon league is named and nothing is priced; Close closes once', async () => {
    const opened = await open({
      kind: 'league-mismatch',
      pageLeague: 'standard',
      daemonLeague: 'Covens',
    });
    const { dialog } = opened.modal;
    expect(texts(dialog, '[role="status"]')).toEqual([
      'This page shows the league "standard", Exile Workbench prices "Covens": open the Covens page of poe.ninja',
    ]);
    expect(dialog.querySelector('ul.items')).toBeNull();
    buttonNamed(dialog, /^Close$/u)?.click();
    expect(dialog.open).toBe(false);
    expect(opened.closed.count).toBe(1);
    expect(document.querySelector('[data-ew-ninja-modal]')).toBeNull();
  });

  it('a tab with no block and no names says only no daemon price for this tab', async () => {
    const opened = await open({ kind: 'unpriced', league: 'Covens', names: [], choices: CHOICES });
    expect(texts(opened.modal.dialog, '[role="status"]')).toEqual(['no daemon price for this tab']);
    expect(opened.modal.dialog.querySelector('ul.items')).toBeNull();
  });

  it('with no program paired it says in one sentence what the prices need and links to it; a program that is only not running gets no link', async () => {
    const unpaired = await open({ kind: 'unavailable', reason: 'unpaired' });
    const down = await open({ kind: 'unavailable', reason: 'down' });
    const links = (o: Opened): string[] =>
      [...o.modal.dialog.querySelectorAll('a')].map((a) => `${a.textContent} ${a.href}`);

    expect(texts(unpaired.modal.dialog, '[role="status"]')).toEqual([
      'Prices and stash filters come from the Exile Workbench program: install it, then pair it from its About page.',
    ]);
    expect(links(unpaired)).toEqual([
      'Get Exile Workbench https://github.com/exile-workbench/exile-workbench',
    ]);
    expect(links(down)).toEqual([]);
  });

  it('a daemon with no pass yet says try again in a minute', async () => {
    const opened = await open({ kind: 'unavailable', reason: 'not-yet' });
    expect(texts(opened.modal.dialog, '[role="status"]')).toEqual([
      'Exile Workbench has no poe.ninja prices yet: try again in a minute',
    ]);
  });
});
