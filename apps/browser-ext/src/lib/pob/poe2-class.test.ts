// @layer unit. S33 R12, S6 R14 (second amendment of 13.12.2026): the id a class-gated PoE2 line takes on a unique weapon, as ee2/0013 decides it for the daemon and the overlay.
import { describe, expect, it } from 'vitest';
import type { StatEntry } from '../game-data/tables.ts';
import type { DbQuery } from '../stats/db.ts';
import { pickPoe2Ids } from './poe2-class.ts';

// The `# to all Attributes` record of vendor/ee2/renderer/public/data/en/stats.ndjson: ungated, and gated on WEAPON.
const ALL_ATTRIBUTES = {
  matchers: [{ str: '# to all Attributes' }],
  ids: { explicit: ['explicit.stat_1379411836'] },
  sel: [{ cat: 'WEAPON', ids: { explicit: ['explicit.stat_2897413282'] } }],
} as const satisfies StatEntry;

const pickOnSceptre = ({ unique }: { readonly unique: boolean }) => {
  const query: DbQuery = {
    text: '+10 to all Attributes',
    fraction: undefined,
    preferred: 'explicit',
    category: 'weapon',
    family: null,
    itemClass: 'Sceptre',
    unique,
  };
  return pickPoe2Ids(ALL_ATTRIBUTES, query)?.ids['explicit'];
};

describe('pickPoe2Ids', () => {
  it('to all Attributes on a unique weapon takes the id its listings carry, and on a rare weapon the weapon one', () => {
    expect(pickOnSceptre({ unique: true })).toEqual(['explicit.stat_1379411836']);
    expect(pickOnSceptre({ unique: false })).toEqual(['explicit.stat_2897413282']);
  });
});
