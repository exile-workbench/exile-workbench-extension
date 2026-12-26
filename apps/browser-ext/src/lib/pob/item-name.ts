// S33 R9: the name a search answer shows for the clicked item or gem, as the old extension printed it (`pts: src/background.ts:118`): a gem by its trade type, an item by the name its query searches.
import type { PobGem } from '@exile-workbench/contracts/browser-ext';
import type { Settings } from '../settings/settings.ts';
import { buildGemQuery } from './gem-query.ts';
import type { QueryItem } from './query.ts';

/** What was searched: a gem with the settings its query was built with, or an item's query view (`queryItemOf`). */
export type Searched =
  | { readonly kind: 'gem'; readonly gem: PobGem; readonly settings: Settings }
  | { readonly kind: 'item'; readonly item: QueryItem };

/**
 * A gem: its trade type, so a support reads "<name> Support". An item: its query name, so a timeless jewel reads its
 * bare unique name without PoB's "<seed>; <variant>" suffix; an item with no name line its base.
 */
export const searchItemName = (searched: Searched): string => {
  if (searched.kind === 'gem') {
    return buildGemQuery(searched.gem, searched.settings).query.type ?? searched.gem.name;
  }
  return searched.item.name ?? searched.item.baseType ?? 'item';
};
