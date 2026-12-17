import { useReadableTextOn, useResolvedKnobs } from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import { useId } from 'react';
import { isWeb } from 'tamagui';

import { useDirection } from '../hooks/use-direction';
import { useTranslation } from '../shared/i18n';

import { ACCENT_BACKGROUND, MONTH_CHIP_MIN_PX } from './calendar-style';

/** Geometry per size-knob step: `$3` compact, `$5` roomy, anything else default. */
const SIZE_STEPS = {
  $3: { hourHeight: 48, monthCellMinHeight: 64 },
  $5: { hourHeight: 80, monthCellMinHeight: 96 },
  default: { hourHeight: 64, monthCellMinHeight: 76 },
} as const;

/** Cell inset and chip gap per space-knob step. */
const SPACE_STEPS = {
  small: { cellPad: 2, chipGap: 2 },
  large: { cellPad: 7, chipGap: 5 },
  default: { cellPad: 4, chipGap: 3 },
} as const;

/** Size- and space-knob geometry: time-grid hour height, month row floors, cell inset and chip gap. */
const calendarGeometry = ({ sizeToken, space }: KnobProps, nestedPx: number) => {
  const { hourHeight, monthCellMinHeight } =
    SIZE_STEPS[sizeToken === '$3' || sizeToken === '$5' ? sizeToken : 'default'];
  // Grid-cell inset and chip gap follow the space knob (SP-PAD:
  // the 2px hardcoded inset read as chips bleeding into hairlines).
  const { cellPad, chipGap } = SPACE_STEPS[space === 'small' || space === 'large' ? space : 'default'];
  // Hard per-row floor: a day cell must fit its day disc plus one event chip
  // (content-derived, not a raw px dial).
  const monthRowHardFloor = cellPad * 2 + nestedPx + chipGap + MONTH_CHIP_MIN_PX;
  return { hourHeight, monthCellMinHeight, cellPad, chipGap, monthRowHardFloor };
};

/** Knob-, direction- and theme-derived values every Calendar surface reads. */
export const useCalendarLayout = () => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  // Day cells sit on a denser surface — compact nestedControl + label,
  // never the page control height as a disc or as fontSize.
  const { knobProps: nestedKnobs } = useResolvedKnobs({ compact: true });
  const { px: nestedPx, hitSlop: nestedHitSlop, ...nestedBox } = nestedKnobs.nestedControl;
  // UX-P03 / Axiom 15: the today/selected disc paints `$accentBackground`, so
  // its date glyph needs a luminance-computed foreground — `$accentColor` (the
  // deep on-page accent) measured 1.76:1 on the accent fill.
  const onAccent = useReadableTextOn(ACCENT_BACKGROUND);
  const calendarId = useId();
  // Directional glyph/geometry source (RTL): slide offsets are physical px,
  // so "next" must be mirrored to enter from the reading-direction end.
  const isRTL = useDirection() === 'rtl';
  const { transition } = knobProps;
  // Layout props (top/height) only tween on web — the RN driver cannot
  // animate layout, so native keeps those jumps instant (Axiom 4 note).
  const hasTransition = transition !== undefined && transition !== '';

  return {
    t,
    knobProps,
    nestedKnobs,
    nestedPx,
    nestedHitSlop,
    nestedBox,
    onAccent,
    calendarId,
    isRTL,
    transition,
    hasTransition,
    webLayoutTransition: isWeb ? transition : undefined,
    // Positioned time-grid overlays (blocks, handles, sketches, cursor) keep a
    // 2px breathing gap on the INLINE END (toward the next day's separator).
    // They are JS-positioned absolutes, so the physical pair mirrors via the
    // direction source rather than CSS logical props (rtl-audit rule-of-thumb).
    overlayInset: isRTL ? { left: 2, right: 0 } : { left: 0, right: 2 },
    ...calendarGeometry(knobProps, nestedPx),
  };
};
