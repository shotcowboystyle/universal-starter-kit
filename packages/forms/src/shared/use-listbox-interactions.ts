import { useClick, useDismiss, useInteractions, useListNavigation, useRole } from '@floating-ui/react';
import type { ElementProps, FloatingContext, UseListNavigationProps } from '@floating-ui/react';

/**
 * Floating-ui interactions every listbox panel needs: open on mousedown,
 * dismiss, the listbox role, and arrow-key list navigation. `extra` adds
 * panel-specific interactions (typeahead) after them.
 */
export const useListboxInteractions = (
  context: FloatingContext,
  navigation: Omit<UseListNavigationProps, 'scrollItemIntoView' | 'focusItemOnHover'>,
  extra: ElementProps[] = [],
) => {
  const click = useClick(context, { event: 'mousedown', keyboardHandlers: false });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'listbox' });
  const listNav = useListNavigation(context, {
    ...navigation,
    scrollItemIntoView: false,
    // Both panels hit-test with elementFromPoint; floating-ui's indexOf can be stale after the list changes
    focusItemOnHover: false,
  });
  return useInteractions([click, dismiss, role, listNav, ...extra]);
};
