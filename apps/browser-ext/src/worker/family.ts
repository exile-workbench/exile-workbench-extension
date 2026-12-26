// S32 R11: the tap's path-to-family map and pacing header filter, pure functions over webRequest's url, header array and status.
import { TRADE_PATH_FAMILY, type Family } from '@exile-workbench/contracts';

/** The trade site's origin, the one definition: the family map, the tap's url filter, the content-script sender check (R14) and the manifest's trade hosts read it; nothing sends to it. */
export const TRADE_SITE_ORIGIN = 'https://www.pathofexile.com';
// The origin and the paths stay apart: the joined `pathofexile.com/api` belongs to the tap's url filter only (CR25).
const TRADE_ROOTS = ['/api/trade/', '/api/trade2/'] as const;
const LEAGUES = '/api/leagues';

// An own key only: a segment such as `constructor` must not read an inherited member. PoE2's search carries a realm
// segment after its family segment, so its prefix still matches.
const isFamilySegment = (segment: string): segment is keyof typeof TRADE_PATH_FAMILY =>
  Object.hasOwn(TRADE_PATH_FAMILY, segment);

/** The family a trade-API answer spends, or null when the url is not the trade API over https on the GGG host. */
export const familyOf = (url: string): Family | null => {
  // URL.canParse is Chrome 120 (the manifest's minimum), URL.parse only 126.
  if (!URL.canParse(url)) {
    return null;
  }
  const parsed = new URL(url);
  if (parsed.origin !== TRADE_SITE_ORIGIN) {
    return null;
  }
  const path = parsed.pathname;
  if (path === LEAGUES) {
    return 'trade-data';
  }
  const root = TRADE_ROOTS.find((r) => path.startsWith(r));
  if (root === undefined) {
    return null;
  }
  const rest = path.slice(root.length);
  const slash = rest.indexOf('/');
  const segment = slash === -1 ? '' : rest.slice(0, slash);
  return isFamilySegment(segment) ? TRADE_PATH_FAMILY[segment] : 'trade-data';
};

/** A header name the bank reads (S2's pacing headers): every `x-rate-limit*` and `retry-after`, lower-cased. */
type PacingHeaderName = `x-rate-limit${string}` | 'retry-after';

/** The pacing headers of one answer, the only part of it that leaves the worker. */
export type PacingHeaders = Readonly<Partial<Record<PacingHeaderName, string>>>;

const isPacing = (name: string): name is PacingHeaderName =>
  name.startsWith('x-rate-limit') || name === 'retry-after';

/**
 * webRequest's `responseHeaders` filtered to the pacing headers, names lower-cased, repeated names joined by `,`.
 * A header with no text value (Chrome gives `binaryValue` instead) is left out: the daemon reads it as absent.
 */
export const pacingHeaders = (
  headers: readonly { readonly name: string; readonly value?: string | undefined }[],
): PacingHeaders => {
  const kept = new Map<PacingHeaderName, string[]>();
  for (const { name, value } of headers) {
    const lower = name.toLowerCase();
    if (value !== undefined && isPacing(lower)) {
      kept.set(lower, [...(kept.get(lower) ?? []), value]);
    }
  }
  return Object.fromEntries([...kept].map(([name, values]) => [name, values.join(',')]));
};

/** R11: an answer with no pacing header teaches the bank nothing, unless it is a 429 (an incident on its own). */
export const shouldObserve = (status: number, headers: PacingHeaders): boolean =>
  status === 429 || Object.keys(headers).length > 0;
