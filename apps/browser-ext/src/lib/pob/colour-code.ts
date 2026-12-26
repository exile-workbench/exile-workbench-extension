// PoB's colour codes (`^x` with six hex digits, or `^` with one digit), shown in PoB and never on pobb.in or the trade site: the one pattern the XML reader, the mod-line reader and the page's toast strip or test.

const COLOUR_CODE = /\^(?:x[\dA-Fa-f]{6}|\d)/gu;

/** `text` without its colour codes, untrimmed. */
export const stripColourCodes = (text: string): string => text.replaceAll(COLOUR_CODE, '');

/** True when `text` carries a colour code; `search` ignores the pattern's global position. */
export const holdsColourCode = (text: string): boolean => text.search(COLOUR_CODE) !== -1;
