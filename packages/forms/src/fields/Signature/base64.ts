const base64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
const base64PadIndex = 64;

// Byte <-> binary string (one char per byte), the format btoa/atob speak.
const bytesToBinary = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return binary;
};

const binaryToBytes = (binary: string): Uint8Array => Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);

// Manual base64 encoding as last resort. Bit shifts are written as integer
// arithmetic (x >> n === floor(x / 2^n), (x & m) << n === (x % (m + 1)) * 2^n
// for the 0..255 byte range).
const encodeBase64Manual = (bytes: Uint8Array): string => {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = bytes[i + 1] ?? 0;
    const b3 = bytes[i + 2] ?? 0;
    result += base64Chars[Math.floor(b1 / 4)];
    result += base64Chars[(b1 % 4) * 16 + Math.floor(b2 / 16)];
    result += i + 1 < bytes.length ? base64Chars[(b2 % 16) * 4 + Math.floor(b3 / 64)] : '=';
    result += i + 2 < bytes.length ? base64Chars[b3 % 64] : '=';
  }
  return result;
};

const decodeBase64Manual = (base64: string): Uint8Array => {
  const bytes: number[] = [];
  for (let i = 0; i < base64.length; i += 4) {
    const e1 = base64Chars.indexOf(base64[i]);
    const e2 = base64Chars.indexOf(base64[i + 1]);
    const e3 = base64Chars.indexOf(base64[i + 2]);
    const e4 = base64Chars.indexOf(base64[i + 3]);
    bytes.push(e1 * 4 + Math.floor(e2 / 16));
    if (e3 !== base64PadIndex) {
      bytes.push((e2 % 16) * 16 + Math.floor(e3 / 4));
    }
    if (e4 !== base64PadIndex) {
      bytes.push((e3 % 4) * 64 + e4);
    }
  }
  return new Uint8Array(bytes);
};

/** Cross-platform base64 encoding (UTF-8 aware): btoa, else Buffer, else a manual encoder. */
export const encodeBase64 = (str: string): string => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- feature probe: React Native runtimes may not define the btoa global
  if (typeof btoa === 'function') {
    return btoa(bytesToBinary(new TextEncoder().encode(str)));
  }
  // React Native fallback using global Buffer if available, otherwise manual encoding
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64');
  }
  return encodeBase64Manual(new TextEncoder().encode(str));
};

/** Cross-platform base64 decoding (UTF-8 aware); throws on invalid UTF-8. */
export const decodeBase64 = (base64: string): string => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- feature probe: React Native runtimes may not define the atob global
  if (typeof atob === 'function') {
    return new TextDecoder('utf-8', { fatal: true }).decode(binaryToBytes(atob(base64)));
  }
  // React Native fallback using global Buffer if available
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64, 'base64').toString('utf-8');
  }
  return new TextDecoder().decode(decodeBase64Manual(base64));
};
