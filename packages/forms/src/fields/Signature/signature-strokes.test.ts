import { describe, expect, it } from 'vitest';

import { encodeBase64 } from './base64';
import {
  encodeSignature,
  getV2Strokes,
  parseSignatureValue,
  renderPadPaths,
  signatureDataPrefix,
} from './signature-strokes';
import type { JsonValue, Stroke } from './signature-strokes';

const stroke: Stroke = [
  [0.1, 0.2, 0.5],
  [0.4, 0.5, 0.5],
  [0.8, 0.9, 0.5],
];

const dataUrl = (payload: JsonValue) => `${signatureDataPrefix}${encodeBase64(JSON.stringify(payload))}`;

describe(encodeSignature, () => {
  it('is empty for no strokes and round-trips v2 strokes', () => {
    expect(encodeSignature([])).toBe('');
    expect(parseSignatureValue(encodeSignature([stroke]))).toStrictEqual([stroke]);
  });
});

describe(parseSignatureValue, () => {
  it('returns [] for empty, foreign or malformed values', () => {
    expect(parseSignatureValue('')).toStrictEqual([]);
    expect(parseSignatureValue('data:image/png;base64,AAAA')).toStrictEqual([]);
    expect(parseSignatureValue(`${signatureDataPrefix}!!!`)).toStrictEqual([]);
    expect(parseSignatureValue(dataUrl({ v: 3, s: [stroke] }))).toStrictEqual([]);
    expect(parseSignatureValue(dataUrl('text'))).toStrictEqual([]);
  });

  it('normalizes the legacy pixel-space array against its own maxima', () => {
    const legacy = [
      [
        [50, 100, 0.5],
        [100, 200, 0.5],
      ],
    ];
    expect(parseSignatureValue(dataUrl(legacy))).toStrictEqual([
      [
        [0.5, 0.5, 0.5],
        [1, 1, 0.5],
      ],
    ]);
  });
});

describe(getV2Strokes, () => {
  it('keeps v2 strokes and drops legacy ones (they cannot be restored onto the live pad)', () => {
    expect(getV2Strokes(encodeSignature([stroke]))).toStrictEqual([stroke]);
    expect(getV2Strokes(dataUrl([[[1, 2, 0.5]]]))).toStrictEqual([]);
  });
});

describe(renderPadPaths, () => {
  it('draws one closed path per committed stroke and one more for the live stroke', () => {
    const live: Stroke = [
      [10, 10, 0.5],
      [60, 60, 0.5],
    ];
    const committed = renderPadPaths([stroke], null, 500, 200);
    expect(committed).toHaveLength(1);
    expect(committed[0].startsWith('M ')).toBe(true);
    expect(committed[0].endsWith(' Z')).toBe(true);
    expect(renderPadPaths([stroke], live, 500, 200)).toHaveLength(2);
  });
});
