// S33 R12: the game of a pobb.in build page; pure reads of the page DOM (hostile input). Exports gameOf.
import type { Game } from '@exile-workbench/contracts';

// pobb.in's "Open" button opens the build in the matching Path of Building: `pob2://pobbin/<id>` on a PoE2 build
// (recorded 10.12.2026, `test/fixtures/pobbin/poe2/PROVENANCE.md`), `pob://pobbin/<id>` on a PoE1 one (recorded
// 10.12.2026, `test/fixtures/pobbin/PROVENANCE.md`; the PoE1 fixture dropped the link). A URL scheme is the page's own
// protocol with PoB, steadier than a class hash. The title's "[PoE 2]" suffix (recorded on the PoE2 page) is the
// second reading; neither present = PoE1, the game the page script sent before R12.
const POE2_LINK = 'a[href^="pob2://"]';
const POE1_LINK = 'a[href^="pob://"]';
const POE2_TITLE = /\[PoE 2\]\s*$/u;

/** The game the page's build belongs to. */
export const gameOf = (doc: Document): Game => {
  if (doc.querySelector(POE2_LINK) !== null) {
    return 'poe2';
  }
  if (doc.querySelector(POE1_LINK) !== null) {
    return 'poe1';
  }
  return POE2_TITLE.test(doc.title) ? 'poe2' : 'poe1';
};
