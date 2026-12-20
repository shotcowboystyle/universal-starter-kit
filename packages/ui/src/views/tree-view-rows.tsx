import { DotsSixVerticalIcon, FileIcon, FolderIcon, FolderOpenIcon } from '@phosphor-icons/react';
import { flattenStateStyles } from '@repo/forms/shared/flat-states';
import {
  MIN_PRESS_TARGET,
  getGroupPosition,
  hairline,
  keyboardFocusRingProps,
  pressTargetHitSlop,
  stackRadiusProps,
} from '@repo/theme';
import React from 'react';
import type { ReactNode } from 'react';
import { Text, View, XStack, styled } from 'tamagui';

import { useTranslation } from '../shared/i18n';
import type { ViewLayoutEvent } from '../shared/layout-event';

import { webOnlyProps } from './dom-interop';
import { hasNode, isNonEmpty } from './guards';
import { ACCENT_BACKGROUND } from './tree-view-look';
import type { TreeLook } from './tree-view-look';
import { treeRowState } from './tree-view-row-state';
import type { RowState } from './tree-view-row-state';
import type { FlatNode, TreeDragUi, TreeMotion, TreeNode, TreeSettle } from './tree-view-types';

const DragHandleTarget = styled(View, { name: 'DragHandleTarget' });

interface DefaultNodeIconProps {
  hasChildren: boolean;
  isExpanded: boolean;
  iconSize: number;
}

export const DefaultNodeIcon = ({ hasChildren, isExpanded, iconSize }: DefaultNodeIconProps) => {
  if (hasChildren) {
    return isExpanded ? (
      <FolderOpenIcon
        size={iconSize}
        weight="duotone"
      />
    ) : (
      <FolderIcon
        size={iconSize}
        weight="duotone"
      />
    );
  }
  return (
    <FileIcon
      size={iconSize}
      weight="duotone"
    />
  );
};

const resolveLeadingIcon = <T,>(
  node: TreeNode<T>,
  hasChildren: boolean,
  isExpanded: boolean,
  iconSize: number,
): ReactNode => {
  if (hasChildren && isExpanded && hasNode(node.iconWhenExpanded)) {
    return node.iconWhenExpanded;
  }
  if (hasNode(node.icon)) {
    return node.icon;
  }
  return (
    <DefaultNodeIcon
      hasChildren={hasChildren}
      isExpanded={isExpanded}
      iconSize={iconSize}
    />
  );
};

/** What a row does to the tree: bookkeeping for the scroller, selection and the reorder handle. */
export interface RowActions<T> {
  trackRow: (id: string, mounted: boolean) => void;
  measureRow: (id: string, height: number) => void;
  pressRow: (item: FlatNode<T>, index: number) => void;
  startDrag: (item: FlatNode<T>, e: React.PointerEvent<HTMLElement>) => void;
}

/** Everything a row reads that is not its own node. */
export interface TreeRowShared<T> {
  treeId: string;
  rowCount: number;
  look: TreeLook;
  effectiveFocused: number;
  selectedId: string | undefined;
  collapsedSelectedAncestors: ReadonlySet<string>;
  motion: TreeMotion | null;
  dragUi: TreeDragUi<T> | null;
  settle: TreeSettle<T> | null;
  keyboardRing: boolean;
  showExpansionArrows: boolean;
  renderNode: ((node: TreeNode<T>, depth: number) => React.ReactNode) | undefined;
  canReorder: boolean;
  actions: RowActions<T>;
}

interface RowLabelProps<T> {
  node: TreeNode<T>;
  depth: number;
  isSelected: boolean;
  look: TreeLook;
  renderNode: TreeRowShared<T>['renderNode'];
}

const RowLabel = <T,>({ node, depth, isSelected, look, renderNode }: RowLabelProps<T>): ReactNode =>
  renderNode ? (
    renderNode(node, depth)
  ) : (
    <Text
      {...look.knobProps.body}
      {...look.knobProps.label}
      color={isSelected && isNonEmpty(look.onAccentLabel) ? look.onAccentLabel : 'color'}
      numberOfLines={1}
      flexShrink={1}>
      {node.label}
    </Text>
  );

interface ExpansionSlotProps {
  hasChildren: boolean;
  isExpanded: boolean;
  look: TreeLook;
}

/** Caret indicator only — the row is the toggle target. */
const ExpansionSlot = ({ hasChildren, isExpanded, look }: ExpansionSlotProps) => {
  const { knobProps, CollapsedCaretIcon, expandedCaretRotation, transition, iconSize } = look;
  if (!hasChildren) {
    return <View {...knobProps.controlIcon} />;
  }
  return (
    <View
      {...knobProps.controlIcon}
      alignItems="center"
      justifyContent="center"
      pointerEvents="none"
      // Indicator only — the row is the toggle target. One
      // caret that rotates (transform, knob tween) instead of
      // an icon swap, so the state change is continuous.
      rotate={isExpanded ? expandedCaretRotation : '0deg'}
      transition={transition}>
      <CollapsedCaretIcon
        size={iconSize}
        weight="bold"
      />
    </View>
  );
};

interface IndentGuidesProps {
  depth: number;
  isSelected: boolean;
  look: TreeLook;
}

const IndentGuides = ({ depth, isSelected, look }: IndentGuidesProps) => {
  const { indentStep, iconSize, isRTL } = look;
  return (
    <View
      width={depth * indentStep}
      flexShrink={0}
      alignSelf="stretch"
      position="relative"
      pointerEvents="none">
      {Array.from({ length: depth }, (_, guide) => {
        const inset = guide * indentStep + iconSize / 2;
        return (
          <View
            key={`guide-${guide}`}
            position="absolute"
            top={0}
            bottom={0}
            {...hairline.vline}
            pointerEvents="none"
            backgroundColor={isSelected ? 'color1' : 'border-color'}
            opacity={isSelected ? 0.35 : 0.5}
            {...(isRTL ? { right: inset } : { left: inset })}
          />
        );
      })}
    </View>
  );
};

interface DragHandleProps<T> {
  item: FlatNode<T>;
  look: TreeLook;
  startDrag: RowActions<T>['startDrag'];
}

/** Handle glyphs stay small; the hit target reaches the 44px floor via negative outset + hitSlop (pattern shared with Chip/Button). */
const DragHandle = <T,>({ item, look, startDrag }: DragHandleProps<T>) => {
  const { t } = useTranslation();
  const { knobProps, transition, iconSize, estimateSize } = look;
  const handleOutset = Math.max(0, (MIN_PRESS_TARGET - estimateSize) / 2);
  return (
    <DragHandleTarget
      data-treeview-handle={item.node.id}
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      minWidth={MIN_PRESS_TARGET}
      minHeight={MIN_PRESS_TARGET}
      marginVertical={-handleOutset}
      cursor="grab"
      opacity="0.6 hover:1"
      transition={transition}
      {...webOnlyProps({
        onPointerDown: (e) => {
          startDrag(item, e);
        },
      })}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View is the cross-platform primitive (no native <button> on RN); role supplies the accessibility semantics
      role="button"
      aria-label={t('Drag {{label}} to reorder', { label: item.node.label })}
      tabIndex={-1}
      hitSlop={pressTargetHitSlop(iconSize)}
      onPress={(e) => {
        e?.stopPropagation?.();
      }}>
      <DotsSixVerticalIcon
        size={iconSize}
        weight="bold"
        color={knobProps.textAccentColor}
      />
    </DragHandleTarget>
  );
};

/** Hover/press come from the knob state recipes (A-STATE); the selection tint stays sticky underneath them. */
const rowStateStyles = (control: TreeLook['control'], isSelected: boolean) => {
  const selectedFill = isSelected ? { backgroundColor: ACCENT_BACKGROUND } : undefined;
  return {
    hoverStyle: { ...control.hoverKnobProps, ...selectedFill },
    pressStyle: { ...control.pressKnobProps, ...selectedFill },
  };
};

interface TreeRowProps<T> {
  item: FlatNode<T>;
  index: number;
  shared: TreeRowShared<T>;
}

/** One row: selection, focus ring, FLIP motion, drag states and the reorder handle all derive from the same per-row values. */
export const TreeRow = <T,>({ item, index, shared }: TreeRowProps<T>) => {
  const { node, depth, hasChildren, isExpanded } = item;
  const { look, actions, treeId, rowCount, effectiveFocused, keyboardRing } = shared;
  const { knobProps, rowPad, rowGap, estimateSize, iconSize } = look;
  const isFocused = effectiveFocused === index;
  const state: RowState = treeRowState({ ...shared, node, transition: look.transition });
  const { isSelected, isDropParent } = state;
  const groupPosition = getGroupPosition(index, rowCount);

  return (
    <XStack
      // Remount when a recycled cell switches nodes so state fills
      // and the caret never tween across two different rows.
      key={node.id}
      ref={(row) => {
        actions.trackRow(node.id, Boolean(row));
      }}
      id={`${treeId}-node-${index}`}
      {...{ 'data-treeview-row': node.id }}
      {...(isDropParent && { 'data-treeview-drop-parent': 'true' })}
      {...(isFocused && { 'data-focused': true })}
      {...{ 'data-group-position': groupPosition }}
      role="treeitem"
      aria-expanded={hasChildren ? isExpanded : undefined}
      aria-selected={isSelected}
      aria-level={depth + 1}
      aria-setsize={rowCount}
      aria-posinset={index + 1}
      alignItems="center"
      minHeight={estimateSize}
      paddingVertical={rowPad.paddingVertical}
      paddingInlineEnd={rowPad.paddingHorizontal}
      paddingInlineStart={rowPad.paddingHorizontal}
      gap={rowGap}
      cursor="pointer"
      position="relative"
      y={state.y}
      transition={state.transition}
      {...stackRadiusProps(groupPosition, knobProps.borderRadius.borderRadius)}
      onLayout={(e: ViewLayoutEvent) => {
        actions.measureRow(node.id, e.nativeEvent.layout.height);
      }}
      // One fold: hover/press clauses must share the prop with its base value.
      {...flattenStateStyles({
        backgroundColor: state.background,
        opacity: state.opacity,
        ...rowStateStyles(look.control, isSelected),
      })}
      // Keyboard ring on the focused row only (activedescendant).
      // Selected is fill above; selected + keyboard-focused = both.
      {...(isFocused && keyboardRing ? keyboardFocusRingProps : { outlineWidth: 0 })}
      onPress={() => {
        actions.pressRow(item, index);
      }}>
      {depth > 0 ? (
        <IndentGuides
          depth={depth}
          isSelected={isSelected}
          look={look}
        />
      ) : null}

      {shared.showExpansionArrows && (
        <ExpansionSlot
          hasChildren={hasChildren}
          isExpanded={isExpanded}
          look={look}
        />
      )}

      <View
        {...knobProps.controlIcon}
        alignItems="center"
        justifyContent="center"
        flexShrink={0}>
        {resolveLeadingIcon(node, hasChildren, isExpanded, iconSize)}
      </View>

      <View
        flex={1}
        minWidth={0}
        justifyContent="center">
        <RowLabel
          node={node}
          depth={depth}
          isSelected={isSelected}
          look={look}
          renderNode={shared.renderNode}
        />
      </View>

      {shared.canReorder ? (
        <DragHandle
          item={item}
          look={look}
          startDrag={actions.startDrag}
        />
      ) : null}
    </XStack>
  );
};
