// cspell:ignore signé
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodeBase64, encodeBase64 } from './base64';

// Non-ASCII, multi-byte and every padding remainder (1, 2 and 0 trailing bytes).
const samples = ['', 'a', 'ab', 'abc', 'abcd', '{"v":2,"s":[[[0.5,0.5,0.5]]]}', 'signé ✍ 署名'];

describe('encodeBase64 / decodeBase64', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(samples)('round-trips %j through btoa/atob', (text) => {
    expect(decodeBase64(encodeBase64(text))).toBe(text);
  });

  it.each(samples)('round-trips %j through Buffer when btoa/atob are missing', (text) => {
    const expected = encodeBase64(text);
    vi.stubGlobal('btoa', null);
    vi.stubGlobal('atob', null);
    expect(encodeBase64(text)).toBe(expected);
    expect(decodeBase64(expected)).toBe(text);
  });

  it.each(samples)('round-trips %j through the manual codec when no host codec exists', (text) => {
    const expected = encodeBase64(text);
    vi.stubGlobal('btoa', null);
    vi.stubGlobal('atob', null);
    // oxlint-disable-next-line unicorn/no-useless-undefined -- the codec probes `typeof Buffer !== 'undefined'`, so only a real undefined hides Buffer
    vi.stubGlobal('Buffer', undefined);
    expect(encodeBase64(text)).toBe(expected);
    expect(decodeBase64(expected)).toBe(text);
  });
});
