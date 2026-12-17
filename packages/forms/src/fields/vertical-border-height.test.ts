import { describe, expect, it } from 'vitest';

import { verticalBorderHeight } from './vertical-border-height';

describe(verticalBorderHeight, () => {
  it('sums both borders and treats blank or invalid widths as zero', () => {
    expect(verticalBorderHeight({ borderTopWidth: '1px', borderBottomWidth: '2.5px' })).toBe(3.5);
    expect(verticalBorderHeight({ borderTopWidth: '', borderBottomWidth: '1px' })).toBe(1);
    expect(verticalBorderHeight({ borderTopWidth: 'thin', borderBottomWidth: '' })).toBe(0);
  });
});
