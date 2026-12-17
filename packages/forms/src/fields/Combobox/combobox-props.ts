import type { ComboboxProps } from './index';

/**
 * Whatever the caller passed beyond the named ComboboxProps (data-*, test ids)
 * is forwarded to the field shell; the named props are consumed by the combobox.
 */
export const shellPassthroughProps = (props: ComboboxProps) => {
  /* oxlint-disable sonarjs/no-unused-vars -- every named prop is destructured only to leave it out of `rest` */
  const {
    options,
    value,
    defaultValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still a named prop that must stay out of `rest`
    onValueChange,
    placeholder,
    searchPlaceholder,
    emptyMessage,
    onSearch,
    loading,
    searchError,
    valueLabel,
    clearable,
    onLoadMore,
    hasMore,
    trigger,
    triggerSizing,
    name,
    form,
    validators,
    label,
    labelProps,
    helperText,
    error,
    required,
    disabled,
    readOnly,
    size,
    id,
    onBlur,
    popoverWidth,
    tabIndex,
    multiple,
    selectedOrder,
    dismissible,
    skeleton,
    compact,
    creatable,
    onCreate,
    createLabel,
    hideSearch,
    searchValue,
    open,
    onOpenChange,
    'aria-label': ariaLabel,
    ...rest
  } = props;
  /* oxlint-enable sonarjs/no-unused-vars */
  return rest;
};
