# The poe.ninja PoE1 economy page (S33 Task 11, A-S33-1)

provenance: recorded on the tenth of December 2026 from `https://poe.ninja/poe1/economy`, one navigation, read with
`evaluate_script` in the separate automation Chrome (not the user's profile); nothing was clicked, typed or saved.

| File                     | Source                                                                                           | What it holds                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `page-poe1-economy.html` | RECORDED 10.12.2026, `https://poe.ninja/poe1/economy`, routed to `/poe1/economy/covens/currency` | the league `<select id="League">`, the category sidebar `nav#openSidebar`, the toolbar, the breadcrumb |

What was trimmed and replaced:

- kept as rendered: `select#League` (no wrapper), `nav#openSidebar[aria-label="Sidebar"]` with its four groups and its 43 tab links, the toolbar `div._layout-cluster_hedo7_1` (the name filter input and the "Value Display" select), the
  breadcrumb `nav[aria-label="Breadcrumb"]`; the `<section>` around the toolbar is added to hold it;
- removed: scripts, styles, every `svg` and `img` (tab icons), the price table, the header, the ads and the footer;
- names: none on these nodes; nothing replaced.

What the recording shows:

- the bare `/poe1/economy` is routed by the page to `/poe1/economy/covens/currency`: the current league's slug is
  `covens`; every league value in the select is lower case `[a-z]` only (`covens`, `covenshc`, `standard`, `hardcore`,
  `allflame`, `ancestors`, `mirage`, `allflamehc`, `ancestorshc`, `miragehc`): no dot, no space, no upper case;
- the tab links are `a._link_1k148_1[href="/poe1/economy/<league>/<slug>"][title="<label>"]`, the current one with
  `active _active-link_1k148_21`; 43 slugs, every one `[a-z-]`, longest `enshrouding-crystals` (20);
- against `pts: src/lib/ninja.ts` `NINJA_TABS` (44): new on the site `corpses`, `viscera`, `threads`, `scrying-orbs`;
  gone from the site `djinn-coins`, `incubators`, `scarabs`, `memories`, `vials` (43 = 44 - 5 + 4).
  The site order: currency, fragments, wombgifts, runegrafts, allflame-embers, corpses, viscera, tattoos, omens,
  ducats, enshrouding-crystals, divination-cards, artifacts, oils, unique-weapons, unique-armours, unique-accessories,
  unique-flasks, unique-jewels, forbidden-jewels, shrine-belts, unique-tinctures, unique-relics, skill-gems,
  imbued-gems, cluster-jewels, maps, blighted-maps, blight-ravaged-maps, unique-maps, valdo-maps, delirium-orbs,
  invitations, astrolabes, threads, temples, scrying-orbs, base-types, flasks, fossils, resonators, beasts, essences;
- the old button anchor `input[placeholder="Filter by Name"]` matches nothing: the placeholder is now
  `Filter by name` (lower-case n), the input carries `data-search-shortcut="local"`; its grandparent is the toolbar
  cluster the old code inserted into.

# The recorded poe.ninja tabs (S33 Task 7, R16, AC14)

provenance: copied on 10.12.2026 from the old extension's `pts: test/fixtures/ninja/*.json` into apps/browser-ext/test/fixtures/ninja

The source: `pts:` = the checkout of the old extension, which is not public. The four files are
poe.ninja's PoE1 exchange overviews (`/poe1/api/economy/exchange/current/overview`) as the old extension recorded them;
no request to poe.ninja or any other site was made for this copy.

Each file gained one first line, `{"provenance": "...",`, because the extension's fixture rule
(`packages/config/fitness/browser-ext.ts`, S32 R18) wants a source and a date in every fixture file. Line 2 is the
source after its opening `{`, unchanged, so the source = `{` followed by line 2, and a reader ignores the `provenance`
member. The files are in `.prettierignore`: formatting would break the hash.

| File                    | Source                                           | Bytes  | sha256 of the source = of `{` + line 2                             |
| ----------------------- | ------------------------------------------------ | ------ | ------------------------------------------------------------------ |
| `oils.json`             | `pts: test/fixtures/ninja/oils.json`             | 7109   | `987063e0fae7d225bd8ed1ed18044063426d4bd19e1e29a233c989ddba2810e9` |
| `scarabs.json`          | `pts: test/fixtures/ninja/scarabs.json`          | 58479  | `2ac594f7dd91b47a6450e3ba9410bcdda3d7ace6a1f54c4378331f1c88b99c35` |
| `divination-cards.json` | `pts: test/fixtures/ninja/divination-cards.json` | 122632 | `90ee5f772c94ed8e083c9ac6232584870b90ce1497bc8d18e482932f10d28fe9` |
| `currency.json`         | `pts: test/fixtures/ninja/currency.json`         | 47491  | `0927a3ae7d48548a95a0d4a28049175c517747ca4c1810aa7e8bc2c734edfd8d` |

Nothing was scrubbed: an exchange overview carries item ids, names, image paths, prices and volumes, and no seller,
account or character name (checked on the copy: `core` holds the currency rates, `lines[]` hold `id`, `primaryValue`, volume and sparkline fields,
`items[]` hold `id`, `name`, `image`, `category`, `detailsId`).

`currency.json` has no test of its own in this task: Task 11 (the poe.ninja page) and the old `PRICE_TAGS` list read it.
