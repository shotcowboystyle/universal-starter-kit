/**
 * Per-field cell editors: one small render function per DataTable field type,
 * dispatched by `CELL_EDITORS`. `DataTableCell` owns the hooks and builds the
 * `CellEditorCtx`; everything here is a pure ctx -> element mapping.
 */

import { StarIcon } from '@phosphor-icons/react';
import {
  Checkbox,
  Switch,
  Select,
  Combobox,
  TextArea,
  Slider,
  Progress,
  RadioGroup,
  ToggleGroup,
  DatePicker,
  DatetimePicker,
  TimePicker,
  DateRangePicker,
  MultiDatePicker,
  Stepper,
  Duration,
  PhoneInput,
  Barcode,
  BarcodePreview,
  MentionInput,
  OTPInput,
  Rating,
  FileUpload,
  ImageField,
  Signature,
  Geolocation,
  ColorPicker,
  FieldDisplay,
} from '@repo/forms';
import { RichTextEditor } from '@repo/rich-text';
import type { useResolvedKnobs } from '@repo/theme';
import { Text } from '@repo/ui';
import type { ComponentProps, ReactNode } from 'react';
import { View, isWeb } from 'tamagui';

import { t } from '../../shared/t';
import type { DataTableData, DataTableField, DataTableFieldProps } from '../../types';
import { formatMoney } from '../../utils/money';

import {
  CellWrapper,
  DraftFieldEditor,
  FLEX_START,
  InlineTextEditor,
  ModalCell,
  asFieldValue,
  toCellText,
  toGeolocationText,
} from './cell-parts';
import { CellOptionsEditor } from './CellOptionsEditor';

/**
 * The pass-through field props the cell itself reads (accessible names,
 * inner-element props, icon/size overrides), typed from the field components
 * they are forwarded to. Everything else in `fieldProps` is spread as-is.
 */
export interface CellFieldProps extends DataTableFieldProps {
  'aria-label'?: string;
  checkboxProps?: ComponentProps<typeof Checkbox>['checkboxProps'];
  switchProps?: ComponentProps<typeof Switch>['switchProps'];
  inputProps?: ComponentProps<typeof Stepper>['inputProps'];
  progressProps?: ComponentProps<typeof Progress>['progressProps'];
  starIcon?: ComponentProps<typeof Rating>['starIcon'];
  barcodeIcon?: ComponentProps<typeof Barcode>['barcodeIcon'];
  scanIcon?: ComponentProps<typeof Barcode>['scanIcon'];
  stopIcon?: ComponentProps<typeof Barcode>['stopIcon'];
  accept?: ComponentProps<typeof FileUpload>['accept'];
  width?: ComponentProps<typeof Signature>['width'];
  height?: ComponentProps<typeof Signature>['height'];
  clearIcon?: ComponentProps<typeof Signature>['clearIcon'];
  locationIcon?: ComponentProps<typeof Geolocation>['locationIcon'];
  expandIcon?: ComponentProps<typeof Geolocation>['expandIcon'];
  renderMap?: ComponentProps<typeof Geolocation>['renderMap'];
  minHeight?: number;
  textAreaProps?: ComponentProps<typeof TextArea>['textAreaProps'];
}

type DateValue = ComponentProps<typeof DatePicker>['value'];
type DateRangeValue = ComponentProps<typeof DateRangePicker>['value'];
type MultiDateValue = ComponentProps<typeof MultiDatePicker>['value'];
type ToggleValue = ComponentProps<typeof ToggleGroup>['value'];
type ImageValue = ComponentProps<typeof ImageField>['value'];

/**
 * Splits `fieldProps` into the props the cell reads itself (`named`) and the
 * remainder (`rest`), which is spread onto the field component.
 */
export const splitFieldProps = (fieldProps: DataTableFieldProps) => {
  const {
    options,
    placeholder,
    min,
    max,
    step,
    precision,
    currency,
    currencyField,
    locale,
    defaultCountry,
    otpLength,
    mentions,
    maxRating,
    // oxlint-disable-next-line sonarjs/no-unused-vars -- pulled out so it is not spread onto the field component
    dateFormat: _dateFormat,
    timeFormat,
    minDate,
    maxDate,
    allowMultiple,
    // oxlint-disable-next-line sonarjs/no-unused-vars -- pulled out so it is not spread onto the field component
    dateRangeLinkedColumn: _dateRangeLinkedColumn,
    // oxlint-disable-next-line sonarjs/no-unused-vars -- pulled out so it is not spread onto the field component
    dateRangeIsEndColumn: _dateRangeIsEndColumn,
    render,
    ...rest
  } = fieldProps;
  return {
    named: {
      options,
      placeholder,
      min,
      max,
      step,
      precision,
      currency,
      currencyField,
      locale,
      defaultCountry,
      otpLength,
      mentions,
      maxRating,
      timeFormat,
      minDate,
      maxDate,
      allowMultiple,
      render,
    },
    rest,
  };
};

type SplitFieldProps = ReturnType<typeof splitFieldProps>;

/** Everything a field editor needs to render one cell. */
export interface CellEditorCtx {
  value: unknown;
  /** Commit hook: no-ops while read-only/disabled. */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- receives every field editor's emitted value; forwarded untouched to onChange
  handleChange: (value: unknown) => void;
  readOnly: boolean;
  disabled: boolean;
  /** `disabled || readOnly` */
  inert: boolean;
  rowData?: DataTableData;
  fieldProps: DataTableFieldProps;
  passthrough: CellFieldProps;
  named: SplitFieldProps['named'];
  rest: SplitFieldProps['rest'];
  /** Accessible name of the chromeless in-cell control. */
  cellName: string;
  /** Default cell justification from field/data type. */
  cellJustify: 'flex-start' | 'flex-end' | 'center';
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  linkedValue?: unknown;
}

type CellEditor = (c: CellEditorCtx) => ReactNode;

// Rating renders 24px stars (~160px for 5 incl gaps) which overlap neighbor
// columns at typical ~130px cell widths. 16px stars fit.
const CellStar = (props: { size: number; weight: 'fill' | 'regular'; color: string }) => (
  <StarIcon
    {...props}
    size={16}
  />
);

// ─── Cell-level renderers (not field-type editors) ────────────

// Custom render function. This branch intentionally precedes the read-only
// branch (the renderer owns the cell's presentation in both modes), so the
// cell's honest state travels as the render context: commits are already
// blocked while readOnly/disabled (handleChange no-ops), and the renderer
// must mirror that by going non-interactive (D-18.4 — Axiom 6).
export const renderCustomCell = (c: CellEditorCtx, render: NonNullable<DataTableFieldProps['render']>) => (
  <CellWrapper justify={c.cellJustify}>
    {render(c.value, c.rowData, c.handleChange, { readOnly: c.readOnly, disabled: c.disabled })}
  </CellWrapper>
);

// A money cell is DISPLAY, in both modes. A Currency field is a decimal
// STRING (a float would round it) and a grid row is not where a ledger
// figure gets retyped — money is edited through the form surfaces (MPO-252).
//
// Formatting reads the ROW's own currency first, because a ledger genuinely
// mixes currencies row by row; the column-level `currency` constant is the
// fallback for rows carrying none. Nothing here converts between codes —
// two currencies are two figures. See utils/money.ts.
const resolveRowCurrency = (rowData: DataTableData | undefined, named: SplitFieldProps['named']) => {
  const { currencyField, currency } = named;
  const rowCurrency: unknown =
    currencyField === undefined || currencyField === '' ? undefined : rowData?.[currencyField];
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- row data is untyped; only a non-empty string row value is a currency code
  return typeof rowCurrency === 'string' && rowCurrency !== '' ? rowCurrency : currency;
};

export const renderMoneyCell = (c: CellEditorCtx) => (
  <CellWrapper justify={c.cellJustify}>
    <Text
      numberOfLines={1}
      aria-label={c.cellName}
      fontSize={c.knobProps.label.fontSize}>
      {formatMoney(c.value, resolveRowCurrency(c.rowData, c.named), c.named.locale)}
    </Text>
  </CellWrapper>
);

// Read-only cells route through FieldDisplay (lightweight, view-only) rather
// than mounting the full Edit component with disabled={true}. This keeps
// large tables performant and gives heavy fields a purpose-built compact
// representation. Edit-mode (below) still mounts the full field component.
// Currency symbols ride through untouched: the money register in
// `@repo/theme` owns symbol→ISO-code resolution (LC-12 one
// channel per data class) and prefixes a symbol it has no code for, so a
// cell never has to sanitize a value on the way to the formatter.
export const renderReadOnlyCell = (c: CellEditorCtx, field: Exclude<DataTableField, 'money'>) => (
  <CellWrapper justify={c.cellJustify}>
    <FieldDisplay
      field={field}
      value={c.value}
      fieldProps={c.fieldProps}
      linkedValue={c.linkedValue}
    />
  </CellWrapper>
);

// ─── Boolean inputs ───────────────────────────────────────────

const renderCheckbox: CellEditor = ({ value, handleChange, inert, rest, passthrough, cellName }) => (
  <CellWrapper justify="center">
    <Checkbox
      checked={Boolean(value)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onCheckedChange={handleChange}
      disabled={inert}
      {...rest}
      // Chromeless in-cell control has no field label — name it from
      // the column header (same fallback chain as select/combobox).
      checkboxProps={{ 'aria-label': cellName, ...passthrough.checkboxProps }}
    />
  </CellWrapper>
);

const renderSwitch: CellEditor = ({ value, handleChange, inert, rest, passthrough, cellName }) => (
  <CellWrapper justify="center">
    <Switch
      checked={Boolean(value)}
      onCheckedChange={handleChange}
      disabled={inert}
      {...rest}
      // Chromeless in-cell control has no field label — name it from
      // the column header (same fallback chain as select/combobox).
      switchProps={{ 'aria-label': cellName, ...passthrough.switchProps }}
    />
  </CellWrapper>
);

// ─── Selection inputs ─────────────────────────────────────────

const renderSelect: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, cellName, knobProps }) => (
  <CellWrapper>
    <Select
      value={toCellText(value)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={handleChange}
      options={named.options ?? []}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={named.placeholder}
      size={knobProps.sizeToken}
      {...rest}
      aria-label={cellName}
    />
  </CellWrapper>
);

const renderCombobox: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, cellName, knobProps }) => (
  <CellWrapper>
    <Combobox
      value={toCellText(value)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={handleChange}
      options={named.options ?? []}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={named.placeholder}
      size={knobProps.sizeToken}
      {...rest}
      aria-label={cellName}
    />
  </CellWrapper>
);

// UX-022 / LC-06 OVERSIZED-EDIT: a horizontal radio row is wider than
// narrow columns and the cell's overflow guard makes the clipped
// options unreachable. The editor escapes the anchor: the cell face is
// the current option label; options open in a popover (web) / sheet
// (native), seeded at the current value. A pick commits and closes
// (LC-21 COMMIT class — one value completes the contract).
const renderRadioGroup: CellEditor = ({ value, handleChange, inert, fieldProps, named, rest, cellName, knobProps }) => (
  <CellWrapper>
    <CellOptionsEditor
      field="radiogroup"
      value={value}
      fieldProps={fieldProps}
      disabled={inert}
      label={cellName}>
      {(close) => (
        <RadioGroup
          value={toCellText(value)}
          // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
          onValueChange={(next: string) => {
            handleChange(next);
            close();
          }}
          options={named.options ?? []}
          disabled={inert}
          size={knobProps.sizeToken}
          orientation="vertical"
          {...rest}
        />
      )}
    </CellOptionsEditor>
  </CellWrapper>
);

const toggleValueList = (toggleValue: ToggleValue) => (Array.isArray(toggleValue) ? toggleValue : []);

// LC-06: the option strip is wider than a typical column (same clipping
// class as radiogroup). Face is the current value; options live in an
// anchored popover (web) / sheet (native). Single-select is COMMIT
// class (pick closes); allowMultiple is COMPOSE (panel stays open).
const renderToggleGroup: CellEditor = ({
  value,
  handleChange,
  inert,
  fieldProps,
  named,
  rest,
  cellName,
  knobProps,
}) => {
  const { allowMultiple } = named;
  const toggleValue = asFieldValue<ToggleValue>(value);
  return (
    <CellWrapper>
      <CellOptionsEditor
        field="togglegroup"
        value={value}
        fieldProps={fieldProps}
        disabled={inert}
        label={cellName}
        dismissOnPick={!allowMultiple}>
        {(close) => (
          <ToggleGroup
            value={allowMultiple ? toggleValueList(toggleValue) : toggleValue}
            // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
            onValueChange={(next: string | string[]) => {
              handleChange(next);
              if (!allowMultiple) {
                close();
              }
            }}
            options={named.options ?? []}
            disabled={inert}
            type={allowMultiple ? 'multiple' : 'single'}
            size={knobProps.sizeToken}
            orientation="vertical"
            {...rest}
          />
        )}
      </CellOptionsEditor>
    </CellWrapper>
  );
};

// ─── Numeric inputs ───────────────────────────────────────────

// Free-entry numeric editor: buffer as a draft; commit on Enter/blur,
// Escape reverts (wheel/arrow ticks also stay in the draft until blur).
// Native keeps stretch (like the Slider fill-type opt-out below): RN
// TextInput has no intrinsic width, so the end-aligned (non-stretch)
// numeric column collapses the chromeless input to 0pt — invisible
// AND culled from the a11y tree (iOS strips zero-rect subtrees). Web
// inputs carry an intrinsic width, so numeric end-alignment stays.
const renderStepper: CellEditor = ({
  value,
  handleChange,
  disabled,
  readOnly,
  named,
  rest,
  passthrough,
  cellName,
  cellJustify,
  knobProps,
}) => (
  <CellWrapper justify={isWeb ? cellJustify : FLEX_START}>
    <DraftFieldEditor
      committed={value}
      onCommit={handleChange}>
      {(draftValue, onDraftChange) => (
        <Stepper
          defaultValue={draftValue == null ? undefined : Number(draftValue)}
          onChange={onDraftChange}
          min={named.min}
          max={named.max}
          step={named.step ?? 1}
          precision={named.precision ?? 0}
          currency={named.currency}
          disabled={disabled}
          readOnly={readOnly}
          placeholder={named.placeholder ?? '0'}
          size={knobProps.sizeToken}
          // In-cell stepper renders as plain numeric input — full +/- buttons
          // overflow narrow columns. Wheel and keyboard arrows still work.
          showButtons={false}
          {...rest}
          // Chromeless in-cell control has no field label — name it from
          // the column header (same fallback chain as checkbox/select).
          inputProps={{ 'aria-label': cellName, ...passthrough.inputProps }}
        />
      )}
    </DraftFieldEditor>
  </CellWrapper>
);

// Fill-type control: number columns justify flex-end, but flex-end
// kills cross-axis stretch and a Slider has no intrinsic width — the
// whole track collapses to 0. Sliders fill the cell instead of
// aligning (align-by-type governs content, not fill controls).
const sliderBounds = (named: { min?: number; max?: number; step?: number }) => ({
  min: named.min ?? 0,
  max: named.max ?? 100,
  step: named.step ?? 1,
});

const renderSlider: CellEditor = ({ value, handleChange, readOnly, disabled, named, rest, knobProps }) => {
  const { min, max, step } = sliderBounds(named);
  return (
    <CellWrapper
      justify="flex-start"
      minWidth={120}>
      <Slider
        value={[value == null ? min : Number(value)]}
        // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
        onValueChange={
          readOnly
            ? undefined
            : (values) => {
                handleChange(values[0]);
              }
        }
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        size={knobProps.sizeToken}
        {...rest}
      />
    </CellWrapper>
  );
};

const renderProgress: CellEditor = ({ value, rest, passthrough, cellJustify, knobProps }) => (
  <CellWrapper
    justify={cellJustify}
    minWidth={120}>
    <Progress
      value={value == null ? 0 : Number(value)}
      size={knobProps.sizeToken}
      {...rest}
      // Tamagui Progress's size variant pins width/minWidth (~220px),
      // overriding the frame's width="100%" and overflowing narrow
      // columns. progressProps spreads after the size variant, so it
      // wins and the bar adopts the cell width.
      progressProps={{ width: '100%', minWidth: 0, ...passthrough.progressProps }}
    />
  </CellWrapper>
);

// Rating's value contract is a 0–1 fraction of maxStars. Cells store the
// raw star count (e.g. 4 of 5), so we translate in both directions.
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- cell values are arbitrary row data; Number() is the coercion boundary
const ratingFraction = (value: unknown, stars: number) => {
  const fraction = value == null ? 0 : Number(value) / stars;
  return Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
};

const renderRating: CellEditor = ({ value, handleChange, inert, named, passthrough, knobProps }) => {
  const stars = named.maxRating ?? 5;
  return (
    <CellWrapper justify="center">
      <Rating
        value={ratingFraction(value, stars)}
        onChange={(v: number) => {
          handleChange(Math.round(v * stars));
        }}
        disabled={inert}
        maxStars={stars}
        starIcon={passthrough.starIcon ?? CellStar}
        size={knobProps.sizeToken}
        compact
      />
    </CellWrapper>
  );
};

// ─── Date/Time inputs ─────────────────────────────────────────

const renderDatePicker: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, knobProps }) => (
  <CellWrapper>
    <DatePicker
      value={asFieldValue<DateValue>(value)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={handleChange}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={named.placeholder ?? t('Select date')}
      minDate={named.minDate}
      maxDate={named.maxDate}
      size={knobProps.sizeToken}
      {...rest}
    />
  </CellWrapper>
);

const renderDatetimePicker: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, knobProps }) => (
  <CellWrapper>
    <DatetimePicker
      value={asFieldValue<DateValue>(value)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={handleChange}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={named.placeholder ?? t('Select date & time')}
      minDate={named.minDate}
      maxDate={named.maxDate}
      timeFormat={named.timeFormat}
      size={knobProps.sizeToken}
      {...rest}
    />
  </CellWrapper>
);

const renderTimePicker: CellEditor = ({ value, handleChange, disabled, named, rest, knobProps }) => (
  <CellWrapper>
    <TimePicker
      value={asFieldValue<string | undefined>(value) ?? ''}
      onChange={handleChange}
      disabled={disabled}
      placeholder={named.placeholder ?? t('Select time')}
      timeFormat={named.timeFormat}
      size={knobProps.sizeToken}
      {...rest}
    />
  </CellWrapper>
);

// The picker only emits complete {start,end} ranges (or null on clear),
// and completing a range closes the popover — those are the confirm
// gestures, so commits pass straight through. Escape remounts the
// picker to discard a half-picked range (start chosen, end pending).
const renderDateRangePicker: CellEditor = ({ value, handleChange, disabled, named, rest, knobProps }) => (
  <CellWrapper>
    <DraftFieldEditor
      committed={asFieldValue<DateRangeValue>(value)}
      onCommit={handleChange}
      mode="change">
      {(draftValue, onDraftChange) => (
        <DateRangePicker
          value={draftValue}
          onChange={onDraftChange}
          disabled={disabled}
          placeholder={named.placeholder ?? t('Select range')}
          minDate={named.minDate}
          maxDate={named.maxDate}
          size={knobProps.sizeToken}
          {...rest}
        />
      )}
    </DraftFieldEditor>
  </CellWrapper>
);

// Accumulating editor: day toggles build a draft; one commit fires when
// the cell is left/closed (blur or outside click), Escape discards.
const renderMultiDatePicker: CellEditor = ({ value, handleChange, disabled, named, rest, knobProps }) => (
  <CellWrapper>
    <DraftFieldEditor
      committed={asFieldValue<MultiDateValue>(value)}
      onCommit={handleChange}>
      {(draftValue, onDraftChange) => (
        <MultiDatePicker
          value={draftValue}
          onChange={onDraftChange}
          disabled={disabled}
          placeholder={named.placeholder ?? t('Select dates')}
          minDate={named.minDate}
          maxDate={named.maxDate}
          size={knobProps.sizeToken}
          {...rest}
        />
      )}
    </DraftFieldEditor>
  </CellWrapper>
);

const renderDuration: CellEditor = ({ value, handleChange, disabled, named, rest, cellJustify, knobProps }) => (
  <CellWrapper justify={cellJustify}>
    <Duration
      value={value == null ? 0 : Number(value)}
      onChange={handleChange}
      disabled={disabled}
      placeholder={named.placeholder ?? t('Select duration')}
      size={knobProps.sizeToken}
      {...rest}
    />
  </CellWrapper>
);

// ─── Special inputs ───────────────────────────────────────────

const renderColorPicker: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, knobProps }) => (
  <CellWrapper>
    <ColorPicker
      value={asFieldValue<string | undefined>(value) ?? ''}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={handleChange}
      placeholder={named.placeholder ?? '#000000'}
      disabled={disabled}
      readOnly={readOnly}
      size={knobProps.sizeToken}
      {...rest}
    />
  </CellWrapper>
);

// Free-entry editor emitting per keystroke: buffer as a draft; commit
// on Enter/blur, Escape reverts.
const renderPhoneInput: CellEditor = ({ value, handleChange, disabled, readOnly, named, rest, knobProps }) => (
  <CellWrapper>
    <DraftFieldEditor
      committed={value}
      onCommit={handleChange}>
      {(draftValue, onDraftChange) => (
        <PhoneInput
          defaultValue={draftValue ?? ''}
          onChange={onDraftChange}
          disabled={disabled}
          readOnly={readOnly}
          placeholder={named.placeholder ?? t('Phone number')}
          defaultCountry={named.defaultCountry}
          size={knobProps.sizeToken}
          {...rest}
        />
      )}
    </DraftFieldEditor>
  </CellWrapper>
);

// Multi-digit accumulation: digits build a draft; commit on Enter or
// when focus leaves the cell (auto-advance between digit inputs stays
// inside), Escape reverts.
// Native start-aligns: the digit row is physically wider than narrow
// cells (4 tap targets), and center-justification overflows it
// symmetrically — the first digit lands off-cell/off-screen. Start
// alignment keeps digit 1 anchored; overflow spills toward the
// trailing edge where RN leaves it visible. Web keeps center (its
// CellWrapper clips overflow-x at the cell edge instead).
const renderOtp: CellEditor = ({ value, handleChange, inert, named, rest, knobProps }) => (
  <CellWrapper justify={isWeb ? 'center' : FLEX_START}>
    <DraftFieldEditor
      committed={asFieldValue<string | undefined>(value)}
      onCommit={handleChange}>
      {(draftValue, onDraftChange) => (
        <OTPInput
          value={draftValue ?? ''}
          onChange={onDraftChange}
          disabled={inert}
          length={named.otpLength ?? 6}
          size={knobProps.sizeToken}
          {...rest}
        />
      )}
    </DraftFieldEditor>
  </CellWrapper>
);

// ─── Modal (oversized) editors ────────────────────────────────

/** Mounts `children` in the cell's modal editor, wired to the shared cell state. */
const modalEditor = (
  c: CellEditorCtx,
  field: ComponentProps<typeof ModalCell>['field'],
  title: string,
  children: ComponentProps<typeof ModalCell>['children'],
) => (
  <ModalCell
    field={field}
    value={c.value}
    fieldProps={c.fieldProps}
    disabled={c.disabled}
    readOnly={c.readOnly}
    onCommit={c.handleChange}
    label={c.cellName}
    title={title}>
    {children}
  </ModalCell>
);

const renderMentionInput: CellEditor = (c) =>
  modalEditor(c, 'mentioninput', t('Edit text'), (draftValue, onDraftChange) => (
    <MentionInput
      defaultValue={draftValue ?? ''}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onTextChange={onDraftChange}
      disabled={c.disabled}
      readOnly={c.readOnly}
      placeholder={c.named.placeholder ?? t('Enter text...')}
      mentions={[{ trigger: '@', data: c.named.mentions ?? [] }]}
      size={c.knobProps.sizeToken}
      {...c.rest}
    />
  ));

// LC-06: the full editor (input + scan button + camera scanner surface)
// is far larger than the cell anchor, so it opens in the modal editor
// like other heavy fields — never inline where the scanner would grow
// the row. The cell face is FieldDisplay's compact drawn-barcode preview.
const renderBarcode: CellEditor = (c) =>
  modalEditor(c, 'barcode', t('Barcode'), (draftValue, onDraftChange) => (
    <View
      flexDirection="column"
      {...c.knobProps.gap}>
      <Barcode
        value={toCellText(draftValue)}
        onChange={onDraftChange}
        disabled={c.disabled}
        readOnly={c.readOnly}
        size={c.knobProps.sizeToken}
        barcodeIcon={c.passthrough.barcodeIcon}
        scanIcon={c.passthrough.scanIcon}
        stopIcon={c.passthrough.stopIcon}
        {...c.rest}
      />
      <BarcodePreview
        value={toCellText(draftValue)}
        height={64}
        moduleWidth={2}
        showText
      />
    </View>
  ));

const renderFileUpload: CellEditor = (c) =>
  modalEditor(c, 'fileupload', t('Upload file'), (draftValue, onDraftChange) => (
    <FileUpload
      defaultValue={draftValue}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={onDraftChange}
      disabled={c.disabled}
      readOnly={c.readOnly}
      placeholder={c.named.placeholder ?? t('Upload file')}
      accept={c.passthrough.accept}
      size={c.knobProps.sizeToken}
      {...c.rest}
    />
  ));

const renderImage: CellEditor = (c) =>
  modalEditor(c, 'image', t('Image'), (draftValue, onDraftChange) => (
    <ImageField
      value={asFieldValue<ImageValue>(draftValue)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onValueChange={onDraftChange}
      disabled={c.disabled}
      readOnly={c.readOnly}
      imageWidth={200}
      imageHeight={200}
      showRemove={!c.readOnly}
      {...c.rest}
    />
  ));

const renderSignature: CellEditor = (c) =>
  modalEditor(c, 'signature', t('Signature'), (draftValue, onDraftChange) => (
    <Signature
      value={asFieldValue<string | undefined>(draftValue) ?? ''}
      onChange={onDraftChange}
      disabled={c.disabled}
      size={c.knobProps.sizeToken}
      width={c.passthrough.width ?? 600}
      height={c.passthrough.height ?? 240}
      clearIcon={c.passthrough.clearIcon}
      {...c.rest}
    />
  ));

const renderGeolocation: CellEditor = (c) =>
  modalEditor(c, 'geolocation', t('Location'), (draftValue, onDraftChange) => (
    <Geolocation
      value={toGeolocationText(draftValue)}
      onChange={onDraftChange}
      disabled={c.disabled}
      size={c.knobProps.sizeToken}
      locationIcon={c.passthrough.locationIcon}
      expandIcon={c.passthrough.expandIcon}
      renderMap={c.passthrough.renderMap}
      {...c.rest}
    />
  ));

const renderRichText: CellEditor = (c) =>
  modalEditor(c, 'richtexteditor', t('Edit'), (draftValue, onDraftChange) => (
    <RichTextEditor
      value={toCellText(draftValue)}
      onChange={onDraftChange}
      disabled={c.disabled}
      readOnly={c.readOnly}
      placeholder={c.named.placeholder ?? t('Write something...')}
      minHeight={c.passthrough.minHeight ?? 240}
      size={c.knobProps.sizeToken}
      {...c.rest}
    />
  ));

/** A plain multiline `TextArea` inside the modal editor; `placeholder` is the resolved placeholder text. */
const textAreaModal = (
  c: CellEditorCtx,
  field: ComponentProps<typeof ModalCell>['field'],
  title: string,
  placeholder: string | undefined,
  extra?: Partial<ComponentProps<typeof TextArea>>,
) =>
  modalEditor(c, field, title, (draftValue, onDraftChange) => (
    <TextArea
      value={toCellText(draftValue)}
      // oxlint-disable-next-line typescript/no-deprecated -- the alias fires from the same emit; restProps may carry onChange and must not override the cell handler
      onChangeText={onDraftChange}
      placeholder={placeholder}
      disabled={c.disabled}
      readOnly={c.readOnly}
      size={c.knobProps.sizeToken}
      {...c.rest}
      {...extra}
    />
  ));

const renderMarkdownEditor: CellEditor = (c) =>
  textAreaModal(c, 'markdowneditor', t('Edit markdown'), c.named.placeholder ?? t('Markdown...'));

const renderCodeEditor: CellEditor = (c) =>
  textAreaModal(c, 'codeeditor', t('Edit code'), c.named.placeholder ?? t('Code...'));

// LC-06 / Airtable expand: multiline text is
// taller than the row. Face is a single-line FieldDisplay; the editor
// opens in the modal (web) / sheet (native) so the anchor row never
// grows. Staging matches the other compose editors (Done / Cancel).
const renderTextArea: CellEditor = (c) =>
  textAreaModal(c, 'textarea', t('Edit text'), c.named.placeholder, {
    textAreaProps: {
      'aria-label': c.cellName,
      // TextArea has no top-level minHeight prop; the modal editor's
      // taller-than-row height rides the underlying textarea element.
      minHeight: c.passthrough.minHeight ?? 160,
      ...c.passthrough.textAreaProps,
    },
  });

// ─── Text inputs ──────────────────────────────────────────────

/** 'input', render-less 'custom' and any unlisted field fall through to the inline text editor. */
export const renderInlineText: CellEditor = ({
  value,
  handleChange,
  disabled,
  readOnly,
  named,
  rest,
  cellName,
  cellJustify,
  knobProps,
}) => (
  <CellWrapper justify={cellJustify}>
    <InlineTextEditor
      value={value}
      onCommit={handleChange}
      placeholder={named.placeholder}
      disabled={disabled}
      readOnly={readOnly}
      sizeToken={knobProps.sizeToken}
      ariaLabel={cellName}
      restProps={rest}
    />
  </CellWrapper>
);

export const CELL_EDITORS: Partial<Record<DataTableField, CellEditor>> = {
  checkbox: renderCheckbox,
  switch: renderSwitch,
  select: renderSelect,
  combobox: renderCombobox,
  radiogroup: renderRadioGroup,
  togglegroup: renderToggleGroup,
  stepper: renderStepper,
  slider: renderSlider,
  progress: renderProgress,
  rating: renderRating,
  datepicker: renderDatePicker,
  datetimepicker: renderDatetimePicker,
  timepicker: renderTimePicker,
  daterangepicker: renderDateRangePicker,
  multidatepicker: renderMultiDatePicker,
  duration: renderDuration,
  colorpicker: renderColorPicker,
  phoneinput: renderPhoneInput,
  otp: renderOtp,
  mentioninput: renderMentionInput,
  barcode: renderBarcode,
  fileupload: renderFileUpload,
  image: renderImage,
  signature: renderSignature,
  geolocation: renderGeolocation,
  richtexteditor: renderRichText,
  markdowneditor: renderMarkdownEditor,
  codeeditor: renderCodeEditor,
  textarea: renderTextArea,
};
