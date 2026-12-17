// Field doubles for the vi.mock factories in ../data-table-cell.test.tsx. They live in their own module
// because vi.mock is hoisted above this spec's imports and top-level consts.
import React from 'react';

export const createMock = (name: string) => {
  const Comp = ({ currency, ref }: { currency?: string; ref?: React.Ref<HTMLDivElement> }) =>
    React.createElement('div', {
      'data-testid': `mock-${name}`,
      'data-component': name,
      'data-currency': currency,
      ref,
    });
  Comp.displayName = `Mock${name}`;
  return Comp;
};
