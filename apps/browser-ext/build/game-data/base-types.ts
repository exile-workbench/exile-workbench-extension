// The base types (R20): which item bases exist and which are flasks, from APT's items.ndjson, for the magic-item base lookup. Exports buildBaseTypes; the output type is in src/lib/game-data/tables.ts.
import type { BaseTypes } from '../../src/lib/game-data/tables.ts';
import { isRecord, ordinal, stringAt, type JsonRecord } from './json-shape.ts';

/** The craftable categories that are flasks (a magic flask's base is its function) and the shape floors of one game. */
export type BaseTypeRules = {
  readonly flaskCategories: readonly string[];
  /** Fewer bases than this means the items.ndjson changed shape and the reader found near nothing. */
  readonly floor: { readonly flask: number; readonly other: number };
};

const POE1_RULES = {
  flaskCategories: ['Flask'],
  floor: { flask: 20, other: 500 },
} as const satisfies BaseTypeRules;

const categoryOf = (item: JsonRecord): string | undefined => {
  const craftable = item['craftable'];
  return isRecord(craftable) ? stringAt(craftable, 'category') : undefined;
};

/**
 * APT's `ITEM` namespace is every base type (gear, flasks, jewels, currency); uniques, gems, cards, beasts
 * and areas are not bases a magic item's name can embed. A name with no letter (a numeric area id) is no base.
 */
export const buildBaseTypes = (
  items: readonly JsonRecord[],
  rules: BaseTypeRules = POE1_RULES,
): BaseTypes => {
  const FLOOR = rules.floor;
  const flask = new Set<string>();
  const other = new Set<string>();
  for (const item of items.filter((i) => i['namespace'] === 'ITEM')) {
    const name = stringAt(item, 'name');
    if (name !== undefined && /[A-Za-z]/u.test(name)) {
      (rules.flaskCategories.includes(categoryOf(item) ?? '') ? flask : other).add(name);
    }
  }
  const table = {
    flask: [...flask].toSorted(ordinal),
    other: [...other].filter((n) => !flask.has(n)).toSorted(ordinal),
  };
  if (table.flask.length < FLOOR.flask || table.other.length < FLOOR.other) {
    throw new Error(
      `game data: items.ndjson gave ${String(table.flask.length)} flask and ${String(table.other.length)} other bases (floors ${String(FLOOR.flask)}, ${String(FLOOR.other)}). Fix: APT's item format changed; update buildBaseTypes.`,
    );
  }
  return table;
};
