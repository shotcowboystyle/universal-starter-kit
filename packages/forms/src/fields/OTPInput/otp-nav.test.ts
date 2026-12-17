import { describe, expect, it } from 'vitest';

import { digitsAfterDelete, isOtpDeleteKey, otpNavTarget } from './otp-nav';

describe(otpNavTarget, () => {
  it.each([
    { key: 'ArrowLeft', index: 3, length: 6, target: 2 },
    { key: 'ArrowLeft', index: 0, length: 6, target: null },
    { key: 'ArrowRight', index: 3, length: 6, target: 4 },
    { key: 'ArrowRight', index: 5, length: 6, target: null },
    { key: 'Home', index: 4, length: 6, target: 0 },
    { key: 'Home', index: 0, length: 6, target: null },
    { key: 'End', index: 1, length: 6, target: 5 },
    { key: 'End', index: 5, length: 6, target: null },
    { key: 'a', index: 2, length: 6, target: null },
  ])('$key at $index of $length moves to $target', ({ key, index, length, target }) => {
    expect(otpNavTarget(key, index, length)).toBe(target);
  });
});

describe(isOtpDeleteKey, () => {
  it('matches Backspace and Delete only', () => {
    expect(isOtpDeleteKey('Backspace')).toBe(true);
    expect(isOtpDeleteKey('Delete')).toBe(true);
    expect(isOtpDeleteKey('Enter')).toBe(false);
  });
});

describe(digitsAfterDelete, () => {
  it('clears a filled cell in place', () => {
    expect(digitsAfterDelete(['1', '2', '3'], 1)).toStrictEqual(['1', '', '3']);
  });

  it('clears the previous cell when the focused one is already empty', () => {
    expect(digitsAfterDelete(['1', '2', ''], 2)).toStrictEqual(['1', '', '']);
  });

  it('clears the first cell even when it is empty', () => {
    expect(digitsAfterDelete(['', '2'], 0)).toStrictEqual(['', '2']);
  });

  it('does not mutate its input', () => {
    const digits = ['1', '2'];
    digitsAfterDelete(digits, 1);
    expect(digits).toStrictEqual(['1', '2']);
  });
});
