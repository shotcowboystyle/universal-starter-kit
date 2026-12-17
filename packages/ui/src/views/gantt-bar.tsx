import { Intent, keyboardFocusRingProps, useReadableTextOn, useResolvedKnobs, wasKeyboardFocus } from '@repo/theme';
import type { KeyboardEvent, ReactNode } from 'react';
import { Text, XStack, YStack } from 'tamagui';

import { withInterp } from '../shared/t';

import { webOnlyProps } from './dom-interop';
import { dragSpread } from './drag-handlers';
import type { GanttViewContext } from './gantt-context';
import {
  barGeometry,
  formatSpanLabel,
  ganttTaskAccessibleLabel,
  isBoundedSpan,
  openBarGeometry,
  openSpanLabelParts,
  resizeSpanByDays,
  shiftSpanByDays,
} from './gantt-math';
import type { GanttOpenSpan, GanttResizeEdge, GanttSpan } from './gantt-math';
import { boundedSpan, clampProgress } from './gantt-types';
import type { DragPreview, GanttSpanRef, GanttTask, ResizePreview } from './gantt-types';
import { isNonEmpty } from './guards';

const SESSION_OPACITY = 0.85;

/** Bar opacity: a live drag/resize wins, then the open-ended rail's value, then the resting value. */
const barOpacity = (sessionLive: boolean, eternal: boolean, eternalOpacity: number, restOpacity: number): number => {
  if (sessionLive) {
    return SESSION_OPACITY;
  }
  return eternal ? eternalOpacity : restOpacity;
};

const barCursor = (draggable: boolean, pressable: boolean) => {
  if (draggable) {
    return 'grab';
  }
  return pressable ? 'pointer' : undefined;
};

const HANDLE_WIDE_PX = 8;
const HANDLE_NARROW_PX = 4;

/** Resize handle width by bar width: none when the bar is too narrow to grab an edge. */
const resizeHandleWidth = (barWidth: number): number => {
  if (barWidth >= 24) {
    return HANDLE_WIDE_PX;
  }
  return barWidth >= 12 ? HANDLE_NARROW_PX : 0;
};

const openSide = (geom: { eternal: boolean; openStart: boolean }): 'both' | 'start' | 'end' => {
  if (geom.eternal) {
    return 'both';
  }
  return geom.openStart ? 'start' : 'end';
};

const previewSpanFor = (
  bounded: GanttSpan | null,
  activeDrag: DragPreview | null,
  activeResize: ResizePreview | null,
  dayDelta: number,
): GanttSpan | null => {
  if (bounded === null) {
    return null;
  }
  if (activeDrag) {
    return shiftSpanByDays(bounded, dayDelta);
  }
  return activeResize ? resizeSpanByDays(bounded, activeResize.edge, activeResize.dayDelta) : null;
};

const MIN_LIVE_WIDTH_PX = 6;

const liveWidthFor = (width: number, activeResize: ResizePreview | null): number => {
  if (!activeResize) {
    return width;
  }
  const dragged = activeResize.edge === 'end' ? width + activeResize.logicalDx : width - activeResize.logicalDx;
  return Math.max(MIN_LIVE_WIDTH_PX, dragged);
};

const liveTransformFor = (
  activeDrag: DragPreview | null,
  activeResize: ResizePreview | null,
  dirSign: number,
): number => {
  if (activeDrag) {
    return activeDrag.dx;
  }
  return activeResize && activeResize.edge === 'start' ? activeResize.logicalDx * dirSign : 0;
};

/**
 * Semantic intents ride their hue sub-theme (`<Intent name>` → `$color9`,
 * tint-independent); the default/accent identity stays on the base
 * theme's `$accentBackground`. Explicit `color` values pass through
 * untouched — they are values, not chrome (Axiom 11).
 */
const BarIntentWrap = ({ intent, children }: { intent?: GanttTask['intent']; children: ReactNode }): ReactNode => {
  if (!intent || intent === 'accent') {
    return children;
  }
  return <Intent name={intent}>{children}</Intent>;
};

/** Title ink on a filled bar — paper or ink, whichever clears AA on the fill. */
const GanttBarLabel = ({ title, fill }: { title: string; fill: string }) => {
  const { knobProps } = useResolvedKnobs();
  const ink = useReadableTextOn(fill);
  return (
    <Text
      color={ink ?? '$color1'}
      {...knobProps.label}
      numberOfLines={1}
      paddingHorizontal={knobProps.control.paddingHorizontal}
      pointerEvents="none"
      zIndex={1}
      aria-hidden>
      {`${title}\u200B`}
    </Text>
  );
};

/** Open-end mark: the bar label's ink, so it reads on every fill. */
const GanttOpenEdgeMark = ({
  fill,
  glyph,
  side,
  edge,
}: {
  fill: string;
  glyph: string;
  side: { left: number } | { right: number };
  edge: 'start' | 'end';
}) => {
  const { knobProps } = useResolvedKnobs();
  const ink = useReadableTextOn(fill);
  return (
    <Text
      position="absolute"
      {...side}
      {...knobProps.label}
      color={ink ?? '$color12'}
      opacity={0.75}
      pointerEvents="none"
      aria-hidden
      {...{ [`data-gantt-open-${edge}`]: 'true' }}>
      {glyph}
    </Text>
  );
};

/**
 * The bar's spoken name. Bounded spans keep the exact wording they had
 * ("Design review, Mar 10 – Mar 12"); the open shapes say which end is
 * open in words, because "…" is silence to a screen reader.
 */
const spanAccessibleName = (t: GanttViewContext['t'], title: string, span: GanttOpenSpan): string => {
  if (isBoundedSpan(span)) {
    return ganttTaskAccessibleLabel({ title, start: span.start, end: span.end });
  }
  const parts = openSpanLabelParts(span);
  if (parts.start !== undefined) {
    return withInterp(t('{{title}}, from {{start}}, no end'), { title, start: parts.start });
  }
  if (parts.end !== undefined) {
    return withInterp(t('{{title}}, until {{end}}, no start'), { title, end: parts.end });
  }
  return withInterp(t('{{title}}, always, no dates'), { title });
};

interface BarProps {
  task: GanttTask;
  spanRef: GanttSpanRef;
  ctx: GanttViewContext;
}

const isActivationKey = (key: string): boolean => key === 'Enter' || key === ' ';
const isHorizontalArrow = (key: string): key is 'ArrowLeft' | 'ArrowRight' =>
  key === 'ArrowLeft' || key === 'ArrowRight';

/** Everything a bar derives from its span and the live sessions. */
const barState = ({ task, spanRef, ctx }: BarProps) => {
  const { span } = spanRef;
  const bounded = boundedSpan(spanRef);
  const geom = openBarGeometry(span, ctx.range, ctx.pxPerDay);
  const activeDrag = ctx.drag && ctx.drag.key === spanRef.key ? ctx.drag : null;
  const activeResize = ctx.resize && ctx.resize.key === spanRef.key ? ctx.resize : null;
  const sessionLive = activeDrag !== null || activeResize !== null;
  const dayDelta = activeDrag?.dayDelta ?? activeResize?.dayDelta ?? 0;
  const previewSpan = previewSpanFor(bounded, activeDrag, activeResize, dayDelta);
  const color = span.color ?? task.color;
  const intent = span.intent ?? task.intent;
  return {
    span,
    bounded,
    geom,
    activeDrag,
    activeResize,
    sessionLive,
    dayDelta,
    previewSpan,
    previewGeom: previewSpan ? barGeometry(previewSpan, ctx.range.start, ctx.pxPerDay) : null,
    // Live geometry: a move rides a pure transform; a resize tracks the
    // dragged edge 1:1 (the opposite edge stays put in both directions).
    liveWidth: liveWidthFor(geom.width, activeResize),
    liveTransformX: liveTransformFor(activeDrag, activeResize, ctx.dirSign),
    color,
    intent,
    title: span.title ?? task.title,
    fill: color ?? (intent && intent !== 'accent' ? '$color9' : '$accentBackground'),
    // Progress is a fraction of a DURATION; an open span has none, so a bar
    // that claimed 40% of forever would be inventing the denominator.
    progress: bounded ? clampProgress(span.progress ?? task.progress) : null,
  };
};

type BarState = ReturnType<typeof barState>;

/** Snapped drop preview (the raw bar tracks the pointer 1:1). */
const DropPreview = ({ barKey, state, ctx }: { barKey: string; state: BarState; ctx: GanttViewContext }) => {
  const { previewGeom } = state;
  const { knobProps, canvasPos, barInset, barHeight } = ctx;
  if (!state.sessionLive || state.dayDelta === 0 || !previewGeom) {
    return null;
  }
  return (
    <YStack
      position="absolute"
      {...canvasPos(previewGeom.x)}
      width={previewGeom.width}
      top={barInset}
      height={barHeight}
      {...knobProps.borderRadius}
      borderWidth={knobProps.inputSurface.borderWidth}
      borderColor="$accentColor"
      backgroundColor="$accentBackground"
      opacity={0.25}
      pointerEvents="none"
      {...{ 'data-gantt-drop-preview': barKey }}
    />
  );
};

/** "This end is not an end" — a mark, never a cap. */
const OpenEdgeMarks = ({ state, ctx }: { state: BarState; ctx: GanttViewContext }) => {
  const { geom, fill } = state;
  const { rtl } = ctx;
  // An open END is physically on the right in LTR and on the left in RTL —
  // the chevron follows the mirror, and so does which glyph it is.
  return (
    <>
      {geom.openStart && (
        <GanttOpenEdgeMark
          fill={fill}
          glyph={rtl ? '»' : '«'}
          side={rtl ? { right: 2 } : { left: 2 }}
          edge="start"
        />
      )}
      {geom.openEnd && (
        <GanttOpenEdgeMark
          fill={fill}
          glyph={rtl ? '«' : '»'}
          side={rtl ? { left: 2 } : { right: 2 }}
          edge="end"
        />
      )}
    </>
  );
};

/** Live date label while dragging (honest preview of the commit). */
const DragLabel = ({ span, ctx }: { span: GanttSpan; ctx: GanttViewContext }) => {
  const { knobProps, axisHeight, rtl } = ctx;
  return (
    <XStack
      position="absolute"
      top={-(axisHeight - 6)}
      {...(rtl ? { right: 0 } : { left: 0 })}
      backgroundColor="$background"
      {...knobProps.borderRadius}
      borderWidth={knobProps.inputSurface.borderWidth}
      borderColor="$borderColor"
      paddingHorizontal={knobProps.control.paddingHorizontal}
      pointerEvents="none"
      zIndex={4}
      {...{ 'data-gantt-drag-label': 'true' }}>
      <Text
        {...knobProps.label}
        color="$color"
        numberOfLines={1}>
        {formatSpanLabel(span)}
      </Text>
    </XStack>
  );
};

/** One edge-resize handle (web pointer; native resize deferred). */
const ResizeHandle = ({
  task,
  spanRef,
  edge,
  side,
  width,
  visible,
  ctx,
}: BarProps & { edge: GanttResizeEdge; side: 'left' | 'right'; width: number; visible: boolean }) => (
  <YStack
    position="absolute"
    {...{ [side]: 0 }}
    top={0}
    bottom={0}
    width={width}
    cursor="ew-resize"
    backgroundColor={visible ? '$color12' : 'transparent'}
    opacity={visible ? 0.28 : 0}
    {...webOnlyProps({
      onPointerDown: (e) => {
        ctx.handleResizePointerDown(task, spanRef, edge, e);
      },
    })}
    {...{ 'data-gantt-resize-handle': edge }}
  />
);

/** Handles map physical sides to logical edges (mirrored under RTL). */
const ResizeHandles = ({ state, ...props }: BarProps & { state: BarState }) => {
  const { ctx } = props;
  const width = state.bounded ? resizeHandleWidth(state.geom.width) : 0;
  if (!ctx.webDragEnabled || width === 0) {
    return null;
  }
  const visible = ctx.hoveredId === props.task.id || state.sessionLive;
  return (
    <>
      <ResizeHandle
        {...props}
        edge={ctx.rtl ? 'end' : 'start'}
        side="left"
        width={width}
        visible={visible}
      />
      <ResizeHandle
        {...props}
        edge={ctx.rtl ? 'start' : 'end'}
        side="right"
        width={width}
        visible={visible}
      />
    </>
  );
};

/**
 * Native drag surface: responders live on a plain fill view because the bar's
 * Tamagui pressability would clobber them (Kanban keeps its drag responders
 * off the pressable Card the same way).
 */
const NativeDragSurface = ({ task, spanRef, state, ctx }: BarProps & { state: BarState }) => {
  if (!ctx.nativeDragEnabled || !state.bounded) {
    return null;
  }
  return (
    <YStack
      position="absolute"
      top={0}
      left={0}
      right={0}
      bottom={0}
      zIndex={5}
      {...dragSpread(ctx.getBarDragProps(task, spanRef))}
    />
  );
};

const BarProgress = ({ progress, rtl }: { progress: number | null; rtl: boolean }) => {
  if (progress == null || progress <= 0 || Number.isNaN(progress)) {
    return null;
  }
  return (
    <YStack
      position="absolute"
      top={0}
      bottom={0}
      {...(rtl ? { right: 0 } : { left: 0 })}
      width={`${progress}%`}
      backgroundColor="$color12"
      opacity={0.22}
      pointerEvents="none"
      {...{ 'data-gantt-progress': String(progress) }}
    />
  );
};

/** Square the capped corners on an open edge: the open side is physically mirrored under RTL. */
const squaredCorners = (rtl: boolean, openStart: boolean, openEnd: boolean) => {
  const squareStart = rtl
    ? { borderTopRightRadius: 0, borderBottomRightRadius: 0 }
    : { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 };
  const squareEnd = rtl
    ? { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }
    : { borderTopRightRadius: 0, borderBottomRightRadius: 0 };
  return { ...(openStart ? squareStart : null), ...(openEnd ? squareEnd : null) };
};

/** Keyboard on a bar: Enter/Space press it, arrows reschedule it when it is movable. */
const barKeyDown =
  ({ task, spanRef, ctx }: BarProps, bounded: GanttSpan | null) =>
  (ke: KeyboardEvent) => {
    if (isActivationKey(ke.key)) {
      ke.preventDefault?.();
      ke.stopPropagation?.();
      ctx.onItemPress?.(task);
      return;
    }
    if (isHorizontalArrow(ke.key) && ctx.dragEnabled && bounded) {
      ke.preventDefault?.();
      ke.stopPropagation?.();
      ctx.handleBarKeyboardMove(task, spanRef, ke.key, ke.shiftKey);
    }
  };

/** Native drag responders own the tap → press is handled on release. */
const barPressHandler = ({ task, ctx }: BarProps, bounded: GanttSpan | null) =>
  ctx.nativeDragEnabled && bounded
    ? undefined
    : (e?: { stopPropagation?: () => void }) => {
        e?.stopPropagation?.();
        if (!ctx.suppressClickRef.current) {
          ctx.onItemPress?.(task);
        }
      };

/** Hover and focus bookkeeping shared by the bar and its row. */
const barFocusProps = ({ task, spanRef, ctx }: BarProps) => ({
  onFocus: () => {
    ctx.setFocusedBarId(spanRef.key);
    ctx.setBarKeyboardRing(wasKeyboardFocus());
  },
  onBlur: () => {
    ctx.setFocusedBarId((id) => (id === spanRef.key ? null : id));
    ctx.setBarKeyboardRing(false);
  },
  // Tamagui forwards onHoverIn/onHoverOut at runtime; the RN-flavored
  // View prop type omits them .
  ...webOnlyProps({
    onHoverIn: () => {
      ctx.setHoveredId(task.id);
    },
    onHoverOut: () => {
      ctx.setHoveredId((id) => (id === task.id ? null : id));
    },
  }),
});

/** One drawn span on a row: the bar (or rail) with its live drag/resize geometry, marks, handles and a11y. */
export const GanttBar = (props: BarProps) => {
  const { task, spanRef, ctx } = props;
  const { knobProps, canvasPos, barInset, barHeight, railHeight, webLayoutTransition, rtl } = ctx;
  const state = barState(props);
  const { geom, bounded, sessionLive, fill, progress } = state;
  const barKey = spanRef.key;
  const boxHeight = geom.eternal ? railHeight : barHeight;
  const isBarFocused = ctx.focusedBarId === barKey;

  return (
    <BarIntentWrap intent={isNonEmpty(state.color) ? undefined : state.intent}>
      <DropPreview
        barKey={barKey}
        state={state}
        ctx={ctx}
      />
      <YStack
        position="absolute"
        {...canvasPos(geom.x)}
        width={state.liveWidth}
        top={barInset + (barHeight - boxHeight) / 2}
        height={boxHeight}
        x={state.liveTransformX}
        zIndex={sessionLive ? 3 : 1}
        {...knobProps.borderRadius}
        {...squaredCorners(rtl, geom.openStart, geom.openEnd)}
        backgroundColor={fill}
        // A rail reads as chrome, not as a duration somebody set.
        opacity={barOpacity(sessionLive, geom.eternal, 0.55, 1)}
        hoverStyle={{ opacity: barOpacity(sessionLive, geom.eternal, 0.7, 0.9) }}
        pressStyle={{ opacity: 0.8 }}
        cursor={barCursor(bounded !== null && ctx.webDragEnabled, ctx.onItemPress !== undefined)}
        justifyContent="center"
        // Committed/reverted geometry jumps tween on web; the live
        // drag/resize tracking stays 1:1 (no transition while the session
        // is live).
        transition={sessionLive ? undefined : webLayoutTransition}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui YStack is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
        role="button"
        tabIndex={0}
        aria-label={spanAccessibleName(ctx.t, state.title, state.span)}
        // One ring on the bar (the perceived control), keyboard-only.
        {...(isBarFocused && ctx.barKeyboardRing ? keyboardFocusRingProps : { outlineWidth: 0 })}
        {...barFocusProps(props)}
        onKeyDown={barKeyDown(props, bounded)}
        {...{ 'data-gantt-bar': barKey }}
        {...(geom.eternal ? { 'data-gantt-rail': 'true' } : null)}
        {...(geom.openStart || geom.openEnd ? { 'data-gantt-span-open': openSide(geom) } : null)}
        {...(ctx.nativeDragEnabled ? null : dragSpread(ctx.getBarDragProps(task, spanRef)))}
        onPress={barPressHandler(props, bounded)}>
        <BarProgress
          progress={progress}
          rtl={rtl}
        />
        {!geom.eternal && state.liveWidth >= 44 && (
          <GanttBarLabel
            title={state.title}
            fill={fill}
          />
        )}
        <OpenEdgeMarks
          state={state}
          ctx={ctx}
        />
        {state.previewSpan && (
          <DragLabel
            span={state.previewSpan}
            ctx={ctx}
          />
        )}
        <ResizeHandles
          {...props}
          state={state}
        />
        <NativeDragSurface
          {...props}
          state={state}
        />
      </YStack>
    </BarIntentWrap>
  );
};
