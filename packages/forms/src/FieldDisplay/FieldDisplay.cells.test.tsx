// @vitest-environment jsdom

import { renderWithProviders } from '@repo/test-utils';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { EMPTY } from './formatters';

import { FieldDisplay } from './index';
import type { FieldDisplayFieldProps, FieldDisplayProps, FieldDisplayType } from './index';

const textOf = (
  field: FieldDisplayType,
  value: FieldDisplayProps['value'],
  fieldProps?: FieldDisplayFieldProps,
  linkedValue?: FieldDisplayProps['linkedValue'],
) =>
  renderWithProviders(
    <FieldDisplay
      field={field}
      value={value}
      fieldProps={fieldProps}
      linkedValue={linkedValue}
    />,
  ).container.textContent;

const label = (value: FieldDisplayProps['value'], fieldProps?: FieldDisplayFieldProps) =>
  renderWithProviders(
    <FieldDisplay
      field="rating"
      value={value}
      fieldProps={fieldProps}
    />,
  )
    .container.querySelector('[aria-label]')
    ?.getAttribute('aria-label');

describe('FieldDisplay value cells', () => {
  afterEach(cleanup);

  describe('duration', () => {
    it.each([
      [3725, '1h 2m'],
      [3600, '1h'],
      [125, '2m 5s'],
      [59, '59s'],
      [0, '0s'],
      ['nope', 'nope'],
      [null, EMPTY],
      ['', EMPTY],
    ])('formats %j as %s', (value, expected) => {
      expect(textOf('duration', value)).toContain(expected);
    });
  });

  describe('date range', () => {
    it('pairs the value with the linked end', () => {
      expect(textOf('daterangepicker', '2024-01-05', undefined, '2024-02-10')).toBe('Jan 5, 2024 – Feb 10, 2024');
    });

    it('falls back to the end of an array or object value', () => {
      expect(textOf('daterangepicker', ['2024-01-05', '2024-02-10'])).toContain('Feb 10, 2024');
      expect(textOf('daterangepicker', { end: '2024-02-10' })).toContain('Feb 10, 2024');
    });

    it('marks a missing or invalid edge with a question mark', () => {
      expect(textOf('daterangepicker', '2024-01-05')).toBe('Jan 5, 2024 – ?');
      expect(textOf('daterangepicker', new Date('nope'), undefined, '2024-02-10')).toBe('? – Feb 10, 2024');
    });

    it('reads empty when neither edge is present', () => {
      expect(textOf('daterangepicker', null)).toBe(EMPTY);
      expect(textOf('daterangepicker', 0, undefined, '')).toBe(EMPTY);
    });
  });

  describe('file upload', () => {
    it.each([
      [[], EMPTY],
      [null, EMPTY],
      [['a.png'], 'a.png'],
      ['single.txt', 'single.txt'],
      [[{ name: 'report.pdf' }], 'report.pdf'],
      [[{ size: 3 }], '1 file'],
      [[1], '1 file'],
      [['a', 'b'], '2 files'],
    ])('labels %j as %s', (value, expected) => {
      expect(textOf('fileupload', value)).toContain(expected);
    });
  });

  describe('signature', () => {
    it('renders a data-URL signature as an image', () => {
      const { container } = renderWithProviders(
        <FieldDisplay
          field="signature"
          value="data:image/png;base64,AAAA"
        />,
      );
      expect(container.querySelector('img')).not.toBeNull();
    });

    it.each([
      ['stroke-data', 'signed'],
      [[[1, 2]], 'signed'],
      ['', EMPTY],
      [[], EMPTY],
      [null, EMPTY],
    ])('reads %j as %s', (value, expected) => {
      expect(textOf('signature', value)).toContain(expected);
    });
  });

  describe('meter', () => {
    it.each([
      [50, undefined, '50'],
      [0.5, undefined, '0.5'],
      [50, { max: 200 }, '50'],
      [5, { max: 0 }, '5'],
      ['abc', undefined, 'abc'],
      [null, undefined, EMPTY],
    ])('renders %j (props %j) as %s', (value, fieldProps, expected) => {
      expect(textOf('progress', value, fieldProps)).toContain(expected);
    });
  });

  describe('rating', () => {
    it.each([
      [3, undefined, '3 of 5 stars'],
      [0.6, undefined, '3 of 5 stars'],
      [9, undefined, '5 of 5 stars'],
      [7, { maxStars: 10 }, '7 of 10 stars'],
    ])('rates %j (props %j) as %s', (value, fieldProps, expected) => {
      expect(label(value, fieldProps)).toBe(expected);
    });

    it('falls back to plain text for a non-numeric value', () => {
      expect(textOf('rating', 'abc')).toContain('abc');
      expect(textOf('rating', null)).toContain(EMPTY);
    });
  });
});
