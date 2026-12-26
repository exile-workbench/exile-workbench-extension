// S33 R13, R14, AC12, AC13: the "Create Filter" modal (state owner): a labelled <dialog> in a closed shadow root, the tab's daemon prices in the chosen unit, per-item ticks, the avoid scope, the regex the worker builds (asked once per pause in the user's changes, never per keystroke), numbered parts with Copy, raise the floor to fit one paste, and the inseparable names.
import {
  NINJA_MAX_SELECTED,
  NinjaFilterAnswerSchema,
  NinjaPricesAnswerSchema,
  type ExtMessage,
  type NinjaUnit,
  type StoredNinjaChoices,
} from '@exile-workbench/contracts/browser-ext';
import type { Clock } from '../../adapters/clock.ts';
import { NO_DENSE_PRICE_TEXT, UNAVAILABLE_TEXT } from '../../lib/ninja/prices.ts';
import type { EconomyPath } from '../../lib/ninja/tabs.ts';
import { NO_ANSWER_TEXT, type SendOutcome } from '../pobbin/toast.ts';
import {
  elementsOf,
  fitFloor,
  fmt,
  MODAL_CSS,
  notListedText,
  outcomeText,
  programLink,
  schemeOf,
  UNIT_LABEL,
  unitKey,
  type Built,
  type Item,
  type Listed,
  type Make,
} from './modal-view.ts';

/** The pause after the user's last change before the worker is asked (one build per pause, ~0.1-0.3 s each). */
const REBUILD_PAUSE_MS = 300;

export type NinjaModalDeps = {
  readonly doc: Document;
  readonly path: EconomyPath;
  readonly label: string;
  readonly send: (message: ExtMessage) => Promise<SendOutcome>;
  readonly clock: Pick<Clock, 'setTimeout'>;
  /** Writes the clipboard on the Copy click's gesture; rejects when the browser refused. */
  readonly copy: (text: string) => Promise<void>;
  /** Called once when the dialog closed (Esc, the Close button, a navigation). */
  readonly onClosed: () => void;
};

export class NinjaModal {
  readonly #deps: NinjaModalDeps;
  readonly #h: Make;
  readonly #host: HTMLElement;
  readonly #dialog: HTMLDialogElement;
  readonly #body: HTMLElement;
  readonly #list: HTMLElement;
  readonly #output: HTMLElement;
  readonly #overrides = new Map<string, boolean>();
  #items: readonly Item[] = [];
  #rates: Readonly<Record<NinjaUnit, number | undefined>> = {
    chaos: 1,
    divine: undefined,
    exalted: undefined,
    mirror: undefined,
  };
  #choices: StoredNinjaChoices | null = null;
  #priced = false;
  #sequence = 0;
  #cancelPause: () => void = () => undefined;
  #minInput: HTMLInputElement | null = null;

  constructor(deps: NinjaModalDeps) {
    this.#deps = deps;
    this.#h = elementsOf(deps.doc);
    this.#host = this.#h('div', { 'data-ew-ninja-modal': '', 'data-scheme': schemeOf(deps.doc) });
    const root = this.#host.attachShadow({ mode: 'closed' });
    const title = this.#h('h2', { id: 'ew-ninja-title' }, `Create Filter: ${deps.label}`);
    const close = this.#h('button', { type: 'button', class: 'close' }, 'Close');
    this.#body = this.#h(
      'div',
      {},
      this.#h('p', { class: 'note' }, 'Reading prices from Exile Workbench'),
    );
    this.#list = this.#h('div');
    this.#output = this.#h('div', { 'aria-live': 'polite' });
    this.#dialog = this.#h(
      'dialog',
      { 'aria-labelledby': 'ew-ninja-title' },
      this.#h('div', { class: 'row head' }, title, close),
      // The header with Close stays put; a long list or result scrolls below it.
      this.#h('div', { class: 'scroll' }, this.#body, this.#list, this.#output),
    );
    root.append(this.#h('style', {}, MODAL_CSS), this.#dialog);
    close.addEventListener('click', () => {
      this.close();
    });
    this.#dialog.addEventListener('close', () => {
      this.#cancelPause();
      this.#host.remove();
      deps.onClosed();
    });
  }

  /** The shadow root's dialog (tests and screenshots read it; the page cannot: the root is closed). */
  get dialog(): HTMLDialogElement {
    return this.#dialog;
  }

  /** Shows the dialog and reads the tab's prices through the worker. */
  async open(): Promise<void> {
    this.#deps.doc.body.append(this.#host);
    this.#dialog.showModal();
    const { leagueSlug, tab } = this.#deps.path;
    const outcome = await this.#deps.send({ kind: 'ninja-prices', tab, leagueSlug });
    const answer =
      outcome.kind === 'answered'
        ? NinjaPricesAnswerSchema.safeParse(outcome.value).data
        : undefined;
    if (answer === undefined) {
      this.#notice(outcomeText(outcome) ?? NO_ANSWER_TEXT);
      return;
    }
    if (answer.kind === 'priced' || (answer.kind === 'unpriced' && answer.names.length > 0)) {
      this.#show(answer);
      return;
    }
    this.#notice(answer.kind === 'unpriced' ? NO_DENSE_PRICE_TEXT : notListedText(answer));
    this.#body.append(...programLink(this.#h, answer));
  }

  close(): void {
    if (this.#dialog.open) {
      this.#dialog.close();
    }
  }

  #notice(text: string): void {
    this.#body.replaceChildren(this.#h('p', { class: 'note', role: 'status' }, text));
  }

  #show(answer: Listed): void {
    this.#choices = answer.choices;
    this.#priced = answer.kind === 'priced';
    if (answer.kind === 'priced') {
      this.#items = answer.items;
      this.#rates = {
        chaos: 1,
        divine: undefined,
        exalted: undefined,
        mirror: undefined,
        ...answer.rates,
      };
    } else {
      this.#items = answer.names.map((name) => ({ name, chaos: null }));
    }
    const head = this.#h('p', { class: 'note' }, `Prices of ${answer.league} from Exile Workbench`);
    this.#body.replaceChildren(
      ...(answer.kind === 'priced'
        ? [head, this.#rangeRow()]
        : [
            this.#h(
              'p',
              { class: 'warn', role: 'status' },
              `${NO_DENSE_PRICE_TEXT}: tick the items by hand`,
            ),
          ]),
      this.#scopeRow(),
    );
    this.#renderList();
    this.#rebuildSoon();
  }

  #unitRate(): number {
    return this.#rates[this.#choices?.unit ?? 'chaos'] ?? 1;
  }

  #rangeRow(): HTMLElement {
    const choices = this.#choices;
    const rate = this.#unitRate();
    const min = this.#h('input', {
      type: 'number',
      min: '0',
      step: 'any',
      'aria-label': 'Lowest price',
    });
    min.value = String(Math.round(((choices?.minChaos ?? 0) / rate) * 10_000) / 10_000);
    const max = this.#h('input', {
      type: 'number',
      min: '0',
      step: 'any',
      'aria-label': 'Highest price, empty for none',
    });
    max.value =
      choices === null || choices.maxChaos === null
        ? ''
        : String(Math.round((choices.maxChaos / rate) * 10_000) / 10_000);
    const unit = this.#h('select', { 'aria-label': 'Price unit' });
    for (const [key, value] of Object.entries(this.#rates)) {
      if (value !== undefined) {
        const option = this.#h('option', { value: key }, UNIT_LABEL[unitKey(key)]);
        option.selected = key === choices?.unit;
        unit.append(option);
      }
    }
    const onRange = (): void => {
      const r = this.#unitRate();
      const low = Number(min.value);
      const high = max.value.trim() === '' ? null : Number(max.value);
      this.#change({
        minChaos: Number.isFinite(low) && low > 0 ? low * r : 0,
        maxChaos: high !== null && Number.isFinite(high) && high >= 0 ? high * r : null,
      });
      this.#overrides.clear();
      this.#renderList();
    };
    min.addEventListener('input', onRange);
    max.addEventListener('input', onRange);
    unit.addEventListener('change', () => {
      this.#change({ unit: unitKey(unit.value) });
      this.#replaceRange();
    });
    this.#minInput = min;
    return this.#h('div', { class: 'row' }, this.#h('span', {}, 'Price'), min, '-', max, unit);
  }

  #replaceRange(): void {
    const old = this.#minInput?.closest('.row');
    old?.replaceWith(this.#rangeRow());
    this.#renderList();
  }

  #scopeRow(): HTMLElement {
    const scope = this.#h('select', { 'aria-label': 'Avoid' });
    scope.append(
      this.#h('option', { value: 'tab' }, "this tab's other items (a dedicated stash tab)"),
      this.#h('option', { value: 'game' }, 'every line of the game (a mixed stash)'),
    );
    scope.value = this.#choices?.avoid ?? 'tab';
    scope.addEventListener('change', () => {
      this.#change({ avoid: scope.value === 'game' ? 'game' : 'tab' });
    });
    return this.#h('label', { class: 'row' }, 'Avoid', scope);
  }

  #change(change: Partial<StoredNinjaChoices>): void {
    if (this.#choices === null) {
      return;
    }
    this.#choices = { ...this.#choices, ...change };
    this.#rebuildSoon();
  }

  #inRange(item: Item): boolean {
    const c = this.#choices;
    return (
      this.#priced &&
      c !== null &&
      item.chaos !== null &&
      item.chaos >= c.minChaos &&
      (c.maxChaos === null || item.chaos <= c.maxChaos)
    );
  }

  #selected(): readonly Item[] {
    return this.#items.filter((i) => this.#overrides.get(i.name) ?? this.#inRange(i));
  }

  #renderList(): void {
    const rate = this.#unitRate();
    const unit = UNIT_LABEL[this.#choices?.unit ?? 'chaos'];
    const rows = this.#items.slice(0, 400).map((item) => {
      const box = this.#h('input', { type: 'checkbox' });
      box.checked = this.#overrides.get(item.name) ?? this.#inRange(item);
      box.addEventListener('change', () => {
        this.#overrides.set(item.name, box.checked);
        this.#rebuildSoon();
      });
      const price = item.chaos === null ? '' : `${fmt(item.chaos / rate)} ${unit}`;
      return this.#h(
        'li',
        {},
        this.#h('label', {}, box, item.name),
        this.#h('span', { class: 'price' }, price),
      );
    });
    this.#list.replaceChildren(this.#h('ul', { class: 'items', 'aria-label': 'Items' }, ...rows));
  }

  #rebuildSoon(): void {
    this.#cancelPause();
    this.#cancelPause = this.#deps.clock.setTimeout(() => {
      this.#rebuild().catch(() => {
        this.#output.replaceChildren(this.#h('p', { class: 'warn' }, NO_ANSWER_TEXT));
      });
    }, REBUILD_PAUSE_MS);
  }

  async #rebuild(): Promise<void> {
    const choices = this.#choices;
    if (choices === null) {
      return;
    }
    const selected = this.#selected();
    if (selected.length === 0) {
      this.#output.replaceChildren(this.#h('p', { class: 'note' }, 'Nothing selected'));
      return;
    }
    const sequence = ++this.#sequence;
    this.#output.replaceChildren(this.#h('p', { class: 'note' }, 'Building the regex'));
    const { leagueSlug, tab } = this.#deps.path;
    const outcome = await this.#deps.send({
      kind: 'ninja-filter',
      tab,
      leagueSlug,
      selected: selected.slice(0, NINJA_MAX_SELECTED).map((i) => i.name),
      choices,
    });
    if (sequence !== this.#sequence) {
      return;
    }
    const answer =
      outcome.kind === 'answered'
        ? NinjaFilterAnswerSchema.safeParse(outcome.value).data
        : undefined;
    if (answer?.kind !== 'built') {
      const text =
        answer === undefined
          ? (outcomeText(outcome) ?? NO_ANSWER_TEXT)
          : UNAVAILABLE_TEXT[answer.reason];
      this.#output.replaceChildren(this.#h('p', { class: 'warn' }, text));
      return;
    }
    this.#renderOutput(answer, selected);
  }

  #renderOutput(answer: Built, selected: readonly Item[]): void {
    const count = answer.parts.length;
    const nodes: Node[] = answer.parts.map((part) => this.#partNode(part, count));
    if (selected.length > NINJA_MAX_SELECTED) {
      nodes.push(
        this.#h(
          'p',
          { class: 'warn' },
          `Only the ${String(NINJA_MAX_SELECTED)} most valuable are in the regex: raise the floor`,
        ),
      );
    }
    const floor = count > 1 && this.#priced ? fitFloor(answer.parts, selected) : null;
    if (count > 1) {
      nodes.unshift(
        this.#h(
          'p',
          { class: 'warn' },
          `${String(count)} searches: this selection does not fit one paste of the stash field.`,
        ),
      );
    }
    if (floor !== null) {
      const raise = this.#h(
        'button',
        { type: 'button' },
        `Raise the floor to ${fmt(floor / this.#unitRate())} ${UNIT_LABEL[this.#choices?.unit ?? 'chaos']} to fit one paste`,
      );
      raise.addEventListener('click', () => {
        this.#raiseFloor(floor);
      });
      nodes.splice(1, 0, raise);
    }
    for (const pair of answer.inseparable) {
      nodes.push(
        this.#h(
          'p',
          { class: 'warn' },
          `Inseparable: "${pair.unselected}" prints "${pair.line}" like "${pair.selected}", so it lights up too.`,
        ),
      );
    }
    if (answer.ambiguous.length > 0) {
      nodes.push(
        this.#h(
          'p',
          { class: 'note' },
          `Matched by the whole name only: ${answer.ambiguous.join(', ')}`,
        ),
      );
    }
    this.#output.replaceChildren(...nodes);
  }

  #partNode(part: Built['parts'][number], count: number): HTMLElement {
    const name = count > 1 ? `Part ${String(part.part)} of ${String(count)}` : 'Regex';
    const copy = this.#h(
      'button',
      { type: 'button' },
      count > 1 ? `Copy part ${String(part.part)}` : 'Copy',
    );
    const status = this.#h('span', { class: 'note', role: 'status' });
    copy.addEventListener('click', () => {
      this.#deps.copy(part.pattern).then(
        () => {
          status.textContent = 'Copied';
        },
        () => {
          status.textContent =
            'The browser refused the clipboard: select the text and press Ctrl+C';
        },
      );
    });
    const length = `${String(part.pattern.length)} characters${part.overBudget ? ', over the field' : ''}`;
    return this.#h(
      'div',
      // A group named by its heading: a screen reader tells the parts (and their Copy buttons) apart.
      { class: 'part', role: 'group', 'aria-label': name },
      this.#h(
        'div',
        { class: 'row' },
        this.#h('strong', {}, name),
        this.#h('span', { class: 'note' }, length),
        copy,
        status,
      ),
      this.#h('code', {}, part.pattern),
    );
  }

  #raiseFloor(floor: number): void {
    this.#overrides.clear();
    this.#change({ minChaos: floor });
    this.#replaceRange();
  }
}
