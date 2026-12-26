// @layer unit. The popup's league section: shown at once from what is kept, the site asked behind it once per opening, a replaced league stored only after its note was on screen.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { LEAGUES_KEPT_MS } from '../../worker/own-league.ts';
import { readLeaguePicks, writeLeagueLists, writeLeaguePicks } from '../../worker/state.ts';
import { createLeagueKeeper, readLeagueSection } from './league-view.ts';

const NOW = 1_800_000_000_000;
const LISTS = { askedAtMs: NOW, poe1: ['Covens', 'Standard'], poe2: ['Dawn'] } as const;

describe('league section', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('a list that is due is read behind the popup: kept leagues stay choosable, missing ones wait under a hint', async () => {
    const first = await readLeagueSection('todo', NOW);
    expect([first.leaguesReading, first.leaguesHint]).toEqual([
      true,
      "Reading the trade site's leagues",
    ]);

    await writeLeagueLists(LISTS);
    const fresh = await readLeagueSection('todo', NOW + 1);
    const due = await readLeagueSection('todo', NOW + LEAGUES_KEPT_MS);
    // The ask is stored before the answer: while it runs, the section still waits.
    const running = await readLeagueSection('running', NOW + 1);
    const done = await readLeagueSection('done', NOW + LEAGUES_KEPT_MS);
    expect([fresh, due, running, done].map((s) => s.leaguesReading)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect([due.leagues[0]?.value, due.leaguesHint]).toEqual(['Covens', null]);
  });

  it('the site is asked once per opening, and its end, good or bad, shows the popup anew', async () => {
    const answer = Promise.withResolvers<undefined>();
    const refresh = vi.fn(async () => {
      await answer.promise;
    });
    const reload = vi.fn();
    const keeper = createLeagueKeeper(refresh);
    const section = await readLeagueSection(keeper.state(), NOW);

    keeper.shown(section, reload);
    keeper.shown(section, reload);
    expect([refresh.mock.calls.length, keeper.state(), reload.mock.calls.length]).toEqual([
      1,
      'running',
      0,
    ]);
    answer.reject(new Error('storage'));
    await vi.waitFor(() => {
      expect([keeper.state(), reload.mock.calls.length]).toEqual(['done', 1]);
    });
    keeper.shown(section, reload);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('a pick the site no longer lists is named, then stored as its replacement once shown, and a newer pick is left alone', async () => {
    await writeLeagueLists(LISTS);
    await writeLeaguePicks({ poe1: 'Allflame', poe2: 'Rise' });
    const keeper = createLeagueKeeper(async () => {
      await Promise.resolve();
    });
    const section = await readLeagueSection('done', NOW);
    expect(section.leagues[0]?.note).toBe(
      'The trade site no longer lists Allflame. Searches open in Covens.',
    );
    expect(await readLeaguePicks()).toEqual({ poe1: 'Allflame', poe2: 'Rise' });

    await writeLeaguePicks({ poe1: 'Standard', poe2: 'Rise' });
    keeper.shown(section, () => undefined);

    await vi.waitFor(async () => {
      expect(await readLeaguePicks()).toEqual({ poe1: 'Standard', poe2: 'Dawn' });
    });
    const next = await readLeagueSection('done', NOW);
    expect(next.leagues.map((l) => l.note)).toEqual([null, null]);
  });
});
