// S33 R4: an item's PoB text read into its header, its mod lines with their tags and roll fractions, and the item flags the query uses (pts: src/lib/item-parse.ts, written new).
import { holdsColourCode } from '../pob/colour-code.ts';
import { itemHeader } from '../pob/targets.ts';
import type { ModLine, ParsedItem, Rarity } from './types.ts';

// Only these PoB metadata keys are dropped: real mods also start "Key: value" (a cluster notable's "Added Small
// Passive Skills grant: ...", a ring's "Left ring slot: ..."), so a generic key rule would drop them.
const METADATA_KEYS: readonly string[] = [
  'Rarity',
  'League',
  'Source',
  'Unique ID',
  'Item Level',
  'Quality',
  'Sockets',
  'LevelReq',
  'Radius',
  'Limited to',
  'Variant',
  'Selected Variant',
  'Has Alt Variant',
  'Selected Alt Variant',
  'Has Alt Variant Two',
  'Selected Alt Variant Two',
  'Has Alt Variant Three',
  'Selected Alt Variant Three',
  'Implicits',
  'Prefix',
  'Suffix',
  'Crafted',
  'Catalyst',
  'CatalystQuality',
  'Cluster Jewel Skill',
  'Cluster Jewel Node Count',
  'Talisman Tier',
  'Armour',
  'Evasion',
  'Energy Shield',
  'Ward',
  'Requires',
  'ArmourBasePercentile',
  'EvasionBasePercentile',
  'EnergyShieldBasePercentile',
  'Intangibility',
  'Note',
  // A weapon's or shield's printed numbers (PoB's hidden specs, both games' Classes/Item.lua).
  'Physical Damage',
  'Elemental Damage',
  'Fire Damage',
  'Cold Damage',
  'Lightning Damage',
  'Chaos Damage',
  'Critical Strike Chance',
  'Critical Hit Chance',
  'Attacks per Second',
  'Reload Time',
  'Weapon Range',
  'Chance to Block',
  'Block chance',
] as const;

// A flask's or charm's state and a foil unique's mark: an imported item keeps them among its mods, PoB reads none of
// them as one (vendor/pob1 and vendor/pob2 Classes/Item.lua).
const STATE_LINES: readonly RegExp[] = [
  /^Lasts [\d.]+ Seconds?$/u,
  /^Recovers [\d.,]+ \w+(?: \w+)? (?:over|every) [\d.]+ Seconds?$/u,
  /^Consumes \d+ of \d+ Charges on use$/u,
  /^Currently has \d+ Charges$/u,
  /^Foil Unique(?: \([^)]*\))?$/u,
] as const;

const INFLUENCES: readonly string[] = [
  'Shaper Item',
  'Elder Item',
  'Hunter Item',
  'Crusader Item',
  'Redeemer Item',
  'Warlord Item',
  'Searing Exarch Item',
  'Eater of Worlds Item',
] as const;

/** Item flag lines: never a mod. */
const FLAGS: readonly string[] = [
  'Corrupted',
  'Mirrored',
  'Split',
  'Fractured Item',
  'Synthesised Item',
  ...INFLUENCES,
] as const;

/** "Quality (Elemental Modifiers): +20%": a catalyst quality, outside METADATA_KEYS' plain-word key. */
const ALT_QUALITY = /^Quality \([^)]*\): \+?(\d+)%$/u;
const IMPLICITS = /^Implicits: (\d+)$/u;
const VARIANT_KEYS = [
  'Selected Variant',
  'Selected Alt Variant',
  'Selected Alt Variant Two',
  'Selected Alt Variant Three',
] as const;
const RARITIES: readonly Rarity[] = ['NORMAL', 'MAGIC', 'RARE', 'UNIQUE', 'RELIC'] as const;

const isMetadata = (line: string): boolean => {
  const key = /^([A-Za-z][A-Za-z0-9 ]*): /u.exec(line)?.[1];
  return ALT_QUALITY.test(line) || (key !== undefined && METADATA_KEYS.includes(key));
};

/**
 * PoB wraps a long mod after "you've" onto a second line, as the game does; the trade site words it as one line.
 * `Implicits: N` counts raw lines, so a join inside that block lowers N by one.
 */
const joinWrapped = (lines: readonly string[]): string[] => {
  const out: string[] = [];
  let markerAt = -1;
  let implicitsLeft = 0;
  let joined = 0;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? '';
    const marker = IMPLICITS.exec(line);
    if (marker !== null) {
      markerAt = out.length;
      implicitsLeft = Number(marker[1]);
      out.push(line);
      continue;
    }
    const inImplicits = implicitsLeft > 0;
    if (inImplicits) {
      implicitsLeft--;
    }
    while (line.endsWith("you've") && i + 1 < lines.length) {
      i++;
      line = `${line} ${lines[i] ?? ''}`;
      if (inImplicits && implicitsLeft > 0) {
        implicitsLeft--;
        joined++;
      }
    }
    out.push(line);
  }
  const marker = out[markerAt];
  if (joined > 0 && marker !== undefined) {
    out[markerAt] = `Implicits: ${String(Number(IMPLICITS.exec(marker)?.[1]) - joined)}`;
  }
  return out;
};

const longestLinkGroup = (sockets: string): number =>
  sockets
    .trim()
    .split(/\s+/u)
    .filter((group) => group !== '')
    .reduce((max, group) => Math.max(max, group.split('-').length), 0);

// A timeless jewel has up to three variant axes: a {variant:a,b} line survives when any axis selects one of them.
const selectedVariants = (text: string): ReadonlySet<number> => {
  const selected = new Set<number>();
  for (const key of VARIANT_KEYS) {
    const value = new RegExp(`^${key}: (\\d+)`, 'mu').exec(text)?.[1];
    if (value !== undefined) {
      selected.add(Number(value));
    }
  }
  return selected;
};

/** PoB's `{...}` tags removed: from each `{` to the next `}`; a `{` with no `}` after it stays. */
export const stripTags = (line: string): string => {
  let out = '';
  let at = 0;
  for (;;) {
    const open = line.indexOf('{', at);
    const close = open === -1 ? -1 : line.indexOf('}', open);
    if (close === -1) {
      return (out + line.slice(at)).trim();
    }
    out += line.slice(at, open);
    at = close + 1;
  }
};

const lastMatch = (lines: readonly string[], patterns: readonly RegExp[]): string | undefined =>
  lines
    .map((line) => patterns.map((re) => re.exec(line)?.[1]).find((v) => v !== undefined))
    .findLast((v) => v !== undefined);

const lastNumber = (lines: readonly string[], patterns: readonly RegExp[]): number | null => {
  const value = lastMatch(lines, patterns);
  return value === undefined ? null : Number(value);
};

type Visible = { readonly raw: string; readonly cleaned: string };

/** The body lines a reader sees: the Implicits marker kept, an unselected variant's line hidden from everything. */
const visibleLines = (lines: readonly string[], text: string): Visible[] => {
  const variants = selectedVariants(text);
  return lines
    .filter((line) => {
      const variant = /\{variant:([\d,]+)\}/u.exec(line)?.[1];
      return (
        variant === undefined ||
        variants.size === 0 ||
        variant.split(',').some((v) => variants.has(Number(v)))
      );
    })
    .map((raw) => ({ raw, cleaned: IMPLICITS.test(raw) ? raw : stripTags(raw) }));
};

/** The mod lines: after the Implicits marker when the item has one; flags, metadata and notes are no mods. */
const modsOf = (visible: readonly Visible[]): ModLine[] => {
  const markerAt = visible.findIndex((line) => IMPLICITS.test(line.raw));
  const implicitCount = Number(IMPLICITS.exec(visible[markerAt]?.raw ?? '')?.[1] ?? 0);
  const mods: ModLine[] = [];
  for (const { raw, cleaned } of visible.slice(markerAt + 1)) {
    if (
      IMPLICITS.test(raw) ||
      cleaned === '' ||
      FLAGS.includes(cleaned) ||
      isMetadata(cleaned) ||
      STATE_LINES.some((re) => re.test(cleaned)) ||
      // A PoB note carries a colour code; a real mod never does.
      holdsColourCode(cleaned)
    ) {
      continue;
    }
    const range = /\{range:([\d.]+)\}/u.exec(raw)?.[1];
    mods.push({
      text: cleaned,
      implicit: mods.length < implicitCount,
      fractured: raw.includes('{fractured}'),
      crafted: raw.includes('{crafted}'),
      ...(range === undefined ? {} : { fraction: Number(range) }),
    });
  }
  return mods;
};

/** An item's PoB text (Task 4's `PobItem.text`, tags kept) read into its header, mods and flags; never throws. */
export const parseItemText = (text: string): ParsedItem => {
  const lines = joinWrapped(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
  );
  const header = itemHeader(lines.join('\n'));
  // A rare or unique has a name and a base line; any other rarity one line.
  const body = ['RARE', 'UNIQUE', 'RELIC'].includes(header.rarity) ? 3 : 2;
  const visible = visibleLines(lines.slice(body), text);
  // Flags are read off every visible line, before the Implicits marker too (item level, quality, influences).
  const cleaned = visible.map((line) => line.cleaned);
  const sockets = lastMatch(cleaned, [/^Sockets: (.+)$/u]);
  return {
    rarity: RARITIES.find((r) => r === header.rarity) ?? 'NORMAL',
    name: header.name,
    baseType: header.baseType,
    mods: modsOf(visible),
    corrupted: cleaned.includes('Corrupted'),
    synthesised: cleaned.includes('Synthesised Item'),
    influences: cleaned.filter((line) => INFLUENCES.includes(line)),
    quality: lastNumber(cleaned, [/^Quality: \+?(\d+)%?$/u, ALT_QUALITY]),
    itemLevel: lastNumber(cleaned, [/^Item Level: (\d+)$/u]),
    links: sockets === undefined ? 0 : longestLinkGroup(sockets),
  };
};
