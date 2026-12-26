// S33 R3: a pobb.in `/raw` answer (a PoB code: base64url over zlib over UTF-8 XML) into its XML text, through the platform's DecompressionStream, capped against a decompression bomb, never throwing.
import type { Result } from '@exile-workbench/contracts';

/** The most inflated bytes a build may take: 4 MiB, ~6 times the largest of the four recorded builds (674 KB). */
export const MAX_INFLATED_BYTES = 4 * 1024 * 1024;
// A code past this many characters inflates past any real build too; refused before any work.
const MAX_CODE_CHARS = 8 * 1024 * 1024;
// PoB writes URL-safe base64; a standard-alphabet code decodes the same way.
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/u;

type Decoded = Result<string, 'not-a-pob-code'>;

const notAPobCode = (): Decoded => ({ ok: false, error: 'not-a-pob-code' });

// atob throws on a length no base64 text has, so that is refused first.
const bytesOf = (code: string): Uint8Array<ArrayBuffer> | null => {
  // BASE64 allows at most two trailing pads: drop them, then pad to a whole quantum again.
  const unpadded = code.endsWith('==') ? code.slice(0, -2) : code;
  const b64 = (unpadded.endsWith('=') ? unpadded.slice(0, -1) : unpadded)
    .replaceAll('-', '+')
    .replaceAll('_', '/');
  if (b64.length % 4 === 1) {
    return null;
  }
  return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) =>
    c.charCodeAt(0),
  );
};

// Reads the inflated stream chunk by chunk and stops at the cap, so a bomb never lands in memory whole.
const inflateCapped = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array | null> => {
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > MAX_INFLATED_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
};

/** The XML of a PoB code, or `not-a-pob-code` for any text that is not one (bad base64, bad zlib, not UTF-8, past the cap). */
export const decodePob = async (text: string): Promise<Decoded> => {
  const code = text.trim();
  if (code.length > MAX_CODE_CHARS || !BASE64.test(code)) {
    return notAPobCode();
  }
  const bytes = bytesOf(code);
  if (bytes === null) {
    return notAPobCode();
  }
  try {
    const inflated = await inflateCapped(bytes);
    return inflated === null
      ? notAPobCode()
      : { ok: true, value: new TextDecoder('utf-8', { fatal: true }).decode(inflated) };
  } catch {
    // A corrupt or truncated zlib stream rejects the read, invalid UTF-8 throws in the decoder: both are a refusal.
    return notAPobCode();
  }
};
