// @layer unit. S33 AC3 (the pure part): decodePob turns the four copied pobb.in codes into XML and answers not-a-pob-code for anything else, the inflate cap included.
import { readFixture } from '@exile-workbench/config/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodePob, MAX_INFLATED_BYTES } from './decode.ts';

// Line 1 of a copied build is the PoB code, line 2 its provenance.
const codeOf = (n: number): string =>
  readFixture(`apps/browser-ext/test/fixtures/pobbin/build${String(n)}.pob.txt`).split('\n')[0] ??
  '';

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_');

const deflate = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate')),
    ).arrayBuffer(),
  );

describe('decodePob', () => {
  it('the four copied builds decode to XML, and a text that is not a PoB code answers not-a-pob-code', async () => {
    for (const n of [1, 2, 3, 4]) {
      const decoded = await decodePob(codeOf(n));
      expect(decoded.ok && decoded.value.startsWith('<?xml')).toBe(true);
      expect(decoded.ok && decoded.value.includes('<PathOfBuilding>')).toBe(true);
    }
    const notCodes = [
      '',
      '   ',
      'https://pobb.in/abc',
      'not a pob code!',
      'aGVsbG8gd29ybGQ', // base64url of "hello world": not zlib
      codeOf(1).slice(0, 200), // a truncated zlib stream
      `${codeOf(1)}A`, // a length no base64 text has
    ];
    for (const text of notCodes) {
      expect(await decodePob(text)).toEqual({ ok: false, error: 'not-a-pob-code' });
    }
  });

  it('a code whose inflated text is not UTF-8 answers not-a-pob-code', async () => {
    const code = toBase64Url(await deflate(new Uint8Array([0x3c, 0xff, 0xfe, 0x3e])));

    expect(await decodePob(code)).toEqual({ ok: false, error: 'not-a-pob-code' });
  });

  it('a code inflating past the cap answers not-a-pob-code, one at the cap decodes', async () => {
    const bomb = toBase64Url(await deflate(new Uint8Array(MAX_INFLATED_BYTES + 1).fill(0x20)));
    const atCap = toBase64Url(await deflate(new Uint8Array(MAX_INFLATED_BYTES).fill(0x20)));

    expect(MAX_INFLATED_BYTES).toBe(4 * 1024 * 1024);
    // Compared as a short label: a failing match would otherwise diff 4 MiB of text.
    const refused = await decodePob(bomb);
    expect(refused.ok ? `decoded ${String(refused.value.length)} chars` : refused.error).toBe(
      'not-a-pob-code',
    );
    const decoded = await decodePob(atCap);
    expect(decoded.ok && decoded.value.length).toBe(MAX_INFLATED_BYTES);
  });
});

describe('decodePob properties', () => {
  it('any text deflated and base64url-encoded decodes back to itself, and no string makes it reject', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'grapheme', maxLength: 200 }), async (text) => {
        const code = toBase64Url(await deflate(new TextEncoder().encode(text)));
        expect(await decodePob(code)).toEqual({ ok: true, value: text });
      }),
      { numRuns: 50 },
    );
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 200 }), async (text) => {
        const decoded = await decodePob(text);
        expect(decoded.ok || decoded.error).toSatisfy(
          (v: unknown) => v === true || v === 'not-a-pob-code',
        );
      }),
      { numRuns: 50 },
    );
  });
});
