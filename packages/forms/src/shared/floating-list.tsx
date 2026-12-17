import { CaretDownIcon, CaretUpIcon } from '@phosphor-icons/react';
import { useResolvedKnobs } from '@repo/theme';
import { useCallback, useEffect } from 'react';
import type { RefObject } from 'react';
import { View } from 'tamagui';

import { FocusContext, getInputFrameTransitionProps } from '../InputParts';

import { useHoverScrollLoop } from './use-hover-scroll-loop';

const dropdownMaxRadiusTokenNum = 8;

// oxlint-disable-next-line react-doctor/only-export-components -- exported radius helper and threshold constant are consumed by sibling dropdown modules; moving them would change import paths
export const clampDropdownRadius = (fieldRadius: string): string | 0 => {
  if (fieldRadius === '$0') {
    return 0;
  }
  if (fieldRadius.startsWith('$')) {
    const num = Math.trunc(Number(fieldRadius.slice(1)));
    return num > dropdownMaxRadiusTokenNum ? `$${dropdownMaxRadiusTokenNum}` : fieldRadius;
  }
  return fieldRadius;
};

export const SyncFocusToOpen = ({ open }: { open: boolean }) => {
  const { setFocused } = FocusContext.useStyledContext();
  useEffect(() => {
    setFocused(open);
  }, [open, setFocused]);
  return null;
};

export const scrollArrowThreshold = 8;

// ── Scroll Arrow (sticky inside scrollable panels) ────────────

export const ScrollArrow = ({
  direction,
  scrollRef,
  visible,
  arrowScrollDirRef,
}: {
  direction: 'up' | 'down';
  scrollRef: RefObject<HTMLElement | null>;
  visible: boolean;
  arrowScrollDirRef: RefObject<'up' | 'down' | null>;
}) => {
  const isUp = direction === 'up';
  const distanceToEdge = useCallback(
    (el: HTMLElement) => (isUp ? el.scrollTop : el.scrollHeight - el.clientHeight - el.scrollTop),
    [isUp],
  );
  const scrollToward = useCallback(
    (el: HTMLElement, px: number) => {
      el.scrollTop += isUp ? -px : px;
    },
    [isUp],
  );
  const { handlePointerEnter, handlePointerLeave } = useHoverScrollLoop({
    scrollRef,
    arrowScrollDirRef,
    direction,
    visible,
    distanceToEdge,
    scrollToward,
  });

  const Icon = isUp ? CaretUpIcon : CaretDownIcon;
  const { knobProps } = useResolvedKnobs();
  const iconSize = knobProps.controlIcon.width;
  const transitionProps = getInputFrameTransitionProps(
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TransitionProp is string | object | null; only the string form is forwarded
    typeof knobProps.transition === 'string' ? knobProps.transition : undefined,
  );
  const transitionStyle = transitionProps && 'style' in transitionProps ? transitionProps.style : undefined;

  return (
    <View
      position="sticky"
      top={isUp ? 0 : undefined}
      bottom={isUp ? undefined : 0}
      height={0}
      zIndex={2}>
      <View
        data-mpo-scroll-arrow=""
        data-direction={direction}
        data-icon-size={String(iconSize)}
        position="absolute"
        left={0}
        right={0}
        top={isUp ? 0 : undefined}
        bottom={isUp ? undefined : 0}
        {...knobProps.controlIcon}
        width="100%"
        alignItems="center"
        justifyContent="center"
        pointerEvents={visible ? 'auto' : 'none'}
        opacity={visible ? 1 : 0}
        {...transitionProps}
        style={{
          ...transitionStyle,
          background: isUp
            ? 'linear-gradient(to bottom, var(--background) 40%, transparent)'
            : 'linear-gradient(to top, var(--background) 40%, transparent)',
        }}
        onPointerEnter={visible ? handlePointerEnter : undefined}
        onPointerLeave={handlePointerLeave}>
        <View
          position="relative"
          zIndex={1}
          {...knobProps.controlIcon}
          style={{ lineHeight: 0 }}>
          <Icon size={iconSize} />
        </View>
      </View>
    </View>
  );
};
