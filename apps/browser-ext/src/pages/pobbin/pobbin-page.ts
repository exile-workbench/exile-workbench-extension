// The pobb.in page's start (S33 R1, R9): one hello for the click binding, then one capturing handler that takes only a trusted press of that binding on an item, a jewel socket or a gem, sends one `search` and shows the answer as a toast; it reads no storage, cookie or form value and passes every other event to the page untouched.
import {
  ExtMessageSchema,
  HelloAnswerSchema,
  type ExtMessage,
} from '@exile-workbench/contracts/browser-ext';
import type { Clock } from '../../adapters/clock.ts';
import { bindConflict, bindMatches, parseBind, type Bind } from '../../lib/settings/bind.ts';
import { gameOf } from './game.ts';
import { buildIdOf, poe2Unsupported, selectsOf, targetOf } from './targets.ts';
import {
  NO_BUILD_TEXT,
  toastOf,
  WAITING,
  type SendOutcome,
  type Toaster,
  type Waiting,
} from './toast.ts';

type PobbinPageDeps = {
  readonly doc: Document;
  /** Read at each press: pobb.in may change its path without a page load. */
  readonly location: { readonly pathname: string };
  /** Sends a message to the extension's worker and tells what came of it; never rejects. */
  readonly send: (message: ExtMessage) => Promise<SendOutcome>;
  /** The page's toast (createToaster); its text never enters the page's DOM. */
  readonly toaster: Toaster;
  /** Bounds the wait for a search's answer (`SEARCH_ANSWER_MS`). */
  readonly clock: Pick<Clock, 'setTimeout'>;
};

/**
 * The longest the page waits for a search's answer: the worker's own bounds (league 5 s, /raw 10 s, grant 35 s) plus
 * margin. A worker that never answers (a hung handler) then frees the page with "no response, click again".
 */
export const SEARCH_ANSWER_MS = 60_000;

// The press starts the search; the browser's own gesture of that press (middle-click autoscroll, a link's
// auxclick or click, the context menu) is cancelled on the same binding, so a taken press does nothing else.
const ACT_ON = 'mousedown' as const;
const ALSO_CANCELLED = ['auxclick', 'click', 'contextmenu'] as const;
const LISTENED = [ACT_ON, ...ALSO_CANCELLED] as const;

type Hello = { readonly bind: Bind; readonly waiting: Waiting };

// Only the worker's exact answer with a canonical, allowed binding arms the page (R14: any other shape is not the worker's).
const helloOf = (outcome: SendOutcome): Hello | null => {
  if (outcome.kind !== 'answered') {
    return null;
  }
  const hello = HelloAnswerSchema.safeParse(outcome.value).data;
  const bind = parseBind(hello?.clickBind);
  return bind !== null && bindConflict(bind) === null
    ? { bind, waiting: hello?.paired === true ? WAITING.paired : WAITING.alone }
    : null;
};

/** One search's place among the page's searches: whether it is still the newest, and how it frees the page and what it says meanwhile. */
type Turn = {
  readonly isNewest: () => boolean;
  readonly free: () => void;
  readonly waiting: Waiting;
};

const search = async (
  deps: PobbinPageDeps,
  target: Extract<ExtMessage, { kind: 'search' }>['target'],
  turn: Turn,
): Promise<void> => {
  const build = buildIdOf(deps.location.pathname);
  const message =
    build === null
      ? undefined
      : ExtMessageSchema.safeParse({
          kind: 'search',
          game: gameOf(deps.doc),
          ...build,
          target,
          selects: selectsOf(deps.doc),
        }).data;
  if (message === undefined) {
    deps.toaster.show({ tone: 'error', text: NO_BUILD_TEXT });
    return;
  }
  deps.toaster.show({ tone: 'pending', text: turn.waiting.first });
  const answer = deps.send(message);
  let cancel: () => void = () => undefined;
  const bound = new Promise<'bound'>((resolve) => {
    cancel = deps.clock.setTimeout(() => {
      resolve('bound');
    }, SEARCH_ANSWER_MS);
  });
  const first = await Promise.race([answer, bound]);
  cancel();
  if (first !== 'bound') {
    deps.toaster.show(toastOf(first, turn.waiting));
    return;
  }
  // Past the bound the page is free again; a late answer still corrects the toast while no newer search started.
  deps.toaster.show(toastOf({ kind: 'unanswered' }));
  turn.free();
  const late = await answer;
  if (turn.isNewest()) {
    deps.toaster.show(toastOf(late, turn.waiting));
  }
};

/** Starts the page; resolves the handler's remover (the page itself never removes it: the old script kept it for the page's life). */
export const runPobbinPage = async (deps: PobbinPageDeps): Promise<() => void> => {
  const hello = helloOf(await deps.send({ kind: 'hello', page: 'pobbin' }));
  if (hello === null) {
    return () => undefined;
  }
  const { bind, waiting } = hello;
  // The page's one search in flight: a press while it waits keeps the waiting toast, so a fast second click never reads
  // as an error over a search that is still going to open.
  let inFlight = false;
  let searches = 0;
  const onPress = (event: MouseEvent): void => {
    if (!bindMatches(bind, event)) {
      return;
    }
    const target = targetOf(event, deps.doc);
    if (target === null) {
      // S33 R12: a PoE2 item the page maps to no slot is refused in words, never passed on as if nothing was clicked.
      const refused = gameOf(deps.doc) === 'poe2' ? poe2Unsupported(event) : null;
      if (refused !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === ACT_ON) {
          deps.toaster.show({ tone: 'error', text: refused });
        }
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.type === ACT_ON && inFlight) {
      deps.toaster.show({ tone: 'pending', text: waiting.again });
    } else if (event.type === ACT_ON) {
      inFlight = true;
      const number = ++searches;
      // Only the newest search frees the page: an older one's late end never touches a newer search's state.
      const turn: Turn = {
        waiting,
        isNewest: () => number === searches,
        free: () => {
          if (number === searches) {
            inFlight = false;
          }
        },
      };
      search(deps, target, turn)
        .catch(() => {
          if (turn.isNewest()) {
            deps.toaster.show(toastOf({ kind: 'unanswered' }));
          }
        })
        .finally(turn.free);
    }
  };
  for (const type of LISTENED) {
    deps.doc.addEventListener(type, onPress, true);
  }
  return () => {
    for (const type of LISTENED) {
      deps.doc.removeEventListener(type, onPress, true);
    }
  };
};
