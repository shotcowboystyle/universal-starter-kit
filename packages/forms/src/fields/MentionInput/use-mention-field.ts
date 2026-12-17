import { useDismiss, useInteractions } from '@floating-ui/react';
import type { KnobProps } from '@repo/theme';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SizeTokens, TamaguiElement } from 'tamagui';

import { useFloatingPanel } from '../../FloatingPanel';
import { getFieldHeight } from '../../shared/utils';
import { scrollRowIntoView } from '../scroll-row-into-view';

import { findTextArea, measureCaretRect } from './caret-rect';
import type { TextAreaHandle } from './caret-rect';
import {
  filterSuggestions,
  findTrigger,
  insertMentionEdit,
  mentionForDelete,
  menuDimensionByToken,
  parseMentionValue,
  removeMentionEdit,
  stepIndex,
  suggestionKeyAction,
  textChangeEdit,
} from './mention-model';
import type { MentionConfig, MentionData, MentionItem, MentionValue } from './mention-model';

const NO_MENTIONS: MentionConfig[] = [];
const blurCloseDelayMs = 150;
const MIN_ROW_HEIGHT_PX = 20;
const MIN_ROWS_MULTIPLIER = 3;
const MAX_ROWS_MULTIPLIER = 8;
// Fallback if nestedControl is missing. Live rows use nestedControl.px.
const MEDIA_SLOT_FALLBACK = 32;

interface MentionSelectionEvent {
  nativeEvent?: { selection?: { start: number } };
}

interface MentionKeyEvent {
  key?: string;
  nativeEvent?: { key?: string };
  preventDefault?: () => void;
}

interface DocInput {
  valueProp: string | MentionValue | undefined;
  /** Seed for an uncontrolled field; any shape {@link parseMentionValue} accepts. */
  defaultValue: unknown;
  onChange: ((value: MentionValue) => void) | undefined;
  onTextChange: ((text: string) => void) | undefined;
}

/** The `{ text, mentions }` document: controlled from `value`, else held locally, and emitted on every edit. */
const useMentionDoc = ({ valueProp, defaultValue, onChange, onTextChange }: DocInput) => {
  const initialValue = parseMentionValue(valueProp ?? defaultValue);
  const [text, setText] = useState(initialValue.text);
  const [mentionList, setMentionList] = useState<MentionData[]>(initialValue.mentions);
  const fieldRef = useRef<{ handleChange: (value: MentionValue) => void } | null>(null);
  const isControlled = valueProp !== undefined;
  const displayed = useMemo(
    () => (isControlled ? parseMentionValue(valueProp) : { text, mentions: mentionList }),
    [isControlled, valueProp, text, mentionList],
  );

  const adoptValue = useCallback((next: MentionValue) => {
    setText(next.text);
    setMentionList(next.mentions);
  }, []);

  const emit = useCallback(
    (next: MentionValue) => {
      if (!isControlled) {
        adoptValue(next);
      }
      onChange?.(next);
      onTextChange?.(next.text);
      fieldRef.current?.handleChange(next);
    },
    [adoptValue, isControlled, onChange, onTextChange],
  );

  useEffect(() => {
    if (valueProp === undefined) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- a controlled value arriving after mount must display without emitting onChange (create-mode seeding), and `displayed` cannot derive it because the uncontrolled mirror must follow
    adoptValue(parseMentionValue(valueProp));
  }, [valueProp, adoptValue]);

  /** Lets the bound field receive every emitted value. */
  const bindField = useCallback((handleChange: (value: MentionValue) => void) => {
    fieldRef.current = { handleChange };
  }, []);

  return { text, mentionList, bindField, isControlled, displayed, handleAdoptValue: adoptValue, emit };
};

/** Which trigger (`@`, `#`, ...) the caret word starts with, and the query typed after it. */
const useSuggestionState = (checkForTrigger: ReturnType<typeof useTriggerMap>['checkForTrigger']) => {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [currentTrigger, setCurrentTrigger] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Suggestion rows are not focused (activedescendant). Paint the
  // inset ring only while the active row was chosen by keyboard/typing.
  const [keyboardHighlight, setKeyboardHighlight] = useState(false);
  const prevQueryRef = useRef('');

  const closeSuggestions = useCallback(() => {
    setShowSuggestions(false);
    setCurrentTrigger(null);
    prevQueryRef.current = '';
  }, []);

  const updateTriggerState = useCallback(
    (currentText: string, position: number) => {
      const triggerInfo = checkForTrigger(currentText, position);
      if (!triggerInfo) {
        closeSuggestions();
        return;
      }
      setCurrentTrigger(triggerInfo.trigger);
      setSearchQuery(triggerInfo.query);
      setShowSuggestions(true);
      setKeyboardHighlight(true);
      if (triggerInfo.query !== prevQueryRef.current) {
        setSelectedIndex(0);
      }
      prevQueryRef.current = triggerInfo.query;
    },
    [checkForTrigger, closeSuggestions],
  );

  return {
    showSuggestions,
    setShowSuggestions,
    currentTrigger,
    searchQuery,
    selectedIndex,
    setSelectedIndex,
    keyboardHighlight,
    setKeyboardHighlight,
    closeSuggestions,
    updateTriggerState,
  };
};

const useTriggerMap = (mentions: MentionConfig[]) => {
  const triggerMap = useMemo(() => new Map(mentions.map((config) => [config.trigger, config])), [mentions]);
  const checkForTrigger = useCallback(
    (currentText: string, position: number) => findTrigger(currentText, position, triggerMap),
    [triggerMap],
  );
  return { triggerMap, checkForTrigger };
};

const useMentionTriggers = (mentions: MentionConfig[]) => {
  const { triggerMap, checkForTrigger } = useTriggerMap(mentions);
  const state = useSuggestionState(checkForTrigger);
  const { showSuggestions, currentTrigger, searchQuery } = state;
  const suggestions = useMemo(
    () =>
      showSuggestions && currentTrigger !== null && currentTrigger !== ''
        ? filterSuggestions(triggerMap.get(currentTrigger), searchQuery)
        : [],
    [showSuggestions, currentTrigger, searchQuery, triggerMap],
  );
  // Uniform slot decision is per-list — if any visible row has media,
  // all rows reserve the slot; an all-text list (e.g. hashtags) has none.
  const suggestionsHaveMedia = useMemo(() => suggestions.some((item) => Boolean(item.avatar)), [suggestions]);
  return { triggerMap, checkForTrigger, suggestions, suggestionsHaveMedia, ...state };
};

type Triggers = ReturnType<typeof useMentionTriggers>;

/** Textarea element and caret position; `moveCaret` records a new caret everywhere it is read. */
const useTextAreaCaret = () => {
  const textAreaRef = useRef<TextAreaHandle | null>(null);
  const prevCursorRef = useRef(0);
  const [cursorPosition, setCursorPosition] = useState(0);
  const getWebTextAreaElement = useCallback(() => findTextArea(textAreaRef.current), []);
  const moveCaret = useCallback((position: number) => {
    prevCursorRef.current = position;
    setCursorPosition(position);
  }, []);
  return { textAreaRef, prevCursorRef, cursorPosition, getWebTextAreaElement, moveCaret };
};

type Caret = ReturnType<typeof useTextAreaCaret>;
type Doc = ReturnType<typeof useMentionDoc>;

interface EditingInput {
  doc: Doc;
  triggers: Triggers;
  caret: Caret;
  onMentionSelect: ((mention: MentionItem, trigger: string) => void) | undefined;
}

/** Puts the caret back in the textarea after an edit that rebuilt the value. */
const refocusAt = (caret: Caret, position: number, fallbackFocus: boolean) => {
  setTimeout(() => {
    const el = caret.getWebTextAreaElement();
    if (el) {
      el.focus();
      el.setSelectionRange(position, position);
    } else if (fallbackFocus) {
      caret.textAreaRef.current?.focus?.();
    }
  }, 0);
};

const useMentionEditing = ({ doc, triggers, caret, onMentionSelect }: EditingInput) => {
  const { displayed, emit } = doc;
  const { updateTriggerState, checkForTrigger, triggerMap, currentTrigger, closeSuggestions } = triggers;
  const { cursorPosition, moveCaret, prevCursorRef, getWebTextAreaElement } = caret;

  const handleTextChange = useCallback(
    (newText: string) => {
      const domCaret = getWebTextAreaElement()?.selectionStart ?? null;
      const edit = textChangeEdit(displayed, newText, domCaret, prevCursorRef.current);
      emit(edit.value);
      moveCaret(edit.cursor);
      updateTriggerState(newText, edit.cursor);
    },
    [displayed, emit, updateTriggerState, getWebTextAreaElement, moveCaret, prevCursorRef],
  );

  const handleSelectionChange = useCallback(
    (event: MentionSelectionEvent) => {
      const selection = event.nativeEvent?.selection;
      if (selection !== undefined) {
        moveCaret(selection.start);
        updateTriggerState(displayed.text, selection.start);
      }
    },
    [displayed.text, updateTriggerState, moveCaret],
  );

  // Web caret tracking: the DOM `select` event fires on every caret move
  // (clicks, arrow keys, typing), unlike RN's onSelectionChange
  const handleWebSelect = useCallback(() => {
    const el = getWebTextAreaElement();
    const position = el?.selectionStart ?? null;
    if (el === null || position === null) {
      return;
    }
    moveCaret(position);
    updateTriggerState(el.value, position);
  }, [getWebTextAreaElement, updateTriggerState, moveCaret]);

  const insertMention = useCallback(
    (item: MentionItem) => {
      if (currentTrigger === null || currentTrigger === '') {
        return;
      }
      const hit = checkForTrigger(displayed.text, cursorPosition);
      if (!hit) {
        return;
      }
      const insertSpace = triggerMap.get(currentTrigger)?.insertSpace !== false;
      const edit = insertMentionEdit({
        current: displayed,
        hit: { ...hit, trigger: currentTrigger },
        cursor: cursorPosition,
        item,
        insertSpace,
      });
      emit(edit.value);
      moveCaret(edit.cursor);
      closeSuggestions();
      onMentionSelect?.(item, currentTrigger);
      refocusAt(caret, edit.cursor, true);
    },
    [
      displayed,
      cursorPosition,
      currentTrigger,
      checkForTrigger,
      triggerMap,
      onMentionSelect,
      emit,
      moveCaret,
      closeSuggestions,
      caret,
    ],
  );

  const removeMention = useCallback(
    (mention: MentionData) => {
      const edit = removeMentionEdit(displayed, mention);
      emit(edit.value);
      moveCaret(edit.cursor);
      updateTriggerState(edit.value.text, edit.cursor);
      refocusAt(caret, edit.cursor, false);
    },
    [displayed, emit, updateTriggerState, moveCaret, caret],
  );

  return { handleTextChange, handleSelectionChange, handleWebSelect, insertMention, removeMention };
};

type Editing = ReturnType<typeof useMentionEditing>;

interface KeysInput {
  doc: Doc;
  triggers: Triggers;
  caret: Caret;
  editing: Editing;
}

const keyOf = (event: MentionKeyEvent): string =>
  (event.key === undefined || event.key === '' ? event.nativeEvent?.key : event.key) ?? '';

const useMentionKeys = ({ doc, triggers, caret, editing }: KeysInput) => {
  const { suggestions, selectedIndex, showSuggestions, currentTrigger } = triggers;
  const { setShowSuggestions, setSelectedIndex, setKeyboardHighlight } = triggers;
  const { insertMention, removeMention } = editing;

  const handleSuggestionKey = useCallback(
    (key: string, event: MentionKeyEvent) => {
      const action = suggestionKeyAction(key, suggestions.length);
      if (action === null) {
        return;
      }
      event.preventDefault?.();
      if (action === 'close') {
        setShowSuggestions(false);
      } else if (action === 'pick') {
        const picked = suggestions.at(selectedIndex);
        if (picked !== undefined) {
          insertMention(picked);
        }
      } else {
        setKeyboardHighlight(true);
        setSelectedIndex((prev) => stepIndex(prev, suggestions.length, action));
      }
    },
    [suggestions, selectedIndex, insertMention, setShowSuggestions, setKeyboardHighlight, setSelectedIndex],
  );

  const handleKeyDown = useCallback(
    (event: MentionKeyEvent) => {
      const key = keyOf(event);
      const caretPosition = caret.getWebTextAreaElement()?.selectionStart ?? caret.cursorPosition;

      // Slack: Backspace/Delete at a mention token eats the whole token.
      if (key === 'Backspace' || key === 'Delete') {
        const mention = mentionForDelete(doc.displayed.mentions, caretPosition, key);
        if (mention) {
          event.preventDefault?.();
          removeMention(mention);
          return;
        }
      }

      if (!showSuggestions || currentTrigger === null || currentTrigger === '') {
        return;
      }

      handleSuggestionKey(key, event);
    },
    [showSuggestions, currentTrigger, doc.displayed.mentions, caret, removeMention, handleSuggestionKey],
  );

  return { handleKeyDown };
};

/** Blur closes the list after a beat so a press on a suggestion still lands; pressing cancels the close. */
const useBlurClose = (setShowSuggestions: (show: boolean) => void) => {
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (blurTimeoutRef.current !== null) {
        clearTimeout(blurTimeoutRef.current);
      }
    },
    [],
  );

  const handleBlurInternal = useCallback(() => {
    blurTimeoutRef.current = setTimeout(() => {
      setShowSuggestions(false);
    }, blurCloseDelayMs);
  }, [setShowSuggestions]);

  const cancelBlurClose = useCallback(() => {
    if (blurTimeoutRef.current !== null) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
  }, []);

  return { handleBlurInternal, cancelBlurClose };
};

interface PanelInput {
  triggerActive: boolean;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  closeSuggestions: () => void;
}

const useMentionPanel = ({ triggerActive, disabled, readOnly, closeSuggestions }: PanelInput) => {
  const panel = useFloatingPanel({
    open: triggerActive,
    onOpenChange: (nextOpen) => {
      if (!nextOpen) {
        closeSuggestions();
      }
    },
    disabled: disabled === true || readOnly === true,
    fitContent: true,
  });
  const dismiss = useDismiss(panel.context, {
    outsidePressEvent: 'click',
    ancestorScroll: false,
  });
  const { getFloatingProps } = useInteractions([dismiss]);
  return { panel, getFloatingProps };
};

type Panel = ReturnType<typeof useMentionPanel>['panel'];

interface CaretAnchorInput {
  panel: Panel;
  triggerActive: boolean;
  caret: Caret;
  text: string;
}

/** Anchors the floating list to the caret (a virtual reference), and to the textarea for portal placement. */
const useCaretAnchor = ({ panel, triggerActive, caret, text }: CaretAnchorInput) => {
  const { getWebTextAreaElement, cursorPosition } = caret;
  const getCaretClientRect = useCallback((): DOMRect => {
    const fallback = DOMRect.fromRect({ x: 0, y: 0, width: 1, height: 16 });
    const textAreaElement = getWebTextAreaElement();
    if (typeof window === 'undefined' || !textAreaElement) {
      return fallback;
    }
    return measureCaretRect(textAreaElement, text, cursorPosition);
  }, [getWebTextAreaElement, text, cursorPosition]);

  useEffect(() => {
    const el = getWebTextAreaElement();
    if (el) {
      panel.triggerRef.current = el;
    }
  });

  useLayoutEffect(() => {
    if (!triggerActive) {
      return;
    }
    const rect = getCaretClientRect();
    panel.refs.setReference({ getBoundingClientRect: () => rect });
    panel.update();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the reference only needs re-measuring when the list opens or the caret/text moves
  }, [triggerActive, cursorPosition, text]);
};

/** Keeps the keyboard-active row in view by measuring the real row, same as Select's controlled-scrolling adjustment. */
const useActiveRowVisible = (hasSuggestions: boolean, selectedIndex: number, panel: Panel) => {
  const itemRefs = useRef<(TamaguiElement | null)[]>([]);
  useEffect(() => {
    if (!hasSuggestions) {
      return;
    }
    const floating = panel.refs.floating.current;
    const item = itemRefs.current[selectedIndex];
    if (!floating || !item || !('getBoundingClientRect' in item)) {
      return;
    }
    scrollRowIntoView(floating, item);
  }, [selectedIndex, hasSuggestions, panel.refs.floating]);
  const registerRow = useCallback((index: number, node: TamaguiElement | null) => {
    itemRefs.current[index] = node;
  }, []);
  return { registerRow };
};

/** The subset of resolved MentionInput props the behavior reads. */
export interface MentionFieldProps {
  mentions?: MentionConfig[];
  value?: string | MentionValue;
  defaultValue?: unknown;
  onChange?: (value: MentionValue) => void;
  onTextChange?: (text: string) => void;
  onMentionSelect?: (mention: MentionItem, trigger: string) => void;
  minHeight?: number;
  maxHeight?: number;
  size?: SizeTokens;
  disabled?: boolean;
  readOnly?: boolean;
}

interface MentionFieldEnv {
  id: string;
  knobProps: KnobProps;
  hydrationTouch: boolean;
}

interface SurfaceInput {
  triggerActive: boolean;
  hasSuggestions: boolean;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  triggers: Triggers;
  caret: Caret;
  text: string;
}

/** The floating panel with its caret anchor, row scrolling and blur-close behavior. */
const useMentionSurface = ({
  triggerActive,
  hasSuggestions,
  disabled,
  readOnly,
  triggers,
  caret,
  text,
}: SurfaceInput) => {
  const { panel, getFloatingProps } = useMentionPanel({
    triggerActive,
    disabled,
    readOnly,
    closeSuggestions: triggers.closeSuggestions,
  });
  const { handleBlurInternal, cancelBlurClose } = useBlurClose(triggers.setShowSuggestions);
  useCaretAnchor({ panel, triggerActive, caret, text });
  const { registerRow } = useActiveRowVisible(hasSuggestions, triggers.selectedIndex, panel);
  return { panel, getFloatingProps, handleBlurInternal, cancelBlurClose, registerRow };
};

/** Textarea size in px and rows, from the size token unless the caller pinned a height. */
const textAreaMetrics = (props: MentionFieldProps, { knobProps, hydrationTouch }: MentionFieldEnv) => {
  const resolvedSizeToken: SizeTokens = props.size ?? knobProps.sizeToken;
  const minHeight = props.minHeight ?? getFieldHeight(resolvedSizeToken, MIN_ROWS_MULTIPLIER, hydrationTouch);
  const maxHeight = props.maxHeight ?? getFieldHeight(resolvedSizeToken, MAX_ROWS_MULTIPLIER, hydrationTouch);
  const minRows = Math.max(1, Math.round(minHeight / MIN_ROW_HEIGHT_PX));
  return { minHeight, minRows, maxRows: Math.max(minRows, Math.round(maxHeight / MIN_ROW_HEIGHT_PX)) };
};

/** Menu box: the active trigger's own size wins over the size-token default. */
const menuMetrics = (activeConfig: MentionConfig | null | undefined, knobProps: KnobProps) => ({
  suggestionsMaxHeight: activeConfig?.menuHeight ?? menuDimensionByToken(knobProps.sizeToken, 160, 240),
  suggestionsMinWidth: activeConfig?.menuWidth ?? menuDimensionByToken(knobProps.sizeToken, 180, 240),
});

/** Document, trigger/suggestion state, caret, editing and key handling, and the floating list wiring. */
export const useMentionField = (props: MentionFieldProps, env: MentionFieldEnv) => {
  const { id, knobProps } = env;
  const { disabled, readOnly } = props;

  const doc = useMentionDoc({
    valueProp: props.value,
    defaultValue: props.defaultValue,
    onChange: props.onChange,
    onTextChange: props.onTextChange,
  });
  const triggers = useMentionTriggers(props.mentions ?? NO_MENTIONS);
  const caret = useTextAreaCaret();
  const editing = useMentionEditing({ doc, triggers, caret, onMentionSelect: props.onMentionSelect });
  const { handleKeyDown } = useMentionKeys({ doc, triggers, caret, editing });

  // GitHub/Slack keep the popup open on a live trigger even when the query
  // matches nothing (empty state). Disabled/readOnly still open nothing.
  const triggerActive = Boolean(!disabled && !readOnly && triggers.showSuggestions && triggers.currentTrigger);
  const hasSuggestions = triggerActive && triggers.suggestions.length > 0;
  const surface = useMentionSurface({
    triggerActive,
    hasSuggestions,
    disabled,
    readOnly,
    triggers,
    caret,
    text: doc.displayed.text,
  });

  const selectedItem = hasSuggestions ? triggers.suggestions.at(triggers.selectedIndex) : undefined;

  return {
    ...textAreaMetrics(props, env),
    ...menuMetrics(
      triggers.currentTrigger === null ? null : triggers.triggerMap.get(triggers.currentTrigger),
      knobProps,
    ),
    doc,
    triggers,
    caret,
    editing,
    handleKeyDown,
    handleBlurInternal: surface.handleBlurInternal,
    triggerActive,
    hasSuggestions,
    panel: surface.panel,
    getFloatingProps: surface.getFloatingProps,
    registerRow: surface.registerRow,
    mediaSlot: knobProps.nestedControl.px ?? MEDIA_SLOT_FALLBACK,
    suggestionListId: `${id}-suggestions`,
    selectedOptionId: selectedItem && `${id}-option-${selectedItem.id}`,
    handleSuggestionPress: (item: MentionItem) => {
      surface.cancelBlurClose();
      editing.insertMention(item);
    },
  };
};

export type MentionField = ReturnType<typeof useMentionField>;
