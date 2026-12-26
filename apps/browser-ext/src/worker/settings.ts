// The user's extension settings: the one reader of `ew.settings` and `ew.ninjaFilter` in storage.sync, shared by the worker's hello answer, the pobb.in search, the poe.ninja modal's choices and the popup.
import type { StoredNinjaChoices } from '@exile-workbench/contracts/browser-ext';
import { browser } from 'wxt/browser';

const SETTINGS_KEY = 'ew.settings';
const NINJA_CHOICES_KEY = 'ew.ninjaFilter';

/** `ew.settings` as stored: parsed by its readers; absent or not a record reads `{}`. */
type Settings = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads `ew.settings`; a storage refusal rejects (the caller decides what the user sees). */
export const readSettings = async (): Promise<Settings> => {
  const stored: unknown = (await browser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY];
  return isRecord(stored) ? stored : {};
};

/** Merges `change` onto a fresh read, so another window's write between open and click is kept. */
export const writeSettings = async (change: Settings): Promise<void> => {
  const settings = await readSettings();
  await browser.storage.sync.set({ [SETTINGS_KEY]: { ...settings, ...change } });
};

/** `ew.ninjaFilter` as stored, unparsed: the poe.ninja handler parses it with its defaults. A refusal rejects. */
export const readNinjaChoices = async (): Promise<unknown> =>
  (await browser.storage.sync.get(NINJA_CHOICES_KEY))[NINJA_CHOICES_KEY];

/** Writes the modal's choices whole (they are one record the page always sends complete). */
export const writeNinjaChoices = async (choices: StoredNinjaChoices): Promise<void> => {
  await browser.storage.sync.set({ [NINJA_CHOICES_KEY]: choices });
};
