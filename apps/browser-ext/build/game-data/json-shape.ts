// Shape guards and the JSON text reader of the game-data build: every source file is narrowed from unknown through these, never asserted.
import { parseJsonText } from '@exile-workbench/contracts';

export type JsonRecord = Readonly<Record<string, unknown>>;

export const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string');

/** Ordinal string order (UTF-16 code units, as `Array.prototype.sort` with no compare): locale-free. */
export const ordinal = (a: string, b: string): number => Number(a > b) - Number(a < b);

/** The array under `key`, or an empty one when the key is absent or not an array (APT's and GGG's optional lists). */
export const arrayAt = (record: JsonRecord, key: string): readonly unknown[] => {
  const value = record[key];
  return Array.isArray(value) ? value : [];
};

/** The string under `key`, or undefined. */
export const stringAt = (record: JsonRecord, key: string): string | undefined => {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
};

/** Parses JSON text; a syntax error is a broken input, thrown with the file it came from. */
export const parseJsonFile = (text: string, file: string): unknown => {
  const parsed = parseJsonText(text);
  if (!parsed.ok) {
    throw new Error(
      `game data: ${file} is not JSON (${parsed.error}). Fix: restore the file from its source.`,
    );
  }
  return parsed.value;
};

/** Parses one JSON object per non-blank line (APT's `.ndjson`). */
export const parseNdjson = (text: string, file: string): readonly JsonRecord[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, i) => {
      const value = parseJsonFile(line, `${file} record ${String(i + 1)}`);
      if (!isRecord(value)) {
        throw new Error(
          `game data: ${file} record ${String(i + 1)} is not an object. Fix: restore the file from its source.`,
        );
      }
      return value;
    });
