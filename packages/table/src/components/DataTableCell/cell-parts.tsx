/**
 * Building blocks shared by the per-field cell editors: layout wrapper, modal
 * wrapper, the draft-until-commit editors and the value coercion helpers.
 */

import { Input, containsAcrossPanels } from '@repo/forms';
import { ensureCompositeFocusRing } from '@repo/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { View, isWeb } from 'tamagui';

import type { DataTableFieldProps } from '../../types';

import { CellModalEditor } from './CellModalEditor';

type InputInnerProps = ComponentProps<typeof Input>['inputProps'];

interface InlineTextRestProps extends DataTableFieldProps {
  inputProps?: InputInnerProps;
}

export const FLEX_START = 'flex-start';

/**
 * Hands a row value to a field editor typed as that editor's value. A
 * column's `field` declares the shape of its row values; the cell trusts that
 * contract (FieldDisplay owns lenient display of malformed values).
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters, typescript/no-unnecessary-type-parameters -- the single trust boundary between untyped row data and each editor's value type
export const asFieldValue = <T,>(value: unknown): T =>
  // SAFETY: row data is untyped at this boundary; the column's declared field type is the value contract.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no parse boundary exists for arbitrary row data; the column's field type is the contract
  value as T;

/** Text form of a cell value: null/undefined read as empty. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters, typescript/no-base-to-string -- coercion boundary for arbitrary row values; text-entry editors render whatever the row holds as text
export const toCellText = (value: unknown): string => (value == null ? '' : String(value));

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- parse boundary: Geolocation row values are serialized text or a coordinates object
export const toGeolocationText = (value: unknown): string => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Geolocation accepts serialized text or a coordinates object; this picks the serialization
  if (typeof value === 'string') {
    return value;
  }
  const hasValue = Boolean(value);
  return hasValue ? JSON.stringify(value) : '';
};

/**
 * Draft-until-commit wrapper for the inline single-line text editor.
 * Typing edits a local draft; Enter or blur commits it via onCommit;
 * Escape restores the pre-edit value without committing. Multiline text
 * is LC-06 oversized and routes through ModalCell instead.
 */
export const InlineTextEditor = ({
  value,
  onCommit,
  placeholder,
  disabled,
  readOnly,
  sizeToken,
  ariaLabel,
  restProps,
}: {
  value: unknown;
  onCommit: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  sizeToken?: string;
  /** Accessible name for the chromeless in-cell editor (column header). */
  ariaLabel?: string;
  restProps: InlineTextRestProps;
}) => {
  const committed = toCellText(value);
  const [draft, setDraft] = useState(committed);
  const [prevCommitted, setPrevCommitted] = useState(committed);
  // The Input field is uncontrolled (value maps to defaultValue), so Escape
  // has to remount it to push the reverted draft back into the DOM.
  const [resetKey, setResetKey] = useState(0);
  const draftRef = useRef(draft);
  // oxlint-disable-next-line react/refs -- latest-value ref: Enter/blur handlers must read the current draft synchronously
  draftRef.current = draft;
  const committedRef = useRef(committed);
  // oxlint-disable-next-line react/refs -- latest-value ref: Enter/blur handlers must read the current committed value synchronously
  committedRef.current = committed;

  // External value updates (row edits, story controls) reset the draft.
  if (prevCommitted !== committed) {
    setPrevCommitted(committed);
    setDraft(committed);
  }

  const commit = useCallback(() => {
    if (draftRef.current !== committedRef.current) {
      // Optimistically mark the draft committed so the paired web keydown +
      // native keypress handlers don't double-fire onCommit for one Enter.
      committedRef.current = draftRef.current;
      onCommit(draftRef.current);
    }
  }, [onCommit]);

  const cancel = useCallback(() => {
    if (draftRef.current === committedRef.current) {
      return;
    }
    setDraft(committedRef.current);
    setResetKey((key) => key + 1);
  }, []);

  const handleKeyPress = useCallback(
    (event: { key?: string; nativeEvent?: { key?: string } } | undefined) => {
      const key = event?.nativeEvent?.key ?? event?.key;
      if (key === 'Escape') {
        cancel();
      } else if (key === 'Enter') {
        commit();
      }
    },
    [cancel, commit],
  );

  const { inputProps: userInputProps, ...fieldRest } = restProps;

  return (
    <Input
      key={resetKey}
      value={draft}
      onChangeText={setDraft}
      onBlur={commit}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readOnly}
      size={sizeToken}
      {...fieldRest}
      inputProps={{
        ...(ariaLabel === undefined ? undefined : { 'aria-label': ariaLabel }),
        ...userInputProps,
        // Native fires onKeyPress; the DOM keypress event never fires for
        // Escape, so web needs onKeyDown to see it.
        onKeyPress: handleKeyPress,
        onKeyDown: handleKeyPress,
        onBlur: commit,
      }}
    />
  );
};

/**
 * Blurs a text input/textarea and reports whether it was one. Enter only
 * confirms from text inputs — Enter on a popover day button is the button's
 * activation (toggle), not a confirm.
 */
const blurTextEntry = (target: EventTarget): boolean => {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    // Blur first so uncontrolled editors (Stepper) flush their typed
    // text through onChange before the draft is committed.
    // oxlint-disable-next-line github/no-blur -- blurring flushes the uncontrolled editor's typed text through onChange before the commit
    target.blur();
    return true;
  }
  return false;
};

/**
 * Document-level listeners for an active draft session: Escape cancels,
 * pointer-down outside the cell subtree commits.
 */
const useDraftSessionListeners = (
  active: boolean,
  containerRef: RefObject<HTMLDivElement | null>,
  onCancel: () => void,
  onOutsidePointerDown: () => void,
) => {
  useEffect(() => {
    if (!isWeb || !active) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const handleDocKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    const handleDocPointerDown = (event: PointerEvent) => {
      if (!containsAcrossPanels(containerRef.current, event.target)) {
        onOutsidePointerDown();
      }
    };
    document.addEventListener('keydown', handleDocKeyDown, true);
    document.addEventListener('pointerdown', handleDocPointerDown, true);
    return () => {
      document.removeEventListener('keydown', handleDocKeyDown, true);
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
    };
  }, [active, containerRef, onCancel, onOutsidePointerDown]);
};

/**
 * Draft-until-commit wrapper for multi-step / free-entry picker editors
 * (Stepper, PhoneInput, OTP, MultiDatePicker). The wrapped field
 * edits a local draft; the draft only reaches the table's commit when the
 * user confirms — Enter inside a text input, or focus leaving the cell
 * (which includes dismissing a picker popover by clicking elsewhere).
 * Escape discards the draft and remounts the field so uncontrolled editors
 * (Stepper, PhoneInput) and popover-internal state reset to the committed
 * value.
 *
 * mode="change" (DateRangePicker) passes changes straight through to the
 * table — that picker only emits complete ranges, which are themselves the
 * confirm gesture — but keeps Escape-remount so a half-picked range (start
 * chosen, end pending) is discarded instead of lingering in the trigger.
 *
 * The picker popovers/panels render inline (CSS position:fixed, no React
 * portal), so their key and focus events bubble through this wrapper.
 * Native has no Escape/focus-out vocabulary; changes pass straight through
 * (previous behavior).
 */
/** Schedules a deferred commit on focus-out; a later focus-in (or unmount) cancels it. */
const useBlurTimer = () => {
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBlurTimer = useCallback(() => {
    if (blurTimerRef.current !== null) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearBlurTimer, [clearBlurTimer]);

  const scheduleBlurCommit = useCallback(
    (commit: () => void) => {
      clearBlurTimer();
      blurTimerRef.current = setTimeout(() => {
        blurTimerRef.current = null;
        commit();
      }, 0);
    },
    [clearBlurTimer],
  );

  return { clearBlurTimer, scheduleBlurCommit };
};

/**
 * External value updates (a commit landing, row edits) clear the draft so the
 * field tracks the new committed value. A value the field did not emit itself
 * also remounts it: Stepper and PhoneInput only read defaultValue on mount,
 * and the grid keeps its cells mounted across row commits (MPO-475).
 */
const useCommittedSync = <T,>(
  committed: T,
  hasDraft: boolean,
  clearDraft: () => void,
  shownRef: RefObject<T>,
  bumpResetKey: () => void,
) => {
  const [prevCommitted, setPrevCommitted] = useState(committed);
  if (!Object.is(prevCommitted, committed)) {
    setPrevCommitted(committed);
    if (hasDraft) {
      clearDraft();
    }
    // oxlint-disable-next-line react/refs -- render-phase prop adjustment: remount only for values the field did not emit itself (MPO-475)
    if (!Object.is(shownRef.current, committed)) {
      // oxlint-disable-next-line react/refs -- same render-phase adjustment; records the value now shown
      shownRef.current = committed;
      bumpResetKey();
    }
  }
};

/**
 * Confirms the active draft. The draft object itself stays until the committed
 * prop catches up (see useCommittedSync) so controlled fields don't flash the
 * stale value between the commit and the parent's data update.
 */
const commitActiveDraft = <T,>(
  active: { value: T } | null,
  committedRef: RefObject<T>,
  onCommit: (value: T) => void,
) => {
  if (!active || Object.is(active.value, committedRef.current)) {
    return;
  }
  // Optimistically mark the draft committed so the Enter path and the
  // trailing focus-out timer can't double-fire onCommit for one confirm.
  committedRef.current = active.value;
  onCommit(active.value);
};

/** The draft buffer, the key that remounts the field, and their resetters. */
const useDraftState = <T,>() => {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const clearDraft = useCallback(() => {
    setDraft(null);
  }, []);
  const bumpResetKey = useCallback(() => {
    setResetKey((key) => key + 1);
  }, []);
  return { draft, setDraft, resetKey, clearDraft, bumpResetKey };
};

/** Latest-value refs: document listeners and the blur timer read the current values synchronously. */
const useLatestRefs = <T,>(draft: { value: T } | null, committed: T, onCommit: (value: T) => void) => {
  const draftRef = useRef(draft);
  // oxlint-disable-next-line react/refs -- latest-value ref: document listeners and the blur timer read the current draft synchronously
  draftRef.current = draft;
  const committedRef = useRef(committed);
  // oxlint-disable-next-line react/refs -- latest-value ref: commitDraft compares against the current committed value synchronously
  committedRef.current = committed;
  const onCommitRef = useRef(onCommit);
  // oxlint-disable-next-line react/refs -- latest-callback ref: keeps commit handlers stable while calling the current onCommit
  onCommitRef.current = onCommit;
  const shownRef = useRef(committed);
  return { draftRef, committedRef, onCommitRef, shownRef };
};

/** The draft buffer plus its commit / cancel / change handlers (see DraftFieldEditor). */
const useDraftSession = <T,>(committed: T, onCommit: (value: T) => void, mode: 'confirm' | 'change') => {
  const { draft, setDraft, resetKey, clearDraft, bumpResetKey } = useDraftState<T>();
  // An interaction "session" starts on pointer-down inside the cell (or on
  // the first draft change) and installs document-level listeners: Escape
  // cancels, pointer-down outside the cell subtree commits. This is needed
  // because picker popovers close via floating-ui's own document Escape
  // listener while focus sits on document.body (day buttons aren't focus
  // targets), so React-tree keydown/blur handlers alone never see those
  // gestures.
  const [sessionActive, setSessionActive] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { draftRef, committedRef, onCommitRef, shownRef } = useLatestRefs(draft, committed, onCommit);
  const { clearBlurTimer, scheduleBlurCommit } = useBlurTimer();

  useCommittedSync(committed, draft !== null, clearDraft, shownRef, bumpResetKey);

  const commitDraft = useCallback(() => {
    clearBlurTimer();
    commitActiveDraft(draftRef.current, committedRef, onCommitRef.current);
  }, [clearBlurTimer, draftRef, committedRef, onCommitRef]);

  const cancelDraft = useCallback(() => {
    clearBlurTimer();
    setSessionActive(false);
    draftRef.current = null;
    setDraft(null);
    shownRef.current = committedRef.current;
    // Remount the field: uncontrolled editors and popover-internal state
    // (DateRange mid-pick) hold edits that no prop change can reset.
    bumpResetKey();
  }, [clearBlurTimer, bumpResetKey, draftRef, setDraft, shownRef, committedRef]);

  const handleDraftChange = useCallback(
    (value: T) => {
      shownRef.current = value;
      if (mode === 'change') {
        onCommitRef.current(value);
        return;
      }
      draftRef.current = { value };
      setDraft(draftRef.current);
      // Wheel/keyboard edits can create a draft without a pointer-down;
      // make sure the document listeners are active for it.
      setSessionActive(true);
    },
    [mode, shownRef, onCommitRef, draftRef, setDraft],
  );

  const emitDirect = useCallback(
    (value: T) => {
      onCommitRef.current(value);
    },
    [onCommitRef],
  );

  const endSessionAndCommit = useCallback(() => {
    setSessionActive(false);
    commitDraft();
  }, [commitDraft]);

  const handleStartSession = useCallback(() => {
    setSessionActive(true);
  }, []);

  useDraftSessionListeners(sessionActive, containerRef, cancelDraft, endSessionAndCommit);

  return {
    draft,
    resetKey,
    containerRef,
    clearBlurTimer,
    scheduleBlurCommit: () => {
      scheduleBlurCommit(commitDraft);
    },
    commitDraft,
    cancelDraft,
    handleDraftChange,
    emitDirect,
    handleStartSession,
  };
};

export const DraftFieldEditor = <T,>({
  committed,
  onCommit,
  mode = 'confirm',
  children,
}: {
  committed: T;
  onCommit: (value: T) => void;
  mode?: 'confirm' | 'change';
  children: (value: T, onChange: (value: T) => void) => ReactNode;
}) => {
  const session = useDraftSession(committed, onCommit, mode);

  if (!isWeb) {
    return <>{children(committed, session.emitDirect)}</>;
  }

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      session.cancelDraft();
      return;
    }
    if (event.key === 'Enter' && mode === 'confirm' && blurTextEntry(event.target)) {
      session.commitDraft();
    }
  };

  // A focus-out schedules the commit; a focus-in landing back inside the
  // cell (popover day buttons, OTP auto-advance, country combobox) cancels
  // it — so the draft only commits when focus fully leaves the cell.
  const confirmMode = mode === 'confirm';

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- display:contents event boundary for the wrapped field; the field itself owns role and focus
    <div
      key={session.resetKey}
      ref={session.containerRef}
      style={{ display: 'contents' }}
      onKeyDown={handleKeyDown}
      // oxlint-disable-next-line react/refs -- the session handlers only touch refs when invoked from events, never during render
      onPointerDownCapture={session.handleStartSession}
      onFocus={confirmMode ? session.clearBlurTimer : undefined}
      onBlur={confirmMode ? session.scheduleBlurCommit : undefined}>
      {children(session.draft ? session.draft.value : committed, session.handleDraftChange)}
    </div>
  );
};

export const CellWrapper = ({
  children,
  justify = FLEX_START,
  minWidth,
}: {
  children: ReactNode;
  justify?: 'flex-start' | 'flex-end' | 'center';
  minWidth?: number;
}) => {
  // Fields render chromeless inside cells (useIsInTableCell strips the input
  // frame), so the cell chrome owns the focus affordance. LC-71: one ring on
  // the perceived control boundary (this wrapper). Keyboard-origin focus
  // rings via :has(:focus-visible); text-entry also rings on any input
  // focus (the carve-out). Mouse click on a checkbox/switch paints no ring.
  // Inner field outlines are suppressed by the composite-ring stylesheet.
  if (isWeb) {
    ensureCompositeFocusRing();
  }
  // Column + stretch layout so field roots adopt the cell width (input frames
  // carry minWidth 0 and shrink to fit); maxWidth + a horizontal-only clip
  // (overflow-x: clip pairs with overflow-y: visible, unlike hidden) catch
  // anything that still refuses to shrink, so in-cell editors never overlap
  // neighbor columns. The vertical axis stays visible because several forms
  // field frames resolve to 0-height boxes and center their content on the
  // wrapper's midline — a vertical clip would swallow them. flexGrow fills
  // the TableCell's height so that midline sits at the row center. Popover
  // and modal editors position with strategy "fixed", which escapes this
  // clip and keeps their natural width.
  return (
    <View
      flexDirection="column"
      flexGrow={1}
      justifyContent="center"
      alignItems={justify === FLEX_START ? 'stretch' : justify}
      width="100%"
      maxWidth="100%"
      // Per-axis overflow is web-only CSS; RN styles know only `overflow`.
      {...(isWeb
        ? {
            overflowX: 'clip',
            overflowY: 'visible',
            className: 'mp-composite-ring mp-composite-ring-deep',
          }
        : undefined)}
      minWidth={minWidth}>
      {children}
    </View>
  );
};

export const ModalCell = (props: ComponentProps<typeof CellModalEditor>) => (
  <CellWrapper>
    <CellModalEditor {...props} />
  </CellWrapper>
);
