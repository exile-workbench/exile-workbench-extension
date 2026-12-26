// S32 R14, S33 R6, R18: the one rule for "this URL is that page": the origin compared whole (scheme, host and port) and the path starting with one of the page's prefixes; the sender rule of every content-script message, the poe.ninja page and the trade URL a grant may open are built from it. Exports atPage, senderPageUrl.

/**
 * True when `url` parses, its origin equals `origin` exactly and its path starts with one of `prefixes`; a host that
 * merely ends with the name, another scheme or port, and a look-alike in the query all answer false.
 */
export const atPage = (
  url: string | undefined,
  origin: string,
  prefixes: readonly string[],
): boolean => {
  if (url === undefined || !URL.canParse(url)) {
    return false;
  }
  const parsed = new URL(url);
  return parsed.origin === origin && prefixes.some((prefix) => parsed.pathname.startsWith(prefix));
};

/** The members of `runtime.MessageSender` the page rule reads. */
export type PageSender = {
  readonly url?: string | undefined;
  readonly frameId?: number | undefined;
  readonly tab?: { readonly url?: string | undefined } | undefined;
};

/**
 * The URL of the page a content-script message came from: the sending frame's own `url`, and only from the top frame
 * (`frameId` 0). `tab.url` is the fallback for a sender without `url`: Chrome fills it only with the `tabs` permission
 * or a host permission for the page (none for poe.ninja), so it never decides alone
 * (developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender, .../api/tabs#type-Tab).
 */
export const senderPageUrl = (sender: PageSender): string | undefined =>
  sender.frameId === 0 ? (sender.url ?? sender.tab?.url) : undefined;
