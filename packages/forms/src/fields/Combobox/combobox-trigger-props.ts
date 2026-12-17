const hasText = (text: string | undefined): text is string => text !== undefined && text !== '';

/** The trigger box's props: forwarded reference props plus the combobox contract. */
export interface TriggerBoxProps {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the box forwards an open bag of DOM props, so the result keeps its string index signature
  [prop: string]: unknown;
}

export interface ComboboxTriggerInput {
  /** What floating-ui's `getReferenceProps` returned for the trigger. */
  referenceProps: TriggerBoxProps;
  disabled?: boolean;
  tabIndexOverride?: number;
  open: boolean;
  listboxId: string;
  hideSearch?: boolean;
  activeDescendant?: string;
  id?: string;
  ariaLabel?: string;
  hasLabel?: boolean;
  placeholder: string;
  describedBy?: string;
}

// The ref, event handlers (function values), aria-*, role and tabIndex of the reference bag reach the trigger box.
const isTriggerBagEntry = ([key, val]: [string, unknown]): boolean => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- floating-ui's prop bag mixes handlers and attributes; handlers are only identifiable by runtime kind
  if (key === 'ref' || typeof val === 'function') {
    return true;
  }
  return key.startsWith('aria-') || key === 'role' || key === 'tabIndex';
};

/**
 * A labeled trigger is already named: the sibling Label wires
 * `aria-labelledby` onto this id itself, so naming it again here doubles the
 * spoken name. Standalone triggers still need one (axe aria-input-field-name).
 */
const triggerAriaLabel = ({ ariaLabel, hasLabel, id, placeholder }: ComboboxTriggerInput): string | undefined => {
  if (hasText(ariaLabel)) {
    return ariaLabel;
  }
  return !(hasLabel === true && hasText(id)) && hasText(placeholder) ? placeholder : undefined;
};

export const comboboxTriggerBoxProps = (input: ComboboxTriggerInput): TriggerBoxProps => {
  const { referenceProps, disabled, tabIndexOverride, open, listboxId, hideSearch, activeDescendant, id, describedBy } =
    input;
  const ariaLabel = triggerAriaLabel(input);
  return {
    ...Object.fromEntries(Object.entries(referenceProps).filter(isTriggerBagEntry)),
    tabIndex: disabled ? -1 : (tabIndexOverride ?? 0),
    role: 'combobox',
    'aria-haspopup': 'listbox',
    'aria-expanded': open,
    'aria-controls': listboxId,
    ...(hideSearch ? { 'aria-autocomplete': 'list' } : undefined),
    ...(hideSearch && hasText(activeDescendant) ? { 'aria-activedescendant': activeDescendant } : undefined),
    ...(hasText(id) ? { id } : undefined),
    ...(ariaLabel === undefined ? undefined : { 'aria-label': ariaLabel }),
    ...(hasText(describedBy) ? { 'aria-describedby': describedBy } : undefined),
  };
};
