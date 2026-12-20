import { ensureFocusVisibleRing, keyboardFocusRingProps, menuRowFrame } from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import type { UIEvent } from 'react';
import { Avatar, Text, XStack, YStack, styled } from 'tamagui';
import type { GetProps, TamaguiElement } from 'tamagui';

import { panelTransition } from '../../FloatingPanel';
import { PanelPortal } from '../../FloatingPanel/PanelPortal';
import { formCommonColors, formInputColors } from '../../shared/color-ramps';
import { flattenStateStyles } from '../../shared/flat-states';
import { ScrollArrow } from '../../shared/floating-list';
import { t } from '../../shared/t';
import { zIndex } from '../../shared/z-index';

import { mentionSecondary } from './mention-model';
import type { MentionItem } from './mention-model';
import type { MentionField } from './use-mention-field';

// One fontSize step below the field size token — the T-HELPER register for the
// secondary (role/description) line, matching the shared suggestion-row recipe.
const helperFontSizeMap = new Map<string, string>([
  ['3', '2'],
  ['4', '3'],
  ['5', '4'],
]);

// The row spans the full menu width and owns ALL padding
// (the overlay container owns only its border), so the active/hover highlight
// runs edge-to-edge. One implementation: geometry IS the shared
// `menuRowFrame` recipe from theme (same frame as SelectRow and the
// DropdownMenu item row). Suggestion-list concerns stay local: cursor,
// gap, vertical padding, and the form-input color ramp.
const MentionSuggestionItem = styled(XStack, {
  name: 'MentionSuggestionItem',
  // Rows are not tab stops (aria-activedescendant). The focus-visible ring is
  // the belt if a row ever takes real focus; the keyboard-active row paints
  // keyboardFocusRingProps below (fill and ring stay orthogonal).
  ...flattenStateStyles({
    ...menuRowFrame,
    paddingVertical: '2',
    gap: '2',
    cursor: 'pointer',
    hoverStyle: { backgroundColor: formInputColors.background.focus },
    focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
  }),
  // A variant fill replaces the frame's whole `backgroundColor` in v3, hover
  // clause included, so each fill restates the row hover.
  variants: {
    selected: {
      true: { backgroundColor: formInputColors.background.focus },
      false: { backgroundColor: `transparent hover:${formInputColors.background.focus}` },
    },
  } as const,
});

type MentionTextProps = GetProps<typeof Text>;

/** GitHub/Slack: bold the query hit inside the suggestion label. */
const MentionMatchText = ({ text, query, ...rest }: MentionTextProps & { text: string; query: string }) => {
  const needle = query.trim();
  const idx = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (idx === -1) {
    return <Text {...rest}>{text}</Text>;
  }
  return (
    <Text {...rest}>
      {text.slice(0, idx)}
      <Text
        {...rest}
        fontWeight="700">
        {text.slice(idx, idx + needle.length)}
      </Text>
      {text.slice(idx + needle.length)}
    </Text>
  );
};

interface MentionAvatarProps {
  item: MentionItem;
  mediaSlot: number;
  fontSize: string;
}

/** When any row in the list has media, every row reserves the same fixed slot (initials fallback, centered) so the text columns share one left edge. */
const MentionAvatarSlot = ({ item, mediaSlot, fontSize }: MentionAvatarProps) => (
  <YStack
    width={mediaSlot}
    height={mediaSlot}
    alignItems="center"
    justifyContent="center"
    flexShrink={0}
    data-media-slot={mediaSlot}>
    <Avatar
      size={mediaSlot}
      circular>
      {item.avatar !== undefined && item.avatar !== '' ? <Avatar.Image src={item.avatar} /> : null}
      <Avatar.Fallback
        backgroundColor={formInputColors.background.focus}
        justifyContent="center"
        alignItems="center">
        <Text fontSize={fontSize}>{item.display[0]}</Text>
      </Avatar.Fallback>
    </Avatar>
  </YStack>
);

interface MentionRowProps {
  m: MentionField;
  knobProps: KnobProps;
  item: MentionItem;
  index: number;
  id: string;
}

const MentionRow = ({ m, knobProps, item, index, id }: MentionRowProps) => {
  const { triggers, registerRow, mediaSlot, handleSuggestionPress } = m;
  const active = index === triggers.selectedIndex;
  const keyboardRing = active && triggers.keyboardHighlight;
  const secondary = mentionSecondary(item, triggers.currentTrigger ?? '');
  const helperFontSize = helperFontSizeMap.get(knobProps.sizeToken) ?? '2';
  return (
    <MentionSuggestionItem
      ref={(node: TamaguiElement | null) => {
        registerRow(index, node);
      }}
      selected={active}
      onPress={() => {
        handleSuggestionPress(item);
      }}
      onMouseEnter={() => {
        triggers.setKeyboardHighlight(false);
        triggers.setSelectedIndex(index);
      }}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui styled XStack row; a native <option> cannot host the row layout
      role="option"
      id={`${id}-option-${item.id}`}
      aria-selected={active}
      data-keyboard-ring={keyboardRing ? 'true' : undefined}
      {...(keyboardRing ? keyboardFocusRingProps : undefined)}>
      {triggers.suggestionsHaveMedia && (
        <MentionAvatarSlot
          item={item}
          mediaSlot={mediaSlot}
          fontSize={helperFontSize}
        />
      )}
      <YStack
        flex={1}
        minWidth={0}>
        <MentionMatchText
          text={item.display}
          query={triggers.searchQuery}
          {...knobProps.label}
        />
        {secondary !== undefined && secondary !== '' ? (
          <MentionMatchText
            text={secondary}
            query={triggers.searchQuery}
            fontSize={helperFontSize}
            color={formCommonColors.muted}
            {...knobProps.body}
          />
        ) : null}
      </YStack>
    </MentionSuggestionItem>
  );
};

const NoMatches = ({ knobProps }: { knobProps: KnobProps }) => (
  <YStack
    paddingHorizontal="3"
    paddingVertical="2"
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui YStack layout container; <output> would change styling semantics
    role="status"
    aria-live="polite">
    <Text
      fontSize={helperFontSizeMap.get(knobProps.sizeToken) ?? '2'}
      color={formCommonColors.muted}
      {...knobProps.body}>
      {t('No matches')}
    </Text>
  </YStack>
);

interface MentionDropdownProps {
  m: MentionField;
  id: string;
  knobProps: KnobProps;
}

/** The floating suggestion list, portalled to the caret-anchored panel. */
export const MentionDropdown = ({ m, id, knobProps }: MentionDropdownProps) => {
  const { panel, triggers, hasSuggestions, triggerActive } = m;
  if (!panel.mounted) {
    return null;
  }
  // Same clobber the FloatingPanel web branch carried: the complete
  // `elevatedSurface` fragment ends in a web-only `style: { boxShadow }`, and a
  // second `style` prop on one element replaces rather than merges — so
  // spreading it after the positioning style dropped `position: fixed`. Fold
  // its style in instead of letting the two compete.
  const { style: elevatedSurfaceStyle, ...elevatedSurfaceProps } = panel.knobProps.elevatedSurface;
  return (
    <PanelPortal anchor={panel.triggerRef.current}>
      <YStack
        {...m.getFloatingProps({
          ref: panel.refs.setFloating,
          style: {
            ...elevatedSurfaceStyle,
            position: panel.strategy,
            top: panel.y ?? 0,
            left: panel.x ?? 0,
            scrollbarWidth: 'none',
            zIndex: zIndex.dropdown,
            overflow: 'auto',
            opacity: panel.visible ? 1 : 0,
            transform: panel.visible ? 'scale(1)' : 'scale(0.96)',
            transition: panel.knobProps.transition === undefined ? 'none' : panelTransition,
            transformOrigin: panel.placement.startsWith('top') ? 'bottom left' : 'top left',
          },
          onScroll: (e: UIEvent<HTMLElement>) => {
            panel.updateArrows(e.currentTarget);
          },
        })}
        outlineWidth={0}
        pointerEvents={panel.visible ? 'auto' : 'none'}
        {...elevatedSurfaceProps}
        borderRadius={panel.dropdownRadius}
        padding={0}
        maxHeight={m.suggestionsMaxHeight}
        minWidth={m.suggestionsMinWidth}
        // SAFETY: Tamagui's Role union omits 'listbox'; 'list' is the nearest member and the DOM role attribute is emitted verbatim.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- literal cast to satisfy Tamagui's narrower Role union
        role={'listbox' as 'list'}
        id={m.suggestionListId}
        aria-label={t('Suggestions')}>
        <ScrollArrow
          direction="up"
          scrollRef={panel.refs.floating}
          visible={panel.arrowUp}
          arrowScrollDirRef={panel.arrowScrollDirRef}
        />
        {/* Rows are direct children of the scroll container — no padded
            wrapper, the container owns only its border. */}
        {hasSuggestions
          ? triggers.suggestions.map((item, index) => (
              <MentionRow
                key={item.id}
                m={m}
                knobProps={knobProps}
                item={item}
                index={index}
                id={id}
              />
            ))
          : triggerActive && <NoMatches knobProps={knobProps} />}
        <ScrollArrow
          direction="down"
          scrollRef={panel.refs.floating}
          visible={panel.arrowDown}
          arrowScrollDirRef={panel.arrowScrollDirRef}
        />
      </YStack>
    </PanelPortal>
  );
};
