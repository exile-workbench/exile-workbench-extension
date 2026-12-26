// The popup's league section with no paired program, DOM-free: what is kept is shown at once, the site's lists are read behind it once per opening, and a league the site dropped is replaced for good once its note was on screen. Exports readLeagueSection, createLeagueKeeper.
import type { Game } from '@exile-workbench/contracts';
import { leagueListsDue, readOwnLeague, type OwnLeague } from '../../worker/own-league.ts';
import { readLeaguePicks, writeLeaguePicks } from '../../worker/state.ts';

/** One game's league: `value` is the one in use, `options` empty when it is typed by hand. */
export type LeagueChoice = {
  readonly game: Game;
  readonly label: string;
  readonly value: string;
  readonly options: readonly string[];
  /** Names a pick the trade site no longer lists and the league used instead. */
  readonly note: string | null;
  /** Why the typed `value` was not taken. */
  readonly error: string | null;
};

/** A league field's new value, `''` for the default. */
export type LeaguePick = { readonly game: Game; readonly league: string };

export type LeagueSection = {
  /** Each game's league, to choose; empty while a program is paired or asks to pair. */
  readonly leagues: readonly LeagueChoice[];
  /** What the fields without a list wait for or need, null when both have one. */
  readonly leaguesHint: string | null;
  /** The site's lists are being read: a field without one cannot be used yet. */
  readonly leaguesReading: boolean;
};

/** This opening's one read of the site's lists. */
export type RefreshState = 'todo' | 'running' | 'done';

const READING = "Reading the trade site's leagues";
const TYPE_LEAGUE =
  "The trade site's league list could not be read. Type the league as the trade site names it.";
const LABEL = {
  poe1: 'PoE1 league',
  poe2: 'PoE2 league',
} as const satisfies Readonly<Record<Game, string>>;

const choicesOf = (game: Game, own: OwnLeague | null): readonly LeagueChoice[] =>
  own === null
    ? []
    : [
        {
          game,
          label: LABEL[game],
          value: own.league,
          options: own.listed,
          note:
            own.gone === null
              ? null
              : `The trade site no longer lists ${own.gone}. Searches open in ${own.league}.`,
          error: null,
        },
      ];

/** Both games' leagues from storage alone; whether the site's lists are due is told, never waited for. */
export const readLeagueSection = async (
  refresh: RefreshState,
  now: number,
): Promise<LeagueSection> => {
  const [poe1, poe2, due] = await Promise.all([
    readOwnLeague('poe1'),
    readOwnLeague('poe2'),
    leagueListsDue(now),
  ]);
  const leagues = [...choicesOf('poe1', poe1), ...choicesOf('poe2', poe2)];
  const leaguesReading = refresh === 'running' || (refresh === 'todo' && due);
  const hint = leaguesReading ? READING : TYPE_LEAGUE;
  return {
    leagues,
    leaguesHint: leagues.some((l) => l.options.length === 0) ? hint : null,
    leaguesReading,
  };
};

// The replacement of each named league becomes the pick, unless the user chose another meanwhile.
const keepReplacements = async (leagues: readonly LeagueChoice[]): Promise<void> => {
  const picks = await readLeaguePicks();
  if (picks === null) {
    return;
  }
  const kept = (game: Game): string => {
    const named = leagues.find((l) => l.game === game && l.note !== null);
    return named === undefined || named.options.includes(picks[game]) ? picks[game] : named.value;
  };
  await writeLeaguePicks({ poe1: kept('poe1'), poe2: kept('poe2') });
};

export type LeagueKeeper = {
  readonly state: () => RefreshState;
  /** Call after `section` is on screen; `reload` shows the popup anew when the site's lists were read. */
  readonly shown: (section: LeagueSection, reload: () => void) => void;
};

/** One popup opening's keeper; `refresh` is `own-league.ts` `refreshLeagueLists`. */
export const createLeagueKeeper = (refresh: () => Promise<void>): LeagueKeeper => {
  let state: RefreshState = 'todo';
  return {
    state: () => state,
    shown: ({ leagues, leaguesReading }, reload) => {
      if (!leaguesReading && leagues.some((l) => l.note !== null)) {
        // A refused write shows the note once more at the next opening.
        keepReplacements(leagues).catch(() => undefined);
      }
      if (!leaguesReading || state !== 'todo') {
        return;
      }
      state = 'running';
      const end = (): void => {
        state = 'done';
        reload();
      };
      refresh().then(end, end);
    },
  };
};
