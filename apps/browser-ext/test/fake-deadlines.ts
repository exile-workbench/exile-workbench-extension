// Test helper: a deadline clock moved by hand for the worker's daemon client and grant tests (no real timer). Exports fakeDeadlines.

/**
 * A deadline port whose signals abort (with a `TimeoutError`, as `AbortSignal.timeout`) once `advance` reaches their
 * deadline; `requested` lists every deadline asked for, `asked` settles at the first one.
 */
export const fakeDeadlines = (): {
  readonly requested: readonly number[];
  readonly asked: Promise<undefined>;
  readonly deadline: (ms: number) => AbortSignal;
  readonly advance: (ms: number) => void;
} => {
  let now = 0;
  const pending: { readonly at: number; readonly controller: AbortController }[] = [];
  const requested: number[] = [];
  const asked = Promise.withResolvers<undefined>();
  return {
    requested,
    asked: asked.promise,
    deadline: (ms: number): AbortSignal => {
      requested.push(ms);
      asked.resolve(undefined);
      const controller = new AbortController();
      pending.push({ at: now + ms, controller });
      return controller.signal;
    },
    advance: (ms: number): void => {
      now += ms;
      for (const entry of pending) {
        if (entry.at <= now && !entry.controller.signal.aborted) {
          entry.controller.abort(new DOMException('timeout', 'TimeoutError'));
        }
      }
    },
  };
};
