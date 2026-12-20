import { CaretDownIcon, CaretUpIcon } from '@phosphor-icons/react';
import { useResolvedKnobs } from '@repo/theme';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import { View } from 'tamagui';

import { FocusContext, getInputFrameTransitionProps } from '../InputParts';

import { useHoverScrollLoop } from './use-hover-scroll-loop';

const dropdownMaxRadiusTokenNum = 8;
// v3 radius tokens are bare keys: "4", "1-5".
const RADIUS_TOKEN = /^\d+(?:-\d+)?$/u;

// oxlint-disable-next-line react-doctor/only-export-components -- exported radius helper and threshold constant are consumed by sibling dropdown modules; moving them would change import paths
export const clampDropdownRadius = (fieldRadius: string): string | 0 => {
  if (fieldRadius === '0') {
    return 0;
  }
  if (RADIUS_TOKEN.test(fieldRadius)) {
    const num = Math.trunc(Number(fieldRadius.replace('-', '.')));
    return num > dropdownMaxRadiusTokenNum ? String(dropdownMaxRadiusTokenNum) : fieldRadius;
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

const ARROW_BY_DIRECTION = {
  up: {
    Icon: CaretUpIcon,
    edge: { top: 0 },
    gradient: 'linear-gradient(to bottom, var(--background) 40%, transparent)',
    distanceToEdge: (el: HTMLElement) => el.scrollTop,
    scrollToward: (el: HTMLElement, px: number) => {
      el.scrollTop -= px;
    },
  },
  down: {
    Icon: CaretDownIcon,
    edge: { bottom: 0 },
    gradient: 'linear-gradient(to top, var(--background) 40%, transparent)',
    distanceToEdge: (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop,
    scrollToward: (el: HTMLElement, px: number) => {
      el.scrollTop += px;
    },
  },
} as const;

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
  const { Icon, edge, gradient, distanceToEdge, scrollToward } = ARROW_BY_DIRECTION[direction];
  const { handlePointerEnter, handlePointerLeave } = useHoverScrollLoop({
    scrollRef,
    arrowScrollDirRef,
    direction,
    visible,
    distanceToEdge,
    scrollToward,
  });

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
      {...edge}
      height={0}
      zIndex={2}>
      <View
        data-mpo-scroll-arrow=""
        data-direction={direction}
        data-icon-size={String(iconSize)}
        position="absolute"
        left={0}
        right={0}
        {...edge}
        {...knobProps.controlIcon}
        width="100%"
        alignItems="center"
        justifyContent="center"
        pointerEvents={visible ? 'auto' : 'none'}
        opacity={visible ? 1 : 0}
        {...transitionProps}
        style={{ ...transitionStyle, background: gradient }}
        onPointerEnter={visible ? handlePointerEnter : undefined}
        onPointerLeave={handlePointerLeave}>
        <View
          position="relative"
          zIndex={1}
          {...knobProps.controlIcon}
          style={{ lineHeight: '0px' }}>
          <Icon size={iconSize} />
        </View>
      </View>
    </View>
  );
};
