/**
 * FilterChip — one active filter as a pill (Polaris Index Filters / Linear).
 *
 * LC-71 RING-ANATOMY: two focusables, two rings. Chip press (edit) rings the
 * pill; dismiss rings the glyph, never the 44px hit box. Selected state is
 * the chip fill; no extra border on the row of siblings.
 */

import { XIcon } from '@phosphor-icons/react';
import { ChipFrame, ChipText, chipIconSize } from '@repo/forms';
import type { ChipSize } from '@repo/forms';
import {
  MIN_PRESS_TARGET,
  ensureCompositeFocusRing,
  pressTargetHitSlop,
  pressTargetStyle,
  useResolvedKnobs,
} from '@repo/theme';
import { View, styled, useTheme } from 'tamagui';

import { t } from '../../shared/t';
import { focusVisibleRingProps } from '../../utils/focus-visible-ring';

export interface FilterChipProps {
  label: string;
  onRemove: () => void;
  /** Chip press reopens the editor (Linear / Polaris tag click). */
  onPress?: () => void;
}

const DismissButton = styled(View, {
  displayName: 'FilterChipDismiss',
  cursor: 'pointer',
  opacity: '0.7 hover:1 press:0.9 focus-visible:1',
  alignItems: 'center',
  justifyContent: 'center',
  outlineWidth: '0px focus:0px focus-visible:0px',
});

const DismissRing = styled(View, {
  displayName: 'FilterChipDismissRing',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '0-5',
  backgroundColor: 'hover:color5',
});

export const FilterChip = ({ label, onRemove, onPress }: FilterChipProps) => {
  const { knobProps } = useResolvedKnobs();
  const theme = useTheme();
  if (typeof document !== 'undefined') {
    ensureCompositeFocusRing();
  }

  // SAFETY: the knob size token is drawn from the same $1–$6 size scale Chip accepts; an empty token falls back to $3
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- knobs type the token as a generic size token, Chip narrows it to its own scale
  const resolvedSize = (knobProps.sizeToken as ChipSize) || '3';
  const iconSize = chipIconSize(resolvedSize);
  const RING_INSET = 2;
  const dismissVisual = iconSize + RING_INSET * 2;
  const dismissOutset = Math.max(0, Math.ceil((MIN_PRESS_TARGET - dismissVisual) / 2));
  const editable = onPress != null;
  const { outlineWidth: ringWidth, ...ring } = focusVisibleRingProps();

  return (
    <ChipFrame
      size={resolvedSize}
      backgroundColor={editable ? 'color4 hover:color5' : 'color4'}
      {...knobProps.borderRadius}
      overflow="visible"
      cursor={editable ? 'pointer' : 'default'}
      outlineWidth={editable ? `0px focus:0px ${ringWidth}` : '0px focus:0px'}
      {...(editable ? ring : {})}
      variant="subtle"
      data-filter-chip=""
      role={editable ? 'button' : undefined}
      tabIndex={editable ? 0 : undefined}
      aria-label={editable ? t('Edit filter {{label}}', { label }) : undefined}
      onPress={onPress}
      onKeyDown={
        editable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPress();
              }
            }
          : undefined
      }>
      <ChipText
        size={resolvedSize}
        color="color12"
        {...knobProps.body}>
        {label}
      </ChipText>
      <DismissButton
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View renders on native too, where role is the only button semantic
        role="button"
        aria-label={t('Remove')}
        tabIndex={0}
        className="mp-chip-dismiss"
        borderRadius={knobProps.pointy ? 0 : 1000}
        {...pressTargetStyle()}
        marginVertical={-dismissOutset}
        marginHorizontal={-dismissOutset}
        hitSlop={pressTargetHitSlop(dismissVisual)}
        onPress={(e) => {
          e.stopPropagation?.();
          onRemove();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }
        }}>
        <DismissRing
          className="mp-chip-dismiss-ring"
          borderRadius={knobProps.pointy ? 0 : 1000}>
          <XIcon
            size={iconSize}
            color={String(theme.color12?.val ?? 'currentColor')}
          />
        </DismissRing>
      </DismissButton>
    </ChipFrame>
  );
};
