interface ActionSheetOptions {
  options: string[];
  cancelButtonIndex: number;
}

/** The slice of React Native's ActionSheetIOS the select uses; absent off iOS. */
export interface ActionSheetModule {
  showActionSheetWithOptions: (options: ActionSheetOptions, onSelect: (index: number) => void) => void;
}

interface ActionSheetInput {
  labels: string[];
  cancelLabel: string;
  onPick: (index: number) => void;
  onCancel: () => void;
}

/** Shows the OS action sheet with one row per label plus a trailing cancel row; a dismissal reports `onCancel`. */
export const openIosActionSheet = (
  sheet: ActionSheetModule | undefined,
  { labels, cancelLabel, onPick, onCancel }: ActionSheetInput,
) => {
  sheet?.showActionSheetWithOptions(
    { options: [...labels, cancelLabel], cancelButtonIndex: labels.length },
    (index) => {
      if (index === labels.length) {
        onCancel();
      } else {
        onPick(index);
      }
    },
  );
};

interface SelectSheetInput {
  options: readonly { label: string; value: string }[];
  cancelLabel: string;
  disabled?: boolean;
  onSelect: (value: string) => void;
  onBlur?: () => void;
}

/** Opens the action sheet for a select's options; picking a row selects its value, dismissing blurs. Inert while disabled. */
export const openIosSelectSheet = (
  sheet: ActionSheetModule | undefined,
  { options, cancelLabel, disabled, onSelect, onBlur }: SelectSheetInput,
) => {
  if (disabled) {
    return;
  }
  openIosActionSheet(sheet, {
    labels: options.map((option) => option.label),
    cancelLabel,
    onPick: (index) => {
      onSelect(options[index].value);
    },
    onCancel: () => {
      onBlur?.();
    },
  });
};
