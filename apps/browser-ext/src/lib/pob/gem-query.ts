// S33 R4: a gem's trade query, its trade type with level and quality minimums per the settings (`pts: src/lib/query-build.ts:134-154`, `gem-search.ts:13-15`, written new).
import type { PobGem } from '@exile-workbench/contracts/browser-ext';
import type { Settings } from '../settings/settings.ts';
import { type FilterGroup, filtersBlock, type TradeQuery, tradeFilters } from './query.ts';

const SUPPORT_SUFFIX = ' Support';

/** The trade site's type of a gem: PoB's nameSpec drops the " Support" a support gem's type carries. */
const gemTradeType = (gem: PobGem): string =>
  gem.support && !gem.name.endsWith(SUPPORT_SUFFIX) ? `${gem.name}${SUPPORT_SUFFIX}` : gem.name;

/**
 * No stat filter exists for a gem. Corruption and alternate quality stay unset: PoB never says whether the build's gem
 * is corrupted. A quality of 0 sets no minimum.
 */
export const buildGemQuery = (gem: PobGem, settings: Settings): TradeQuery => {
  const misc: FilterGroup = settings.useItemValues
    ? {
        gem_level: { min: gem.level },
        ...(gem.quality > 0 ? { quality: { min: gem.quality } } : {}),
      }
    : {};
  const filters = filtersBlock({ misc, trade: tradeFilters(settings) });
  return {
    query: {
      status: { option: settings.listingMode },
      type: gemTradeType(gem),
      stats: [{ type: 'and', filters: [] }],
      ...(filters === null ? {} : { filters }),
    },
    sort: { price: 'asc' },
  };
};
