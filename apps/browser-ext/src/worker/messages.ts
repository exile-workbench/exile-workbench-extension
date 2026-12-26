// S32 R9, R14, S33 R1, R18: the worker's handler of content-script messages; each is parsed strictly and checked against its sender's page before any answer: a hello gets the settings its page needs (never the pairing), a search reaches the pobb.in handler only from a pobb.in tab, the poe.ninja kinds reach their handlers only from a poe.ninja PoE1 economy tab.
import { ExtMessageSchema } from '@exile-workbench/contracts/browser-ext';
import type {
  ExtMessage,
  HelloAnswer,
  NinjaFilterAnswer,
  NinjaPricesAnswer,
  SearchAnswer,
} from '@exile-workbench/contracts/browser-ext';
import { resolveSettings } from '../lib/settings/settings.ts';
import { TRADE_SITE_ORIGIN } from './family.ts';
import type { NinjaPrices } from './ninja-prices.ts';
import { fromNinjaPage } from './ninja-prices.ts';
import { atPage, senderPageUrl, type PageSender } from './page-source.ts';
import type { SearchMessage, SearchSender } from './search.ts';
import { readSettings } from './settings.ts';
import { readPairing } from './state.ts';

/** Every answer the worker sends a content script. */
export type ContentAnswer = HelloAnswer | SearchAnswer | NinjaPricesAnswer | NinjaFilterAnswer;

/** The page handlers the router hands a checked message to; a rejection is logged and answers nothing. */
export type ContentHandlers = {
  readonly search: (message: SearchMessage, sender: SearchSender) => Promise<SearchAnswer>;
  readonly ninja: NinjaPrices;
};

/** What one `runtime.onMessage` event needs; the listener builds it per event around its `sendResponse`. */
export type ContentMessageDeps = {
  /** `browser.runtime.id`: only this extension's own content scripts are heard. */
  readonly extensionId: string;
  /** One debug line naming the refusal; never the message, the tab url or a setting. */
  readonly log: (line: string) => void;
  /** The event's `sendResponse`, called once for an accepted message, never for a refused one. */
  readonly sendResponse: (answer: ContentAnswer) => void;
  readonly handlers: ContentHandlers;
};

/** The members of `runtime.MessageSender` the check and the search read. */
type ContentSender = PageSender & {
  readonly id?: string | undefined;
  readonly tab?:
    | {
        readonly url?: string | undefined;
        readonly id?: number | undefined;
        readonly index?: number | undefined;
        readonly windowId?: number | undefined;
      }
    | undefined;
};

type HelloPage = Extract<ExtMessage, { kind: 'hello' }>['page'];
type Page = HelloPage | 'ninja';

// The page each message may come from: the tab origin (compared whole) and path prefix of its content script's
// matches (S32 R2, S33 R19).
const FROM_PAGE = {
  trade: (url) => atPage(url, TRADE_SITE_ORIGIN, ['/trade/']),
  trade2: (url) => atPage(url, TRADE_SITE_ORIGIN, ['/trade2/']),
  pobbin: (url) => atPage(url, 'https://pobb.in', ['/']),
  ninja: fromNinjaPage,
} as const satisfies Readonly<Record<Page, (url: string | undefined) => boolean>>;
// S33 R18: the one page each non-hello kind is heard from.
const KIND_PAGE = {
  search: 'pobbin',
  'ninja-prices': 'ninja',
  'ninja-filter': 'ninja',
} as const satisfies Readonly<Record<Exclude<ExtMessage['kind'], 'hello'>, Page>>;

// S32 R9: the trade pages get the one switch; the pobb.in page also whether a program is paired and its click binding (canonical and free of a
// conflict: resolveSettings replaces any other with the default).
const readHelloAnswer = async (page: HelloPage): Promise<HelloAnswer> => {
  const settings = resolveSettings(await readSettings());
  return page === 'pobbin'
    ? {
        autoExpandFilters: settings.autoExpandFilters,
        clickBind: settings.clickBind,
        paired: (await readPairing()) !== null,
      }
    : { autoExpandFilters: settings.autoExpandFilters };
};

// The search reads the sender's tab id (one search per tab) and index (the new tab opens right after it).
const searchSender = (sender: ContentSender): SearchSender => {
  const tab = sender.tab;
  return tab?.index === undefined
    ? {}
    : { tab: { id: tab.id, index: tab.index, windowId: tab.windowId } };
};

const answerOf = async (
  content: ExtMessage,
  sender: ContentSender,
  handlers: ContentHandlers,
): Promise<ContentAnswer> => {
  // One case per kind: the compiler fails this switch when a kind is added and not handled.
  switch (content.kind) {
    case 'hello':
      return await readHelloAnswer(content.page);
    case 'search':
      return await handlers.search(content, searchSender(sender));
    case 'ninja-prices':
      return await handlers.ninja.prices(content);
    case 'ninja-filter':
      return await handlers.ninja.filter(content);
  }
};

/**
 * `runtime.onMessage`: true when the message is answered later through `sendResponse` (MV3's keep-open form; a
 * returned promise needs Chrome 148, the manifest's minimum is 120), false for a refused message, which gets no answer.
 * A handler or settings read that fails answers nothing: the content script keeps its own default.
 */
export const handleContentMessage = (
  message: unknown,
  sender: ContentSender,
  deps: ContentMessageDeps,
): boolean => {
  if (sender.id !== deps.extensionId) {
    deps.log('content message refused: not this extension');
    return false;
  }
  const parsed = ExtMessageSchema.safeParse(message);
  if (!parsed.success) {
    deps.log('content message refused: not an ExtMessage');
    return false;
  }
  const content = parsed.data;
  const page = content.kind === 'hello' ? content.page : KIND_PAGE[content.kind];
  if (!FROM_PAGE[page](senderPageUrl(sender))) {
    deps.log(`content message refused: ${content.kind} from outside its page`);
    return false;
  }
  answerOf(content, sender, deps.handlers).then(deps.sendResponse, () => {
    deps.log(`${content.kind} unanswered: the handler failed`);
  });
  return true;
};
