# The frozen golden output of the old extension

What the predecessor of this extension (never published) answered, offline, for every click target of its four recorded
builds. The files are never edited; a later difference is listed in `NOTES.md`.

provenance: written on 09.12.2026 from the capture run below over apps/browser-ext/test/fixtures/pobbin/

## Capture

- Input: line 1 of `../pobbin/build{1,2,3,4}.pob.txt` (`../pobbin/PROVENANCE.md`) and the stats list
  `build/game-data/sources/stats-fallback.json`. League `Standard` (it appears only in `url`).
- Settings: the defaults, also written into each golden file's `settings`.
- Two runs, and a run over the builds before the name replacement in `build1`, gave equal files.

| File                 | Entries | Slots | Tree sockets | Gems | Error entries | sha256                                                             |
| -------------------- | ------- | ----- | ------------ | ---- | ------------- | ------------------------------------------------------------------ |
| `build1.golden.json` | 327     | 136   | 26           | 165  | 8             | `53ce2f34c85b157197c1cb19c7550c52f7f9ff6ce5fd6c6e6c2003882fd37a89` |
| `build2.golden.json` | 702     | 173   | 71           | 458  | 0             | `186618022dd5efa2493f12241133fdcb43235d929f30d5486c9741873cdc5539` |
| `build3.golden.json` | 306     | 105   | 44           | 157  | 0             | `74cbfc3c8fd27418695fbe9fb6ba0cdf9331e06565b8b2ce1b6684438b092788` |
| `build4.golden.json` | 48      | 19    | 5            | 24   | 0             | `3b2f79732cb3078529016c070b89af3bd6f36ed960885e105709c9b7223bf083` |

## What a golden file holds

`{ provenance, build, league, settings, entries }` (`provenance` is the one-line source and date the extension's
fixture rule wants in every fixture file); each entry is `{ target, url, query, itemName, unmatched }`, `query` being the
parsed `q` parameter of `url`. A target the old code refused has `url`, `query` and `itemName` `null`, `unmatched` `[]`
and an `error` holding the old message.

- `slot`: every `<ItemSet>` (`setIndex`, `set` title) x every occupied slot of it, clicked by slot name with the page
  select `{ selected: set, options: every set title }`.
- `socket`: every `<Spec>` (`specIndex`, `spec` title) with allocated jewel sockets x each allocated socket, clicked as
  `{ socketIndex }` (gear sockets first, then the spec's sockets) with the spec's
  select. No `socketCount` is passed.
- `gem`: every skill set (`skillSetIndex`, `skillSet`) x every gem pobb.in renders for it (`gemIndex`, `gemCount`), with
  the skill-set select when the build has more than one set. Gems the page does not render (disabled gems, groups in a
  swap weapon, enchant-only groups, support-only groups outside a weapon) are no click target: 173 / 493 / 161 / 30
  gems in the XML (imbued supports included) against 165 / 458 / 157 / 24 rendered.
- The 8 error entries (all in `build1`): `"On Kill Monster Explosion"` (6) and `"Approaching Flames"` (2) `is granted by
an item, not a gem`. No target threw `Nothing to search for`.
- Every set, spec and skill-set select resolves to its own index, except in `build4`, which has one of each: there the
  old code ignores a one-option select and uses the active one, which is that same set.

No account or character name: the entries hold trade queries (stat ids, item names and bases, filters) only.
