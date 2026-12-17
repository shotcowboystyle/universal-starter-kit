import { hasText } from './select-text';

interface TriggerInput {
  /** What floating-ui's `getReferenceProps` returned for the trigger. */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- floating-ui's prop getter returns an open bag of DOM handlers and aria attributes; only the subset forwarded to the trigger is copied
  referenceProps: Record<string, unknown>;
  disabled?: boolean;
  open: boolean;
  id?: string;
  ariaLabel?: string;
  hasLabel?: boolean;
  placeholder: string;
  describedBy?: string;
}

/** The trigger box's props: forwarded reference props plus the combobox contract. */
export interface TriggerBoxProps {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the box forwards an open bag of DOM props, so the result keeps its string index signature
  [prop: string]: unknown;
}

// The ref, event handlers (function values), aria-*, role and tabIndex of the reference bag reach the trigger box.
const FORWARDED_KEY = /^(?:ref$|aria-|role$|tabIndex$)/u;

/**
 * A labeled trigger is already named: the sibling Label wires
 * `aria-labelledby` onto this id itself, so naming it again here doubles the
 * spoken name. Standalone triggers (no label) still need one (axe button-name).
 */
const triggerAriaLabel = ({ ariaLabel, hasLabel, id, placeholder }: TriggerInput): string | undefined => {
  if (hasText(ariaLabel)) {
    return ariaLabel;
  }
  return !(hasLabel === true && hasText(id)) && placeholder ? placeholder : undefined;
};

export const selectTriggerBoxProps = (input: TriggerInput): TriggerBoxProps => {
  const forwarded = Object.entries(input.referenceProps).filter(
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- prop-bag values are untyped; only function values are event handlers to forward
    ([key, value]) => FORWARDED_KEY.test(key) || typeof value === 'function',
  );
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the box forwards an open bag of DOM props
  const forwardedProps: Record<string, unknown> = Object.fromEntries(forwarded);
  const ariaLabel = triggerAriaLabel(input);
  return {
    ...forwardedProps,
    tabIndex: input.disabled ? -1 : 0,
    role: 'combobox',
    'aria-haspopup': 'listbox',
    'aria-expanded': input.open,
    'aria-autocomplete': 'none',
    ...(hasText(input.id) ? { id: input.id } : undefined),
    ...(ariaLabel === undefined ? undefined : { 'aria-label': ariaLabel }),
    ...(hasText(input.describedBy) ? { 'aria-describedby': input.describedBy } : undefined),
  };
};
