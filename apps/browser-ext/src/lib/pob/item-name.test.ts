// @layer unit. S33 R9, R5: the answer's item name against every entry of the four golden builds (the old extension's printed name), and the golden unmatched lines as the worker passes them on.
import { CONTROL_CHARACTERS } from '@exile-workbench/contracts/browser-ext';
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { buildBaseTypes } from '../../../build/game-data/base-types.ts';
import { parseNdjson } from '../../../build/game-data/json-shape.ts';
import { readRepoBytes, repoRoot } from '../../../test/game-data.ts';
import { loadGoldenBuild, wireOf } from '../../../test/golden-builds.ts';
import type { BaseTypes } from '../game-data/tables.ts';
import { resolveSettings } from '../settings/settings.ts';
import { parseItemText } from '../stats/item-lines.ts';
import { searchItemName } from './item-name.ts';
import { queryItemOf } from './query.ts';
import { resolveTarget } from './targets.ts';

// The magic bases the build bundles: Task 3's derivation over vendor/apt's items.ndjson.
const aptBases = (): BaseTypes => {
  const path = 'vendor/apt/renderer/public/data/en/items.ndjson';
  const bytes = readRepoBytes(join(repoRoot(), path));
  return buildBaseTypes(parseNdjson(new TextDecoder().decode(bytes), path));
};

// The worker's bounds of an answer's unmatched line (SearchAnswerSchema) and its control-character rule.
const MAX_LINE_CHARS = 512;
const MAX_LINES = 64;

describe('searchItemName', () => {
  it('names every one of the 1383 golden targets as the old extension printed it, the refused gems none', async () => {
    const goldens = await Promise.all([1, 2, 3, 4].map(loadGoldenBuild));
    const bases = aptBases();
    const settings = resolveSettings(undefined);
    const differs: string[] = [];
    const tally = { checked: 0, named: 0, refused: 0 };
    goldens.forEach((golden, b) => {
      golden.entries.forEach((entry, index) => {
        const { target, selects } = wireOf(golden, entry);
        const resolved = resolveTarget(golden.build, target, selects);
        let got: string | null = null;
        if (resolved.ok) {
          got =
            resolved.value.kind === 'gem'
              ? searchItemName({ kind: 'gem', gem: resolved.value.gem, settings })
              : searchItemName({
                  kind: 'item',
                  item: queryItemOf(parseItemText(resolved.value.item.text), bases, settings),
                });
        }
        tally.checked += 1;
        tally[entry.itemName === null ? 'refused' : 'named'] += 1;
        if (got !== entry.itemName && !(entry.itemName === null && !resolved.ok)) {
          differs.push(
            `build${String(b + 1)} #${String(index)}: got ${String(got)}, want ${String(entry.itemName)}`,
          );
        }
      });
    });

    expect(differs).toEqual([]);
    expect(tally).toEqual({ checked: 1383, named: 1375, refused: 8 });
  });

  it('every golden unmatched list is already what the worker sends: no control character, no edge space, within the answer bounds (the page strips colour codes)', async () => {
    const goldens = await Promise.all([1, 2, 3, 4].map(loadGoldenBuild));
    const lists = goldens.flatMap((g) => g.entries.map((e) => e.unmatched));
    const lines = lists.flat();

    expect({
      overLong: lines.filter((l) => l.length > MAX_LINE_CHARS || l.length === 0),
      control: lines.filter((l) => l.search(CONTROL_CHARACTERS) !== -1),
      edges: lines.filter((l) => l !== l.trim()),
      tooMany: lists.filter((l) => l.length > MAX_LINES).length,
    }).toEqual({
      overLong: [],
      control: [],
      edges: [],
      tooMany: 0,
    });
  });
});
