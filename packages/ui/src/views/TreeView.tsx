import { FlashList } from '@shopify/flash-list';
import React, { useCallback, useId, useMemo, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { Text, View, XStack, YStack, isWeb } from 'tamagui';

import { EmptyState } from '../layouts/Page';
import { useTranslation } from '../shared/i18n';

import { useDomRefCallback } from './dom-interop';
import { useTreeDrag } from './tree-view-drag';
import { dragOverlayModel, overlayLift } from './tree-view-drag-math';
import { useTreeKeys } from './tree-view-keys';
import { ACCENT_BACKGROUND, useTreeLook } from './tree-view-look';
import type { TreeLook } from './tree-view-look';
import { DefaultNodeIcon, TreeRow } from './tree-view-rows';
import type { RowActions, TreeRowShared } from './tree-view-rows';
import { useListHandlers, useRevealEffect, useScrollBridge, useScrollRefs, useScrollToIndex } from './tree-view-scroll';
import {
  useCollapsedSelectedAncestors,
  useFlatNodes,
  useToggleNode,
  useTreeExpansion,
  useTreeFocus,
  useTreeMotion,
} from './tree-view-state';
import type { FlatNode, TreeDragUi, TreeSettle, TreeViewProps } from './tree-view-types';

export type { TreeNode, TreeViewDisplay, TreeViewHotkeys, TreeViewProps } from './tree-view-types';

type TranslateFn = ReturnType<typeof useTranslation>['t'];

// ── Controller ──────────────────────────────────────────────

/** Expansion, scroll bridge, motion, flattened rows and the reveal / initial-offset scheduler. */
const useTreeData = <T,>(
  props: TreeViewProps<T>,
  look: TreeLook,
  containerRef: React.RefObject<HTMLElement | null>,
) => {
  const { nodes, onNodeToggle, initialScrollOffset, onScrollOffsetChange, revealRequest, onRevealComplete } = props;
  const { expandedIds, setExpandedIds } = useTreeExpansion({
    nodes,
    defaultExpandedIds: props.defaultExpandedIds,
    expandedIds: props.expandedIds,
    onExpandedIdsChange: props.onExpandedIdsChange,
    expandByDefault: props.expandByDefault ?? false,
  });
  const refs = useScrollRefs<T>({ initialScrollOffset, onScrollOffsetChange, hasNodes: nodes.length > 0 });
  const bridge = useScrollBridge(refs, containerRef);
  const { motion, setMotion, rowHeightsRef, getRowHeight } = useTreeMotion({
    nodes,
    expandedIds,
    hasTransition: look.hasTransition,
    estimateSize: look.estimateSize,
  });
  const toggleNode = useToggleNode(expandedIds, setExpandedIds, refs.cancelInitialScroll, onNodeToggle);
  const flatNodes = useFlatNodes(nodes, expandedIds);
  useRevealEffect({
    refs,
    bridge,
    containerRef,
    nodes,
    expandedIds,
    flatNodes,
    motion,
    setMotion,
    setExpandedIds,
    revealRequest,
    onRevealComplete,
    viewportHeight: look.height,
  });
  const scrollToIndex = useScrollToIndex(refs, flatNodes.length);
  return {
    expandedIds,
    refs,
    bridge,
    motion,
    setMotion,
    rowHeightsRef,
    getRowHeight,
    toggleNode,
    flatNodes,
    scrollToIndex,
  };
};

type TreeData<T> = ReturnType<typeof useTreeData<T>>;

/** What a row does to the tree (scroller bookkeeping, selection press, reorder handle). */
const useRowActions = <T,>(
  data: TreeData<T>,
  focus: ReturnType<typeof useTreeFocus<T>>,
  drag: ReturnType<typeof useTreeDrag<T>>,
  onNodeSelect: TreeViewProps<T>['onNodeSelect'],
): RowActions<T> => {
  const { refs, bridge, rowHeightsRef, toggleNode } = data;
  const { renderedRowsRef } = refs;
  const { scheduleScroll } = bridge;
  const { focusRowByPress } = focus;
  const { suppressClickRef, handleDragHandlePointerDown } = drag;

  const trackRow = useCallback(
    (id: string, mounted: boolean) => {
      if (mounted) {
        renderedRowsRef.current.add(id);
      } else {
        renderedRowsRef.current.delete(id);
      }
      scheduleScroll();
    },
    [renderedRowsRef, scheduleScroll],
  );

  const measureRow = useCallback(
    (id: string, height: number) => {
      if (height > 0) {
        rowHeightsRef.current.set(id, height);
      }
      scheduleScroll();
    },
    [rowHeightsRef, scheduleScroll],
  );

  const pressRow = useCallback(
    (item: FlatNode<T>, index: number) => {
      // A completed drag's terminating click is not a selection.
      if (suppressClickRef.current) {
        return;
      }
      focusRowByPress(index);
      // Branch rows toggle on press (EUI/VS Code semantics): the
      // whole row is the expand target, not a sub-44px caret.
      if (item.hasChildren) {
        toggleNode(item.node);
      }
      onNodeSelect?.(item.node);
    },
    [focusRowByPress, onNodeSelect, suppressClickRef, toggleNode],
  );

  return useMemo(
    () => ({ trackRow, measureRow, pressRow, startDrag: handleDragHandlePointerDown }),
    [trackRow, measureRow, pressRow, handleDragHandlePointerDown],
  );
};

/** Focus, drag-reorder, keyboard and the list's scroll callbacks, wired to the tree data. */
const useTreeInteraction = <T,>(
  props: TreeViewProps<T>,
  data: TreeData<T>,
  look: TreeLook,
  containerRef: React.RefObject<HTMLElement | null>,
  t: TranslateFn,
) => {
  const { nodes, onNodeSelect, onNodeMove, selectedId, hotkeys } = props;
  const { expandedIds, refs, bridge, setMotion, getRowHeight, toggleNode, flatNodes, scrollToIndex } = data;
  const focus = useTreeFocus({ flatNodes, scrollToIndex, toggleNode });
  const collapsedSelectedAncestors = useCollapsedSelectedAncestors(nodes, selectedId, expandedIds);
  const drag = useTreeDrag({
    nodes,
    expandedIds,
    flatNodes,
    focusedIndex: focus.focusedIndex,
    getRowHeight,
    containerRef,
    flashListRef: refs.flashListRef,
    onNodeMove,
    hasTransition: look.hasTransition,
    setMotion,
    cancelInitialScroll: refs.cancelInitialScroll,
    scrollToIndex,
    t,
  });
  const listHandlers = useListHandlers(refs, bridge, drag.recordScroll);
  const handleTreeKeyDown = useTreeKeys({
    overrides: hotkeys,
    containerRef,
    flatNodes,
    focus,
    drag,
    toggleNode,
    onNodeSelect,
  });
  const rowActions = useRowActions(data, focus, drag, onNodeSelect);
  return { focus, collapsedSelectedAncestors, drag, listHandlers, handleTreeKeyDown, rowActions };
};

// ── Drag chrome ─────────────────────────────────────────────

interface DropLineProps<T> {
  dragUi: TreeDragUi<T>;
  topOfFlatIndex: (flatIndex: number) => number;
  dragScrollY: number;
  look: TreeLook;
}

/** Drop-target line between rows, indented to the destination depth. Logical padding keeps it RTL-correct. */
const DropLine = <T,>({ dragUi, topOfFlatIndex, dragScrollY, look }: DropLineProps<T>) => {
  const { indicator } = dragUi;
  if (indicator?.kind !== 'line') {
    return null;
  }
  return (
    <XStack
      {...{ 'data-treeview-drop-indicator': 'line' }}
      position="absolute"
      top={0}
      left={0}
      right={0}
      y={topOfFlatIndex(indicator.flatIndex) - dragScrollY - 1}
      height={2}
      paddingInlineStart={look.rowPad.paddingHorizontal}
      paddingInlineEnd={look.rowPad.paddingHorizontal}
      pointerEvents="none"
      zIndex={999}
      transition={dragUi.mode === 'keyboard' ? look.transition : 'none'}>
      <View
        width={indicator.depth * look.indentStep}
        flexShrink={0}
      />
      <View
        flex={1}
        height={2}
        borderRadius={1}
        backgroundColor={ACCENT_BACKGROUND}
      />
    </XStack>
  );
};

interface DragOverlayProps<T> {
  dragUi: TreeDragUi<T> | null;
  settle: TreeSettle<T> | null;
  look: TreeLook;
}

/**
 * Ghost overlay: clone of the dragged row outside the virtualized list.
 * Pointer mode tracks 1:1 with no tween; the drop/cancel settle leap tweens
 * with the animation knob.
 */
const DragOverlay = <T,>({ dragUi, settle, look }: DragOverlayProps<T>) => {
  const overlay = dragOverlayModel(dragUi, settle);
  if (!overlay) {
    return null;
  }
  const { knobProps, rowPad, rowGap, transition, iconSize } = look;
  const { node, phase, hasChildren, x, y, width, height } = overlay;
  return (
    <View
      {...{
        'data-treeview-overlay': 'true',
        'data-treeview-overlay-phase': phase,
      }}
      position="absolute"
      top={0}
      left={0}
      x={x}
      y={y}
      width={width}
      height={height}
      pointerEvents="none"
      zIndex={1000}
      transition={phase === 'pointer' ? 'none' : transition}>
      <XStack
        alignItems="center"
        height="100%"
        paddingHorizontal={rowPad.paddingHorizontal}
        gap={rowGap}
        {...knobProps.borderRadius}
        backgroundColor="background"
        borderWidth={1}
        borderColor="border-color"
        overflow="hidden"
        transition={transition}
        {...overlayLift(phase)}
        // Mounts at rest scale, then tweens up to the lift.
        scale={`${overlayLift(phase).scale} enter:1`}>
        <View
          {...knobProps.controlIcon}
          alignItems="center"
          justifyContent="center"
          flexShrink={0}>
          {node.icon ?? (
            <DefaultNodeIcon
              hasChildren={hasChildren}
              isExpanded={false}
              iconSize={iconSize}
            />
          )}
        </View>
        <Text
          {...knobProps.body}
          {...knobProps.label}
          color="color"
          numberOfLines={1}
          flexShrink={1}>
          {node.label}
        </Text>
      </XStack>
    </View>
  );
};

/** Screen-reader drag announcements (WAI-ARIA drag pattern). */
const DragAnnouncer = ({ text }: { text: string }) => (
  <View
    aria-live="assertive"
    aria-atomic
    {...{ 'data-treeview-announcer': 'true' }}
    position="absolute"
    width={1}
    height={1}
    overflow="hidden"
    opacity={0}
    pointerEvents="none">
    <Text>{text}</Text>
  </View>
);

/** Board props that only shape the tree; what is left spreads onto the frame stack. */
const splitTreeProps = <T,>({
  nodes: _nodes,
  renderNode: _renderNode,
  onNodeToggle: _onNodeToggle,
  onNodeSelect: _onNodeSelect,
  onNodeMove: _onNodeMove,
  estimateSize: _estimateSize,
  overscan: _overscan,
  height: _height,
  initialScrollOffset: _initialScrollOffset,
  onScrollOffsetChange: _onScrollOffsetChange,
  emptyMessage: _emptyMessage,
  defaultExpandedIds: _defaultExpandedIds,
  expandedIds: _expandedIds,
  onExpandedIdsChange: _onExpandedIdsChange,
  revealRequest: _revealRequest,
  onRevealComplete: _onRevealComplete,
  expandByDefault: _expandByDefault,
  display: _display,
  showExpansionArrows: _showExpansionArrows,
  selectedId: _selectedId,
  ariaLabel: _ariaLabel,
  hotkeys: _hotkeys,
  ...stackProps
}: TreeViewProps<T>) => stackProps;

/**
 * Generic virtualized tree view.
 *
 * Visual language is the VS Code / Primer / Carbon / Finder consensus:
 * flush rows (SP-EDGE), twistie + icon + label, indent guides at each
 * depth, selected = accent fill, keyboard focus = one inset ring on the
 * active row, stacked-group radius on the first/last row.
 *
 * Keyboard follows the WAI-ARIA tree pattern those systems share: one tab
 * stop, arrows move, Right expands then enters, Left collapses then climbs
 * to the parent, Home/End, typeahead. Pressing a branch row toggles it
 * (EUI/VS Code), so the caret is an indicator, not a sub-44px control.
 *
 * Motion (Axiom 4): expanding/collapsing a branch FLIPs surviving rows
 * and fades revealed children; the caret rotates. Tweened with
 * `knobProps.transition`, transform/opacity only. `animation: none` /
 * reduced motion jumps.
 *
 * @template T - Additional data type stored on the nodes
 */
export const TreeView = <T = unknown,>(props: TreeViewProps<T>) => {
  const { nodes, renderNode, selectedId, overscan = 10, showExpansionArrows = true } = props;
  const { t } = useTranslation();
  const containerRef = useRef<HTMLElement | null>(null);
  const containerViewRef = useDomRefCallback(containerRef);
  const treeId = useId();
  const look = useTreeLook(props);
  const data = useTreeData(props, look, containerRef);
  const { focus, collapsedSelectedAncestors, drag, listHandlers, handleTreeKeyDown, rowActions } = useTreeInteraction(
    props,
    data,
    look,
    containerRef,
    t,
  );
  const { flatNodes, refs, bridge, motion, expandedIds } = data;
  const { scheduleScroll: handleListChange, attachList } = bridge;
  const { dragUi, settle } = drag;
  const stackProps = splitTreeProps(props);

  if (nodes.length === 0) {
    return (
      <EmptyState
        compact
        title={props.emptyMessage ?? t('No items found')}
        {...stackProps}
      />
    );
  }

  const effectiveFocused = focus.focusedIndex >= flatNodes.length ? -1 : focus.focusedIndex;
  const shared: TreeRowShared<T> = {
    treeId,
    rowCount: flatNodes.length,
    look,
    effectiveFocused,
    selectedId,
    collapsedSelectedAncestors,
    motion,
    dragUi,
    settle,
    keyboardRing: focus.keyboardRing,
    showExpansionArrows,
    renderNode,
    canReorder: drag.canReorder,
    actions: rowActions,
  };

  // Rows span edge-to-edge inside the frame (SP-EDGE): the container
  // owns only the corner clip; rows own their inset, so hover/selection fills
  // and hit targets reach both edges. The tree is SF-TRANSPARENT, so it takes
  // the radius-only fragment — a border-bearing one would be unlicensed chrome
  // on a chromeless part.
  return (
    <YStack
      {...look.knobProps.containerRadius}
      overflow="hidden"
      {...stackProps}>
      <View
        ref={containerViewRef}
        role="tree"
        aria-label={props.ariaLabel ?? stackProps['aria-label']}
        {...{
          'data-nested-px': look.nestedPx,
          'data-indent-step': look.indentStep,
          'data-space': look.knobProps.space,
          'data-size': look.knobProps.size,
          'data-viewport-height': look.height,
          // Spec Part 3 TreeView: E-FLAT + SF-TRANSPARENT on this chromeless frame.
          'data-elevation-class': 'flat',
          'data-fill': 'transparent',
        }}
        aria-activedescendant={effectiveFocused >= 0 ? `${treeId}-node-${effectiveFocused}` : undefined}
        tabIndex={0}
        outlineWidth={0}
        outlineStyle="none"
        onFocus={focus.handleContainerFocus}
        onBlur={focus.handleContainerBlur}
        onKeyDown={handleTreeKeyDown}
        onLayout={handleListChange}
        {...(isWeb && { onWheel: refs.cancelInitialScroll, onPointerDown: refs.cancelInitialScroll })}
        position="relative"
        style={{
          height: look.height,
        }}>
        <FlashList
          keyboardShouldPersistTaps="handled"
          ref={attachList}
          data={flatNodes}
          drawDistance={overscan * look.estimateSize}
          keyExtractor={(item) => item.node.id}
          onLoad={listHandlers.handleLoad}
          onCommitLayoutEffect={handleListChange}
          onContentSizeChange={handleListChange}
          onScrollBeginDrag={listHandlers.handleScrollBeginDrag}
          extraData={{
            focused: effectiveFocused,
            selectedId,
            expandedIds,
            motion,
            dragUi,
            settle,
            keyboardRing: focus.keyboardRing,
            collapsedSelectedAncestors,
          }}
          onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
            listHandlers.handleScroll(e.nativeEvent.contentOffset.y);
          }}
          scrollEventThrottle={16}
          renderItem={({ item, index }) => (
            // Remount when a recycled cell switches nodes so state fills
            // and the caret never tween across two different rows.
            <TreeRow
              key={item.node.id}
              item={item}
              index={index}
              shared={shared}
            />
          )}
        />

        {dragUi && (
          <DropLine
            dragUi={dragUi}
            topOfFlatIndex={drag.topOfFlatIndex}
            dragScrollY={drag.dragScrollY}
            look={look}
          />
        )}

        <DragOverlay
          dragUi={dragUi}
          settle={settle}
          look={look}
        />

        {drag.canReorder && <DragAnnouncer text={drag.announcement} />}
      </View>
    </YStack>
  );
};
