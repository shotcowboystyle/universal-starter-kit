export const isNode = (target: EventTarget | null): target is Node => target !== null && 'nodeType' in target;

/** True for a non-checkbox <input> (duck-typed so it also works for nodes from other documents). */
export const isTextEntryTarget = (target: EventTarget | null): boolean => {
  if (target === null || !('tagName' in target) || target.tagName !== 'INPUT') {
    return false;
  }
  return !('type' in target && target.type === 'checkbox');
};

export interface PanelKeyHandlers {
  /** Whether Escape is also kept from bubbling to enclosing listeners. */
  stopEscape: boolean;
  onEscape: () => void;
  onCommit: (key: string) => void;
}

/** Document-level Escape/Enter/Space handling shared by both panels; Space typed into a text field is left alone. */
export const dispatchPanelKey = (e: KeyboardEvent, { stopEscape, onEscape, onCommit }: PanelKeyHandlers) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    if (stopEscape) {
      e.stopPropagation();
    }
    onEscape();
    return;
  }
  if (e.key !== 'Enter' && e.key !== ' ') {
    return;
  }
  if (e.key === ' ' && isTextEntryTarget(e.target)) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  onCommit(e.key);
};

/**
 * Listens in the capture phase for keys that commit or dismiss an open panel
 * (focus may be on the list rather than the search box). Returns the unsubscribe.
 */
export const listenForPanelKeys = (accept: (e: KeyboardEvent) => boolean, handlers: PanelKeyHandlers) => {
  const onKeyDown = (e: KeyboardEvent) => {
    if (accept(e)) {
      dispatchPanelKey(e, handlers);
    }
  };
  document.addEventListener('keydown', onKeyDown, { capture: true });
  return () => {
    document.removeEventListener('keydown', onKeyDown, { capture: true });
  };
};
