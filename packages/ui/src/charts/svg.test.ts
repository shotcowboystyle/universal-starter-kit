import { describe, expect, it, vi } from 'vitest';

import {
  chartChromeProps,
  chartDatumTextProps,
  chartMarkProps,
  chartRootA11yProps,
  chartWebProps,
  datumTargetProps,
  luminanceMaskProps,
  nativeDatumTargetProps,
  webDatumTargetProps,
} from './svg';

vi.mock(import('@repo/platform'), async (importOriginal) => ({ ...(await importOriginal()), isWeb: false }));

describe('native SVG props', () => {
  it('keeps browser audit attributes off native SVG props', () => {
    expect(
      chartRootA11yProps('Revenue', {
        kind: 'bar',
        separated: true,
        datumText: false,
        datumCount: 13,
      }),
    ).toStrictEqual({ accessible: true, accessibilityRole: 'image', accessibilityLabel: 'Revenue' });
    expect(luminanceMaskProps()).toStrictEqual({ maskType: 'luminance' });
    expect(chartMarkProps('North')).toStrictEqual({});
    expect(chartChromeProps('grid')).toStrictEqual({});
    expect(chartDatumTextProps(12)).toStrictEqual({});
    expect(chartWebProps({ 'data-mpo-chart-owner': 'true' })).toStrictEqual({});
  });
});

const press = () => {};
const hoverIn = () => {};
const hoverOut = () => {};

describe('datum target props', () => {
  it('maps native datum targets to RNSVG press responders', () => {
    expect(datumTargetProps({})).toStrictEqual({});
    expect(nativeDatumTargetProps({ label: '', onPress: press })).toStrictEqual({ onPress: press });
    expect(nativeDatumTargetProps({ label: 'North', onHoverIn: hoverIn, onHoverOut: hoverOut })).toStrictEqual({
      accessible: true,
      accessibilityLabel: 'North',
      onPressIn: hoverIn,
      onPressOut: hoverOut,
    });
  });

  it('maps web datum targets to DOM events and an img role', () => {
    expect(webDatumTargetProps({ label: '' })).toStrictEqual({});
    expect(webDatumTargetProps({ label: 'North', onPress: press })).toStrictEqual({
      role: 'img',
      'aria-label': 'North',
      onClick: press,
      cursor: 'pointer',
      pointerEvents: 'auto',
    });
    expect(webDatumTargetProps({ onHoverIn: hoverIn, onHoverOut: hoverOut })).toStrictEqual({
      onMouseEnter: hoverIn,
      onMouseLeave: hoverOut,
      pointerEvents: 'auto',
    });
  });
});
