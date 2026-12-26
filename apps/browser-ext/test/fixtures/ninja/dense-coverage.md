# poe.ninja tabs against the recorded PoE1 dense overview (S33 Task 1, AC13, D4)

The 44 economy tabs of the old extension (`pts: src/lib/ninja.ts:78-121`, `pts:` = the old extension) against the `type`s present in this repo's recorded PoE1 dense fixture
(`packages/contracts/fixtures/ninja-poe1/dense-overview.json`, S23). Written on 09.12.2026 from the two files, no
request made.

The fixture holds the types `Currency`, `DivinationCard`, `SkillGem`, `BaseType` and `Coffin` (no tab of the old
extension; 0 lines). **4 of 44 tabs are covered, 40 are not.**

| Tab (slug)           | `type`               | Old endpoint | `ninja.ts` line | In the dense fixture                                          |
| -------------------- | -------------------- | ------------ | --------------- | ------------------------------------------------------------- |
| currency             | `Currency`           | exchange     | 78              | covered: itemOverviews (3 lines), currencyOverviews (3 lines) |
| fragments            | `Fragment`           | exchange     | 79              | not covered                                                   |
| wombgifts            | `Wombgift`           | item         | 80              | not covered                                                   |
| runegrafts           | `Runegraft`          | exchange     | 81              | not covered                                                   |
| allflame-embers      | `AllflameEmber`      | exchange     | 82              | not covered                                                   |
| tattoos              | `Tattoo`             | exchange     | 83              | not covered                                                   |
| omens                | `Omen`               | exchange     | 84              | not covered                                                   |
| djinn-coins          | `DjinnCoin`          | exchange     | 85              | not covered                                                   |
| ducats               | `Ducat`              | exchange     | 86              | not covered                                                   |
| enshrouding-crystals | `EnshroudingCrystal` | exchange     | 87              | not covered                                                   |
| divination-cards     | `DivinationCard`     | exchange     | 88              | covered: itemOverviews (2 lines)                              |
| artifacts            | `Artifact`           | exchange     | 89              | not covered                                                   |
| oils                 | `Oil`                | exchange     | 90              | not covered                                                   |
| incubators           | `Incubator`          | item         | 91              | not covered                                                   |
| unique-weapons       | `UniqueWeapon`       | item         | 92              | not covered                                                   |
| unique-armours       | `UniqueArmour`       | item         | 93              | not covered                                                   |
| unique-accessories   | `UniqueAccessory`    | item         | 94              | not covered                                                   |
| unique-flasks        | `UniqueFlask`        | item         | 95              | not covered                                                   |
| unique-jewels        | `UniqueJewel`        | item         | 96              | not covered                                                   |
| forbidden-jewels     | `ForbiddenJewel`     | item         | 97              | not covered                                                   |
| shrine-belts         | `ShrineBelt`         | item         | 98              | not covered                                                   |
| unique-tinctures     | `UniqueTincture`     | item         | 99              | not covered                                                   |
| unique-relics        | `UniqueRelic`        | item         | 100             | not covered                                                   |
| skill-gems           | `SkillGem`           | item         | 101             | covered: itemOverviews (3 lines)                              |
| imbued-gems          | `ImbuedGem`          | item         | 102             | not covered                                                   |
| cluster-jewels       | `ClusterJewel`       | item         | 103             | not covered                                                   |
| maps                 | `Map`                | item         | 104             | not covered                                                   |
| blighted-maps        | `BlightedMap`        | item         | 105             | not covered                                                   |
| blight-ravaged-maps  | `BlightRavagedMap`   | item         | 106             | not covered                                                   |
| unique-maps          | `UniqueMap`          | item         | 107             | not covered                                                   |
| valdo-maps           | `ValdoMap`           | item         | 108             | not covered                                                   |
| delirium-orbs        | `DeliriumOrb`        | exchange     | 109             | not covered                                                   |
| invitations          | `Invitation`         | item         | 110             | not covered                                                   |
| scarabs              | `Scarab`             | exchange     | 111             | not covered                                                   |
| astrolabes           | `Astrolabe`          | exchange     | 112             | not covered                                                   |
| memories             | `Memory`             | item         | 113             | not covered                                                   |
| temples              | `IncursionTemple`    | item         | 114             | not covered                                                   |
| base-types           | `BaseType`           | item         | 115             | covered: itemOverviews (2 lines)                              |
| flasks               | `Flask`              | item         | 116             | not covered                                                   |
| fossils              | `Fossil`             | exchange     | 117             | not covered                                                   |
| resonators           | `Resonator`          | exchange     | 118             | not covered                                                   |
| beasts               | `Beast`              | item         | 119             | not covered                                                   |
| essences             | `Essence`            | exchange     | 120             | not covered                                                   |
| vials                | `Vial`               | item         | 121             | not covered                                                   |

## The live pass (13.12.2026)

Read once from the running daemon's own `GET /ninja/poe1/dense?league=Covens`: every `type` the tab table names
(`src/lib/ninja/tabs.ts`) is a block of the pass with lines. The four tabs new on the site have blocks too: `Corpse` (102 lines),
`Viscera` (729 lines, one per name and modifier), `Thread` (10) and `ScryingOrb` (100, named by the map the orb shows,
not by the item). Each Corpse and Thread line is its own name; 11 Viscera names have several lines (Coven Queen's
Crown from 20 to 168156 chaos) and 276 of its 333 modifiers sit on more than one name, so neither a name nor a modifier
alone finds one line: the tab has no rule. `Scarab`, `Incubator`, `Vial`, `Memory`, `DjinnCoin`, `Coffin`, `KalguuranRune`, `UniqueIdol` and
`ScourgedMap` are there with no line.

## The recorded fixture

"Covered" means only that the fixture holds an overview of that `type`; the fixture is trimmed (2-3 lines per type), so
it proves the shape, not the tab's full price list.
