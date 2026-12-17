import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { useReadableTextOn, useResolvedKnobs } from '@repo/theme';

import { useDirection } from '../hooks/use-direction';

import { treeEdgeRowPad, treeIndentStep, treeDefaultHeight } from './tree-view-layout';
import type { TreeViewProps } from './tree-view-types';

export const ACCENT_BACKGROUND = '$accentBackground';

/** The knob-resolved geometry and ink every part of the tree draws from. */
export const useTreeLook = ({
  display,
  estimateSize: estimateSizeProp,
  height: heightProp,
}: Pick<TreeViewProps, 'display' | 'estimateSize' | 'height'>) => {
  // Compressed display forces compact density stepping; default display
  // leaves the density knob in charge.
  const { knobProps, control } = useResolvedKnobs(display === 'compressed' ? { compact: true } : undefined);
  // UX-P02 / Axiom 15: the selected row paints `$accentBackground`; its label
  // must sit on the accent fill with a luminance-computed foreground (the
  // scheme `$color` ink measured 2.59:1 on the accent).
  const onAccentLabel = useReadableTextOn(ACCENT_BACKGROUND);
  // Collapsed caret encodes the expansion direction (inline-end), so it
  // mirrors in RTL via glyph swap (useDirection, Axiom 15); the rotation
  // sign flips with it so the expanded state still points down.
  const isRTL = useDirection() === 'rtl';
  const { transition } = knobProps;
  const nestedPx = knobProps.nestedControl.px;
  return {
    knobProps,
    control,
    onAccentLabel,
    isRTL,
    transition,
    hasTransition: transition !== undefined && transition !== '',
    nestedPx,
    rowGap: knobProps.control.gap,
    iconSize: knobProps.controlIcon.width,
    // Row height rides nestedControl (Carbon 32/24, VS Code ~22, house
    // nested px is 32 at medium) — not a private pixel table.
    estimateSize: estimateSizeProp ?? nestedPx,
    height: heightProp ?? treeDefaultHeight(nestedPx),
    CollapsedCaretIcon: isRTL ? CaretLeftIcon : CaretRightIcon,
    expandedCaretRotation: isRTL ? '-90deg' : '90deg',
    // Indent is proportional to size (nestedControl), not a space-keyed table.
    indentStep: treeIndentStep(nestedPx),
    // SP-EDGE: the frame owns no inset; rows own the shared
    // space-token pad (same map as getTableCellPadding). compact display
    // steps space only — no private compressed pad table.
    rowPad: treeEdgeRowPad(knobProps.space),
  };
};

export type TreeLook = ReturnType<typeof useTreeLook>;
