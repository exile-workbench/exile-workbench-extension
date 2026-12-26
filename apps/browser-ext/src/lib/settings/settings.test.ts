// @layer unit. S33 R10, AC9 (the resolve part): the one settings table (contracts' stored rows joined with the popup's labels) and resolveSettings, which never throws and falls back per setting.
import { STORED_SETTINGS } from '@exile-workbench/contracts/browser-ext';
import { describe, expect, it } from 'vitest';
import { resolveSettings, SETTING_LABELS } from './settings.ts';

// The stored rows and their labels joined in table order, as the popup renders them.
const joinedTable = (): readonly object[] => {
  const labels = new Map<string, { readonly label: string; readonly options?: object }>(
    Object.entries(SETTING_LABELS),
  );
  return Object.entries(STORED_SETTINGS).map(([key, row]) => {
    const words = labels.get(key);
    const optionWords = new Map<string, unknown>(Object.entries(words?.options ?? {}));
    return {
      key,
      label: words?.label,
      kind: row.kind,
      default: row.default,
      ...('options' in row
        ? { options: row.options.map((value) => ({ value, label: optionWords.get(value) })) }
        : {}),
    };
  });
};

// The old extension's defaults (`pts: src/lib/settings.ts:8-105`), written out.
const OLD_DEFAULTS = {
  clickBind: 'mouse1',
  listingMode: 'securable',
  listedRecency: 'any',
  searchMode: 'and',
  useItemValues: true,
  matchCorrupted: true,
  matchInfluence: true,
  matchFractured: false,
  rarityNonUnique: true,
  magicBaseType: 'flasks',
  minLinks: true,
  minItemLevel: false,
  minQuality: false,
  autoExpandFilters: true,
} as const;

describe('resolveSettings', () => {
  it("{ listingMode: 3, foo: 'x', useItemValues: false } resolves to listingMode securable, useItemValues false and no foo, and the table holds the 14 settings with the old labels, options and defaults", () => {
    const resolved = resolveSettings({ listingMode: 3, foo: 'x', useItemValues: false });

    expect(resolved).toEqual({ ...OLD_DEFAULTS, useItemValues: false });
    expect(resolved).not.toHaveProperty('foo');
    expect(Object.keys(SETTING_LABELS)).toEqual(Object.keys(STORED_SETTINGS));
    expect(joinedTable()).toEqual([
      { key: 'clickBind', label: 'Click binding', kind: 'bind', default: 'mouse1' },
      {
        key: 'listingMode',
        label: 'Listing type',
        kind: 'select',
        default: 'securable',
        options: [
          { value: 'securable', label: 'Instant Buyout' },
          { value: 'available', label: 'Instant Buyout and In Person' },
          { value: 'online', label: 'In Person (Online)' },
          { value: 'any', label: 'Any' },
        ],
      },
      {
        key: 'listedRecency',
        label: 'Listed',
        kind: 'select',
        default: 'any',
        options: [
          { value: 'any', label: 'Any Time' },
          { value: '1day', label: 'Up to a Day Ago' },
          { value: '3days', label: 'Up to 3 Days Ago' },
          { value: '1week', label: 'Up to a Week Ago' },
        ],
      },
      {
        key: 'searchMode',
        label: 'Mod matching',
        kind: 'select',
        default: 'and',
        options: [
          { value: 'and', label: 'All mods' },
          { value: 'count75', label: 'At least 75%' },
          { value: 'count50', label: 'At least 50%' },
        ],
      },
      { key: 'useItemValues', label: 'Use item values as min', kind: 'toggle', default: true },
      { key: 'matchCorrupted', label: 'Match corrupted state', kind: 'toggle', default: true },
      { key: 'matchInfluence', label: 'Match influences', kind: 'toggle', default: true },
      {
        key: 'matchFractured',
        label: 'Match fractured mods (crafting bases)',
        kind: 'toggle',
        default: false,
      },
      { key: 'rarityNonUnique', label: 'Rares: exclude uniques', kind: 'toggle', default: true },
      {
        key: 'magicBaseType',
        label: 'Magic items: match base type',
        kind: 'select',
        default: 'flasks',
        options: [
          { value: 'flasks', label: 'Flasks only' },
          { value: 'all', label: 'All magic items' },
          { value: 'off', label: 'Never' },
        ],
      },
      { key: 'minLinks', label: 'Min links (5+ only)', kind: 'toggle', default: true },
      { key: 'minItemLevel', label: 'Min item level', kind: 'toggle', default: false },
      { key: 'minQuality', label: 'Min quality', kind: 'toggle', default: false },
      {
        key: 'autoExpandFilters',
        label: 'Auto-expand trade filters',
        kind: 'toggle',
        default: true,
      },
    ]);
  });

  it('a value that is not a record resolves to the 14 old defaults', () => {
    const inputs = [undefined, null, 'x', 3, true, [], [{ listingMode: 'any' }]];

    expect(inputs.map(resolveSettings)).toEqual(inputs.map(() => OLD_DEFAULTS));
  });

  it('each member falls back alone: a bad value resets only its own setting, a good one is kept', () => {
    const resolved = resolveSettings({
      clickBind: 'shift+ctrl+mouse1',
      listingMode: 'online',
      listedRecency: 'yesterday',
      searchMode: 'count50',
      useItemValues: 'false',
      matchFractured: true,
      magicBaseType: null,
      minQuality: true,
      autoExpandFilters: false,
    });

    expect(resolved).toEqual({
      ...OLD_DEFAULTS,
      listingMode: 'online',
      searchMode: 'count50',
      matchFractured: true,
      minQuality: true,
      autoExpandFilters: false,
    });
  });

  it('a stored binding is kept only in canonical form and free of a conflict', () => {
    const bindOf = (clickBind: unknown): string => resolveSettings({ clickBind }).clickBind;

    expect(bindOf('ctrl+shift+mouse1')).toBe('ctrl+shift+mouse1');
    expect(bindOf('alt+mouse0')).toBe('alt+mouse0');
    expect(bindOf('mouse0')).toBe('mouse1');
    expect(bindOf('ctrl+mouse0')).toBe('mouse1');
    expect(bindOf('mouse7')).toBe('mouse1');
    expect(bindOf(1)).toBe('mouse1');
  });

  it('every key of the resolved settings is a table key, in the table order', () => {
    expect(Object.keys(resolveSettings({}))).toEqual(Object.keys(STORED_SETTINGS));
  });
});
