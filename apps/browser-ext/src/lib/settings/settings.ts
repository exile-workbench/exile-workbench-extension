// S33 R10, R2: the user-facing labels of the 14 settings and resolveSettings, the normalizer every reader of `ew.settings` applies; the stored shape (kind, options, defaults) and its schema are contracts' `STORED_SETTINGS` (`pts: src/lib/settings.ts:8-105`, written new).
import { parseWith } from '@exile-workbench/contracts';
import {
  StoredSettingsSchema,
  type STORED_SETTINGS,
  type StoredSettings,
} from '@exile-workbench/contracts/browser-ext';
import { bindConflict, parseBind } from './bind.ts';

type SettingRows = typeof STORED_SETTINGS;
type LabelOf<R> = R extends { readonly options: readonly (infer V extends string)[] }
  ? { readonly label: string; readonly options: { readonly [O in V]: string } }
  : { readonly label: string };

/** The resolved settings: every one of the 14 keys, each a valid value and a conflict-free binding. */
export type Settings = StoredSettings;

/** The popup's words for each setting and each select option; exhaustive by type, so a new stored setting without a label fails tsc. */
export const SETTING_LABELS = {
  clickBind: { label: 'Click binding' },
  listingMode: {
    label: 'Listing type',
    options: {
      securable: 'Instant Buyout',
      available: 'Instant Buyout and In Person',
      online: 'In Person (Online)',
      any: 'Any',
    },
  },
  listedRecency: {
    label: 'Listed',
    options: {
      any: 'Any Time',
      '1day': 'Up to a Day Ago',
      '3days': 'Up to 3 Days Ago',
      '1week': 'Up to a Week Ago',
    },
  },
  searchMode: {
    label: 'Mod matching',
    options: { and: 'All mods', count75: 'At least 75%', count50: 'At least 50%' },
  },
  useItemValues: { label: 'Use item values as min' },
  matchCorrupted: { label: 'Match corrupted state' },
  matchInfluence: { label: 'Match influences' },
  matchFractured: { label: 'Match fractured mods (crafting bases)' },
  rarityNonUnique: { label: 'Rares: exclude uniques' },
  magicBaseType: {
    label: 'Magic items: match base type',
    options: { flasks: 'Flasks only', all: 'All magic items', off: 'Never' },
  },
  minLinks: { label: 'Min links (5+ only)' },
  minItemLevel: { label: 'Min item level' },
  minQuality: { label: 'Min quality' },
  autoExpandFilters: { label: 'Auto-expand trade filters' },
} as const satisfies { readonly [K in keyof SettingRows]: LabelOf<SettingRows[K]> };

/** `ew.settings` as stored, normalized: an unknown key dropped, a missing or malformed member read as its default; never throws. */
export const resolveSettings = (stored: unknown): Settings => {
  const parsed = parseWith(StoredSettingsSchema, 'StoredSettings', stored);
  // Only a value that is not an object fails, since every member falls back alone; `{}` resolves to every default.
  if (!parsed.ok) {
    return resolveSettings({});
  }
  const settings = parsed.value;
  const bind = parseBind(settings.clickBind);
  // Only a canonical binding free of a conflict is kept: a hand-edited or old value must not bind a bare left click.
  return bind !== null && bindConflict(bind) === null
    ? settings
    : { ...settings, clickBind: resolveSettings({}).clickBind };
};
