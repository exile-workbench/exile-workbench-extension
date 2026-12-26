// @layer unit. S33 R14, AC13: the tab's prices from the recorded dense fixture (packages/contracts/fixtures/ninja-poe1), the "no daemon price" answer, the league mismatch named; the tab table and the slug rule against the recorded poe.ninja page.
import { readFixture } from '@exile-workbench/config/testing';
import { NinjaPoe1DenseSchema, parseJson, type NinjaPoe1Dense } from '@exile-workbench/contracts';
import type { StoredNinjaChoices } from '@exile-workbench/contracts/browser-ext';
import { describe, expect, it } from 'vitest';
import pageMarkup from '../../../test/fixtures/ninja/page-poe1-economy.html?raw';
import {
  leagueMismatchText,
  NO_DENSE_PRICE_TEXT,
  pricesAnswer,
  type PricesInput,
} from './prices.ts';
import { economyPathOf, leagueSlugOf, NINJA_TABS, tabRule } from './tabs.ts';

const CHOICES = {
  minChaos: 10,
  maxChaos: null,
  unit: 'chaos',
  avoid: 'tab',
} as const satisfies StoredNinjaChoices;

const recordedDense = (): NinjaPoe1Dense => {
  const parsed = parseJson(
    readFixture('packages/contracts/fixtures/ninja-poe1/dense-overview.json'),
    NinjaPoe1DenseSchema,
    'NinjaPoe1Dense',
  );
  if (!parsed.ok) {
    throw new Error('prices.test: the recorded dense fixture does not parse. Fix: re-record it.');
  }
  return parsed.value;
};

const input = (change: Partial<PricesInput>): PricesInput => ({
  tab: 'currency',
  pageLeague: 'covens',
  daemonLeague: 'Covens',
  dense: recordedDense(),
  choices: CHOICES,
  namesOfClasses: () => [],
  ...change,
});

// The recorded markup read by pattern: this file runs in node, where no DOM parser exists.
const leagueOptions = (): readonly { readonly value: string; readonly text: string }[] =>
  [
    ...(/<select id="League">.*?<\/select>/su.exec(pageMarkup)?.[0] ?? '').matchAll(
      /<option value="([a-z]+)"[^>]*>([^<]+)<\/option>/gu,
    ),
  ].map((m) => ({
    value: m[1] ?? '',
    text: m[2] ?? '',
  }));
const sidebarHrefs = (): readonly string[] =>
  [...pageMarkup.matchAll(/<a href="(\/poe1\/economy\/[^"]+)"[^>]*title="/gu)].map(
    (m) => m[1] ?? '',
  );

describe('dense prices', () => {
  it("the currency tab's prices equal the recorded dense fixture's chaos values, a tab with no block answers no daemon price for this tab, and a page league other than the daemon's is named", () => {
    const currency = recordedDense().itemOverviews.find((b) => b.type === 'Currency');
    const expected = (currency?.lines ?? [])
      .map((l) => ({ name: l.name, chaos: l.chaos }))
      .toSorted((a, b) => b.chaos - a.chaos);
    expect(expected).toHaveLength(3);

    expect(pricesAnswer(input({}))).toEqual({
      kind: 'priced',
      league: 'Covens',
      items: expected,
      rates: { divine: 349.9, mirror: 388265 },
      choices: CHOICES,
    });

    expect(pricesAnswer(input({ tab: 'oils' }))).toEqual({
      kind: 'unpriced',
      league: 'Covens',
      names: [],
      choices: CHOICES,
    });
    expect(NO_DENSE_PRICE_TEXT).toBe('no daemon price for this tab');

    expect(pricesAnswer(input({ pageLeague: 'standard' }))).toEqual({
      kind: 'league-mismatch',
      pageLeague: 'standard',
      daemonLeague: 'Covens',
    });
    expect(leagueMismatchText('standard', 'Covens')).toContain('"standard"');
    expect(leagueMismatchText('standard', 'Covens')).toContain('"Covens"');
  });

  it('a hardcore page is not the softcore daemon league, and the slug rule reads every recorded league option', () => {
    expect(pricesAnswer(input({ pageLeague: 'covenshc' })).kind).toBe('league-mismatch');
    expect(
      pricesAnswer(input({ pageLeague: 'covenshc', daemonLeague: 'Hardcore Covens' })).kind,
    ).toBe('priced');
    const options = leagueOptions();
    expect(options).toHaveLength(10);
    for (const option of options) {
      expect(leagueSlugOf(option.text)).toBe(option.value);
    }
  });

  it.each([
    { tab: 'corpses', type: 'Corpse', name: 'Perfect Guardian Turtle', chaos: 43 },
    { tab: 'threads', type: 'Thread', name: 'Abyss Thread', chaos: 5.28 },
  ])('the 3.30 tab $tab is priced from the pass block $type', ({ tab, type, name, chaos }) => {
    // The block types and one line of each as the live daemon's pass held them on 13.12.2026 (dense-coverage.md).
    const dense = recordedDense();
    const answer = pricesAnswer(
      input({
        tab,
        dense: {
          ...dense,
          itemOverviews: [...dense.itemOverviews, { type, lines: [{ name, chaos }] }],
        },
      }),
    );
    expect(answer).toMatchObject({ kind: 'priced', items: [{ name, chaos }] });
  });

  it('the tab table is the recorded sidebar in its order, and a tab whose items no name tells apart has no rule: scrying orbs (the pass names a map) and viscera (one name at 20 and at 168156 chaos by its modifier)', () => {
    const slugs = sidebarHrefs().map((href) => economyPathOf(href)?.tab);
    expect(slugs).toHaveLength(43);
    expect(Object.keys(NINJA_TABS)).toEqual(slugs);
    expect(tabRule('scrying-orbs')).toBeNull();
    expect(tabRule('viscera')).toBeNull();
    expect(tabRule('scarabs')).toBeNull();
    expect(pricesAnswer(input({ tab: 'scrying-orbs' }))).toEqual({
      kind: 'unavailable',
      reason: 'no-rule',
    });
  });

  it('an unpriced tab with a class rule lists the item db names of its class', () => {
    const answer = pricesAnswer(
      input({
        tab: 'corpses',
        namesOfClasses: (classes) => (classes.includes('ItemisedCorpse') ? ['astral lich'] : []),
      }),
    );
    expect(answer).toEqual({
      kind: 'unpriced',
      league: 'Covens',
      names: ['astral lich'],
      choices: CHOICES,
    });
  });

  it('reads the economy path of a tab and of an item page below it, and nothing else', () => {
    expect(economyPathOf('/poe1/economy/covens/currency')).toEqual({
      leagueSlug: 'covens',
      tab: 'currency',
    });
    expect(economyPathOf('/poe1/economy/covens/currency/divine-orb')).toEqual({
      leagueSlug: 'covens',
      tab: 'currency',
    });
    expect(economyPathOf('/poe2/economy/covens/currency')).toBeNull();
    expect(economyPathOf('/poe1/economy/covens')).toBeNull();
    expect(economyPathOf('/poe1/builds/covens/currency')).toBeNull();
  });
});
