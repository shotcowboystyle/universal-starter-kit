import type { PointerEvent as ReactPointerEvent } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** Pointer (web) or responder (native) handlers a draggable chip, bar or handle spreads on. */
export interface DragHandlerProps {
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onStartShouldSetResponder?: () => boolean;
  onMoveShouldSetResponder?: () => boolean;
  onResponderTerminationRequest?: () => boolean;
  onResponderGrant?: (event: GestureResponderEvent) => void;
  onResponderMove?: (event: GestureResponderEvent) => void;
  onResponderRelease?: (event: GestureResponderEvent) => void;
  onResponderTerminate?: () => void;
}

/** Pass drag handlers through a JSX spread: Tamagui's View prop type omits them, the host view accepts them. */
export const dragSpread = (props: DragHandlerProps): object => props;
