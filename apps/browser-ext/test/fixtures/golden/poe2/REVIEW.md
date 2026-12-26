# The PoE2 golden file, reviewed by hand (S33 R12, AC11, D1)

provenance: captured on 10.12.2026 by apps/browser-ext/src/lib/pob/poe2.test.ts's pipeline (this branch's code)

(the test runs the pipeline over `../../pobbin/poe2/build-poe2.pob.txt`, default settings, league `Standard`), so
`build-poe2.golden.json` is a regression pin, not an oracle: no older PoE2 behaviour exists to copy. The evidence for
each query shape is below; what the vendored data cannot show is marked **not verified live**: the user clicks those
in the real game.

Data: `vendor/ee2` at `0b6b65cb` (`renderer/public/data/en/stats.ndjson`, line numbers below are 1-based lines of
that file). Reference for the trade2 body: EE2's `createTradeRequest`
(`vendor/ee2/renderer/src/web/price-check/trade/pathofexile-trade.ts:571-` ) and its stat filters
(`renderer/src/web/price-check/filters/create-stat-filters.ts`).

## Per query shape

Every item query has `status.option` = the `listingMode` setting (`securable` by default), one `and` stat group,
`sort.price` `asc`, and the URL `https://www.pathofexile.com/trade2/search/poe2/Standard?q=<json>`.

### A rare with explicit mods: Helmet "Carrion Salvation", Ancestral Tiara (entry 1)

Item text (PoB2, tags kept): `Sockets: S S`, `Rune: Soul Core of Zalatl` x2, `Implicits: 1`,
`{enchant}{rune}6% increased maximum Mana`, `+70 to maximum Energy Shield`, `+142 to maximum Mana`,
`98% increased Energy Shield`, `+42% to Cold Resistance`, `+42% to Lightning Resistance`, `+39% to Fire Resistance`,
`Corrupted`.

Query: `type` "Ancestral Tiara", `type_filters.rarity` nonunique, `misc_filters.corrupted` true.

| Line                             | Filter                                                 | stats.ndjson                                                                                                   |
| -------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| +70 to maximum Energy Shield     | `explicit.stat_4052037485` min 70                      | line 2489, `select` test `ARMOUR`: `local_energy_shield` (the helmet is armour; the global twin is 3489782002) |
| +142 to maximum Mana             | `explicit.stat_1050105434` min 142                     | line 110, "# to maximum Mana"                                                                                  |
| 98% increased Energy Shield      | `explicit.stat_4015621042` min 98                      | line 345, `local_energy_shield_+%`                                                                             |
| +42% to Cold Resistance          | `explicit.stat_4220027924` min 42                      | line 705                                                                                                       |
| +42% to Lightning Resistance     | `explicit.stat_1671376347` min 42                      | line 720                                                                                                       |
| +39% to Fire Resistance          | `explicit.stat_3372524247` min 39                      | line 711                                                                                                       |
| 6% increased maximum Mana (rune) | none: a socketed rune's line is never searched (below) | -                                                                                                              |

### A rune-socketed item: Weapon 1 "Oblivion Pole", Roaring Staff (entry 0); Gloves "Dread Claw" (entry 3)

The staff's `{enchant}{rune}` lines (20% of Damage as Extra Fire, +1 to Level of all Spell Skills) and the
`Grants Skill: Level 18 Unleash` line are left out; its six explicits map: 220% increased Fire Damage ->
`explicit.stat_3962278098` (line 373), Gain 60% of Damage as Extra Fire Damage -> `explicit.stat_3015669065`
(line 1422), the desecrated (4-5)% increased Spell Damage per 100 maximum Mana -> `explicit.stat_1850249186` min 5
(line 526; PoB's range 0.5 of 4-5 rounds half up to 5), +7 to Level of all Fire Spell Skills ->
`explicit.stat_591105508` (line 68), 58% increased Critical Spell Damage Bonus -> `explicit.stat_274716455` (line 288),
105% increased Critical Hit Chance for Spells -> `explicit.stat_737908626` (line 286). The gloves' rune lines are left
out the same way; their 60% increased effect of Socketed Augment Items -> `explicit.stat_2081918629` (line 587).

### A unique: Body Armour "Atziri's Splendour", Sacrificial Regalia (entry 2); Ring 2 "Kalandra's Touch" (entry 7)

Query: `name` "Atziri's Splendour", `type` "Sacrificial Regalia", `misc_filters.corrupted` true, no rarity filter.
Implicits: 15% increased maximum Mana -> `implicit.stat_2748665614` (line 593). +1 to Level of all Corrupted Skill
Gems -> `implicit.stat_2251279027` (line 63): PoB2 counts it among the implicits (`Implicits: 2` counts the unmatched
"+1 to maximum Mana per 2 Item Energy Shield on Equipped Helmet" and the Mana line, so this line is the first explicit
in PoB's text) and EE2 lists no explicit id for it, so the group order falls to `implicit`: **not verified live**.
Explicits: Only Soul Cores can be Socketed in this item -> `explicit.stat_250458861` (line 2074, no value), Has no
Attribute Requirements -> `explicit.stat_2739148464` (line 1724), +17% to all Elemental Resistances ->
`explicit.stat_2901986750` (line 731), +174 to maximum Energy Shield -> `explicit.stat_4052037485` (line 2489, armour),
the Soul Core line -> `explicit.stat_3773763721` (line 2365), 176% increased Armour and Energy Shield ->
`explicit.stat_3321629045` (line 215). Unmatched: "+1 to maximum Mana per 2 Item Energy Shield on Equipped Helmet"
(no EE2 matcher). Kalandra's Touch: `name` + `type` "Ring", Reflects opposite Ring -> `explicit.stat_746505085`
(line 2160).

### A jewel: socket 3 "Behemoth Creed", Sapphire (entry 12)

Query: `type` "Sapphire", nonunique, corrupted. 12% increased Ignite Magnitude -> `explicit.stat_3791899485`
(line 397), 6% increased Area of Effect -> `explicit.stat_280731498` (line 209), Damaging Ailments deal damage 7%
faster -> `explicit.stat_538241406` (line 1276), 13% increased Critical Hit Chance -> `explicit.stat_587431675`
(line 283), Recover 2% of maximum Mana on Kill -> `explicit.stat_1604736568` (line 2502). No PoE1 jewel pool applies
(`POE2_STAT_RULES.jewelFamily` is null). Socket order on the page (8 sockets: three unique Diamonds, then five
Sapphires) is PoE1's rule (uniques first, then base, then name); the page's alts agree, the Sapphires' order among
themselves is by name and **not verified live** (the page shows no name).

Unique jewels: Megalomaniac and Prism of Belief search by name only: their "Allocates #" and "+# to Level of all #
Skills" lines are option stats on trade2 (`trade.option` in EE2, searched as `value.option`), which this search does
not build: they are left out of the PoE2 table and land in `unmatched`. Megalomaniac's two flavour lines are not in
`unmatched`: PoB2's own flavour table (`vendor/pob2/src/Data/FlavourText.lua`, entry `FourUniqueJewel4`) names them,
and the PoB2 text cut drops them (review T4). The Adorned's (0-75)% line -> `explicit.stat_3128077011` min 61.

### A skill gem: Flameblast (gem 0); a support gem: Atziri's Impatience (gem 1)

Query: `type` "Flameblast", `misc_filters.gem_level` min 21, `type_filters.quality` min 20 (EE2 puts gem level in
`misc_filters` and quality in `type_filters`, `pathofexile-trade.ts:686-743`). Support: `type` "Atziri's Impatience"
(EE2's items.ndjson names it without " Support", namespace `GEM`, category "Support Skill Gem"), gem level min 1, no
quality (0). Every gem entry's `itemName` is its query `type`, with no PoE1 " Support" suffix (review T3: 11 support
gem entries changed, e.g. "Atziri's Impatience Support" -> "Atziri's Impatience"). Whether a cut skill gem at level
21 has listings is **not verified live**.

### A charm or flask

The recorded build has none (no flask, no charm; PoB2's slots "Flask 1", "Flask 2", "Charm 1"-"Charm 3" are empty).
Two live builds (13.12.2026, `../../pobbin/poe2/PROVENANCE.md`) show pobb.in's classes: `flask1` is "Flask 1", `flask2`
to `flask4` are "Charm 1" to "Charm 3", `flask5` is "Flask 2" (`pages/pobbin/targets.ts`). They search with the
magic-base rule over EE2's 18 flasks and 12 charms. A PoE2 click on an `img.item` of any other class answers "this PoE2
item slot is not supported yet: nothing was searched".

## Differences from EE2's `createTradeRequest`, each with its reason

1. Stat values: EE2 widens a roll by its `searchStatRange` percent; this search puts the build's own roll as `min`
   (the PoE1 extension's `useItemValues`, one setting for both games).
2. Socketed runes and soul cores: EE2 makes `rune.*` filters (hidden on uniques); this search never searches them: a
   rune is swapped freely, so asking for the build's runes would hide every listing with other runes.
3. Option stats ("Allocates #", "+# to Level of all # Skills"): EE2 sends `value.option`; here they are unmatched
   (the PoE1 table carries pipe option ids, not this shape; refused rather than sent as a wrong `min`).
4. `mirrored`/`sanctified` false for non-uniques: EE2 sets both by default; this search does not: the build's own
   item may be sanctified (Ring 1 and the Amulet here are), and the filter is a market preference, not the item.
5. `corrupted`: EE2 sends it only as false or exact; this search sends true when the item is corrupted and
   `matchCorrupted` is on (the PoE1 setting, one setting for both games).
6. Fractured, desecrated, crafted lines search as `explicit` (EE2 does the same for an item that can no longer be
   modified); `fractured` only with `matchFractured`.
7. No `equipment_filters` (armour, evasion, energy shield, rune sockets) and no pseudo totals: the PoE1 search had
   none either; the mods already pin the item.
8. No `category` filter: the base type is searched, as EE2's exact search does.

## Not verified live (for the user)

- every URL opens on the trade2 site with the filters shown (the `?q=` form is the site's, `packages/trade/src/client/paths.ts:10` is the API's);
- `type_filters.ilvl` / `type_filters.quality` and `misc_filters.gem_level` / `misc_filters.corrupted` as the URL's `q` accepts them;
- skill and support gems by name as `type` (Flameblast level 21 quality 20; Atziri's Impatience);
- Atziri's Splendour's "+1 to Level of all Corrupted Skill Gems" as an implicit id;
- the Sapphires' socket order among themselves.
