# Golden parity: accepted differences and what each golden entry guards (S33 Task 13, R5, AC4)

provenance: written on 10.12.2026 for apps/browser-ext/test/golden.test.ts from its runs over the four golden files of
this folder, the vendored `vendor/apt/renderer/public/data/en/stats.ndjson` (APT `038ff623`, "bump site ver",
30.11.2026) and the recorded fallback list `build/game-data/sources/stats-fallback.json` (the old extension's
`test/fixtures/stats.json`, see `CAPTURE.md`).

The golden files are never edited. `golden.test.ts` runs every one of the 1383 targets through the worker's pipeline
(decode, `resolveTarget`, `parseItemText`, `matchMods`, `queryItemOf`, `buildItemQuery` or `buildGemQuery`, `tradeUrl`)
with the built game data and the default settings, and compares the query JSON text (key order included), the url
text, the item name, the unmatched lines and the refusal. Every entry equals its golden except the ones below; the
test holds them as data (`ACCEPTED`) and checks both directions: a listed difference that disappears fails, and an
unlisted difference fails.

## Accepted differences

### The vendored stats table

The 5 rows of this table trace to one cause: the vendored stats table is newer than the old extension's slim copy and words some
stats differently from PoB's line, so the line falls to the recorded fallback list (GGG's older list), whose filters
follow the table's. Every row keeps the golden id and only moves its place in the "and" group, which the trade site
does not read. Line numbers are of the vendored `stats.ndjson`.

| Build | Entry | Target                                                                                                                                       | Old id (golden)                             | New id                           | Reason and evidence                                                                                                                                                                    | Live          |
| ----- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1     | 109   | Boots, item set 8 (Annihilation's Approach): "Grants Level 20 Approaching Flames Skill"                                                      | `stat_1943415243` first                     | `stat_1943415243` last (same id) | the newer table words it "Grants Level # Approaching Flames" under `explicit.effect_694876310` (line 5559); PoB's line keeps " Skill", so the fallback list matches it                 | id unchanged  |
| 1     | 125   | Boots, item set 9 (Annihilation's Approach): as build 1 #109                                                                                 | `stat_1943415243` first                     | `stat_1943415243` last           | as build 1 #109                                                                                                                                                                        | id unchanged  |
| 2     | 34    | Weapon 1, item set 3 (Dying Breath): "Nearby Enemies have 18% increased Effect of Curses on them", "Nearby allies gain 18% increased Damage" | `stat_443525707` 6th, `stat_3175679225` 7th | the same ids 7th and 8th         | the newer table words them "Enemies within 7.5 metres have ..." (line 5099) and "Allies within 7.5 metres gain ..." (line 3509); PoB keeps "Nearby", so the fallback list matches them | ids unchanged |
| 4     | 10    | Gloves, item set 1 (Havoc Clutches): "9% increased Rarity of Items found"                                                                    | `stat_3917489142` 4th                       | the same id 7th                  | the newer table words it "+#% to Item Rarity" (line 2380); PoB keeps "increased Rarity of Items found", so the fallback list matches it                                                | id unchanged  |

### Foulborn uniques

The 9 targets that are a Foulborn unique: build 1 #151, #158 (The Red Dream), build 2 #208, #214, #222 (The Blue
Dream), build 3 #40, #55 (The Pandemonius), #83, #85 (Romira's Banquet). The old extension searched PoB's decorated
name ("Foulborn The Red Dream"), which the trade site answers `400 Unknown item name` (S23 R14,
the query-language notes), so its tab was empty. The search carries the bare name and
`misc_filters.foulborn_item` true, as the price check does (`patches/apt/0012`); the toast keeps PoB's name. Found on
13.12.2026 on two live builds. `foulbornSearch` (`test/golden-builds.ts`) derives the expected query from the golden's.

### No longer accepted

No longer accepted: build 1 #75, #90, #106, #122 and build 2 #3 ("Socketed Gems are Supported by Level # <gem>"). The
newer table holds those wordings only under GGG's `indexable_support_*` ids, the "(Random Support Gem)" roll. The old
extension found live that `indexable_support_24` returns 3 listings (all Forbidden Shako rolls) while
`stat_749770518` returns 356 for the same Inspiration line on Bitterdream (`pts: src/lib/stat-db.ts:38-49`,
`test/stat-db.test.ts:163`). `matchMods` now searches the recorded list's first `stat_*` id of the same group and
wording for such a line (`fixedSupportId` in `src/lib/stats/match.ts`), so these five entries equal their golden again.
That rule also covers the old single override of `indexable_support_24`, which is deleted. It never fires on Forbidden
Shako or Replica Forbidden Shako, whose support line is that random roll (`RANDOM_SUPPORT_UNIQUES`, `match.ts`).

No longer accepted either: build 1 #97 (Silver Flask, "(20-30)% increased Rarity of Items found during Effect"). The
newer table words it "+#% to Item Rarity during Effect" and merges `stat_3251705960` and `stat_1740200922` under that
wording (line 2381), so PoB's line falls to the fallback list, which lists `stat_1740200922` first for the same text.
A fallback hit whose same-text ids the table merges under one wording now takes the id the table lists first
(`mergedFirstId`, `db.ts`), `stat_3251705960`, which is the golden's.

## Which golden entry guards which matcher rule

The rules `src/lib/stats/db.ts` keeps that only this test pins. "Shown by" is how the guard was found: a mutant run
(`mutation-kill.ps1` against `golden.test.ts`), or a probe that listed the golden lines each rule applies to.

| Rule (`db.ts`)                                                                                                                                                                                             | Golden entry                                                                                                                                                                                 | Shown by                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Group order: the line's own group first                                                                                                                                                                    | build 1 #90 (implicit "-2 to Level of Socketed Support Gems" takes `implicit.stat_4154259475`, the table also has the explicit id)                                                           | probe; reasoning over `pickId`          |
| Group order: the fixed order after the own group (`GROUP_ORDER`)                                                                                                                                           | none; pinned by `match.test.ts` "a group the line does not prefer falls through explicit, enchant, implicit in that order"                                                                   | mutant M1 survived here; red there      |
| Group override `stat_4079888060` -> enchant only                                                                                                                                                           | none in the golden files (its 25 golden filters are cluster-jewel implicits, enchant already); pinned by `match.test.ts` "stat_4079888060 searches its enchant id even for an explicit line" | mutant R2 red                           |
| Fixed support line: an `indexable_support_*` hit searches the recorded list's first `stat_*` id of the same group and wording (`fixedSupportId`, `match.ts`; replaces the `indexable_support_24` override) | build 1 #75, #90, #106, #122; build 2 #3 (Inspiration and five more supports); `match.test.ts` "a fixed support line the table knows only as a random-support indexable id ..."              | the test written first, red, then green |
| Id override `stat_308396001` -> `stat_1177358866`                                                                                                                                                          | build 2 #147 ("#% increased Movement Speed if you haven't been Hit Recently"; the newer table merges both ids, `stat_308396001` first)                                                       | golden filter search                    |
| Id override `stat_1866911844` -> `stat_749770518`                                                                                                                                                          | deleted as dead: the vendored table carries no `stat_1866911844`, and the fallback pass never applied overrides                                                                              | grep of `stats.ndjson`                  |
| Trigger cooldown: an 8 s roll is `stat_3079007202`                                                                                                                                                         | build 2 #20 (wand, "Trigger a Socketed Spell when you Use a Skill, with a 8 second Cooldown")                                                                                                | probe                                   |
| Trigger cooldown: a 4 s roll is `stat_1582781759` by `value.max`                                                                                                                                           | none in the golden files; pinned by `match.test.ts` "the trigger craft cooldown: ..."                                                                                                        | mutant R3 red                           |
| Alias "during Flask Effect"                                                                                                                                                                                | build 1 #50 (Granite Flask, "45% increased Armour during Flask effect")                                                                                                                      | probe                                   |
| Alias "Trigger a Socketed Spell when you Use a Skill"                                                                                                                                                      | build 2 #20                                                                                                                                                                                  | probe                                   |
| Alias "Spectres" -> "Raised Spectres"                                                                                                                                                                      | build 2 #43 (The Jinxed Juju)                                                                                                                                                                | probe                                   |
| Alias "Critical Strike Chance for Spells per Raised Spectre"                                                                                                                                               | build 2 #95                                                                                                                                                                                  | probe                                   |
| Alias "Area of Effect of Area Skills"                                                                                                                                                                      | build 2 #185 (Unending Hunger)                                                                                                                                                               | probe                                   |
| A matcher's trailing "\nPassage" dropped                                                                                                                                                                   | none in the golden files; pinned by `match.test.ts` "a matcher whose last line is Passage matches without it"                                                                                | mutant R4 red                           |
| A multi-line matcher also matched as one space-joined line                                                                                                                                                 | build 2 #199 (Fortress Covenant), build 3 #140 (Impossible Escape)                                                                                                                           | probe                                   |
| A literal matcher tried before its templated sibling                                                                                                                                                       | none in the golden files (build 2 #8 gets the same id either way); pinned by `match.test.ts` "a literal matcher wins over a templated sibling of the same folded wording"                    | mutant R5 red                           |

Query and resolver regressions: mutant M2 (the query's `type` before `name`) and mutant M3 (the resolver's socket
order without the uniques key) both turn this test red.
