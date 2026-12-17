/**
 * Destructive actions pick confirm friction by severity.
 *
 * Medium/high default to `<ConfirmDialog>` (destructive confirm; high may require
 * typed `expectedText`). Pass `confirm` to eject to a custom gate.
 */

import { Button, formatActionLabel } from '@repo/forms';
import type { ButtonProps } from '@repo/forms';
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { Input, Paragraph, YStack } from 'tamagui';

import { ConfirmDialog } from '../feedback/ConfirmDialog';
import { useTranslation } from '../shared/i18n';
import { withInterp } from '../shared/t';

import { resolveDestructiveSeverity, severityRequiresConfirm, severityUsesDangerTone } from './severity';
import type { DestructiveSeverity, DestructiveSeverityHints } from './severity';

export interface DestructiveConfirmContext {
  verb: string;
  noun?: string;
  /** Verb-only label for the confirm button (never "OK"). */
  confirmLabel: string;
  /** Trigger label (verb + noun). */
  actionLabel: string;
  severity: DestructiveSeverity;
  consequence?: string;
  /** High tier: string the user must type (defaults to noun || verb). */
  expectedText?: string;
  confirmationText?: string;
}

export type DestructiveActionProps = Omit<
  ButtonProps,
  'onPress' | 'error' | 'accent' | 'warning' | 'success' | 'children' | 'action' | 'verb' | 'noun'
> &
  DestructiveSeverityHints & {
    verb: string;
    noun?: string;
    /** Override the computed label. */
    children?: ReactNode;
    consequence?: string;
    /**
     * High-tier typed-confirm expected value. Defaults to `noun ?? verb`.
     * Used by the default ConfirmDialog gate (and passed through to `confirm`).
     */
    confirmationText?: string;
    /**
     * Confirm gate eject hatch. When provided, wins over the default ConfirmDialog.
     * Return `true` to run `onAction`.
     */
    confirm?: (ctx: DestructiveConfirmContext) => boolean | Promise<boolean>;
    /** Runs after a successful confirm (or immediately for `severity="low"`). */
    onAction: () => void | Promise<void>;
    /**
     * When set, control stays focusable (`aria-disabled`) and
     * exposes the reason instead of a bare `disabled`.
     */
    disabledReason?: string;
  };

const buildConfirmContext = (props: {
  verb: string;
  noun?: string;
  severity: DestructiveSeverity;
  consequence?: string;
  confirmationText?: string;
}): DestructiveConfirmContext => {
  const actionLabel = formatActionLabel({ verb: props.verb, noun: props.noun });
  const confirmLabel = formatActionLabel({ verb: props.verb });
  const expectedText =
    props.severity === 'high' ? (props.confirmationText ?? props.noun ?? props.verb).trim() : undefined;
  return {
    verb: props.verb,
    noun: props.noun,
    confirmLabel,
    actionLabel,
    severity: props.severity,
    consequence: props.consequence,
    expectedText,
    confirmationText: props.confirmationText,
  };
};

const isNonEmpty = (value: string | undefined): value is string => value != null && value !== '';

const withPending = async (setPending: (pending: boolean) => void, task: () => void | Promise<void>): Promise<void> => {
  setPending(true);
  try {
    await task();
  } finally {
    setPending(false);
  }
};

const runCustomConfirm =
  (
    confirm: NonNullable<DestructiveActionProps['confirm']>,
    ctx: DestructiveConfirmContext,
    onAction: DestructiveActionProps['onAction'],
  ): (() => Promise<void>) =>
  async () => {
    if (await confirm(ctx)) {
      await onAction();
    }
  };

const destructiveMarkers = (severity: DestructiveSeverity, needsConfirm: boolean, useCustomConfirm: boolean) => ({
  'data-mp-destructive': 'true',
  'data-mp-destructive-severity': severity,
  'data-mp-confirmed-upstream': needsConfirm && useCustomConfirm ? 'true' : undefined,
  'data-mp-confirm-dialog': needsConfirm && !useCustomConfirm ? 'true' : undefined,
});

const TypedConfirmBody = ({
  expectedText,
  consequence,
  typedPrompt,
  typedText,
  onTypedTextChange,
}: {
  expectedText: string;
  consequence: string | undefined;
  typedPrompt: string | null;
  typedText: string;
  onTypedTextChange: (text: string) => void;
}) => (
  <YStack gap="$3">
    {consequence != null && consequence !== '' ? <Paragraph size="$3">{consequence}</Paragraph> : null}
    <Paragraph
      size="$3"
      data-mp-confirm-prompt="">
      {typedPrompt}
    </Paragraph>
    <Input
      value={typedText}
      onChangeText={onTypedTextChange}
      placeholder={expectedText}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      data-mp-confirm-expected=""
      accessibilityLabel={typedPrompt ?? undefined}
      width="100%"
    />
  </YStack>
);

/** Pending / dialog / typed-confirm state plus the press and dialog-confirm handlers. */
const useDestructiveFlow = ({
  dialogCtx,
  needsConfirm,
  confirm,
  onAction,
  blocked,
}: {
  dialogCtx: DestructiveConfirmContext;
  needsConfirm: boolean;
  confirm: DestructiveActionProps['confirm'];
  onAction: DestructiveActionProps['onAction'];
  blocked: boolean;
}) => {
  const [pending, setPending] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [typedText, setTypedText] = useState('');

  const runAction = useCallback(async () => {
    await withPending(setPending, onAction);
  }, [onAction]);

  const closeDialog = useCallback(() => {
    setDialogOpen(false);
    setTypedText('');
  }, []);

  const handlePress = useCallback(async () => {
    if (blocked || pending) {
      return;
    }
    if (!needsConfirm) {
      await runAction();
      return;
    }
    if (confirm) {
      await withPending(setPending, runCustomConfirm(confirm, dialogCtx, onAction));
      return;
    }
    setTypedText('');
    setDialogOpen(true);
  }, [blocked, pending, needsConfirm, runAction, confirm, dialogCtx, onAction]);

  const handleDialogConfirm = useCallback(async () => {
    if (isNonEmpty(dialogCtx.expectedText) && typedText.trim() !== dialogCtx.expectedText) {
      return;
    }
    closeDialog();
    await runAction();
  }, [closeDialog, dialogCtx.expectedText, runAction, typedText]);

  return { pending, dialogOpen, setDialogOpen, typedText, setTypedText, closeDialog, handlePress, handleDialogConfirm };
};

export const DestructiveAction = (allProps: DestructiveActionProps) => {
  const {
    verb,
    noun,
    severity: severityProp,
    bulk,
    irreversible,
    cascades,
    consequence,
    confirmationText,
    confirm,
    onAction,
    children,
    disabled,
    disabledReason,
    loading,
    ...buttonProps
  } = allProps;
  const { t } = useTranslation();
  const severity = resolveDestructiveSeverity({
    severity: severityProp,
    bulk,
    irreversible,
    cascades,
  });
  const needsConfirm = severityRequiresConfirm(severity);
  const useDanger = severityUsesDangerTone(severity);
  const label = children ?? formatActionLabel({ verb, noun });
  const dialogCtx = buildConfirmContext({
    verb,
    noun,
    severity,
    consequence,
    confirmationText,
  });
  const useCustomConfirm = Boolean(confirm);
  const hasDisabledReason = isNonEmpty(disabledReason);
  const { pending, dialogOpen, setDialogOpen, typedText, setTypedText, closeDialog, handlePress, handleDialogConfirm } =
    useDestructiveFlow({ dialogCtx, needsConfirm, confirm, onAction, blocked: Boolean(disabled) || hasDisabledReason });
  const typedMatch = !isNonEmpty(dialogCtx.expectedText) || typedText.trim() === dialogCtx.expectedText;

  const markers = destructiveMarkers(severity, needsConfirm, useCustomConfirm);

  // Build outside Tamagui <Paragraph>/<Text> children — the compiler extracts those
  // into `{{var}}` placeholders and drops runtime values in unit tests.
  const typedPrompt =
    dialogCtx.expectedText == null
      ? null
      : withInterp(t('Type "{{text}}" to confirm.'), {
          text: dialogCtx.expectedText,
        });

  const dialogBody =
    dialogCtx.expectedText == null ? (
      consequence
    ) : (
      <TypedConfirmBody
        expectedText={dialogCtx.expectedText}
        consequence={consequence}
        typedPrompt={typedPrompt}
        typedText={typedText}
        onTypedTextChange={setTypedText}
      />
    );

  return (
    <>
      <Button
        {...buttonProps}
        {...markers}
        verb={verb}
        noun={noun}
        error={useDanger || undefined}
        // Button renders the explain affordance (aria-disabled +
        // visible reason via aria-describedby) when disabledReason is set.
        disabled={disabled === true || hasDisabledReason ? true : undefined}
        disabledReason={disabledReason}
        loading={loading === true || pending}
        onPress={() => {
          void handlePress();
        }}>
        {label}
      </Button>
      {needsConfirm && !useCustomConfirm ? (
        <ConfirmDialog
          open={dialogOpen}
          title={`${dialogCtx.actionLabel}?`}
          body={dialogBody}
          confirmLabel={dialogCtx.confirmLabel}
          cancelLabel={t('Cancel')}
          destructive
          confirmDisabled={Boolean(dialogCtx.expectedText) && !typedMatch}
          // The typed-confirm gate explains itself — the expected
          // text hint doubles as the confirm button's disabled reason.
          confirmDisabledReason={typedPrompt ?? undefined}
          onConfirm={() => {
            void handleDialogConfirm();
          }}
          onCancel={closeDialog}
          onOpenChange={(next) => {
            if (next) {
              setDialogOpen(true);
            } else {
              closeDialog();
            }
          }}
        />
      ) : null}
    </>
  );
};

export type { DestructiveSeverity } from './severity';
