# Recorded game data the extension builds from

Three recorded files; everything else the build reads is in `vendor/` or `packages/game-data`. `../sources.sha256.json`
lists each file's sha256, and `../sources-check.ts` refuses a build when one is absent or changed. The build asks the
network for nothing.

**Licence.** The item names, item texts, mod lines and stat lists below are game data, (c) Grinding Gear Games. They are
not covered by this repository's MIT licence, as the same data in `vendor/` is not. No text of a community wiki is here:
until 26.12.2026 the build read three files recorded from poewiki.net (CC BY-NC); `game-items.json` replaced them.

| File                  | Holds                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `game-items.json`     | each PoE1 base item: its class, its own text, the lines a search term must avoid                 |
| `stats-fallback.json` | the trade site's stat list, for a mod line APT's stat table misses (D-S33-6)                     |
| `noise-extra.json`    | 609 names of the trade site's item list no other source has, which a stash search must not match |

## `game-items.json`

Written by `scripts/gen-ext-items.mjs` on 26.12.2026 from eight raw files, their sha256 in the file's `_meta.raw`:

| Raw file                                                                             | Origin                                                                                                                                                             | What it gives                                                                                            |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `base_items`, `mods`, `essences`, `uniques` (`.min.json`)                            | the RePoE fork's PoE1 export of 23.12.2026, `https://repoe-fork.github.io/<file>` (exporter: MIT, Copyright (c) 2016 brather1ng)                                   | names, classes, directions, descriptions, implicits, essence effects, the picture id of each unique      |
| `BaseItemTypes`, `FlavourText`, `ClientStrings`, `ItemisedNecropolisPacks` (`.json`) | the tables of the installed PoE1 client (Steam build 26856720), read with `pathofexile-dat` 15.2.0 (config: `steam` = the game folder, `translations` = `English`) | flavour texts and whose they are, the help text under each item class, the effect of each allflame ember |

- `t` = the item's own text, printed word for word: a search term may come from it. `a` = avoid only.
- `classHelp` = what the client prints under every item of a class. The client does not link a string to a class: the
  table is `CLASS_HELP` in `scripts/lib/ext-items-record.mjs`.
- `uniqueFlavour` = the uniques PoB's `FlavourText.lua` does not hold.
- The build adds, from `vendor/pob1`, the uniques' lines and flavour and the tattoos' and runegrafts' effects, and from
  `vendor/apt` the names of the gem variants (`../items.ts`).

Record again after a patch that adds items: save the eight files in one folder, then
`node scripts/gen-ext-items.mjs <folder>`. It also renews the sha256.

Not in any source, so a stash search does not avoid them: the mod lines of unique maps, idols, sanctum relics, sentinels
and contracts (their names and flavour are in), and about 40 items the client no longer lists (Demigod's race prizes,
old unique jewels and maps).

## `stats-fallback.json`

The answer of `https://www.pathofexile.com/api/trade/data/stats`, the public list of searchable stats of GGG's trade
site, as recorded on 08.08.2026. A byte copy of the old extension's `test/fixtures/stats.json`.

## `noise-extra.json`

Derived on 10.12.2026 from the trade site's public item list (`api/trade/data/items`, recorded on 08.08.2026 by the old
extension): 309 captured beasts, 128 map and 15 chart names, 7 items, 145 map area ids. It is what the old extension's
word list held and this build did not make, de-duplicated, in UTF-16 order, one JSON string per line. The 145 bare numbers
stay in: 131 of their 2-12 character pieces (`10021`, `0021`) are in no universal line, so the universal `level: N` lines
do not cover them. `makeGameData` merges it into `noise-corpus.json` (lower-cased, trimmed, de-duplicated).

None of the files holds a CR byte, so the repo's `* text=auto eol=lf` keeps the committed bytes equal to the hashes.
