import { useResolvedKnobs, warnCancelDisabled } from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import { useSelector } from '@tanstack/react-store';
import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, Text, XStack, isWeb } from 'tamagui';

import { Button } from '../Button';
import { collectFormFieldErrors } from '../ErrorSummary';
import { useFormContext } from '../Form/form-context';
import type { DefaultFormValues, FormApiFor } from '../Form/form-context';
import { getFormSubmission } from '../Form/submission-controller';
import { formCommonColors } from '../shared/color-ramps';
import { t } from '../shared/t';
import { getElevationWrapperProps } from '../shared/utils';
import { zIndex } from '../shared/z-index';
import { Spinner } from '../Spinner';

import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { useUnsavedChangesGuard } from './use-unsaved-changes-guard';
import type { UseNavigationBlocker } from './use-unsaved-changes-guard';

export { clientKnownIdentity } from './client-known-identity';
export { commitImmediateField } from './commit-immediate-field';
export type { NavigationBlocker, UseNavigationBlocker } from './use-unsaved-changes-guard';

export interface ContextualSaveBarProps {
  /**
   * Render the bar even when the form is clean — test / specimen only.
   * Production presence is `form.state.isDirty`.
   */
  forceVisible?: boolean;
  /**
   * IGNORED. Discard never renders disabled.
   */
  discardDisabled?: boolean;
  /** Host `useBlocker` (TanStack / one). Seam hosts may pass a no-op. */
  useBlocker?: UseNavigationBlocker;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- public callback over a form of unknown shape; the bar never reads the values
  onSaved?: (values: Record<string, unknown>) => void;
  /**
   * Fired after a Switch auto-commit in declarative mode.
   * Form reads this; the bar itself does not.
   */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- public callback; the committed field's value type is erased for a form of unknown shape
  onAutoCommit?: (name: string, value: unknown) => void;
  /** Override normal dirty-state copy; saving and failures retain their status. */
  message?: string;
}

type FieldMetaMap = Record<string, { isDirty?: boolean; errors?: unknown[] } | undefined>;

const dirtyCount = (fieldMeta: FieldMetaMap): number => Object.values(fieldMeta).filter((meta) => meta?.isDirty).length;

const fieldErrorCount = (fieldMeta: FieldMetaMap): number => collectFormFieldErrors(fieldMeta).length;

const useSaveBarSnapshot = () => {
  const form = useFormContext();
  return useSelector(form.store, (state) => ({
    isDirty: state.isDirty,
    isSubmitting: state.isSubmitting,
    fieldMeta: state.fieldMeta,
    submissionAttempts: state.submissionAttempts,
    values: state.values,
  }));
};

interface StatusCopy {
  text: string;
  failed: boolean;
  qualifier?: string;
}

const dirtyQualifier = (dirty: number): string | undefined => {
  if (dirty <= 0) {
    return undefined;
  }
  return dirty === 1 ? t('· 1 field') : t('· {{count}} fields', { count: dirty });
};

const statusCopy = (args: {
  isSubmitting: boolean;
  saveError: string | null;
  errorCount: number;
  submissionAttempts: number;
  dirty: number;
  override?: string;
}): StatusCopy => {
  if (args.isSubmitting) {
    return { text: t('Saving…'), failed: false };
  }
  if (args.saveError !== null && args.saveError !== '') {
    return {
      text: t("Couldn't save — {{error}} Edits are kept on this page.", {
        error: /[.!?。！？]$/u.test(args.saveError.trimEnd())
          ? args.saveError.trimEnd()
          : `${args.saveError.trimEnd()}.`,
      }),
      failed: true,
    };
  }
  if (args.submissionAttempts >= 1 && args.errorCount > 0) {
    return {
      text: t("Can't save yet · {{count}} fields need attention", {
        count: args.errorCount,
      }),
      failed: true,
    };
  }
  if (args.override !== undefined && args.override !== '') {
    return { text: args.override, failed: false };
  }
  return { text: t('Unsaved changes'), failed: false, qualifier: dirtyQualifier(args.dirty) };
};

const barRadius = (knobProps: KnobProps) => {
  const top = knobProps.containerRadius.borderRadius;
  return {
    borderTopLeftRadius: top,
    borderTopRightRadius: top,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  };
};

const containerRadiusRest = (knobProps: KnobProps) => {
  // oxlint-disable-next-line sonarjs/no-unused-vars -- borderRadius is pulled out only to keep it from the rest spread; barRadius sets the per-corner radii
  const { className, borderRadius: _topPair, ...rest } = knobProps.containerRadius;
  return { className, rest };
};

/** Hand focus back to the form when the bar that held it goes away. */
const restoreFocusToForm = () => {
  if (!isWeb || typeof document === 'undefined') {
    return;
  }
  const bar = document.querySelector('[data-mp-contextual-savebar]');
  const active = document.activeElement;
  if (!bar || !active || !bar.contains(active)) {
    return;
  }
  const formEl = document.querySelector<HTMLElement>('[data-mpo-form-layout]');
  formEl?.focus?.();
};

type SaveBarForm = FormApiFor<DefaultFormValues>;
type SaveBarSubmission = ReturnType<typeof getFormSubmission>;

/** Submit, then adopt the saved values as the new baseline; failures stay on the page. */
const saveForm = async (
  form: SaveBarForm,
  submission: SaveBarSubmission,
  onSaved: ContextualSaveBarProps['onSaved'],
) => {
  try {
    if ((await submission.submit()) !== 'success') {
      return;
    }
    if (fieldErrorCount(form.store.state.fieldMeta) > 0) {
      return;
    }
    const { values } = form.store.state;
    form.update({ defaultValues: values });
    form.reset(values);
    onSaved?.(values);
    restoreFocusToForm();
  } catch (error) {
    submission.reportError(error);
  }
};

/** Cmd/Ctrl+S saves while the bar is on screen. */
const useSaveShortcut = (active: boolean, onSave: () => void) => {
  const onSaveShortcut = useEffectEvent(onSave);
  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the effect returns a cleanup on other paths; a bare return trips consistent-return
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        onSaveShortcut();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [active]);
};

type Blocker = ReturnType<typeof useUnsavedChangesGuard>;

/** Discard commit / keep-editing, which also resolve a pending route-leave block. */
const useDiscardHandlers = (
  form: SaveBarForm,
  submission: SaveBarSubmission,
  blocker: Blocker,
  setDiscardOpen: (open: boolean) => void,
) => {
  const handleDiscardCommit = useCallback(() => {
    submission.clearError();
    form.reset();
    setDiscardOpen(false);
    if (blocker.state === 'blocked') {
      blocker.proceed();
    }
    restoreFocusToForm();
  }, [blocker, form, setDiscardOpen, submission]);

  const handleKeepEditing = useCallback(() => {
    setDiscardOpen(false);
    if (blocker.state === 'blocked') {
      blocker.reset();
    }
  }, [blocker, setDiscardOpen]);
  return { handleDiscardCommit, handleKeepEditing };
};

interface SaveBarViewProps {
  copy: StatusCopy;
  knobProps: KnobProps;
  elevation: ReturnType<typeof useResolvedKnobs>['elevation'];
  children: ReactNode;
}

/** The docked frame: single-row status, flipping to a stacked view on failure. */
const SaveBarDock = ({ copy, knobProps, elevation, children }: SaveBarViewProps) => {
  const padX = knobProps.panelPadding.padding;
  const { borderWidth } = knobProps.borderRadius;
  const elevationProps = getElevationWrapperProps(knobProps, elevation);
  const { className: smoothClass, rest: smoothRest } = containerRadiusRest(knobProps);
  const { transition } = knobProps;
  const motionStyle = transition === undefined ? undefined : { y: 12, opacity: 0 };
  return (
    <XStack
      data-mp-contextual-savebar=""
      data-mp-savebar-dock="bottom"
      data-mp-savebar-radius-class="CONTAINER-CAP"
      data-mp-savebar-top-radius={String(knobProps.containerRadius.borderRadius)}
      data-mp-savebar-bottom-radius="0"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no <section> on RN); role supplies the landmark
      role="region"
      aria-label={t('Unsaved changes')}
      // Tamagui maps sticky to absolute on native; keep the dock in flow there.
      position={isWeb ? 'sticky' : 'relative'}
      bottom={isWeb ? 0 : undefined}
      width="100%"
      zIndex={zIndex.sheet}
      flexDirection={copy.failed ? 'column' : 'row'}
      alignItems={copy.failed ? 'stretch' : 'center'}
      paddingTop="$2.5"
      paddingHorizontal={padX}
      paddingBottom="$2.5"
      backgroundColor="$color1"
      borderStyle="solid"
      borderTopWidth={borderWidth}
      borderTopColor="$borderColor"
      borderLeftWidth={0}
      borderRightWidth={0}
      borderBottomWidth={0}
      {...smoothRest}
      className={smoothClass}
      {...knobProps.gap}
      transition={transition}
      enterStyle={motionStyle}
      exitStyle={motionStyle}
      {...elevationProps}
      {...barRadius(knobProps)}
      style={{
        ...(isWeb ? { paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' } : undefined),
        ...elevationProps.style,
      }}>
      {children}
    </XStack>
  );
};

const SaveBarStatus = ({ copy, knobProps }: Pick<SaveBarViewProps, 'copy' | 'knobProps'>) => {
  const failedWrapStyle = isWeb && copy.failed ? { style: { overflowWrap: 'anywhere' as const } } : {};
  return (
    <XStack
      flex={copy.failed ? undefined : 1}
      minWidth={0}
      alignItems="baseline"
      gap="$2">
      <Text
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui Text renders on native too, where there is no <output>; role supplies the live region
        role="status"
        {...knobProps.body}
        fontSize="$4"
        lineHeight="$4"
        color={copy.failed ? formCommonColors.error : '$color'}
        flexShrink={1}
        numberOfLines={copy.failed ? undefined : 1}
        ellipsizeMode={copy.failed ? undefined : 'tail'}
        {...failedWrapStyle}>
        {copy.text}
      </Text>
      {copy.qualifier === undefined ? null : (
        <Text
          {...knobProps.body}
          fontSize="$4"
          lineHeight="$4"
          color={knobProps.textAccentColor}
          flexShrink={0}>
          {copy.qualifier}
        </Text>
      )}
    </XStack>
  );
};

interface SaveBarActionsProps {
  knobProps: KnobProps;
  failed: boolean;
  discardDisabled: boolean;
  isSubmitting: boolean;
  onDiscard: () => void;
  onSave: () => void;
}

const SaveBarActions = ({
  knobProps,
  failed,
  discardDisabled,
  isSubmitting,
  onDiscard,
  onSave,
}: SaveBarActionsProps) => (
  <XStack
    data-mp-savebar-actions=""
    alignItems="center"
    {...knobProps.gap}
    alignSelf={failed ? 'flex-end' : undefined}
    flexShrink={0}>
    <Button
      outlined
      size="$4"
      data-mp-savebar-discard=""
      data-mp-cancel-disabled-ignored={discardDisabled ? 'true' : undefined}
      onPress={onDiscard}>
      {t('Discard')}
    </Button>
    <Button
      theme="active"
      outlined={knobProps.outlined}
      actionRole="primary"
      size="$4"
      icon={isSubmitting ? <Spinner size="small" /> : undefined}
      disabled={isSubmitting || undefined}
      disabledReason={isSubmitting ? t('Saving') : undefined}
      data-mp-savebar-save=""
      onPress={onSave}>
      {t('Save')}
    </Button>
  </XStack>
);

export const ContextualSaveBar = ({
  forceVisible = false,
  discardDisabled = false,
  useBlocker,
  onSaved,
  message,
}: ContextualSaveBarProps) => {
  const form = useFormContext();
  const { knobProps, elevation } = useResolvedKnobs();
  const snap = useSaveBarSnapshot();
  const submission = getFormSubmission(form);
  const { error: saveError } = useSyncExternalStore(
    // oxlint-disable-next-line typescript/unbound-method -- subscribe closes over the controller's listener set and never reads `this`
    submission.subscribe,
    submission.getSnapshot,
    submission.getSnapshot,
  );
  const [discardOpen, setDiscardOpen] = useState(false);

  const stagedDirty = dirtyCount(snap.fieldMeta);
  const visible = forceVisible || snap.isDirty || snap.isSubmitting || Boolean(saveError);
  const blocker = useUnsavedChangesGuard(snap.isDirty, useBlocker);
  const guardOpen = discardOpen || blocker.state === 'blocked';

  useEffect(() => {
    warnCancelDisabled({ disabled: discardDisabled, component: 'ContextualSaveBar' });
  }, [discardDisabled]);

  const { isSubmitting } = snap;
  const handleSave = useCallback(async () => {
    if (isSubmitting) {
      return;
    }
    await saveForm(form, submission, onSaved);
  }, [form, onSaved, isSubmitting, submission]);
  const { handleDiscardCommit, handleKeepEditing } = useDiscardHandlers(form, submission, blocker, setDiscardOpen);
  const save = () => {
    void handleSave();
  };
  useSaveShortcut(visible, save);

  const copy = statusCopy({
    isSubmitting,
    saveError,
    errorCount: fieldErrorCount(snap.fieldMeta),
    submissionAttempts: snap.submissionAttempts,
    dirty: stagedDirty,
    override: message,
  });

  return (
    <>
      <AnimatePresence>
        {visible ? (
          <SaveBarDock
            key="contextual-savebar"
            copy={copy}
            knobProps={knobProps}
            elevation={elevation}>
            <SaveBarStatus
              copy={copy}
              knobProps={knobProps}
            />
            <SaveBarActions
              knobProps={knobProps}
              failed={copy.failed}
              discardDisabled={discardDisabled}
              isSubmitting={isSubmitting}
              onDiscard={() => {
                setDiscardOpen(true);
              }}
              onSave={save}
            />
          </SaveBarDock>
        ) : null}
      </AnimatePresence>
      <UnsavedChangesDialog
        open={guardOpen}
        fieldCount={Math.max(stagedDirty, 1)}
        onKeepEditing={handleKeepEditing}
        onDiscard={handleDiscardCommit}
      />
    </>
  );
};
