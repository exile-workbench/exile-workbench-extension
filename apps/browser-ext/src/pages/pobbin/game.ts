// The game of a pobb.in build page; pure reads of the page DOM (hostile input).
import type { Game } from '@exile-workbench/contracts';

// pobb.in's "Open" button opens the build in the matching Path of Building: `pob2://pobbin/<id>` on a PoE2 build,
// `pob://pobbin/<id>` on a PoE1 one (recorded 10.12.2026, PROVENANCE.md of `test/fixtures/pobbin`). A URL scheme is the
// page's own protocol with PoB, steadier than a class hash. The title's "[PoE 2]" suffix is the second reading;
// neither present = PoE1.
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
