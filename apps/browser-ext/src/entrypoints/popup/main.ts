// The popup's DOM glue (S32 R16, S33 R10): builds the deps, renders popup-view's model with plain DOM and text nodes only, and runs one action at a time. No logic lives here.
import { createDaemonClient } from '../../worker/daemon-client.ts';
import { refreshLeagueLists } from '../../worker/own-league.ts';
import { onPendingChanged } from '../../worker/state.ts';
import { leagueFields } from './league-form.ts';
import { createLeagueKeeper } from './league-view.ts';
import {
  confirm,
  loadPopup,
  pickLeague,
  reject,
  saveSetting,
  unpair,
  type PopupDeps,
  type PopupModel,
} from './popup-view.ts';
import { element, FOCUS_KEY, settingsForm } from './settings-form.ts';

type Slots = {
  readonly main: HTMLElement;
  readonly headline: HTMLElement;
  readonly error: HTMLElement;
  readonly body: HTMLElement;
};

// Confirm is bound to the request the rendered model showed (S32 R7): a replaced request is never stored unread.
const actionsFor = (model: PopupModel) =>
  ({
    confirm: async (deps: PopupDeps) => await confirm(deps, model.request?.pending ?? null),
    reject: async (deps: PopupDeps) => await reject(deps, model.request?.pending ?? null),
    unpair,
  }) as const;

const slot = (id: string): HTMLElement => {
  const node = document.getElementById(id);
  if (node === null) {
    throw new Error(`popup/index.html has no #${id}`);
  }
  return node;
};

type View = {
  readonly slots: Slots;
  readonly deps: PopupDeps;
  readonly run: (task: () => Promise<PopupModel>) => void;
};

const factList = (facts: PopupModel['facts']): HTMLElement => {
  const list = element('dl', null, 'facts');
  for (const fact of facts) {
    const value = element('dd', fact.value, null);
    if (fact.title !== undefined) {
      value.title = fact.title;
    }
    list.append(element('dt', fact.label, null), value);
  }
  return list;
};

// What the popup says of itself, then the link to the program where the model holds one.
const noteParts = ({ notes, link }: PopupModel): readonly HTMLElement[] => {
  const parts: HTMLElement[] = notes.map((note) => element('p', note, 'note'));
  if (link !== null) {
    const anchor = element('a', link.text, null);
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    parts.push(anchor);
  }
  return parts;
};

const render = ({ slots, deps, run }: View, model: PopupModel): void => {
  const { headline, error, body } = slots;
  headline.textContent = model.headline;
  error.textContent = model.error ?? '';
  error.hidden = model.error === null;
  const parts: HTMLElement[] = [];
  const button = (b: {
    readonly action: keyof ReturnType<typeof actionsFor>;
    readonly label: string;
    readonly name: string;
  }) => {
    const node = element('button', b.label, b.action === 'confirm' ? 'primary' : null);
    node.type = 'button';
    node.setAttribute(FOCUS_KEY, b.action);
    if (b.name !== b.label) {
      node.setAttribute('aria-label', b.name);
    }
    node.addEventListener('click', () => {
      run(async () => await actionsFor(model)[b.action](deps));
    });
    return node;
  };
  if (model.request !== null) {
    const request = element('section', null, 'request');
    request.setAttribute('aria-label', 'Pair request');
    const actions = element('div', null, 'actions');
    actions.append(...model.request.buttons.map(button));
    request.append(element('p', model.request.text, null), actions);
    parts.push(request);
  }
  if (model.leagues.length > 0) {
    parts.push(
      leagueFields(model, (pick) => {
        run(async () => await pickLeague(deps, pick));
      }),
    );
  }
  parts.push(...noteParts(model));
  if (model.facts.length > 0) {
    parts.push(factList(model.facts));
  }
  if (model.buttons.length > 0) {
    const actions = element('div', null, 'actions');
    actions.append(...model.buttons.map(button));
    parts.push(actions);
  }
  if (model.settings !== null) {
    parts.push(
      settingsForm({
        settings: model.settings,
        refused: model.refusedSetting,
        // The re-render after a change keeps the form as the user left it.
        open: body.querySelector('details')?.open ?? false,
        onChange: (change) => {
          run(async () => await saveSetting(deps, change));
        },
      }),
    );
  }
  body.replaceChildren(...parts);
};

const start = (): void => {
  const slots: Slots = {
    main: slot('app'),
    headline: slot('headline'),
    error: slot('error'),
    body: slot('body'),
  };
  const { fetch } = globalThis;
  const deadline = (ms: number): AbortSignal => AbortSignal.timeout(ms);
  const now = (): number => Date.now();
  const keeper = createLeagueKeeper(async () => {
    await refreshLeagueLists({ fetch, deadline, now, locks: navigator.locks });
  });
  const deps: PopupDeps = {
    client: createDaemonClient({
      fetch,
      deadline,
      // The popup has no log reader; every outcome the client reports reaches the user through the model instead.
      log: () => undefined,
    }),
    now,
    leagueRefresh: keeper.state,
  };
  // One action at a time: every control is disabled while it runs, the status line says so, the fresh model re-renders.
  const run = (task: () => Promise<PopupModel>): void => {
    // The focused control's key: the re-render replaces it, and a keyboard user keeps the focus on its successor.
    const kept = document.activeElement?.getAttribute(FOCUS_KEY) ?? null;
    slots.main.setAttribute('aria-busy', 'true');
    for (const control of slots.body.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement
    >('button, input, select')) {
      control.disabled = true;
    }
    slots.headline.textContent = 'Working…';
    task().then(
      (model) => {
        slots.main.removeAttribute('aria-busy');
        render({ slots, deps, run }, model);
        keeper.shown(model, load);
        if (kept !== null) {
          slots.body.querySelector<HTMLElement>(`[${FOCUS_KEY}="${kept}"]`)?.focus();
        }
        // A refused setting save is said under its control: brought into view wherever the form was scrolled.
        slots.body.querySelector('.refused')?.scrollIntoView({ block: 'nearest' });
      },
      () => {
        slots.main.removeAttribute('aria-busy');
        slots.headline.textContent = 'Something went wrong. Close and reopen this window.';
      },
    );
  };
  const load = (): void => {
    run(async () => await loadPopup(deps));
  };
  load();
  // A pair request that arrives or changes while the popup is open re-renders it, so the address shown is never stale.
  onPendingChanged(load);
};

start();
