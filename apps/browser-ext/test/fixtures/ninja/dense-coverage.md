# poe.ninja tabs in the daemon's PoE1 dense pass

provenance: read on 13.12.2026 from the running daemon's own `GET /ninja/poe1/dense?league=Covens`, once; the tabs are those of apps/browser-ext/src/lib/ninja/tabs.ts

Every `type` the tab table names
(`src/lib/ninja/tabs.ts`) is a block of the pass with lines. The four tabs new on the site have blocks too: `Corpse` (102 lines),
`Viscera` (729 lines, one per name and modifier), `Thread` (10) and `ScryingOrb` (100, named by the map the orb shows,
not by the item). Each Corpse and Thread line is its own name; 11 Viscera names have several lines (Coven Queen's
Crown from 20 to 168156 chaos) and 276 of its 333 modifiers sit on more than one name, so neither a name nor a modifier
alone finds one line: the tab has no rule. `Scarab`, `Incubator`, `Vial`, `Memory`, `DjinnCoin`, `Coffin`, `KalguuranRune`, `UniqueIdol` and
`ScourgedMap` are there with no line.
