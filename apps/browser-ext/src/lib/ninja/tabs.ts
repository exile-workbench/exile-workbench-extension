// S33 R13, R14: the poe.ninja PoE1 economy tabs as the recorded page lists them (test/fixtures/ninja/PROVENANCE.md, 10.12.2026), each with its category rule: the daemon's dense block type that prices it and the bundled item-db classes that name it; the economy path and the site's league slug rule.

/** A tab's category rule; a tab with neither member has no rule, and its button is disabled. */
type TabRule = {
  readonly label: string;
  /** The `type` of the daemon's dense block (`pts: src/lib/ninja.ts:77-122`); absent: the pass never prices it. */
  readonly dense?: string;
  /** Item-db classes whose every item belongs to this tab alone: the names of an unpriced tab. */
  readonly classes?: readonly string[];
};

/**
 * The 43 tabs of the recorded sidebar in its order. `dense` is the old extension's overview `type` for the 39 tabs it
 * knew, and for Corpses and Threads, new on the site, the type the live pass holds (13.12.2026, dense-coverage.md).
 * Viscera have no rule: one name is worth 20 or 168156 chaos by its modifier, most modifiers sit on several names, and
 * a paste cannot ask for a name and a modifier together. Scrying orbs have none: the pass names the map an orb shows ("Desert Spring"), and no copied orb's text is recorded
 * yet to prove the item prints it. `classes` only where one item-db class is the tab exactly
 * (`build/game-data/sources/game-items.json`: `DivinationCard` 470, `ItemisedCorpse` 114).
 */
export const NINJA_TABS = {
  currency: { label: 'Currency', dense: 'Currency' },
  fragments: { label: 'Fragments', dense: 'Fragment' },
  wombgifts: { label: 'Wombgifts', dense: 'Wombgift' },
  runegrafts: { label: 'Runegrafts', dense: 'Runegraft' },
  'allflame-embers': { label: 'Allflame Embers', dense: 'AllflameEmber' },
  corpses: { label: 'Corpses', dense: 'Corpse', classes: ['ItemisedCorpse'] },
  viscera: { label: 'Viscera' },
  tattoos: { label: 'Tattoos', dense: 'Tattoo' },
  omens: { label: 'Omens', dense: 'Omen' },
  ducats: { label: 'Ducats', dense: 'Ducat' },
  'enshrouding-crystals': { label: 'Enshrouding Crystals', dense: 'EnshroudingCrystal' },
  'divination-cards': {
    label: 'Divination Cards',
    dense: 'DivinationCard',
    classes: ['DivinationCard'],
  },
  artifacts: { label: 'Artifacts', dense: 'Artifact' },
  oils: { label: 'Oils', dense: 'Oil' },
  'unique-weapons': { label: 'Unique Weapons', dense: 'UniqueWeapon' },
  'unique-armours': { label: 'Unique Armours', dense: 'UniqueArmour' },
  'unique-accessories': { label: 'Unique Accessories', dense: 'UniqueAccessory' },
  'unique-flasks': { label: 'Unique Flasks', dense: 'UniqueFlask' },
  'unique-jewels': { label: 'Unique Jewels', dense: 'UniqueJewel' },
  'forbidden-jewels': { label: 'Forbidden Jewels', dense: 'ForbiddenJewel' },
  'shrine-belts': { label: 'Shrine Belts', dense: 'ShrineBelt' },
  'unique-tinctures': { label: 'Unique Tinctures', dense: 'UniqueTincture' },
  'unique-relics': { label: 'Unique Relics', dense: 'UniqueRelic' },
  'skill-gems': { label: 'Skill Gems', dense: 'SkillGem' },
  'imbued-gems': { label: 'Imbued Gems', dense: 'ImbuedGem' },
  'cluster-jewels': { label: 'Cluster Jewels', dense: 'ClusterJewel' },
  maps: { label: 'Maps', dense: 'Map' },
  'blighted-maps': { label: 'Blighted Maps', dense: 'BlightedMap' },
  'blight-ravaged-maps': { label: 'Blight-ravaged Maps', dense: 'BlightRavagedMap' },
  'unique-maps': { label: 'Unique Maps', dense: 'UniqueMap' },
  'valdo-maps': { label: 'Valdo Maps', dense: 'ValdoMap' },
  'delirium-orbs': { label: 'Delirium Orbs', dense: 'DeliriumOrb' },
  invitations: { label: 'Invitations', dense: 'Invitation' },
  astrolabes: { label: 'Astrolabes', dense: 'Astrolabe' },
  threads: { label: 'Threads', dense: 'Thread' },
  temples: { label: 'Temples', dense: 'IncursionTemple' },
  'scrying-orbs': { label: 'Scrying Orbs' },
  'base-types': { label: 'Base Types', dense: 'BaseType' },
  flasks: { label: 'Flasks', dense: 'Flask' },
  fossils: { label: 'Fossils', dense: 'Fossil' },
  resonators: { label: 'Resonators', dense: 'Resonator' },
  beasts: { label: 'Beasts', dense: 'Beast' },
  essences: { label: 'Essences', dense: 'Essence' },
} as const satisfies Readonly<Record<string, TabRule>>;

/** The tab's rule, or null for a slug the recorded page does not list or a tab with no rule. */
export const tabRule = (slug: string): TabRule | null => {
  const rules: Readonly<Record<string, TabRule>> = NINJA_TABS;
  const rule = Object.hasOwn(rules, slug) ? rules[slug] : undefined;
  return rule !== undefined && (rule.dense !== undefined || rule.classes !== undefined)
    ? rule
    : null;
};

/** An economy page's league slug and tab: `/poe1/economy/<league>/<tab>`, item pages below a tab included. */
export type EconomyPath = { readonly leagueSlug: string; readonly tab: string };

export const economyPathOf = (pathname: string): EconomyPath | null => {
  const [, game, economy, leagueSlug, tab] = pathname.split('/');
  const segment = /^[a-z0-9-]{1,32}$/u;
  return game === 'poe1' &&
    economy === 'economy' &&
    leagueSlug !== undefined &&
    /^[a-z0-9]{1,64}$/u.test(leagueSlug) &&
    tab !== undefined &&
    segment.test(tab)
    ? { leagueSlug, tab }
    : null;
};

// The recorded select: "Covens" -> covens, "Hardcore Covens" -> covenshc, "HC Allflame" -> allflamehc, "Hardcore" ->
// hardcore, "Standard" -> standard: letters lower-cased, a Hardcore or HC prefix moved to an `hc` suffix.
const HARDCORE_PREFIX = /^(?:hardcore|hc)\s+(?=\S)/iu;

/** The site's URL slug of a league name (the rule read off the recorded league select). */
export const leagueSlugOf = (league: string): string => {
  const hardcore = HARDCORE_PREFIX.test(league);
  const letters = league
    .replace(HARDCORE_PREFIX, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/gu, '');
  return hardcore ? `${letters}hc` : letters;
};
