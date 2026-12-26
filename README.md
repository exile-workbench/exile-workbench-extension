# Exile Workbench extension

A Chrome extension for **Path of Exile 1 and 2**: click an item on [pobb.in](https://pobb.in) and its trade search opens in a new tab.

![A made-up build on pobb.in: a click on a ring opened a trade search with the ring's four lines as minimum values](media/click-to-trade.png)

The page is drawn with a made-up build; the search on the right and the note in the corner are the extension's own.

- A middle click on an item, a jewel or a gem opens the search next to the build. Another mouse button can be set.
- The note names the item, and every line of it that the search leaves out.
- The popup sets how strict the search is: all lines or a part of them, the item's values as the minimum, corrupted, influences, links,
  item level, quality.

## Install

There is no release yet: you build it. You need Windows, [Git](https://git-scm.com), [Node.js 24](https://nodejs.org) and [pnpm](https://pnpm.io). In PowerShell:

```powershell
git clone https://github.com/exile-workbench/exile-workbench-extension.git
cd exile-workbench-extension
pnpm install --frozen-lockfile
pnpm --filter @exile-workbench/browser-ext build
```

Then open `chrome://extensions`, turn on Developer mode, press "Load unpacked" and take the folder `apps\browser-ext\.output\chrome-mv3`.
It takes the current league by itself; the popup behind its icon lets you pick another.

## Alone and with Exile Workbench

[Exile Workbench](https://github.com/exile-workbench/exile-workbench) is the toolkit this extension comes from: a price overlay, sales and
stash pages, and Path of Building for AI assistants. The extension works without it.

|                                                                                         | Alone                         | Paired with Exile Workbench |
| --------------------------------------------------------------------------------------- | ----------------------------- | --------------------------- |
| A click on pobb.in opens the trade search, PoE1 and PoE2                                | yes                           | yes                         |
| League                                                                                  | the current one, or your pick | the one set in the program  |
| Searches are counted against the trade site's limits, together with the program's own   | no                            | yes                         |
| "Create Filter" on poe.ninja's PoE1 economy: a stash search for the items above a price | no, it needs a pairing        | yes                         |

To pair: open the About page of the program's Hub in the same browser, press "Pair the browser extension", and confirm it in the extension's popup.

## What it can see

It runs on pobb.in, poe.ninja and the trade site, and talks to Exile Workbench on your own PC. It reads the build you clicked in, and on the trade
site only the rate limits in the answers to your own searches. Unpaired, it also asks the trade site for the list of leagues, at most once a day. There is no account and no telemetry.

## Development

It is developed in [Exile Workbench](https://github.com/exile-workbench/exile-workbench), and this repository is published from there.
Issues are welcome here. A pull request too: the change is taken into the main repository and comes back with the next publication.

## Licence

MIT, see [`LICENSE`](LICENSE). The item and modifier tables come from Awakened PoE Trade, Exiled Exchange 2 and Path of Building; each with its licence is in
[`THIRD_PARTY.md`](THIRD_PARTY.md).

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games, pobb.in or poe.ninja.
