import { useCallback, useRef, useState } from 'react';

interface UseCellDraftSessionOptions<T> {
  value: T;
  onCommit: (value: T) => void;
  disabled?: boolean;
  readOnly?: boolean;
}

/**
 * Staged-draft session behind CellModalEditor (UX-023 / Axiom 7 AGENCY): the
 * draft is seeded from the committed value on open and committed once on
 * close, unless the close was flagged as a discard (`discardRef`).
 */
export const useCellDraftSession = <T>({ value, onCommit, disabled, readOnly }: UseCellDraftSessionOptions<T>) => {
  const [open, setOpen] = useState(false);
  // Draft session: exists only while the panel is open, seeded from the
  // committed value so the editor starts at the cell's current value
  // (Axiom 11 VALUE IS DATA).
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const draftRef = useRef(draft);
  // oxlint-disable-next-line react/refs -- latest-value ref: close handlers read the current draft synchronously
  draftRef.current = draft;
  const valueRef = useRef(value);
  // oxlint-disable-next-line react/refs -- latest-value ref: open/close handlers read the current committed value synchronously
  valueRef.current = value;
  const onCommitRef = useRef(onCommit);
  // oxlint-disable-next-line react/refs -- latest-callback ref: keeps handleOpenChange stable while calling the current onCommit
  onCommitRef.current = onCommit;
  // Cancel (and web Escape) flag the close as a discard before
  // onOpenChange(false) lands; every other close path commits.
  const discardRef = useRef(false);

  const handleOpen = useCallback(() => {
    if (disabled || readOnly) {
      return;
    }
    discardRef.current = false;
    const seeded = { value: valueRef.current };
    draftRef.current = seeded;
    setDraft(seeded);
    setOpen(true);
  }, [disabled, readOnly]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        handleOpen();
        return;
      }
      const active = draftRef.current;
      if (!discardRef.current && active && !Object.is(active.value, valueRef.current)) {
        onCommitRef.current(active.value);
      }
      discardRef.current = false;
      draftRef.current = null;
      setDraft(null);
      setOpen(false);
    },
    [handleOpen],
  );

  const handleCancel = useCallback(() => {
    discardRef.current = true;
    handleOpenChange(false);
  }, [handleOpenChange]);

  const handleDraftChange = useCallback((next: T) => {
    draftRef.current = { value: next };
    setDraft(draftRef.current);
  }, []);

  return { open, draft, discardRef, handleOpen, handleOpenChange, handleCancel, handleDraftChange };
};
