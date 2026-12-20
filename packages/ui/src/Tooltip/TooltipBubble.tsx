import type { ReactNode } from 'react';

import { TooltipArrow, TooltipContent, preventTooltipFocus, wrapTooltipContent } from './tooltip-shared';
import type { TooltipChrome } from './tooltip-shared';

interface TooltipBubbleProps {
  chrome: TooltipChrome;
  content: ReactNode;
  pointerEvents?: 'none';
}

/** The tooltip bubble: elevated surface, arrow and wrapped content. */
export const TooltipBubble = ({ chrome, content, pointerEvents }: TooltipBubbleProps) => {
  const { knobProps, surfaceFill, pad, sizeRecipe } = chrome;
  return (
    <TooltipContent
      {...knobProps.elevatedSurface}
      paddingHorizontal={pad.paddingHorizontal}
      paddingVertical={pad.paddingVertical}
      maxWidth={sizeRecipe.maxWidth}
      transition={knobProps.transition}
      role="tooltip"
      data-tooltip="content"
      data-tooltip-size={knobProps.size}
      data-tooltip-space={knobProps.space}
      data-tooltip-density={knobProps.density}
      data-tooltip-fill={surfaceFill}
      pointerEvents={pointerEvents}
      onOpenAutoFocus={preventTooltipFocus}
      onCloseAutoFocus={preventTooltipFocus}>
      <TooltipArrow
        backgroundColor={surfaceFill}
        borderColor={surfaceFill}
        style={{ backgroundColor: surfaceFill, borderColor: surfaceFill }}
      />
      {/* Nested type: label (size) + body family/weight. $color12 clears AA at caption size. */}
      {wrapTooltipContent(content, {
        ...knobProps.body,
        ...knobProps.label,
        color: 'color12',
        // v3 font tables have no `true` key; `true` is step 4.
        lineHeight: knobProps.label.fontSize === true ? '4' : knobProps.label.fontSize,
      })}
    </TooltipContent>
  );
};
