// @layer unit. S32 R15, R17, AC16: the filter helper on the trade page markup in happy-dom, on a fake clock and fake timers through its seam.
import { afterEach, describe, expect, it } from 'vitest';
import poe1Markup from '../../../test/fixtures/trade/toggle-poe1.html?raw';
import poe2Markup from '../../../test/fixtures/trade/toggle-poe2.html?raw';
import { createFiltersPanel, FILTERS_WINDOW_MS, openFiltersOnLoad } from './filters-panel.ts';
import { TOGGLE_SELECTORS } from './selectors.ts';

type Timer = { due: number; readonly every: number | null; readonly run: () => void };

// Fake time: `advance` runs every due timer in due order, the clock reading each one's due time.
const createFakeTime = () => {
  let at = 0;
  let nextId = 0;
  const timers = new Map<number, Timer>();
  const add = (run: () => void, ms: number, every: number | null) => {
    const id = nextId;
    nextId += 1;
    timers.set(id, { due: at + ms, every, run });
    return () => {
      timers.delete(id);
    };
  };
  const nextDue = (end: number): [number, Timer] | undefined =>
    [...timers.entries()]
      .filter(([, t]) => t.due <= end)
      .sort(([ia, a], [ib, b]) => (a.due === b.due ? ia - ib : a.due - b.due))[0];
  return {
    now: () => at,
    setInterval: (run: () => void, ms: number) => add(run, ms, ms),
    setTimeout: (run: () => void, ms: number) => add(run, ms, null),
    advance: (ms: number) => {
      const end = at + ms;
      for (let next = nextDue(end); next !== undefined; next = nextDue(end)) {
        const [id, timer] = next;
        at = timer.due;
        if (timer.every === null) {
          timers.delete(id);
        } else {
          timer.due += timer.every;
        }
        timer.run();
      }
      at = end;
    },
  };
};

// Loads the markup into the test document and records the time of every click the toggle gets.
const loadPage = (markup: string, selector: string) => {
  document.body.innerHTML = markup;
  const view = { hidden: false };
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => view.hidden });
  const button = document.querySelector(selector);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`the fixture has no ${selector} button`);
  }
  return { view, button };
};

const PAGES = [
  { game: 'PoE1', markup: poe1Markup, selector: TOGGLE_SELECTORS.trade },
  {
    game: 'PoE2 (unrecorded markup, PoE1 selector, A-S32-7)',
    markup: poe2Markup,
    selector: TOGGLE_SELECTORS.trade2,
  },
] as const;

describe.each(PAGES)('filters panel on the $game markup', ({ markup, selector }) => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.body.replaceChildren();
  });

  const setUp = () => {
    const time = createFakeTime();
    const page = loadPage(markup, selector);
    const clicks: number[] = [];
    page.button.addEventListener('click', () => {
      clicks.push(time.now());
    });
    const panel = createFiltersPanel({ doc: document, selector, ...time });
    return { time, page, clicks, panel };
  };

  it('on Show Filters with a stub flipping it, one click and done', () => {
    const { time, page, clicks, panel } = setUp();
    page.button.addEventListener('click', () => {
      page.button.textContent = 'Hide Filters';
    });

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(1000);
    // The page collapses the panel again inside the window: a done helper never clicks again.
    page.button.textContent = 'Show Filters';
    time.advance(FILTERS_WINDOW_MS);

    expect(clicks).toEqual([0]);
  });

  it('Hide Filters at load, no click and not done', () => {
    const { time, page, clicks, panel } = setUp();
    page.button.textContent = 'Hide Filters';

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(1000);
    const clicksWhileHide = [...clicks];
    // Not latched: once the label reads Show inside the window, the next poll clicks it.
    page.button.textContent = 'Show Filters';
    time.advance(250);

    expect(clicksWhileHide).toEqual([]);
    expect(clicks).toEqual([1250]);
  });

  it('hidden document, no click until visibilitychange', () => {
    const { time, page, clicks, panel } = setUp();
    page.button.addEventListener('click', () => {
      page.button.textContent = 'Hide Filters';
    });
    page.view.hidden = true;

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(2 * FILTERS_WINDOW_MS);
    const clicksWhileHidden = [...clicks];
    page.view.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    time.advance(1000);

    expect(clicksWhileHidden).toEqual([]);
    expect(clicks).toEqual([2 * FILTERS_WINDOW_MS]);
  });

  it('a document hidden inside the window gets no click while hidden', () => {
    const { time, page, clicks, panel } = setUp();

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(400);
    page.view.hidden = true;
    time.advance(2000);
    page.view.hidden = false;
    time.advance(500);

    expect(clicks).toEqual([0, 2500]);
  });

  it('a toggle that never flips, 20 clicks at least 500 ms apart inside 15000 ms then stop', () => {
    const { time, clicks, panel } = setUp();

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(4 * FILTERS_WINDOW_MS);

    expect(clicks).toEqual(Array.from({ length: 20 }, (_, i) => i * 500));
  });

  it('the window ends: a Show label first read after 15000 ms gets no click, and a later visibilitychange arms nothing', () => {
    const { time, page, clicks, panel } = setUp();
    page.button.textContent = 'Hide Filters';

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(FILTERS_WINDOW_MS);
    page.button.textContent = 'Show Filters';
    time.advance(FILTERS_WINDOW_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    time.advance(FILTERS_WINDOW_MS);

    expect(clicks).toEqual([]);
  });

  it('autoExpandFilters false, no click', () => {
    const { time, clicks, panel } = setUp();

    openFiltersOnLoad({ autoExpandFilters: false }, panel);
    time.advance(FILTERS_WINDOW_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    time.advance(FILTERS_WINDOW_MS);

    expect(clicks).toEqual([]);
  });

  it('stop ends the window at once', () => {
    const { time, clicks, panel } = setUp();

    openFiltersOnLoad({ autoExpandFilters: true }, panel);
    time.advance(600);
    panel.stop();
    time.advance(FILTERS_WINDOW_MS);

    expect(clicks).toEqual([0, 500]);
  });
});
