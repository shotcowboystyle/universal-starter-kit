/**
 * House Dialog and AlertDialog: the tamagui roots with their close parts named
 * by what they show.
 *
 * tamagui 2.7's Dialog.Close sets `aria-label="Dialog Close"` and asChild
 * merges it onto the child, so `<Dialog.Close asChild><Button>Cancel</Button>`
 * was announced "Dialog Close", in English, in every locale. AlertDialog's
 * Cancel, Action and Destructive render the same Close. A visible label that
 * is not in the accessible name fails WCAG 2.5.3.
 *
 * Here a close part with text (its own, or its asChild child's) is named by
 * that text. One with no text and no label of its own, an icon-only X, gets
 * the catalog's localized "Close". An explicit label on the part or on its
 * child still wins. Every other part is the tamagui one.
 */
import { isValidElement } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { AlertDialog as TamaguiAlertDialog, Dialog as TamaguiDialog, withStaticProperties } from 'tamagui';
import type { GetProps } from 'tamagui';

import { useTranslation } from './shared/i18n';
import { isBareTextChild } from './shared/text-rides-text';

interface Labeled {
  'aria-label'?: unknown;
  'aria-labelledby'?: unknown;
  accessibilityLabel?: unknown;
}

const hasText = (node: ReactNode): boolean => {
  if (isBareTextChild(node)) {
    return String(node).trim().length > 0;
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- bigint is a ReactNode text leaf the shared isBareTextChild guard does not cover
  if (typeof node === 'bigint') {
    return true;
  }
  if (Array.isArray(node)) {
    return node.some(hasText);
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return hasText(node.props.children);
  }
  return false;
};

const isLabelled = (props: Labeled): boolean =>
  props['aria-label'] != null || props['aria-labelledby'] != null || props.accessibilityLabel != null;

const needsCloseName = (props: Labeled & { asChild?: unknown; children?: ReactNode }): boolean => {
  if (isLabelled(props)) {
    return false;
  }
  const { asChild, children } = props;
  if (Boolean(asChild) && isValidElement<Labeled & { children?: ReactNode }>(children)) {
    return !isLabelled(children.props) && !hasText(children.props.children);
  }
  return !hasText(children);
};

// oxlint-disable-next-line typescript/no-explicit-any -- the bound must admit every tamagui close part, whose prop types all differ
const namedByContent = <C extends ComponentType<any>>(Part: C, displayName: string) => {
  const Raw: ComponentType<GetProps<C>> = Part;

  const LocalizedClose = (props: GetProps<C>) => {
    const { t } = useTranslation();
    return (
      <Raw
        aria-label={t('Close')}
        {...props}
      />
    );
  };

  const Close = (props: GetProps<C>) => {
    if (needsCloseName(props)) {
      return <LocalizedClose {...props} />;
    }
    return (
      <Raw
        aria-label={undefined}
        {...props}
      />
    );
  };
  Close.displayName = displayName;
  // SAFETY: Close renders Part with the same props; v3's TamaguiComponent type also carries
  // static config / __tama markers a plain wrapper cannot satisfy structurally.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-chained-type-assertions -- wrapper stands in for the part it renders
  return Close as unknown as C;
};

export const Dialog: typeof TamaguiDialog = withStaticProperties(TamaguiDialog, {
  Close: namedByContent(TamaguiDialog.Close, 'DialogClose'),
});

export const AlertDialog: typeof TamaguiAlertDialog = withStaticProperties(TamaguiAlertDialog, {
  Cancel: namedByContent(TamaguiAlertDialog.Cancel, 'AlertDialogCancel'),
  Action: namedByContent(TamaguiAlertDialog.Action, 'AlertDialogAction'),
  Destructive: namedByContent(TamaguiAlertDialog.Destructive, 'AlertDialogDestructive'),
});
