import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { isWeb } from 'tamagui';

/**
 * Focus the first invalid control inside a container (`aria-invalid="true"`).
 * Used after failed submit / ErrorSummary jump links.
 */
export const focusFirstInvalid = (container: HTMLElement | null | undefined): HTMLElement | null => {
  if (!isWeb || !container || !('querySelector' in container)) {
    return null;
  }
  const el = container.querySelector<HTMLElement>('[aria-invalid="true"]:not([disabled]):not([aria-disabled="true"])');
  if (!el || !('focus' in el)) {
    return null;
  }
  el.focus();
  el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  return el;
};

const noCleanup = (): void => undefined;

const cssEscape = (value: string): string => {
  if (typeof CSS !== 'undefined' && 'escape' in CSS) {
    return CSS.escape(value);
  }
  return value.replaceAll(/[^a-zA-Z0-9_-]/gu, '\\$&');
};

const tryFocus = (el: Element | null | undefined): HTMLElement | null => {
  if (!(el instanceof HTMLElement)) {
    return null;
  }
  // Prefer a nested focusable control when the match is a wrapper.
  const nested = el.matches?.(
    "input, textarea, select, button, [tabindex]:not([tabindex='-1']), [contenteditable='true']",
  )
    ? el
    : el.querySelector?.<HTMLElement>(
        "input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])",
      );
  const focusable = nested ?? el;
  focusable.focus();
  focusable.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  return focusable;
};

/**
 * Resolve and focus a field by DOM id, then name attribute, then first invalid.
 */
export const focusFieldTarget = (
  container: HTMLElement | null | undefined,
  target: { id?: string; name?: string },
): HTMLElement | null => {
  if (!isWeb || !container) {
    return null;
  }

  if (target.id !== undefined && target.id !== '') {
    const byId =
      (typeof document === 'undefined' ? null : document.querySelector(`[id="${cssEscape(target.id)}"]`)) ??
      container.querySelector(`#${cssEscape(target.id)}`);
    const focused = tryFocus(byId);
    if (focused) {
      return focused;
    }
  }

  if (target.name !== undefined && target.name !== '') {
    const byName = container.querySelector(`[name="${cssEscape(target.name)}"]`);
    const focused = tryFocus(byName);
    if (focused) {
      return focused;
    }
  }

  return focusFirstInvalid(container);
};

export interface FocusManagementOptions {
  /**
   * Whether to trap focus within the container
   */
  trapFocus?: boolean;

  /**
   * Whether to restore focus to the previously focused element when unmounting
   */
  restoreFocus?: boolean;

  /**
   * Initial focus behavior
   */
  initialFocus?: 'first' | 'none' | HTMLElement;

  /**
   * Auto-focus delay in milliseconds
   */
  autoFocusDelay?: number;

  /**
   * Callback when focus changes
   */
  onFocusChange?: (element: HTMLElement | null) => void;
}

export interface FocusManagementReturn {
  /**
   * Ref to attach to the container element
   */
  containerRef: RefObject<HTMLElement | null>;

  /**
   * Current focused element
   */
  focusedElement: HTMLElement | null;

  /**
   * Focus the next focusable element
   */
  focusNext: () => void;

  /**
   * Focus the previous focusable element
   */
  focusPrevious: () => void;

  /**
   * Focus a specific element
   */
  focusElement: (element: HTMLElement) => void;

  /**
   * Get all focusable elements within the container
   */
  getFocusableElements: () => HTMLElement[];

  /**
   * Manually set focus trap
   */
  setFocusTrap: (enabled: boolean) => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(', ');

/** Respects tabIndex={-1} and the data-focus-skip attribute for elements that should be excluded. */
const isTabStop = (el: HTMLElement): boolean => el.tabIndex !== -1 && !el.closest?.('[data-focus-skip]');

const collectFocusable = (container: HTMLElement | null): HTMLElement[] =>
  container ? [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(isTabStop) : [];

/** The element a next/previous step lands on, wrapping at both ends. */
const stepTarget = (
  elements: HTMLElement[],
  focused: HTMLElement | null,
  direction: 'next' | 'previous',
): HTMLElement | undefined => {
  const last = elements.length - 1;
  if (direction === 'next') {
    const current = focused ? elements.indexOf(focused) : -1;
    return elements[current < last ? current + 1 : 0];
  }
  const current = focused ? elements.indexOf(focused) : 0;
  return elements[current > 0 ? current - 1 : last];
};

type TrapAction = 'next' | 'previous' | 'first' | 'last';

const TRAP_ACTION_BY_KEY = new Map<string, TrapAction>([
  ['ArrowDown', 'next'],
  ['ArrowUp', 'previous'],
  ['Home', 'first'],
  ['End', 'last'],
]);

const trapActionFor = (key: string, shiftKey: boolean): TrapAction | undefined => {
  if (key === 'Tab') {
    return shiftKey ? 'previous' : 'next';
  }
  return TRAP_ACTION_BY_KEY.get(key);
};

interface FocusEventsInput {
  containerRef: RefObject<HTMLElement | null>;
  previouslyFocusedElement: RefObject<HTMLElement | null>;
  handleKeyDown: (event: KeyboardEvent) => void;
  setFocusedElement: (element: HTMLElement | null) => void;
  onFocusChange: FocusManagementOptions['onFocusChange'];
  getFocusableElements: () => HTMLElement[];
  focusElement: (element: HTMLElement) => void;
  restoreFocus: boolean;
  initialFocus: NonNullable<FocusManagementOptions['initialFocus']>;
  autoFocusDelay: number;
}

const createFocusInHandler =
  (
    containerRef: RefObject<HTMLElement | null>,
    setFocusedElement: FocusEventsInput['setFocusedElement'],
    onFocusChange: FocusEventsInput['onFocusChange'],
  ) =>
  (event: FocusEvent) => {
    const { target } = event;
    if (target instanceof HTMLElement && containerRef.current?.contains(target)) {
      setFocusedElement(target);
      onFocusChange?.(target);
    }
  };

const createFocusOutHandler =
  (
    containerRef: RefObject<HTMLElement | null>,
    setFocusedElement: FocusEventsInput['setFocusedElement'],
    onFocusChange: FocusEventsInput['onFocusChange'],
  ) =>
  (event: FocusEvent) => {
    const relatedTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (!containerRef.current?.contains(relatedTarget)) {
      setFocusedElement(null);
      onFocusChange?.(null);
    }
  };

/** Moves initial focus to the first focusable (or the given element) after the delay. */
const scheduleInitialFocus = (
  initialFocus: FocusEventsInput['initialFocus'],
  delay: number,
  getFocusableElements: () => HTMLElement[],
  focusElement: (element: HTMLElement) => void,
) =>
  setTimeout(() => {
    const target = initialFocus === 'first' ? getFocusableElements().at(0) : initialFocus;
    if (target instanceof HTMLElement) {
      focusElement(target);
    }
  }, delay);

const rememberActiveElement = (target: RefObject<HTMLElement | null>) => {
  const { activeElement } = document;
  target.current = activeElement instanceof HTMLElement ? activeElement : null;
};

const focusRemembered = (target: RefObject<HTMLElement | null>) => {
  target.current?.focus();
};

/** Wires keydown / focusin / focusout onto the container and applies initial focus (web only). */
const useContainerFocusEvents = ({
  containerRef,
  previouslyFocusedElement,
  handleKeyDown,
  setFocusedElement,
  onFocusChange,
  getFocusableElements,
  focusElement,
  restoreFocus,
  initialFocus,
  autoFocusDelay,
}: FocusEventsInput) => {
  const hasAppliedInitialFocus = useRef(false);
  // oxlint-disable-next-line react-doctor/advanced-event-handler-refs -- the keydown handler follows the focusable set; the listener is rebound with it and removed in the cleanup below
  useEffect(() => {
    const container = containerRef.current;
    if (!isWeb || !container) {
      return noCleanup;
    }

    // Store previously focused element
    if (restoreFocus && typeof document !== 'undefined') {
      rememberActiveElement(previouslyFocusedElement);
    }

    const handleFocusIn = createFocusInHandler(containerRef, setFocusedElement, onFocusChange);
    const handleFocusOut = createFocusOutHandler(containerRef, setFocusedElement, onFocusChange);
    container.addEventListener('keydown', handleKeyDown);
    container.addEventListener('focusin', handleFocusIn);
    container.addEventListener('focusout', handleFocusOut);

    // Set initial focus only once per mount - effect re-runs when handlers change
    // (e.g. when focusedElement updates) and must not steal focus from the user
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    if (initialFocus !== 'none' && !hasAppliedInitialFocus.current) {
      hasAppliedInitialFocus.current = true;
      focusTimer = scheduleInitialFocus(initialFocus, autoFocusDelay, getFocusableElements, focusElement);
    }

    return () => {
      clearTimeout(focusTimer);
      container.removeEventListener('keydown', handleKeyDown);
      container.removeEventListener('focusin', handleFocusIn);
      container.removeEventListener('focusout', handleFocusOut);
    };
  }, [
    containerRef,
    previouslyFocusedElement,
    handleKeyDown,
    setFocusedElement,
    onFocusChange,
    initialFocus,
    autoFocusDelay,
    getFocusableElements,
    focusElement,
    restoreFocus,
  ]);
};

/** Restore focus when unmounting (web only). */
const useRestoreFocusOnUnmount = (restoreFocus: boolean, previouslyFocusedElement: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    if (!isWeb) {
      return noCleanup;
    }
    return () => {
      if (restoreFocus) {
        focusRemembered(previouslyFocusedElement);
      }
    };
  }, [restoreFocus, previouslyFocusedElement]);
};

/**
 * Hook for advanced focus management within a container
 */
export const useFocusManagement = (options: FocusManagementOptions = {}): FocusManagementReturn => {
  const { trapFocus = false, restoreFocus = true, initialFocus = 'none', autoFocusDelay = 0, onFocusChange } = options;

  const containerRef = useRef<HTMLElement>(null);
  const [focusedElement, setFocusedElement] = useState<HTMLElement | null>(null);
  const [isFocusTrapped, setIsFocusTrapped] = useState(trapFocus);
  const previouslyFocusedElement = useRef<HTMLElement | null>(null);

  const getFocusableElements = useCallback((): HTMLElement[] => collectFocusable(containerRef.current), []);

  const focusElement = useCallback(
    (element: HTMLElement) => {
      if (element != null && 'focus' in element) {
        element.focus();
        setFocusedElement(element);
        onFocusChange?.(element);
      }
    },
    [onFocusChange],
  );

  const focusStep = useCallback(
    (direction: 'next' | 'previous') => {
      const target = stepTarget(getFocusableElements(), focusedElement, direction);
      if (target) {
        focusElement(target);
      }
    },
    [focusedElement, getFocusableElements, focusElement],
  );
  const focusNext = useCallback(() => {
    focusStep('next');
  }, [focusStep]);
  const focusPrevious = useCallback(() => {
    focusStep('previous');
  }, [focusStep]);

  const focusEdge = useCallback(
    (edge: 'first' | 'last') => {
      const elements = getFocusableElements();
      const target = edge === 'first' ? elements.at(0) : elements.at(-1);
      if (target) {
        focusElement(target);
      }
    },
    [getFocusableElements, focusElement],
  );

  // Handle keyboard navigation
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const action = isFocusTrapped ? trapActionFor(event.key, event.shiftKey) : undefined;
      if (action === undefined) {
        return;
      }
      event.preventDefault();
      const runners: Record<TrapAction, () => void> = {
        next: focusNext,
        previous: focusPrevious,
        first: () => {
          focusEdge('first');
        },
        last: () => {
          focusEdge('last');
        },
      };
      runners[action]();
    },
    [isFocusTrapped, focusNext, focusPrevious, focusEdge],
  );

  // Set up focus trap
  const setFocusTrap = useCallback((enabled: boolean) => {
    setIsFocusTrapped(enabled);
  }, []);

  useContainerFocusEvents({
    containerRef,
    previouslyFocusedElement,
    handleKeyDown,
    setFocusedElement,
    onFocusChange,
    getFocusableElements,
    focusElement,
    restoreFocus,
    initialFocus,
    autoFocusDelay,
  });
  useRestoreFocusOnUnmount(restoreFocus, previouslyFocusedElement);

  return {
    containerRef,
    focusedElement,
    focusNext,
    focusPrevious,
    focusElement,
    getFocusableElements,
    setFocusTrap,
  };
};

const OTP_ARROW_STEPS = new Map([
  ['ArrowLeft', -1],
  ['ArrowRight', 1],
]);
const SINGLE_DIGIT = /^\d$/u;

/** How far a key moves focus: back on an empty Backspace, along on arrows, forward after typing a digit. */
const otpStep = (key: string, value: string): number => {
  if (key === 'Backspace') {
    return value ? 0 : -1;
  }
  return OTP_ARROW_STEPS.get(key) ?? (SINGLE_DIGIT.test(key) && value ? 1 : 0);
};

/** The slot a key press moves focus to, or undefined when focus stays. */
const otpFocusTarget = (index: number, key: string, value: string, length: number): number | undefined => {
  const step = otpStep(key, value);
  const target = index + step;
  return step !== 0 && target >= 0 && target < length ? target : undefined;
};

/**
 * Hook for managing focus within OTP input groups
 */
export const useOTPFocusManagement = (length: number, _onComplete?: (code: string) => void) => {
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const focusInput = useCallback(
    (index: number) => {
      if (index >= 0 && index < length && inputRefs.current[index]) {
        inputRefs.current[index]?.focus();
        setFocusedIndex(index);
      }
    },
    [length],
  );

  const handleKeyPress = useCallback(
    (index: number, key: string, value: string) => {
      const target = otpFocusTarget(index, key, value, length);
      if (target !== undefined) {
        focusInput(target);
      }
    },
    [length, focusInput],
  );

  const setInputRef = useCallback((index: number, ref: HTMLInputElement | null) => {
    inputRefs.current[index] = ref;
  }, []);

  return {
    focusedIndex,
    focusInput,
    handleKeyPress,
    setInputRef,
  };
};

/**
 * Hook for managing focus in searchable dropdowns
 */
export const useSearchableDropdownFocus = <TItem = unknown>(
  isOpen: boolean,
  items: TItem[],
  onSelect?: (item: TItem) => void,
) => {
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [wasOpen, setWasOpen] = useState(isOpen);

  // Closing resets the highlight; adjusted during render so it never paints a stale row.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (!isOpen) {
      setHighlightedIndex(-1);
    }
  }

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!isOpen || items.length === 0) {
        return;
      }
      const handlers = new Map<string, () => void>([
        [
          'ArrowDown',
          () => {
            setHighlightedIndex((prev) => (prev < items.length - 1 ? prev + 1 : 0));
          },
        ],
        [
          'ArrowUp',
          () => {
            setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : items.length - 1));
          },
        ],
        [
          'Enter',
          () => {
            if (highlightedIndex >= 0 && highlightedIndex < items.length) {
              onSelect?.(items[highlightedIndex]);
            }
          },
        ],
        [
          'Escape',
          () => {
            setHighlightedIndex(-1);
          },
        ],
      ]);
      const handler = handlers.get(event.key);
      if (handler) {
        event.preventDefault();
        handler();
      }
    },
    [isOpen, items, highlightedIndex, onSelect],
  );

  return {
    highlightedIndex,
    setHighlightedIndex,
    handleKeyDown,
  };
};
