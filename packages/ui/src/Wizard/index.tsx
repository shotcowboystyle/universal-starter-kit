import { ErrorSummary, FormSection, focusFieldTarget, focusFirstInvalid, formReadableMaxWidth } from '@repo/forms';
import type { ErrorSummaryItem } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import {
  Children,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';
import { Text, View, XStack, YStack, isWeb, useMedia } from 'tamagui';
import type { GetProps, TamaguiElement } from 'tamagui';

import { ActionBar } from '../actions/ActionBar';
import { Button } from '../Button';
import { EmptyState } from '../layouts/EmptyState';
import { ProgressSteps } from '../ProgressSteps';
import type { ProgressStep } from '../ProgressSteps';
import { useTranslation } from '../shared/i18n';
import { bidiIsolate, withInterp } from '../shared/t';
import { Skeleton } from '../Skeleton';

import { collectErrors } from './field-errors';

const asHtmlElement = (node: TamaguiElement | null): HTMLElement | null =>
  isWeb && node != null && node instanceof HTMLElement ? node : null;

const withFlag = async (setFlag: (on: boolean) => void, task: () => void | Promise<void>): Promise<void> => {
  setFlag(true);
  try {
    await task();
  } finally {
    setFlag(false);
  }
};

export interface WizardFormLike {
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the wizard drives any form library; field values have no schema at this layer
  validateField?: (name: string, cause?: string) => unknown;
  getFieldMeta?: (name: string) => { errors?: unknown[] } | undefined;
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the wizard drives any form library; field values have no schema at this layer
  getFieldValue?: (name: string) => unknown;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the wizard drives any form library; field values have no schema at this layer
  setFieldValue?: (name: string, value: unknown) => void;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the wizard drives any form library; field values have no schema at this layer
  state?: { values?: Record<string, unknown> };
}

export interface WizardStep {
  id: string;
  label: string;
  description?: string;
  optional?: boolean;
  disabled?: boolean;
  /** Field names this step validates on Next. */
  fields?: readonly string[];
  /** Human labels for review rows; defaults to the field name. */
  fieldLabels?: Record<string, string>;
  /** Marks the rail's review step (Edit jumps back; primary is the task verb). */
  review?: boolean;
}

export type WizardStatus = 'loading' | 'empty' | 'error' | 'ready';

export interface WizardReviewRow {
  name: string;
  label: string;
  value?: string;
}

export interface WizardReviewGroup {
  stepIndex: number;
  label: string;
  rows: WizardReviewRow[];
}

export interface WizardProps extends Omit<GetProps<typeof YStack>, 'children'> {
  steps: WizardStep[];
  /** One child per step — all stay mounted. */
  children?: ReactNode;
  current?: number;
  defaultCurrent?: number;
  onStepChange?: (index: number) => void;
  onCancel?: () => void;
  onComplete?: () => void | Promise<void>;
  /** Last-step primary. Must be the task verb — never "Submit". */
  completeLabel: string;
  cancelLabel?: string;
  backLabel?: string;
  nextLabel?: (next: WizardStep) => string;
  form?: WizardFormLike;
  validateStep?: (index: number) => boolean | Promise<boolean>;
  status?: WizardStatus;
  emptyTitle?: string;
  emptyDescription?: string;
  errorTitle?: string;
  errorDescription?: string;
  compact?: boolean;
  /** Rail labels. `"auto"` hides them under the xs media (390 treatment). */
  labels?: 'visible' | 'hidden' | 'auto';
  editLabel?: string;
  reviewGroups?: WizardReviewGroup[];
}

interface WizardContextValue {
  current: number;
  steps: WizardStep[];
  goTo: (index: number, opts?: { returnToReview?: boolean }) => void;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the wizard drives any form library; field values have no schema at this layer
  setFieldValue: (name: string, value: unknown) => void;
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- the wizard drives any form library; field values have no schema at this layer
  getFieldValue: (name: string) => unknown;
  repaintGeneration: Record<string, number>;
  editLabel: string;
  reviewGroups?: WizardReviewGroup[];
}

const WizardContext = createContext<WizardContextValue | null>(null);

export const useWizard = (): WizardContextValue => {
  const ctx = useContext(WizardContext);
  if (!ctx) {
    throw new Error('useWizard must be used within Wizard');
  }
  return ctx;
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- review rows render whatever value the form holds
const formatReviewValue = (value: unknown): string => {
  if (value == null || value === '') {
    return '—';
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- primitives print as-is; anything else is serialized
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
};

const stepCaption = (t: (key: string) => string, index: number, steps: WizardStep[]): string =>
  bidiIsolate(
    withInterp(t('Step {{current}} of {{total}} — {{label}}'), {
      current: index + 1,
      total: steps.length,
      label: steps[index]?.label ?? '',
    }),
  );

const WizardRule = () => (
  <View
    data-wizard-separator=""
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View must render on native, where <hr> does not exist
    role="separator"
    height={1}
    backgroundColor="$borderColor"
    alignSelf="stretch"
    flexGrow={0}
    flexShrink={0}
  />
);

const WizardShell = forwardRef<TamaguiElement, GetProps<typeof YStack> & { compact?: boolean }>(function WizardShell(
  { compact, children, ...props },
  ref,
) {
  const { knobProps } = useResolvedKnobs(compact === undefined ? undefined : { compact });
  return (
    <YStack
      ref={ref}
      data-wizard-shell=""
      backgroundColor="$color3"
      {...knobProps.containerRadius}
      {...knobProps.panelPadding}
      width="100%"
      {...props}
      borderWidth={1}
      borderColor="$color5">
      {children}
    </YStack>
  );
});

const WizardSkeleton = () => {
  const { knobProps } = useResolvedKnobs();
  return (
    <YStack
      {...knobProps.gapLg}
      width="100%"
      data-wizard-status="loading">
      <XStack
        gap="$3"
        alignItems="center"
        width="100%">
        <Skeleton
          variant="circular"
          width={32}
          height={32}
        />
        <Skeleton
          variant="circular"
          width={32}
          height={32}
        />
        <Skeleton
          variant="circular"
          width={32}
          height={32}
        />
      </XStack>
      <YStack
        {...knobProps.gap}
        maxWidth={formReadableMaxWidth}
        width="100%">
        <Skeleton
          variant="rounded"
          width="100%"
          height={44}
        />
        <Skeleton
          variant="rounded"
          width="100%"
          height={44}
        />
      </YStack>
    </YStack>
  );
};

/** Real element (not a fragment) so Children.toArray keeps one child per step. */
export const WizardPanel = ({ children }: { children: ReactNode }) => (
  <YStack
    data-wizard-panel-body=""
    width="100%">
    {children}
  </YStack>
);

export const WizardClearable = ({ names, children }: { names: readonly string[]; children: ReactNode }) => {
  const { repaintGeneration } = useWizard();
  const key = names.map((name) => `${name}:${repaintGeneration[name] ?? 0}`).join('|');
  return <YStack key={key}>{children}</YStack>;
};

export const WizardReview = ({ groups }: { groups?: WizardReviewGroup[] }) => {
  const { steps, getFieldValue, goTo, editLabel, reviewGroups } = useWizard();
  const { knobProps } = useResolvedKnobs();
  const resolved =
    groups ??
    reviewGroups ??
    steps.flatMap((step, index) =>
      step.review
        ? []
        : [
            {
              stepIndex: index,
              label: step.label,
              rows: (step.fields ?? []).map((name) => ({
                name,
                label: step.fieldLabels?.[name] ?? name,
                value: formatReviewValue(getFieldValue(name)),
              })),
            },
          ],
    );

  return (
    <YStack
      data-wizard-review=""
      width="100%"
      {...knobProps.gap}>
      {resolved.map((group, groupIndex) => (
        <YStack
          key={group.label}
          width="100%">
          {groupIndex > 0 ? <WizardRule /> : null}
          <XStack
            alignItems="baseline"
            justifyContent="space-between"
            gap="$3"
            width="100%">
            <Text
              {...knobProps.label}
              {...knobProps.heading}
              color="$color12">
              {group.label}
            </Text>
            <Button
              chromeless
              compact
              onPress={() => {
                goTo(group.stepIndex, { returnToReview: true });
              }}
              aria-label={`${editLabel} ${group.label}`}
              testID={`wizard-edit-${group.stepIndex}`}>
              {editLabel}
            </Button>
          </XStack>
          <YStack
            {...knobProps.gap}
            width="100%">
            {group.rows.map((row) => (
              <XStack
                key={row.name}
                gap="$4"
                alignItems="flex-start"
                width="100%">
                <Text
                  {...knobProps.body}
                  color="$color10"
                  width={176}
                  flexShrink={0}>
                  {row.label}
                </Text>
                <Text
                  {...knobProps.body}
                  color="$color12"
                  flex={1}
                  minWidth={0}>
                  {row.value ?? '—'}
                </Text>
              </XStack>
            ))}
          </YStack>
        </YStack>
      ))}
    </YStack>
  );
};

type StepErrorSetter = (errors: ErrorSummaryItem[]) => void;

/** Current step (controlled or not), furthest step reached, the step's error list and navigation. */
const useWizardStepper = (
  steps: WizardStep[],
  controlledCurrent: number | undefined,
  defaultCurrent: number,
  onStepChange: WizardProps['onStepChange'],
) => {
  const [uncontrolled, setUncontrolled] = useState(defaultCurrent);
  const [maxVisited, setMaxVisited] = useState(defaultCurrent);
  const [stepErrors, setStepErrors] = useState<ErrorSummaryItem[]>([]);
  const returnToRef = useRef<number | null>(null);
  const current = controlledCurrent ?? uncontrolled;
  const lastIndex = Math.max(0, steps.length - 1);

  const setCurrent = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(next, lastIndex));
      setMaxVisited((max) => Math.max(max, clamped));
      setStepErrors([]);
      if (controlledCurrent === undefined) {
        setUncontrolled(clamped);
      }
      onStepChange?.(clamped);
    },
    [controlledCurrent, lastIndex, onStepChange],
  );

  const goTo = useCallback(
    (index: number, opts?: { returnToReview?: boolean }) => {
      if (opts?.returnToReview) {
        returnToRef.current = lastIndex;
      }
      setCurrent(index);
    },
    [lastIndex, setCurrent],
  );

  return { current, lastIndex, maxVisited, stepErrors, setStepErrors, setCurrent, goTo, returnToRef };
};

/** Field reads / writes / validation against whatever form library the host drives. */
const useWizardForm = (form: WizardFormLike | undefined) => {
  const [repaintGeneration, setRepaintGeneration] = useState<Record<string, number>>({});

  const getFieldValue = useCallback(
    (name: string) => form?.getFieldValue?.(name) ?? form?.state?.values?.[name],
    [form],
  );

  const setFieldValue = useCallback(
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the wizard drives any form library; field values have no schema at this layer
    (name: string, value: unknown) => {
      form?.setFieldValue?.(name, value);
      setRepaintGeneration((prev) => ({ ...prev, [name]: (prev[name] ?? 0) + 1 }));
    },
    [form],
  );

  const collectFieldErrors = useCallback(
    async (names: readonly string[], fieldLabels: WizardStep['fieldLabels']) =>
      await collectErrors(form, names, fieldLabels),
    [form],
  );

  return { repaintGeneration, getFieldValue, setFieldValue, collectFieldErrors };
};

interface WizardValidationArgs {
  steps: WizardStep[];
  current: number;
  validateStep: WizardProps['validateStep'];
  collectFieldErrors: ReturnType<typeof useWizardForm>['collectFieldErrors'];
  setStepErrors: StepErrorSetter;
  panelRefs: RefObject<(HTMLElement | null)[]>;
  shellRef: RefObject<TamaguiElement | null>;
}

/** Validates the current step, publishes its errors and moves focus to the first. */
const useWizardValidation = ({
  steps,
  current,
  validateStep,
  collectFieldErrors,
  setStepErrors,
  panelRefs,
  shellRef,
}: WizardValidationArgs) => {
  const { t } = useTranslation();

  const runStepValidation = useCallback(
    async (index: number): Promise<ErrorSummaryItem[]> => {
      if (validateStep) {
        const ok = await validateStep(index);
        return ok ? [] : [{ name: steps[index]?.id ?? String(index), error: t('There is a problem') }];
      }
      const names = steps[index]?.fields ?? [];
      if (names.length === 0) {
        return [];
      }
      return await collectFieldErrors(names, steps[index]?.fieldLabels);
    },
    [collectFieldErrors, steps, t, validateStep],
  );

  const focusFirstStepError = useCallback(
    (errors: ErrorSummaryItem[], index: number) => {
      if (!isWeb || errors.length === 0) {
        return;
      }
      const root =
        panelRefs.current[index] ??
        asHtmlElement(shellRef.current) ??
        (typeof document === 'undefined' ? null : document.body);
      const [first] = errors;
      const focused = focusFieldTarget(root, { id: first.id ?? first.name, name: first.name });
      if (!focused) {
        focusFirstInvalid(root);
      }
    },
    [panelRefs, shellRef],
  );

  /** True when the step is valid. */
  return useCallback(async (): Promise<boolean> => {
    const errors = await runStepValidation(current);
    setStepErrors(errors);
    if (errors.length > 0) {
      if (isWeb && typeof window !== 'undefined') {
        window.setTimeout(() => {
          focusFirstStepError(errors, current);
        }, 0);
      }
      return false;
    }
    return true;
  }, [current, focusFirstStepError, runStepValidation, setStepErrors]);
};

/** Next / Back / Complete, each gated on the current step validating. */
const useWizardActions = ({
  current,
  lastIndex,
  setCurrent,
  returnToRef,
  validateCurrentStep,
  onComplete,
}: {
  current: number;
  lastIndex: number;
  setCurrent: (next: number) => void;
  returnToRef: RefObject<number | null>;
  validateCurrentStep: () => Promise<boolean>;
  onComplete: WizardProps['onComplete'];
}) => {
  const [completing, setCompleting] = useState(false);

  const handleNext = useCallback(async () => {
    if (!(await validateCurrentStep())) {
      return;
    }
    const target = returnToRef.current;
    if (target != null) {
      returnToRef.current = null;
      setCurrent(target);
      return;
    }
    setCurrent(Math.min(current + 1, lastIndex));
  }, [current, lastIndex, returnToRef, setCurrent, validateCurrentStep]);

  const handleComplete = useCallback(async () => {
    if (!(await validateCurrentStep())) {
      return;
    }
    if (!onComplete) {
      return;
    }
    await withFlag(setCompleting, onComplete);
  }, [onComplete, validateCurrentStep]);

  const handleBack = useCallback(() => {
    setCurrent(Math.max(0, current - 1));
  }, [current, setCurrent]);

  return { completing, handleNext, handleComplete, handleBack };
};

/** Focuses the first field of the active step when the formAutofocus knob is on and no errors are showing. */
const useStepAutofocus = (
  panelRefs: RefObject<(HTMLElement | null)[]>,
  current: number,
  formAutofocus: string | undefined,
  errorCount: number,
) => {
  useEffect(() => {
    if (!isWeb || formAutofocus !== 'on' || errorCount > 0) {
      return;
    }
    const panel = panelRefs.current[current];
    const first = panel?.querySelector<HTMLElement>(
      'input:not([disabled]), textarea:not([disabled]), select:not([disabled])',
    );
    first?.focus?.();
  }, [current, formAutofocus, errorCount, panelRefs]);
};

const useWizardContextValue = (value: Omit<WizardContextValue, 'editLabel'> & { editLabel: string | undefined }) => {
  const { t } = useTranslation();
  const { current, steps, goTo, setFieldValue, getFieldValue, repaintGeneration, reviewGroups } = value;
  const editLabel = value.editLabel ?? t('Edit');
  return useMemo<WizardContextValue>(
    () => ({ current, steps, goTo, setFieldValue, getFieldValue, repaintGeneration, editLabel, reviewGroups }),
    [current, getFieldValue, goTo, repaintGeneration, editLabel, reviewGroups, setFieldValue, steps],
  );
};

/** Every hook the wizard needs, plus the props the views read. */
const useWizardController = (allProps: WizardProps) => {
  const {
    steps,
    children,
    current: controlledCurrent,
    defaultCurrent = 0,
    onStepChange,
    onCancel,
    onComplete,
    completeLabel,
    cancelLabel,
    backLabel,
    nextLabel,
    form,
    validateStep,
    status = 'ready',
    emptyTitle,
    emptyDescription,
    errorTitle,
    errorDescription,
    compact,
    labels = 'auto',
    editLabel,
    reviewGroups,
    ...shellProps
  } = allProps;
  const { knobProps } = useResolvedKnobs(compact === undefined ? undefined : { compact });
  const reactId = useId();
  const shellRef = useRef<TamaguiElement | null>(null);
  const panelRefs = useRef<(HTMLElement | null)[]>([]);
  const stepper = useWizardStepper(steps, controlledCurrent, defaultCurrent, onStepChange);
  const { current, lastIndex, setCurrent, goTo, returnToRef, setStepErrors, stepErrors } = stepper;
  const formBridge = useWizardForm(form);
  const validateCurrentStep = useWizardValidation({
    steps,
    current,
    validateStep,
    collectFieldErrors: formBridge.collectFieldErrors,
    setStepErrors,
    panelRefs,
    shellRef,
  });
  const actions = useWizardActions({ current, lastIndex, setCurrent, returnToRef, validateCurrentStep, onComplete });
  useStepAutofocus(panelRefs, current, knobProps.formAutofocus, stepErrors.length);
  const ctx = useWizardContextValue({
    current,
    steps,
    goTo,
    setFieldValue: formBridge.setFieldValue,
    getFieldValue: formBridge.getFieldValue,
    repaintGeneration: formBridge.repaintGeneration,
    editLabel,
    reviewGroups,
  });

  return {
    ...stepper,
    ...actions,
    steps,
    children,
    status,
    compact,
    labels,
    knobProps,
    reactId,
    shellRef,
    panelRefs,
    shellProps,
    ctx,
    footer: { onCancel, completeLabel, cancelLabel, backLabel, nextLabel },
    copy: { emptyTitle, emptyDescription, errorTitle, errorDescription },
  };
};

type WizardController = ReturnType<typeof useWizardController>;

const useHideLabels = (labels: 'visible' | 'hidden' | 'auto') => {
  const media = useMedia();
  return labels === 'hidden' || (labels !== 'visible' && media.xs);
};

const WizardRail = ({ w, hideLabels }: { w: WizardController; hideLabels: boolean }) => {
  const { steps, current, maxVisited, stepErrors, compact, setCurrent } = w;
  const railSteps: ProgressStep[] = steps.map((step, index) => ({
    id: step.id,
    label: step.label,
    description: step.description,
    optional: step.optional,
    error: index === current && stepErrors.length > 0,
    completed: index !== current && index <= maxVisited,
    disabled: step.disabled === true || index > maxVisited,
  }));
  return (
    <YStack
      data-wizard-rail=""
      width="100%">
      <ProgressSteps
        steps={railSteps}
        current={current}
        labels={hideLabels ? 'hidden' : 'visible'}
        compact={compact}
        linear
        onStepChange={(index) => {
          if (index <= maxVisited && !steps[index]?.disabled) {
            setCurrent(index);
          }
        }}
      />
    </YStack>
  );
};

const WizardErrorBanner = ({ w }: { w: WizardController }) => {
  const { t } = useTranslation();
  const { stepErrors, knobProps, shellRef } = w;
  if (stepErrors.length === 0) {
    return null;
  }
  return (
    <YStack
      data-error-summary=""
      backgroundColor="$red3"
      {...knobProps.borderRadius}
      borderWidth={1}
      borderColor="$red9"
      width="100%">
      <ErrorSummary
        errors={stepErrors}
        disableAutoFocus
        // oxlint-disable-next-line react/refs -- formElement is only read in ErrorSummary handlers/effects after commit, when the ref is set
        formElement={asHtmlElement(shellRef.current)}
        title={t('There is a problem')}
      />
    </YStack>
  );
};

const WizardPanels = ({ w, hideLabels }: { w: WizardController; hideLabels: boolean }) => {
  const { t } = useTranslation();
  const { steps, current, compact, knobProps, panelRefs, children } = w;
  // oxlint-disable-next-line react/no-react-children -- panels are caller-provided children; toArray is the only way to index them
  const panels = Children.toArray(children);
  return (
    <YStack width="100%">
      {steps.map((step, index) => {
        const legend = hideLabels ? stepCaption(t, index, steps) : step.label;
        return (
          <YStack
            key={step.id}
            ref={(node) => {
              panelRefs.current[index] = asHtmlElement(node);
            }}
            data-wizard-panel=""
            data-wizard-fields=""
            data-wizard-step-caption={hideLabels ? '' : undefined}
            data-active={index === current ? 'true' : 'false'}
            data-step-id={step.id}
            display={index === current ? 'flex' : 'none'}
            aria-hidden={index !== current || undefined}
            width="100%"
            maxWidth={formReadableMaxWidth}
            alignSelf="flex-start"
            {...knobProps.gap}>
            <FormSection
              label={legend}
              compact={compact}>
              {panels[index]}
            </FormSection>
          </YStack>
        );
      })}
    </YStack>
  );
};

const primaryLabel = (w: WizardController, t: ReturnType<typeof useTranslation>['t']) => {
  const { current, lastIndex, steps, footer } = w;
  if (current >= lastIndex) {
    return footer.completeLabel;
  }
  const nextStep = steps[current + 1];
  return footer.nextLabel?.(nextStep) ?? withInterp(t('Next: {{label}}'), { label: nextStep?.label ?? '' });
};

const WizardFooter = ({ w }: { w: WizardController }) => {
  const { t } = useTranslation();
  const { current, lastIndex, reactId, completing, handleBack, handleNext, handleComplete, footer } = w;
  const { onCancel, cancelLabel, backLabel } = footer;
  const hasLeading = Boolean(onCancel) || current > 0;
  const isLast = current >= lastIndex;
  return (
    <ActionBar
      id={`${reactId}-footer`}
      data-wizard-footer=""
      align={hasLeading ? 'between' : 'end'}
      cancel={
        hasLeading ? (
          <XStack
            gap="$2"
            flexWrap="wrap"
            alignItems="center">
            {onCancel ? (
              <Button
                chromeless
                onPress={onCancel}
                testID="wizard-cancel">
                {cancelLabel ?? t('Cancel')}
              </Button>
            ) : null}
            {current > 0 ? (
              <Button
                outlined
                onPress={handleBack}
                testID="wizard-back">
                {backLabel ?? t('Back')}
              </Button>
            ) : null}
          </XStack>
        ) : undefined
      }
      primary={
        <Button
          accent
          data-primary=""
          loading={completing}
          onPress={() => {
            void (isLast ? handleComplete() : handleNext());
          }}
          testID="wizard-primary">
          {primaryLabel(w, t)}
        </Button>
      }
    />
  );
};

const WizardReady = ({ w }: { w: WizardController }) => {
  const hideLabels = useHideLabels(w.labels);
  const { ctx, compact, shellRef, current, knobProps, shellProps } = w;
  return (
    <WizardContext.Provider value={ctx}>
      <WizardShell
        compact={compact}
        ref={shellRef}
        data-wizard-status="ready"
        data-wizard-current={String(current)}
        {...knobProps.gap}
        {...shellProps}>
        <WizardRail
          w={w}
          hideLabels={hideLabels}
        />
        <YStack width="100%">
          <WizardRule />
        </YStack>
        <WizardErrorBanner w={w} />
        <YStack
          {...knobProps.gapLg}
          width="100%">
          <WizardPanels
            w={w}
            hideLabels={hideLabels}
          />
          <YStack width="100%">
            <WizardRule />
          </YStack>
        </YStack>
        <WizardFooter w={w} />
      </WizardShell>
    </WizardContext.Provider>
  );
};

const WizardRoot = (allProps: WizardProps) => {
  const { t } = useTranslation();
  const w = useWizardController(allProps);
  const { status, steps, compact, shellProps, copy } = w;

  if (status === 'loading') {
    return (
      <WizardShell
        compact={compact}
        {...shellProps}>
        <WizardSkeleton />
      </WizardShell>
    );
  }

  if (status === 'empty' || steps.length === 0) {
    return (
      <WizardShell
        compact={compact}
        data-wizard-status="empty"
        {...shellProps}>
        <EmptyState
          compact
          title={copy.emptyTitle ?? t('No steps')}
          description={copy.emptyDescription}
        />
      </WizardShell>
    );
  }

  if (status === 'error') {
    return (
      <WizardShell
        compact={compact}
        data-wizard-status="error"
        {...shellProps}>
        <EmptyState
          compact
          intent="error"
          title={copy.errorTitle ?? t('Could not load this flow')}
          description={copy.errorDescription}
        />
      </WizardShell>
    );
  }

  return <WizardReady w={w} />;
};

// oxlint-disable-next-line react-doctor/only-export-components -- compound component: Wizard.Panel/Clearable/Review hang off the root
export const Wizard = Object.assign(WizardRoot, {
  Panel: WizardPanel,
  Clearable: WizardClearable,
  Review: WizardReview,
});
