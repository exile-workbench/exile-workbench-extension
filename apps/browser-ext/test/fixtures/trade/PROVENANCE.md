# The trade page filter toggle (S32 R15, R18, AC16)

provenance: hand-written on 09.12.2026; no request to a GGG host was made, and no GGG markup, asset or script is kept
(`ADR-0009:58`).

| File               | Source                   | What it holds                                                                                                                                                 |
| ------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toggle-poe1.html` | hand-written, 09.12.2026 | the PoE1 trade page's filter toggle, `button.toggle-search-btn` reading "Show Filters" (the selector from `pts: src/content-trade.ts:26-33`), not a recording |
| `toggle-poe2.html` | hand-written, 09.12.2026 | PoE2 markup unrecorded: live read owed, A-S32-7. Until then a copy of the PoE1 toggle, so the PoE2 cases run against the PoE1 selector                        |

The live read owed: one read of the public `https://www.pathofexile.com/trade2` page, trimmed to the markup around the
filter toggle, replaces `toggle-poe2.html` and its selector in `src/pages/trade/selectors.ts`.
