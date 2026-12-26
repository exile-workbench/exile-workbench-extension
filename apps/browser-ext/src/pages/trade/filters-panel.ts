// S32 R15: the trade page's filter helper, a state machine that opens the collapsed filter panel once after load by clicking only its toggle (written new after pts: src/content-trade.ts:14-17, :60-108).

/** The one window the helper may click in, from the moment the document is visible. */
export const FILTERS_WINDOW_MS = 15000;
const MAX_CLICKS = 20;
const MIN_CLICK_GAP_MS = 500;
const POLL_MS = 250;

/** The part of the page's document the helper reads: the toggle, the visibility and the mutations under the body. */
type FiltersDocument = Pick<
  Document,
  'addEventListener' | 'body' | 'defaultView' | 'hidden' | 'querySelector' | 'removeEventListener'
>;

export type FiltersPanelDeps = {
  readonly doc: FiltersDocument;
  /** The page's toggle button (`src/pages/trade/selectors.ts`). */
  readonly selector: string;
  readonly now: () => number;
  /** Runs `tick` every `ms` until the returned cancel is called. */
  readonly setInterval: (tick: () => void, ms: number) => () => void;
  /** Runs `run` once after `ms` unless the returned cancel is called first. */
  readonly setTimeout: (run: () => void, ms: number) => () => void;
};

export type FiltersPanel = {
  /** Opens the panel inside one window of `windowMs`, started now or, on a hidden document, at the first visibilitychange to visible. */
  readonly arm: (windowMs: number) => void;
  /** Ends the helper for good: no listener, observer or timer is left. */
  readonly stop: () => void;
};

// idle -> waiting (armed, until the document is visible) -> running -> ended (done, window over, or stopped); ended is final.
type Phase = 'idle' | 'waiting' | 'running' | 'ended';

const LABEL_SHOW = /show/iu;
const LABEL_HIDE = /hide/iu;

// Calls `onChange` on every DOM mutation under the body until the returned cancel; a document with no window observes nothing.
const observeBody = (doc: FiltersDocument, onChange: () => void): (() => void) => {
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer === undefined) {
    return () => undefined;
  }
  const observer = new Observer(onChange);
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
  };
};

type PollInput = {
  readonly hidden: boolean;
  readonly clicks: number;
  /** Milliseconds since the helper's last click. */
  readonly since: number;
};

// What one poll does with the toggle's label. A "hide" the helper did not cause is not success (R15): it latches
// only after one of its own clicks.
const pollStep = (label: string, input: PollInput): 'done' | 'click' | 'wait' => {
  if (LABEL_HIDE.test(label)) {
    return input.clicks > 0 ? 'done' : 'wait';
  }
  const mayClick =
    !input.hidden &&
    input.clicks < MAX_CLICKS &&
    input.since >= MIN_CLICK_GAP_MS &&
    LABEL_SHOW.test(label);
  return mayClick ? 'click' : 'wait';
};

export const createFiltersPanel = (deps: FiltersPanelDeps): FiltersPanel => {
  const { doc } = deps;
  let phase: Phase = 'idle';
  let windowMs = 0;
  let clicks = 0;
  let lastClickAt = Number.NEGATIVE_INFINITY;
  const cancels: (() => void)[] = [];

  const stop = (): void => {
    phase = 'ended';
    doc.removeEventListener('visibilitychange', onVisibility);
    for (const cancel of cancels.splice(0)) {
      cancel();
    }
  };

  const poll = (): void => {
    const button = doc.querySelector<HTMLButtonElement>(deps.selector);
    if (phase !== 'running' || button === null) {
      return;
    }
    const at = deps.now();
    const step = pollStep(button.textContent, {
      hidden: doc.hidden,
      clicks,
      since: at - lastClickAt,
    });
    if (step === 'done') {
      stop();
    } else if (step === 'click') {
      button.click();
      clicks += 1;
      lastClickAt = at;
    }
  };

  const start = (): void => {
    phase = 'running';
    cancels.push(
      deps.setTimeout(stop, windowMs),
      deps.setInterval(poll, POLL_MS),
      observeBody(doc, poll),
    );
    poll();
  };

  // The window starts once the document is visible: at arm, or at the first visibilitychange to visible.
  function onVisibility(): void {
    if (phase === 'waiting' && !doc.hidden) {
      start();
    }
  }

  return {
    arm: (ms) => {
      if (phase === 'idle') {
        windowMs = ms;
        phase = 'waiting';
        doc.addEventListener('visibilitychange', onVisibility);
        onVisibility();
      }
    },
    stop,
  };
};

/** Arms the helper's one window when the worker's answer turned the setting on; otherwise it never clicks. */
export const openFiltersOnLoad = (
  settings: { readonly autoExpandFilters: boolean },
  panel: FiltersPanel,
): void => {
  if (settings.autoExpandFilters) {
    panel.arm(FILTERS_WINDOW_MS);
  }
};
