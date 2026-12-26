# The frozen golden output of the old extension (S33 Task 1, R5)

These four files are the parity oracle of S33 (Task 13): what the old extension's own code answered, offline, for every
click target of its four recorded builds. They are never edited; a later difference is listed in `NOTES.md` (Task 13).

provenance: written on 09.12.2026 from the capture run below over apps/browser-ext/test/fixtures/pobbin/

## Capture

- Date: the ninth of December 2026; node v24.22.1; esbuild 0.28.0, taken from Exile Workbench's
  `node_modules/.pnpm/esbuild@0.28.0` (already installed; nothing installed or built inside the old repo).
- Old code: `pts:` = the checkout of the old extension, which is not public; its working tree was clean before and after (`git status --short` printed nothing both times).
- Bundled from a scratch folder outside both repos, the way `pts: scripts/sweep.mjs:15-30` does: an entry re-exporting
  `pts: src/lib/{search,gem-search,pob-xml,pob-decode,settings}.ts`, esbuild with `bundle: true`, `format: 'esm'`,
  `platform: 'node'`. The old source never enters this repo (CR24).
- Input: line 1 of `../pobbin/build{1,2,3,4}.pob.txt` (`../pobbin/PROVENANCE.md`). Stats list: `pts: test/fixtures/stats.json`, the
  same bytes as `build/game-data/sources/stats-fallback.json`. League `Standard` (it appears only in `url`).
- Settings: `resolveSettings(undefined)`, the old defaults, also written into each golden file's `settings`:
  `{"clickBind":"mouse1","listingMode":"securable","listedRecency":"any","searchMode":"and","useItemValues":true,"matchCorrupted":true,"matchInfluence":true,"matchFractured":false,"rarityNonUnique":true,"magicBaseType":"flasks","minLinks":true,"minItemLevel":false,"minQuality":false,"autoExpandFilters":true}`.
- No network: the old functions read only the local build code and the stats list; no target needed a request.

Commands (PowerShell; `<s>` = the scratch folder holding the three scripts at the end of this file, whose
`<home>` is the user's profile folder):

```text
node <s>\t1-copy-builds.mjs <s>\scrubbed --scrub
node <s>\t1-capture.mjs <s>\scrubbed <s>\golden-a
node <s>\t1-capture.mjs <s>\scrubbed <s>\golden-b
node <s>\t1-copy-builds.mjs <s>\orig
node <s>\t1-capture.mjs <s>\orig <s>\golden-orig
node <s>\t1-count.mjs <s>\scrubbed <s>\golden-a
```

`golden-a` was copied here. Determinism: `golden-a`, `golden-b` (a second run) and `golden-orig` (captured from the
unscrubbed original builds) have equal sha256 for each build, so the name replacement in `build1` changed no output.
An earlier run without the `provenance` field gave entries equal to these.

| File                 | Entries | Slots | Tree sockets | Gems | Error entries | sha256                                                             |
| -------------------- | ------- | ----- | ------------ | ---- | ------------- | ------------------------------------------------------------------ |
| `build1.golden.json` | 327     | 136   | 26           | 165  | 8             | `53ce2f34c85b157197c1cb19c7550c52f7f9ff6ce5fd6c6e6c2003882fd37a89` |
| `build2.golden.json` | 702     | 173   | 71           | 458  | 0             | `186618022dd5efa2493f12241133fdcb43235d929f30d5486c9741873cdc5539` |
| `build3.golden.json` | 306     | 105   | 44           | 157  | 0             | `74cbfc3c8fd27418695fbe9fb6ba0cdf9331e06565b8b2ce1b6684438b092788` |
| `build4.golden.json` | 48      | 19    | 5            | 24   | 0             | `3b2f79732cb3078529016c070b89af3bd6f36ed960885e105709c9b7223bf083` |

`t1-count.mjs` counts the targets from each build's XML with its own code (not the old lib) and printed `EQUAL` for all
four builds; a control copy with one entry removed from `build4` printed `DIFFERENT` and exited 1.

## What a golden file holds

`{ provenance, build, league, settings, entries }` (`provenance` is the one-line source and date the extension's
fixture rule wants in every fixture file); each entry is `{ target, url, query, itemName, unmatched }`, `query` being the
parsed `q` parameter of `url`. A target the old code refused has `url`, `query` and `itemName` `null`, `unmatched` `[]`
and an `error` holding the old message.

- `slot`: every `<ItemSet>` (`setIndex`, `set` title) x every occupied slot of it, clicked by slot name with the page
  select `{ selected: set, options: every set title }`.
- `socket`: every `<Spec>` (`specIndex`, `spec` title) with allocated jewel sockets x each allocated socket, clicked as
  `{ socketIndex }` (gear sockets first, then the spec's sockets: the old `resolveSocketItems` order) with the spec's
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

## The scripts

`t1-copy-builds.mjs`:

```text
// S33 Task 1: copies the old extension's four recorded builds as build1..4.pob.txt.
// Usage: node t1-copy-builds.mjs <out dir> [--scrub]
// --scrub re-encodes build1 with its author's account name replaced (the only name the four builds carry,
// found by t1-names.mjs); line 1 of the other three is a byte copy. Without --scrub: plain byte copies of all four.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const FX = '<old>/test/fixtures';
const SOURCES = ['build.pob.txt', 'build2.pob.txt', 'build3.pob.txt', 'build4.pob.txt'];
// Patterns, not the name itself, so this script (quoted in CAPTURE.md) carries no name either.
const REPLACE = [
  [/view-profile\/[^/"<\s]+\//g, 'view-profile/AccountName-0000/'],
  [/(Website ---&gt;\^7 )[A-Za-z]+\.net/g, '$1author-site.example'],
];
const [outDir, flag] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

// Line 1 = the build code; line 2 = the provenance line the repo's fixture rule wants in every fixture file
// (packages/config/fitness/browser-ext.ts). Readers take line 1 only.
const provenance = (src) =>
  `provenance: line 1 is pts: test/fixtures/${src} (the old extension), copied on 09.12.2026; sha256 and changes in apps/browser-ext/test/fixtures/pobbin/PROVENANCE.md\n`;

for (const [i, src] of SOURCES.entries()) {
  const bytes = readFileSync(join(FX, src));
  const out = join(outDir, `build${i + 1}.pob.txt`);
  if (flag !== '--scrub' || i !== 0) {
    writeFileSync(out, flag === '--scrub' ? Buffer.concat([bytes, Buffer.from(`\n${provenance(src)}`)]) : bytes);
    continue;
  }
  const code = bytes.toString('utf8');
  let xml = inflateSync(Buffer.from(code.trim().replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
  for (const [from, to] of REPLACE) {
    if ((xml.match(from) ?? []).length !== 1) throw new Error(`expected exactly one ${from}`);
    xml = xml.replace(from, to);
  }
  // Same alphabet as the original (URL-safe, padded), deflate level 9.
  const encoded = deflateSync(Buffer.from(xml, 'utf8'), { level: 9 }).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  writeFileSync(out, `${encoded}\n${provenance(src)}`);
}
```

`t1-capture.mjs`:

```text
// S33 Task 1: freezes the old extension's search output per click target of its four recorded builds.
// Usage: node t1-capture.mjs <dir with build1..4.pob.txt> <out dir>
// Bundles pts: src/lib/{search,gem-search,pob-xml,pob-decode,settings}.ts the way pts: scripts/sweep.mjs:15-30 does,
// with esbuild from Exile Workbench's node_modules; nothing is written inside the old repo.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PTS = '<old>';
const ESBUILD = '<home>/Desktop/Projects/exile-workbench/node_modules/.pnpm/esbuild@0.28.0/node_modules/esbuild';
const LEAGUE = 'Standard';
const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) throw new Error('usage: t1-capture.mjs <in dir> <out dir>');

const { build, version } = createRequire(import.meta.url)(ESBUILD);
const work = join(import.meta.dirname, 'bundle');
mkdirSync(work, { recursive: true });
mkdirSync(outDir, { recursive: true });
const entry = join(work, 'entry.ts');
writeFileSync(
  entry,
  ['search', 'gem-search', 'pob-xml', 'pob-decode', 'settings']
    .map((f) => `export * from ${JSON.stringify(`${PTS}/src/lib/${f}.ts`)};`)
    .join('\n'),
);
const bundle = join(work, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const lib = await import(pathToFileURL(bundle).href);
const { parsePobXml, decodePobCode, buildSearchFromRaw, resolveSocketItems, resolveSettings, parsePobSkills, renderedGems, buildGemSearchFromRaw } = lib;

const stats = JSON.parse(readFileSync(`${PTS}/test/fixtures/stats.json`, 'utf8'));
const settings = resolveSettings(undefined);

async function entryOf(target, run) {
  try {
    const r = await run();
    const query = JSON.parse(new URL(r.url).searchParams.get('q'));
    return { target, url: r.url, query, itemName: r.itemName, unmatched: r.unmatched };
  } catch (e) {
    return { target, url: null, query: null, itemName: null, unmatched: [], error: e instanceof Error ? e.message : String(e) };
  }
}

const summary = [];
for (let n = 1; n <= 4; n++) {
  const file = `build${n}.pob.txt`;
  // Line 1 is the build code (line 2 of a repo copy is its provenance line).
  const raw = readFileSync(join(inDir, file), 'utf8').split('\n')[0];
  const xml = await decodePobCode(raw);
  const parsed = parsePobXml(xml);
  const entries = [];
  const setTitles = parsed.sets.map((s) => s.title);
  for (const [setIndex, set] of parsed.sets.entries()) {
    const selects = [{ selected: set.title, options: setTitles }];
    for (const slot of set.slots.keys()) {
      const target = { kind: 'slot', setIndex, set: set.title, slot, selects };
      entries.push(await entryOf(target, () => buildSearchFromRaw(raw, slot, stats, LEAGUE, selects, settings)));
    }
  }
  const specTitles = parsed.specs.map((s) => s.title);
  for (const [specIndex, spec] of parsed.specs.entries()) {
    const allocated = spec.sockets.filter((s) => spec.nodes.has(s.nodeId));
    if (allocated.length === 0) continue;
    const selects = [{ selected: spec.title, options: specTitles }];
    const ids = resolveSocketItems(parsed, selects);
    const gearCount = ids.length - allocated.length;
    for (let i = 0; i < allocated.length; i++) {
      const socketIndex = gearCount + i;
      const target = { kind: 'socket', specIndex, spec: spec.title, socketIndex, selects };
      entries.push(await entryOf(target, () => buildSearchFromRaw(raw, { socketIndex }, stats, LEAGUE, selects, settings)));
    }
  }
  const skills = parsePobSkills(xml);
  const skillTitles = skills.sets.map((s) => s.title);
  for (const [skillSetIndex, set] of skills.sets.entries()) {
    const selects = skillTitles.length > 1 ? [{ selected: set.title, options: skillTitles }] : undefined;
    const gemCount = renderedGems(set, skills.mainSocketGroup).length;
    for (let gemIndex = 0; gemIndex < gemCount; gemIndex++) {
      const target = { kind: 'gem', skillSetIndex, skillSet: set.title, gemIndex, gemCount, ...(selects ? { selects } : {}) };
      entries.push(await entryOf(target, () => buildGemSearchFromRaw(raw, { gemIndex, gemCount }, LEAGUE, selects, settings)));
    }
  }
  const provenance = `captured on 09.12.2026 by the old extension's code from apps/browser-ext/test/fixtures/pobbin/build${n}.pob.txt; how: apps/browser-ext/test/fixtures/golden/CAPTURE.md`;
  const golden = { provenance, build: `build${n}.pob.txt`, league: LEAGUE, settings, entries };
  writeFileSync(join(outDir, `build${n}.golden.json`), `${JSON.stringify(golden, null, 2)}\n`);
  const count = (k) => entries.filter((e) => e.target.kind === k).length;
  summary.push({ file, entries: entries.length, slot: count('slot'), socket: count('socket'), gem: count('gem'), errors: entries.filter((e) => e.error).length });
}
console.log(`esbuild ${version}, node ${process.version}`);
console.table(summary);
```

`t1-count.mjs`:

```text
// S33 Task 1: counts each build's click targets from its XML with code of its own (not the old lib), and compares
// with the golden file's entries. Usage: node t1-count.mjs <builds dir> <golden dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const [inDir, goldenDir] = process.argv.slice(2);
const attr = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
let bad = 0;
for (let n = 1; n <= 4; n++) {
  const code = readFileSync(join(inDir, `build${n}.pob.txt`), 'utf8').split('\n')[0].trim();
  const xml = inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
  // Occupied slots: <Slot> with a non-zero itemId, per <ItemSet>, distinct slot names.
  let slots = 0;
  for (const set of xml.matchAll(/<ItemSet\b[^>]*>([\s\S]*?)<\/ItemSet>/g)) {
    const names = new Set();
    for (const s of set[1].matchAll(/<Slot\b[^>]*>/g)) if ((attr(s[0], 'itemId') ?? '0') !== '0' && attr(s[0], 'name')) names.add(attr(s[0], 'name'));
    slots += names.size;
  }
  // Allocated tree sockets: <Socket nodeId> inside a <Spec> whose nodes list holds that node.
  let sockets = 0;
  for (const spec of xml.matchAll(/<Spec\b([^>]*)>([\s\S]*?)<\/Spec>/g)) {
    const nodes = new Set((attr(spec[1], 'nodes') ?? '').split(',').filter(Boolean));
    for (const s of spec[2].matchAll(/<Socket\b[^>]*>/g)) if (nodes.has(attr(s[0], 'nodeId'))) sockets++;
  }
  // Gems the page renders per skill set (pasteofexile's render rules, as the brief's "every gem of every skill set").
  const main = Number(attr(/<Build\b[^>]*>/.exec(xml)[0], 'mainSocketGroup'));
  const skillsBody = /<Skills\b[^>]*>([\s\S]*?)<\/Skills>/.exec(xml)[1];
  const setBodies = [...skillsBody.matchAll(/<SkillSet\b[^>]*>([\s\S]*?)<\/SkillSet>/g)].map((m) => m[1]);
  let gems = 0;
  let allGems = 0;
  for (const body of setBodies.length ? setBodies : [skillsBody]) {
    const groups = [...body.matchAll(/<Skill\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Skill>)/g)];
    groups.forEach((g, i) => {
      const gemTags = [...(g[2] ?? '').matchAll(/<Gem\b[^>]*>/g)].map((m) => m[0]);
      const list = gemTags.map((t) => ({
        enabled: attr(t, 'enabled') !== 'false',
        support: attr(t, 'gemId') ? attr(t, 'gemId').startsWith('Metadata/Items/Gems/Support')
          : attr(t, 'skillId') ? /^Support|Support$/.test(attr(t, 'skillId')) : (attr(t, 'nameSpec') ?? '').includes('Support'),
        skillId: attr(t, 'skillId'),
      }));
      if (attr(g[1], 'imbuedSupport')) list.push({ enabled: true, support: true, skillId: null });
      allGems += list.length;
      const slot = attr(g[1], 'slot');
      if (i + 1 !== main && (slot === 'Weapon 1 Swap' || slot === 'Weapon 2 Swap')) return;
      if (list.length === 1 && list[0].skillId?.startsWith('Enchant')) return;
      if (!list.length) return;
      if (!(slot === 'Weapon 1' || slot === 'Weapon 2') && !list.some((x) => !x.support)) return;
      gems += list.filter((x) => x.enabled).length;
    });
  }
  const golden = JSON.parse(readFileSync(join(goldenDir, `build${n}.golden.json`), 'utf8'));
  const k = (kind) => golden.entries.filter((e) => e.target.kind === kind).length;
  const ok = k('slot') === slots && k('socket') === sockets && k('gem') === gems && golden.entries.length === slots + sockets + gems;
  if (!ok) bad++;
  console.log(`build${n}: xml slots=${slots} sockets=${sockets} renderedGems=${gems} (all <Gem>+imbued=${allGems}) total=${slots + sockets + gems} | golden slot=${k('slot')} socket=${k('socket')} gem=${k('gem')} total=${golden.entries.length} ${ok ? 'EQUAL' : 'DIFFERENT'}`);
}
process.exitCode = bad ? 1 : 0;
```
