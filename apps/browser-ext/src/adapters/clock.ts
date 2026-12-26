// The extension's clock adapter (Adapter): monotonic time read and timers set here only, so the page helpers take fakes in tests (S32 R15, R17).

export type Clock = {
  readonly now: () => number;
  /** Runs `tick` every `ms` until the returned cancel is called. */
  readonly setInterval: (tick: () => void, ms: number) => () => void;
  /** Runs `run` once after `ms` unless the returned cancel is called first. */
  readonly setTimeout: (run: () => void, ms: number) => () => void;
};

export const createClock = (): Clock => ({
  now: () => performance.now(),
  setInterval: (tick, ms) => {
    const timer = setInterval(tick, ms);
    return () => {
      clearInterval(timer);
    };
  },
  setTimeout: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => {
      clearTimeout(timer);
    };
  },
});
