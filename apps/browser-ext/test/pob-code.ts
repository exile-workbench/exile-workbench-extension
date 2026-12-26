// Test data of the worker's search: a hand-made PoB build and the code pobb.in's /raw serves it as. Exports buildXml, codeOf.

// The build a pobb.in click lands on: a rare helmet with one mod, a magic ring naming no base, an empty glove slot,
// one allocated tree socket holding nothing, a timeless jewel, a gem, an item-granted skill and a support gem.
export const buildXml = (): string =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding><Build mainSocketGroup="1"/>' +
  '<Tree activeSpec="1"><Spec title="" nodes="10"><Sockets><Socket nodeId="10" itemId="0"/></Sockets></Spec></Tree>' +
  '<Items activeItemSet="1">' +
  '<Item id="1">\nRarity: RARE\nDoom Veil\nHubris Circlet\n+20 to maximum Life\n</Item>' +
  '<Item id="2">\nRarity: MAGIC\nPlain Thing\n</Item>' +
  '<Item id="3">\nRarity: UNIQUE\nGlorious Vanity 1234; Doryani; Corrupted Soul\nTimeless Jewel\n</Item>' +
  '<ItemSet id="1" title=""><Slot name="Helmet" itemId="1"/><Slot name="Ring 1" itemId="2"/>' +
  '<Slot name="Gloves" itemId="0"/><Slot name="Amulet" itemId="3"/></ItemSet></Items>' +
  '<Skills activeSkillSet="1"><SkillSet id="1"><Skill slot="Helmet">' +
  '<Gem nameSpec="Cleave" gemId="Metadata/Items/Gems/SkillGemCleave" skillId="Cleave" level="20" quality="0" enabled="true"/>' +
  '<Gem nameSpec="Death Wish" skillId="DeathWish" level="20" enabled="true"/>' +
  '<Gem nameSpec="Faster Attacks" gemId="Metadata/Items/Gems/SupportGemFasterAttack" skillId="SupportFasterAttack" level="20" enabled="true"/>' +
  '</Skill></SkillSet></Skills></PathOfBuilding>';

// A PoB code as pobb.in's /raw serves it: zlib, then URL-safe base64.
export const codeOf = async (xml: string): Promise<string> => {
  const deflated = new Blob([xml]).stream().pipeThrough(new CompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(deflated).arrayBuffer());
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
};
