import { MagnifyingGlassIcon, MapPinIcon, NavigationArrowIcon, XIcon } from '@phosphor-icons/react';
import {
  ensureFocusVisibleRing,
  pressTargetHitSlop,
  useResolvedKnobs,
  useGlyphColor,
  useTouchSurface,
} from '@repo/theme';
import type { KnobProps } from '@repo/theme';
import type { ComponentProps, KeyboardEvent, ReactNode, RefObject } from 'react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SizeTokens } from 'tamagui';
import { ScrollView, Spinner, Text, View, XStack, YStack, isWeb } from 'tamagui';

import { AdaptivePopup } from '../../AdaptivePopup';
import type { StringFieldProps } from '../../BoundFieldLayout';
import { Button } from '../../Button';
import { Field, FieldLayout } from '../../FieldLayout';
import { FloatingPanel, useViewportGtSm } from '../../FloatingPanel';
import { Input as InputParts } from '../../InputParts';
import { formCommonColors, formInputColors } from '../../shared/color-ramps';
import { flattenStateStyles } from '../../shared/flat-states';
import { pressSlopProps } from '../../shared/press-slop-props';
import { t } from '../../shared/t';
import { useIsInTableCell } from '../../shared/table-cell-context';
import {
  clampRadiusForLargeComponent,
  getFieldError,
  getFieldHeight,
  mergeFieldHandler,
  useFormField,
  useResolvedValidators,
} from '../../shared/utils';
import { zIndex } from '../../shared/z-index';
import { Skeleton } from '../../Skeleton';

import { coordinateKey } from './geo-types';
import type { LocatePhase, SearchStatus } from './geo-types';
import { parseGeoValue } from './geo-value';
import type { GeocodeFn, GeocodeResult, Geocoder, ReverseGeocodeFn } from './geocoder';
import { clampLat, clampLng, formatCoordPair, formatPlace, parseLatLngPair, resolveGeocoder } from './geocoder';
import { useGeocoder } from './geocoder-context';
import { GeolocationMap } from './GeolocationMap';
import { focusOrOpenResults } from './search-activation';
import { useGeoController } from './use-geo-controller';
import type { GeoController, GeoHandlers } from './use-geo-controller';

export type {
  GeocodeFn,
  GeocodeQuery,
  GeocodeResult,
  Geocoder,
  ReverseGeocodeFn,
  ReverseGeocodeQuery,
} from './geocoder';
export { clampLat, clampLng, formatCoordPair, formatPlace, parseLatLngPair, resolveGeocoder } from './geocoder';
export { preflightGeolocation } from './geo-locate';

// role="listbox" is a valid ARIA role but outside RN's `Role` union; this web-only
// bag forwards it to the DOM node without the prop type narrowing it.
const listboxRoleProps = Object.fromEntries([['role', 'listbox']]);

const noLocationLabel = () => t('No location set');

const SEARCH_STATUS_TEST_ID = 'geolocation-search-status';

type AnyHandler = NonNullable<ComponentProps<typeof FieldLayout>['onBlur']>;

/** An error prop is set when it is a non-empty message or `true`. */
type ErrorProp = string | boolean | undefined;

const isErrorValue = (value: ErrorProp): boolean => value !== undefined && value !== false && value !== '';

const COORD_LINE_HEIGHT = 28;
const RESULTS_PANEL_SHADOW = '0px 8px 28px rgba(0,0,0,0.12), 0px 2px 6px rgba(0,0,0,0.04)';

// oxlint-disable-next-line unicorn/prefer-number-coercion -- lenient draft parse: "12e" or "5°" mid-keystroke must read as 12 and 5, which Number() would reject as NaN
const parseDraftNumber = (text: string): number => Number.parseFloat(text);

/**
 * Parse a coordinate draft. Returns undefined while the user is mid-keystroke
 * (empty, lone minus, trailing decimal) so we don't clobber the bound value.
 */
const tryParseCoord = (text: string, clamp: (n: number) => number): number | undefined => {
  const trimmed = text.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return undefined;
  }
  if (trimmed.endsWith('.')) {
    return undefined;
  }
  const n = parseDraftNumber(trimmed);
  if (Number.isNaN(n)) {
    return undefined;
  }
  return clamp(n);
};

interface CoordDraftsInput {
  lat: number;
  lng: number;
  onCommit: (lat: number, lng: number) => void;
  flushRef: RefObject<(() => void) | null>;
}

/** Text drafts for the lat/lng inputs; valid parses commit live and `flushRef` commits whatever remains on dismiss. */
const useCoordDrafts = ({ lat, lng, onCommit, flushRef }: CoordDraftsInput) => {
  const [latText, setLatText] = useState(String(lat));
  const [lngText, setLngText] = useState(String(lng));
  const [boundPair, setBoundPair] = useState({ lat, lng });
  const latTextRef = useRef(latText);
  const lngTextRef = useRef(lngText);
  const committedRef = useRef({ lat, lng });

  // A new bound pair replaces the drafts. Adjusted during render so the stale pair never paints.
  if (boundPair.lat !== lat || boundPair.lng !== lng) {
    setBoundPair({ lat, lng });
    setLatText(String(lat));
    setLngText(String(lng));
  }

  useEffect(() => {
    latTextRef.current = String(lat);
    lngTextRef.current = String(lng);
    committedRef.current = { lat, lng };
  }, [lat, lng]);

  const commitPair = useCallback(
    (nextLat: number, nextLng: number) => {
      if (nextLat === committedRef.current.lat && nextLng === committedRef.current.lng) {
        return;
      }
      committedRef.current = { lat: nextLat, lng: nextLng };
      onCommit(nextLat, nextLng);
    },
    [onCommit],
  );

  const flushDraft = useCallback(() => {
    const rawLat = parseDraftNumber(latTextRef.current);
    const rawLng = parseDraftNumber(lngTextRef.current);
    const nextLat = Number.isNaN(rawLat) ? committedRef.current.lat : clampLat(rawLat);
    const nextLng = Number.isNaN(rawLng) ? committedRef.current.lng : clampLng(rawLng);
    commitPair(nextLat, nextLng);
  }, [commitPair]);

  useEffect(() => {
    flushRef.current = flushDraft;
    return () => {
      flushRef.current = null;
    };
  }, [flushRef, flushDraft]);

  const handleLatChange = (text: string) => {
    setLatText(text);
    latTextRef.current = text;
    const parsed = tryParseCoord(text, clampLat);
    if (parsed !== undefined) {
      commitPair(parsed, committedRef.current.lng);
    }
  };

  const handleLngChange = (text: string) => {
    setLngText(text);
    lngTextRef.current = text;
    const parsed = tryParseCoord(text, clampLng);
    if (parsed !== undefined) {
      commitPair(committedRef.current.lat, parsed);
    }
  };

  return { latText, lngText, handleLatChange, handleLngChange, flushDraft };
};

interface CoordFieldProps {
  caption: string;
  value: string;
  placeholder: string;
  ariaLabel: string;
  onChangeText: (text: string) => void;
  onBlur: () => void;
  knobProps: KnobProps;
  required: boolean | undefined;
  hasError: boolean | undefined;
}

const CoordField = (props: CoordFieldProps) => {
  const { caption, value, placeholder, ariaLabel, onChangeText, onBlur, knobProps, required, hasError } = props;
  return (
    <YStack gap="1">
      <Text
        fontSize="1"
        {...knobProps.body}
        color={formCommonColors.muted}>
        {caption}
      </Text>
      <InputParts size={knobProps.sizeToken}>
        <InputParts.Box>
          <InputParts.Area
            value={value}
            onChangeText={onChangeText}
            onBlur={onBlur}
            placeholder={placeholder}
            inputMode="decimal"
            aria-label={ariaLabel}
            aria-required={required ? true : undefined}
            aria-invalid={hasError ? true : undefined}
          />
        </InputParts.Box>
      </InputParts>
    </YStack>
  );
};

/**
 * Draft Lat/Lng editor hosted inside FloatingPanel.
 * Valid parses commit live — no Apply/Done. Outside/Escape closes the panel;
 * parent flushes any remaining draft via `flushRef` on dismiss.
 */
const CoordinatesPanel = (props: {
  lat: number;
  lng: number;
  onCommit: (lat: number, lng: number) => void;
  flushRef: RefObject<(() => void) | null>;
  knobProps: KnobProps;
  required?: boolean;
  hasError?: boolean;
}) => {
  const { lat, lng, onCommit, flushRef, knobProps, required, hasError } = props;
  const { latText, lngText, handleLatChange, handleLngChange, flushDraft } = useCoordDrafts({
    lat,
    lng,
    onCommit,
    flushRef,
  });

  return (
    <YStack
      testID="geolocation-coords-panel"
      gap="3"
      minWidth={260}
      {...knobProps.panelPadding}>
      <CoordField
        caption={t('Lat')}
        value={latText}
        placeholder={t('-90 to 90')}
        ariaLabel={t('Latitude')}
        onChangeText={handleLatChange}
        onBlur={flushDraft}
        knobProps={knobProps}
        required={required}
        hasError={hasError}
      />
      <CoordField
        caption={t('Lng')}
        value={lngText}
        placeholder={t('-180 to 180')}
        ariaLabel={t('Longitude')}
        onChangeText={handleLngChange}
        onBlur={flushDraft}
        knobProps={knobProps}
        required={required}
        hasError={hasError}
      />
    </YStack>
  );
};

const ExpandedMapView = ({
  lat,
  lng,
  onChange,
  disabled,
  readOnly,
  hasValue,
}: {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  disabled: boolean;
  readOnly?: boolean;
  hasValue: boolean;
}) => {
  const { knobProps } = useResolvedKnobs();

  return (
    <YStack
      flex={1}
      minHeight={400}
      borderRadius={knobProps.borderRadius.borderRadius}
      overflow="hidden">
      <GeolocationMap
        lat={lat}
        lng={lng}
        delta={hasValue ? 0.05 : 40}
        minHeight={400}
        title={t('Location selection')}
        onChange={onChange}
        disabled={disabled}
        readOnly={readOnly}
        hasValue={hasValue}
      />
    </YStack>
  );
};

export interface GeolocationMapProps {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  disabled: boolean;
  knobProps: KnobProps;
}

/** The map frame and the coordinate line take a 2px ring at offset 0 (media-13). */
const overlayFocusRing = ensureFocusVisibleRing({ outlineOffset: 0 });

const ResultRow = ({
  testID,
  label,
  description,
  onPress,
  disabled,
}: {
  testID?: string;
  label: string;
  description?: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  const hasDescription = description !== undefined && description !== '';
  return (
    <YStack
      {...flattenStateStyles({
        testID,
        role: 'option',
        'aria-selected': false,
        'aria-disabled': disabled ? true : undefined,
        ...(isWeb
          ? {
              tabIndex: disabled ? -1 : 0,
              onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
                if (disabled) {
                  return;
                }
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onPress();
                } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const rows = [
                    ...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                      "[role='option']:not([aria-disabled='true'])",
                    ) ?? []),
                  ];
                  const index = rows.indexOf(event.currentTarget);
                  rows[(index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
                }
              },
            }
          : undefined),
        minHeight: hasDescription ? 62 : 44,
        justifyContent: 'center',
        paddingHorizontal: '3',
        paddingVertical: hasDescription ? '2' : 0,
        cursor: disabled ? 'not-allowed' : 'pointer',
        hoverStyle: disabled ? undefined : { backgroundColor: 'color3' },
        pressStyle: disabled ? undefined : { backgroundColor: 'color3' },
        opacity: disabled ? 0.5 : 1,
        onPress: disabled ? undefined : onPress,
      })}>
      <Text
        fontSize="4"
        lineHeight="25px"
        color="color12">
        {label}
      </Text>
      {hasDescription ? (
        <Text
          fontSize="3"
          lineHeight="24px"
          color={formCommonColors.muted}>
          {description}
        </Text>
      ) : null}
    </YStack>
  );
};

const StatusRow = ({ children, testID }: { children: ReactNode; testID?: string }) => (
  <XStack
    testID={testID}
    minHeight={44}
    alignItems="center"
    paddingHorizontal="3"
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <output> on RN); role supplies the accessibility semantics
    role="status">
    <Text
      fontSize="4"
      lineHeight="25px"
      color={formCommonColors.muted}>
      {children}
    </Text>
  </XStack>
);

/** Pairs each result with a key unique among results that share coordinates. */
const keyResults = (results: GeocodeResult[]) => {
  const seen = new Map<string, number>();
  return results.map((result, index) => {
    const base = coordinateKey(result);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return { key: `${base}:${occurrence}`, result, index };
  });
};

const SearchResultsList = ({
  listId,
  status,
  query,
  results,
  pair,
  onLocate,
  onPick,
  onPickPair,
  locateDisabled,
}: {
  listId: string;
  status: SearchStatus;
  query: string;
  results: GeocodeResult[];
  pair: { lat: number; lng: number } | null;
  onLocate: () => void;
  onPick: (result: GeocodeResult) => void;
  onPickPair: (lat: number, lng: number) => void;
  locateDisabled?: boolean;
}) => {
  const showLocate = status === 'idle' || status === 'results' || pair != null;
  return (
    <YStack
      testID="geolocation-results"
      id={listId}
      overflow="hidden"
      {...(isWeb ? listboxRoleProps : undefined)}>
      {showLocate ? (
        <ResultRow
          testID="geolocation-use-location"
          label={t('Use my current location')}
          onPress={onLocate}
          disabled={locateDisabled}
        />
      ) : null}
      {status === 'searching' ? <StatusRow testID={SEARCH_STATUS_TEST_ID}>{t('Searching…')}</StatusRow> : null}
      {status === 'error' ? (
        <StatusRow testID={SEARCH_STATUS_TEST_ID}>{t('Search is unavailable — check your connection')}</StatusRow>
      ) : null}
      {status === 'empty' && !pair ? (
        <StatusRow testID={SEARCH_STATUS_TEST_ID}>{t('No places match "{{query}}"', { query })}</StatusRow>
      ) : null}
      {pair ? (
        <ResultRow
          testID="geolocation-coord-result"
          label={t('Go to {{pair}}', { pair: formatCoordPair(pair.lat, pair.lng) })}
          description={t('Exact coordinates — no address')}
          onPress={() => {
            onPickPair(pair.lat, pair.lng);
          }}
        />
      ) : null}
      {status === 'results'
        ? keyResults(results).map(({ key, result, index }) => (
            <ResultRow
              key={key}
              testID={`geolocation-result-${index}`}
              label={result.label}
              description={result.description}
              onPress={() => {
                onPick(result);
              }}
            />
          ))
        : null}
    </YStack>
  );
};

/** The pair a keyboard arrow nudges the pin to, or null for any other key. */
const nextPositionForKey = (
  key: string,
  shiftKey: boolean,
  from: { lat: number; lng: number },
): { lat: number; lng: number } | null => {
  const step = shiftKey ? 0.01 : 0.001;
  switch (key) {
    case 'ArrowUp': {
      return { lat: clampLat(from.lat + step), lng: from.lng };
    }
    case 'ArrowDown': {
      return { lat: clampLat(from.lat - step), lng: from.lng };
    }
    case 'ArrowLeft': {
      return { lat: from.lat, lng: clampLng(from.lng - step) };
    }
    case 'ArrowRight': {
      return { lat: from.lat, lng: clampLng(from.lng + step) };
    }
    default: {
      return null;
    }
  }
};

const CoordLine = ({
  readOnly,
  disabled,
  hasValue,
  mapLat,
  mapLng,
  open,
  onOpenChange,
  flushRef,
  knobProps,
  required,
  hasError,
  onCommit,
}: {
  readOnly?: boolean;
  disabled: boolean;
  hasValue: boolean;
  mapLat: number;
  mapLng: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flushRef: RefObject<(() => void) | null>;
  knobProps: KnobProps;
  required?: boolean;
  hasError?: boolean;
  onCommit: (lat: number, lng: number) => void;
}) => {
  const coordText = (
    <Text
      fontFamily="mono"
      fontSize={12}
      lineHeight="22px"
      color={formCommonColors.muted}>
      {hasValue ? formatCoordPair(mapLat, mapLng) : t('Enter coordinates')}
    </Text>
  );

  if (readOnly || disabled) {
    return (
      <XStack
        testID="geolocation-coordline"
        alignItems="center"
        minHeight={COORD_LINE_HEIGHT}
        paddingHorizontal="2"
        hitSlop={pressTargetHitSlop(COORD_LINE_HEIGHT)}>
        {coordText}
      </XStack>
    );
  }

  return (
    <FloatingPanel
      open={open}
      onOpenChange={onOpenChange}
      disabled={disabled}
      widthMode="at-least-trigger"
      sizing="fill"
      contentPadding="none"
      trigger={
        <XStack
          {...flattenStateStyles({
            testID: 'geolocation-coordline',
            alignItems: 'center',
            minHeight: COORD_LINE_HEIGHT,
            paddingHorizontal: '2',
            cursor: 'pointer',
            ...pressSlopProps(COORD_LINE_HEIGHT, true),
            backgroundColor: 'hover:color3',
            focusVisibleStyle: overlayFocusRing,
            ...(isWeb
              ? {
                  tabIndex: 0,
                  role: 'button',
                  'aria-label': t('Edit coordinates'),
                  onKeyDown: (event: KeyboardEvent) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onOpenChange(true);
                    }
                  },
                }
              : undefined),
          })}>
          {coordText}
        </XStack>
      }>
      <CoordinatesPanel
        lat={mapLat}
        lng={mapLng}
        knobProps={knobProps}
        required={required}
        hasError={hasError}
        flushRef={flushRef}
        onCommit={onCommit}
      />
    </FloatingPanel>
  );
};

const MapFrame = (props: {
  id?: string;
  knobProps: KnobProps;
  hasError?: boolean;
  interactive: boolean;
  hasValue: boolean;
  mapLat: number;
  mapLng: number;
  mapHeight: number;
  disabled: boolean;
  readOnly?: boolean;
  customMap: ReactNode;
  onMapChange: (lat: number, lng: number) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) => {
  const {
    id,
    knobProps,
    hasError,
    interactive,
    hasValue,
    mapLat,
    mapLng,
    mapHeight,
    disabled,
    readOnly,
    customMap,
    onMapChange,
    onKeyDown,
  } = props;
  return (
    <YStack
      {...flattenStateStyles({
        testID: 'geolocation-map',
        id,
        ...knobProps.borderRadius,
        ...knobProps.inputSurface,
        borderRadius: clampRadiusForLargeComponent(knobProps.borderRadius.borderRadius),
        borderColor: hasError ? formCommonColors.error : formInputColors.border.base,
        overflow: 'hidden',
        height: mapHeight,
        position: 'relative',
        outlineWidth: '0px focus:0px',
        focusVisibleStyle: interactive ? overlayFocusRing : { outlineWidth: 0 },
        ...(interactive && isWeb
          ? {
              tabIndex: 0,
              role: 'application',
              'aria-label': t('Location map'),
              'aria-valuetext': hasValue ? formatCoordPair(mapLat, mapLng) : noLocationLabel(),
              onKeyDown,
            }
          : undefined),
      })}>
      {customMap ?? (
        <GeolocationMap
          lat={mapLat}
          lng={mapLng}
          delta={hasValue ? 0.02 : 40}
          onChange={onMapChange}
          disabled={disabled}
          readOnly={readOnly}
          hasValue={hasValue}
        />
      )}

      {hasValue ? null : (
        <YStack
          testID="geolocation-empty"
          position="absolute"
          top={0}
          right={0}
          bottom={0}
          left={0}
          zIndex={2}
          alignItems="center"
          justifyContent="center"
          pointerEvents="none">
          <Text
            {...knobProps.body}
            color={formCommonColors.muted}>
            {noLocationLabel()}
          </Text>
        </YStack>
      )}
    </YStack>
  );
};

const LocateErrorPanel = ({
  knobProps,
  message,
  onRetry,
  onClose,
}: {
  knobProps: KnobProps;
  message: string | null;
  onRetry: () => void;
  onClose: () => void;
}) => (
  <YStack
    testID="geolocation-locate-panel"
    role="alert"
    {...knobProps.borderRadius}
    {...knobProps.inputSurface}
    borderColor={formInputColors.border.base}
    padding="3"
    gap="2"
    alignItems="center">
    <Text
      {...knobProps.body}
      color={formCommonColors.error}
      textAlign="center">
      {message}
    </Text>
    <XStack gap="2">
      <Button
        size="2"
        onPress={onRetry}
        aria-label={t('Retry location')}>
        {t('Retry')}
      </Button>
      <Button
        size="2"
        onPress={onClose}
        aria-label={t('Close location')}>
        {t('Close')}
      </Button>
    </XStack>
  </YStack>
);

const MapFooter = (props: {
  coordLine: ReactNode;
  showLocate: boolean;
  disabled: boolean;
  locating: boolean;
  hasValue: boolean;
  locationIcon: ReactNode;
  onUseMyLocation: () => void;
  expandIcon?: ReactNode;
  onExpand?: () => void;
}) => {
  const { coordLine, showLocate, disabled, locating, hasValue, locationIcon, onUseMyLocation, expandIcon, onExpand } =
    props;
  const useLocationLabel = t('Use my current location');
  return (
    <XStack
      testID="geolocation-map-footer"
      alignItems="center"
      flexWrap="wrap"
      gap="2">
      <YStack
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        minWidth={160}>
        {coordLine}
      </YStack>
      {showLocate ? (
        <Button
          size="2"
          disabled={disabled || locating}
          onPress={onUseMyLocation}
          icon={locating ? <Spinner size="small" /> : locationIcon}
          testID={hasValue ? 'geolocation-locate' : 'geolocation-empty-locate'}
          aria-label={hasValue ? t('Locate') : useLocationLabel}
          aria-busy={locating ? true : undefined}
          hitSlop={pressTargetHitSlop(32)}>
          <Button.Text>{hasValue ? t('Locate') : useLocationLabel}</Button.Text>
        </Button>
      ) : null}
      {onExpand ? (
        <Button
          size="2"
          disabled={disabled}
          onPress={onExpand}
          icon={expandIcon}
          aria-label={t('Expand map')}
          hitSlop={pressTargetHitSlop(32)}>
          <Button.Text>{t('Expand')}</Button.Text>
        </Button>
      ) : null}
    </XStack>
  );
};

const GeoMapSurface = (props: {
  id?: string;
  coordinates: { lat: number; lng: number } | null;
  onCommitCoordinates: (lat: number, lng: number) => void;
  onUseMyLocation: () => void;
  onRetryLocate: () => void;
  onCloseLocate: () => void;
  onMapChange: (lat: number, lng: number) => void;
  disabled: boolean;
  readOnly?: boolean;
  locatePhase: LocatePhase;
  locateError: string | null;
  knobProps: KnobProps;
  locationIcon: ReactNode;
  expandIcon?: ReactNode;
  renderMap?: (props: GeolocationMapProps) => ReactNode;
  required?: boolean;
  hasError?: boolean;
  mapHeight: number;
}) => {
  const {
    id,
    coordinates,
    onCommitCoordinates,
    onUseMyLocation,
    onRetryLocate,
    onCloseLocate,
    onMapChange,
    disabled,
    readOnly,
    locatePhase,
    locateError,
    knobProps,
    locationIcon,
    expandIcon,
    renderMap,
    required,
    hasError,
    mapHeight,
  } = props;
  const [expanded, setExpanded] = useState(false);
  const [coordsOpen, setCoordsOpen] = useState(false);
  const coordsFlushRef = useRef<(() => void) | null>(null);
  const locating = locatePhase === 'locating';
  const locateErrorOpen = locatePhase === 'error';
  const hasValue = coordinates != null;
  const mapLat = coordinates?.lat ?? 0;
  const mapLng = coordinates?.lng ?? 0;
  const interactive = !disabled && !readOnly;
  const hasExpandIcon = Boolean(expandIcon);

  const handleExpand = hasExpandIcon
    ? () => {
        if (!disabled) {
          setExpanded(true);
        }
      }
    : undefined;

  const handleCoordsOpenChange = (open: boolean) => {
    if (!open) {
      coordsFlushRef.current?.();
    }
    setCoordsOpen(open);
  };

  const handleMapKeyDown = (event: KeyboardEvent) => {
    if (!interactive) {
      return;
    }
    if (event.key === 'Enter' && hasValue) {
      event.preventDefault();
      setCoordsOpen(true);
      return;
    }
    if (!coordinates) {
      return;
    }
    const next = nextPositionForKey(event.key, event.shiftKey, coordinates);
    if (next === null) {
      return;
    }
    event.preventDefault();
    onMapChange(next.lat, next.lng);
  };

  const customMap = renderMap
    ? renderMap({
        lat: mapLat,
        lng: mapLng,
        onChange: onMapChange,
        disabled,
        knobProps,
      })
    : null;

  return (
    <YStack gap="2">
      <MapFrame
        id={id}
        knobProps={knobProps}
        hasError={hasError}
        interactive={interactive}
        hasValue={hasValue}
        mapLat={mapLat}
        mapLng={mapLng}
        mapHeight={mapHeight}
        disabled={disabled}
        readOnly={readOnly}
        customMap={customMap}
        onMapChange={onMapChange}
        onKeyDown={handleMapKeyDown}
      />

      {locateErrorOpen ? (
        <LocateErrorPanel
          knobProps={knobProps}
          message={locateError}
          onRetry={onRetryLocate}
          onClose={onCloseLocate}
        />
      ) : null}

      <MapFooter
        coordLine={
          <CoordLine
            readOnly={readOnly}
            disabled={disabled}
            hasValue={hasValue}
            mapLat={mapLat}
            mapLng={mapLng}
            open={coordsOpen}
            onOpenChange={handleCoordsOpenChange}
            flushRef={coordsFlushRef}
            knobProps={knobProps}
            required={required}
            hasError={hasError}
            onCommit={onCommitCoordinates}
          />
        }
        showLocate={!readOnly && !locateErrorOpen}
        disabled={disabled}
        locating={locating}
        hasValue={hasValue}
        locationIcon={locationIcon}
        onUseMyLocation={onUseMyLocation}
        expandIcon={expandIcon}
        onExpand={handleExpand}
      />

      {hasExpandIcon ? (
        <AdaptivePopup
          open={expanded}
          onOpenChange={setExpanded}
          title={t('Select Location')}
          size="lg">
          <ExpandedMapView
            lat={mapLat}
            lng={mapLng}
            onChange={onMapChange}
            disabled={disabled}
            readOnly={readOnly}
            hasValue={hasValue}
          />
        </AdaptivePopup>
      ) : null}
    </YStack>
  );
};

export interface GeolocationProps extends StringFieldProps {
  /** JSON string: compact lat/lng or a GeoJSON FeatureCollection. */
  value?: string;
  /**
   * Icon for the locate button. Optional — bare use falls back to the package
   * navigation-arrow glyph (Phosphor, the house icon set) so the locate
   * affordance renders without icon wiring (Axiom 13 ONE BODY).
   */
  locationIcon?: ReactNode;
  /** Icon for the expand/fullscreen button. If provided, enables fullscreen map view. */
  expandIcon?: ReactNode;
  /** Custom map component. Receives lat/lng and an onChange callback for pick-on-map. */
  renderMap?: (props: GeolocationMapProps) => ReactNode;
  /** When true, renders a skeleton placeholder instead of the geolocation field */
  skeleton?: boolean;
  /** When true, applies compact density (tighter layout gaps; control size unchanged) */
  compact?: boolean;
  /**
   * Forward geocode. Injected — the field never ships a default provider.
   * Without this, search is disabled and the map / locate / coordinate
   * paths stay intact.
   */
  geocode?: GeocodeFn;
  /** Reverse geocode for a set pin. Injected; the pair is the fallback face. */
  reverseGeocode?: ReverseGeocodeFn;
  /**
   * Convenience bag for `geocode` + `reverseGeocode`. Explicit props win.
   * Any object satisfying `Geocoder` works. No provider is constructed for you.
   * Omitted, the nearest `GeocoderProvider` supplies one; `null` opts out.
   */
  geocoder?: Geocoder | null;
}

const CellFace = ({
  address,
  coordinates,
  onOpen,
}: {
  address: string | null;
  onOpen?: () => void;
  coordinates: { lat: number; lng: number } | null;
}) => {
  const glyphColor = useGlyphColor();
  const coordinatePair = coordinates ? formatCoordPair(coordinates.lat, coordinates.lng) : noLocationLabel();
  const text = address === null || address === '' ? coordinatePair : address;
  return (
    <XStack
      testID="geolocation-cell-face"
      {...(isWeb && onOpen
        ? {
            tabIndex: 0,
            role: 'button',
            'aria-label': t('Edit location'),
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onOpen();
              }
            },
          }
        : {})}
      alignItems="center"
      gap="2"
      minHeight={44}
      minWidth={0}
      flex={1}>
      <MapPinIcon
        size={14}
        color={glyphColor}
      />
      <Text
        fontSize="3"
        lineHeight="24px"
        color="color12"
        numberOfLines={1}
        flex={1}
        minWidth={0}>
        {text}
      </Text>
    </XStack>
  );
};

const GeolocationValueSync = ({
  value,
  runReverse,
}: {
  value: string;
  runReverse: (lat?: number, lng?: number) => Promise<void>;
}) => {
  useEffect(() => {
    const next = parseGeoValue(value);
    void runReverse(next?.lat, next?.lng);
  }, [value, runReverse]);
  return null;
};

interface GeoView {
  props: GeolocationProps;
  controller: GeoController;
  id: string;
  listId: string;
  knobProps: ReturnType<typeof useFormField>['knobProps'];
  glyphColor: string;
  locationIcon: ReactNode;
  inTableCell: boolean;
  shouldUseSheet: boolean;
  mapHeight: number;
  displayError: ErrorProp;
}

interface SearchPlacement {
  sheetHeader?: boolean;
  editingCell?: boolean;
}

/** Input events shared by web and native; native adds press/blur hooks that drive the modal results sheet. */
const searchInputEvents = (view: GeoView, placement: SearchPlacement) => {
  const { controller, listId } = view;
  const { box, searchEnabled } = controller;
  const { nativeSearchFocus, closingSearchRef } = box;
  // Not DOM focus: the tracker's own blur event, pulled out so it reads as such.
  const { blur: releaseSearchFocus } = nativeSearchFocus;
  const sheetHeader = Boolean(placement.sheetHeader);
  const inputRef = sheetHeader ? box.sheetSearchInputRef : box.searchInputRef;
  const openResults = () => {
    if (searchEnabled) {
      box.setResultsOpen(true);
    }
  };
  const activateNativeSearch = (focusInput = false) => {
    nativeSearchFocus.activate();
    if (!searchEnabled || placement.editingCell) {
      return;
    }
    // Let first focus open the keyboard before mounting the modal. A restored
    // input is already focused, so a deliberate new press must open directly.
    focusOrOpenResults(inputRef.current, focusInput, () => {
      box.setResultsOpen(true);
    });
  };
  const nativeOnly = isWeb
    ? {}
    : {
        onPressIn: () => {
          activateNativeSearch();
        },
        onAccessibilityTap: () => {
          activateNativeSearch(true);
        },
        onBlur: () => {
          releaseSearchFocus(sheetHeader, box.resultsOpen);
        },
      };
  return {
    ...nativeOnly,
    onChangeText: (text: string) => {
      if (!isWeb) {
        nativeSearchFocus.activate();
      }
      controller.typeQuery(text);
      openResults();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown') {
        return;
      }
      openResults();
      event.preventDefault();
      document.querySelector<HTMLElement>(`[id="${listId}"] [role='option']:not([aria-disabled='true'])`)?.focus();
    },
    onClick: openResults,
    onFocus: () => {
      // Web opens on a press, typing or ArrowDown only: a panel
      // that moves focus in on open (a cell editor, a sheet) must
      // not drop the idle results over the map.
      const nativeCanOpen = !isWeb && searchEnabled && !placement.editingCell;
      if (nativeCanOpen && !closingSearchRef.current && nativeSearchFocus.canOpen(sheetHeader)) {
        box.setResultsOpen(true);
      }
    },
  };
};

const SearchClearButton = (props: { onClear: () => void }) => (
  <InputParts.Section>
    <InputParts.Button
      glyphRing
      onPress={props.onClear}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          props.onClear();
        }
      }}
      aria-label={t('Clear location')}
      testID="geolocation-search-clear">
      <InputParts.Icon>
        <XIcon size={14} />
      </InputParts.Icon>
    </InputParts.Button>
  </InputParts.Section>
);

interface GeoSearchInputProps extends SearchPlacement {
  view: GeoView;
  handlers: GeoHandlers;
}

const GeoSearchInput = (props: GeoSearchInputProps) => {
  const { view, handlers, sheetHeader } = props;
  const { controller, knobProps, listId } = view;
  const { disabled, readOnly, size } = view.props;
  const { box, searchEnabled } = controller;
  const inputDisabled = disabled === true || !searchEnabled;
  const showClear = box.query !== '' && !disabled && !readOnly;
  const clearSearch = () => {
    handlers.handleClear();
    box.refocusSearch(Boolean(sheetHeader));
  };
  return (
    <InputParts size={size ?? knobProps.sizeToken}>
      <InputParts.Box
        disabled={inputDisabled}
        // Keep the square Clear target pressable across the frame's border.
        style={{ overflow: 'visible' }}
        {...(sheetHeader
          ? {
              borderWidth: 0,
              borderBottomWidth: 1,
              borderRadius: 0,
            }
          : {})}>
        <InputParts.Section>
          <InputParts.Icon adornment="leading">
            <MagnifyingGlassIcon size={16} />
          </InputParts.Icon>
        </InputParts.Section>
        <InputParts.Section>
          <InputParts.Area
            ref={sheetHeader ? box.bindSheetSearchInput : box.bindSearchInput}
            value={box.query}
            disabled={inputDisabled}
            placeholder={t('Search address or place')}
            aria-label={t('Search for a location')}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an <input> carrying role="combobox" is the ARIA 1.2 combobox pattern; the native input has no combobox semantics of its own
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={box.resultsOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            data-testid="geolocation-search"
            {...searchInputEvents(view, props)}
          />
        </InputParts.Section>
        {showClear ? <SearchClearButton onClear={clearSearch} /> : null}
      </InputParts.Box>
    </InputParts>
  );
};

const GeoResultsList = (props: { view: GeoView; handlers: GeoHandlers }) => {
  const { view, handlers } = props;
  const { box, locate } = view.controller;
  return (
    <SearchResultsList
      listId={view.listId}
      status={box.searchStatus}
      query={box.query.trim()}
      results={box.results}
      pair={parseLatLngPair(box.query)}
      onLocate={handlers.handleUseMyLocation}
      onPick={handlers.handlePick}
      onPickPair={handlers.handlePickPair}
      locateDisabled={view.props.disabled === true || locate.locatePhase === 'locating'}
    />
  );
};

const GeoResultsPanel = (props: { view: GeoView; handlers: GeoHandlers }) => {
  const { view, handlers } = props;
  const { box, searchEnabled } = view.controller;
  if (!box.resultsOpen || !searchEnabled) {
    return null;
  }
  if (view.shouldUseSheet) {
    return (
      <FloatingPanel
        open={box.resultsOpen}
        onOpenChange={(open) => {
          if (open) {
            box.setResultsOpen(true);
          } else {
            box.closeSearch();
          }
        }}
        onNativeShow={() => box.sheetSearchInputRef.current?.focus()}
        skipReturnFocusRef={box.skipResultsReturnFocusRef}
        sheet
        sheetFill
        scrollable
        contentPadding="none"
        header={
          <GeoSearchInput
            view={view}
            handlers={handlers}
            sheetHeader
          />
        }
        trigger=<View
          testID="geolocation-sheet-trigger"
          height={1}
          width="100%"
        />>
        <YStack testID="geolocation-results-sheet">
          <GeoResultsList
            view={view}
            handlers={handlers}
          />
        </YStack>
      </FloatingPanel>
    );
  }
  return (
    <YStack
      position="absolute"
      top="100%"
      left={0}
      right={0}
      zIndex={zIndex.dropdown}
      backgroundColor="color1"
      borderWidth={1}
      borderColor={formInputColors.border.base}
      borderRadius={view.knobProps.borderRadius.borderRadius}
      overflow="hidden"
      style={{ boxShadow: RESULTS_PANEL_SHADOW }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        maxHeight={view.mapHeight * 1.5}>
        <GeoResultsList
          view={view}
          handlers={handlers}
        />
      </ScrollView>
    </YStack>
  );
};

interface GeoBodyProps {
  view: GeoView;
  currentValue: string;
  onValueChange: (value: string) => void;
  editingCell?: boolean;
  resolvedError: ErrorProp;
}

/** The address line: a picked place, else the reverse-geocoded label, else the bare pair. */
const displayAddressFor = (controller: GeoController, coordinates: ReturnType<typeof parseGeoValue>) => {
  const key = coordinates ? coordinateKey(coordinates) : null;
  const selected = controller.refs.selectedPlaceRef.current;
  const selectedLabel = selected?.key === key ? formatPlace(selected.place) : null;
  const { address } = controller;
  const resolvedLabel = address?.key === key ? address.label : null;
  const pairLabel = coordinates ? formatCoordPair(coordinates.lat, coordinates.lng) : null;
  return selectedLabel ?? resolvedLabel ?? pairLabel;
};

interface GeoMapProps {
  view: GeoView;
  handlers: GeoHandlers;
  resolvedError: ErrorProp;
  readOnly: boolean;
  editingCell?: boolean;
}

const GeoMapForView = ({ view, handlers, resolvedError, readOnly }: GeoMapProps) => {
  const { locate } = view.controller;
  const { disabled, expandIcon, renderMap, required } = view.props;
  return (
    <GeoMapSurface
      id={view.id}
      coordinates={handlers.coordinates}
      onCommitCoordinates={handlers.handleCommitCoordinates}
      onUseMyLocation={handlers.handleUseMyLocation}
      onRetryLocate={handlers.handleRetryLocate}
      onCloseLocate={handlers.handleCloseLocate}
      onMapChange={handlers.handleMapChange}
      disabled={disabled === true}
      readOnly={readOnly}
      locatePhase={locate.locatePhase}
      locateError={locate.locateError}
      knobProps={view.knobProps}
      locationIcon={view.locationIcon}
      expandIcon={expandIcon}
      renderMap={renderMap}
      required={required}
      hasError={isErrorValue(resolvedError)}
      mapHeight={view.mapHeight}
    />
  );
};

const GeoReadOnlyBody = (props: GeoMapProps & { displayAddress: string | null }) => (
  <YStack gap="2">
    <XStack
      testID="geolocation-readonly-address"
      alignItems="center"
      gap="2"
      minHeight={25}>
      <MapPinIcon
        size={14}
        color={props.view.glyphColor}
      />
      <Text
        fontSize="4"
        lineHeight="25px"
        color="color12">
        {props.displayAddress ?? noLocationLabel()}
      </Text>
    </XStack>
    <GeoMapForView {...props} />
  </YStack>
);

const GeoEditableBody = (props: GeoMapProps) => {
  const { view, handlers } = props;
  const { bindSearchRoot } = view.controller.box;
  return (
    <YStack gap="2">
      <YStack
        ref={bindSearchRoot}
        position="relative"
        testID="geolocation-search-anchor"
        data-sheet={view.shouldUseSheet ? 'true' : 'false'}>
        <GeoSearchInput
          view={view}
          handlers={handlers}
          editingCell={props.editingCell}
        />
        <GeoResultsPanel
          view={view}
          handlers={handlers}
        />
      </YStack>
      <GeoMapForView {...props} />
    </YStack>
  );
};

const GeoFormBody = (props: GeoBodyProps) => {
  const { view, currentValue, onValueChange, editingCell = false, resolvedError } = props;
  const { controller } = view;
  const { disabled, readOnly } = view.props;
  const { cellOpen, setCellOpen } = controller;
  const handlers = controller.makeHandlers(currentValue, onValueChange);
  const displayAddress = displayAddressFor(controller, handlers.coordinates);
  const canInteract = !disabled && !readOnly;

  if (view.inTableCell && !editingCell) {
    const face = (
      <CellFace
        address={displayAddress}
        coordinates={handlers.coordinates}
        onOpen={
          canInteract
            ? () => {
                setCellOpen(true);
              }
            : undefined
        }
      />
    );
    if (!canInteract) {
      return face;
    }
    return (
      <FloatingPanel
        open={cellOpen}
        onOpenChange={setCellOpen}
        disabled={disabled}
        widthMode="at-least-trigger"
        contentPadding="none"
        trigger={face}>
        <YStack
          minWidth={260}
          maxWidth={420}>
          <GeoFormBody
            {...props}
            editingCell
          />
        </YStack>
      </FloatingPanel>
    );
  }

  const mapProps = { view, handlers, resolvedError, editingCell };
  if (readOnly) {
    return (
      <GeoReadOnlyBody
        {...mapProps}
        readOnly
        displayAddress={displayAddress}
      />
    );
  }
  return (
    <GeoEditableBody
      {...mapProps}
      readOnly={false}
    />
  );
};

const GeoSkeleton = ({ view }: { view: GeoView }) => (
  <FieldLayout
    id={view.id}
    label={view.props.label}
    size={view.props.size}
    knobProps={view.knobProps}>
    <YStack gap="2">
      <Skeleton
        variant="rounded"
        width="100%"
        height={44}
      />
      <Skeleton
        variant="rounded"
        width="100%"
        height={view.mapHeight}
      />
    </YStack>
  </FieldLayout>
);

interface GeoFrameProps extends GeoBodyProps {
  fieldBlur?: AnyHandler;
}

const GeoFrame = (props: GeoFrameProps) => {
  const { view, currentValue, resolvedError, fieldBlur } = props;
  const { label, labelProps, helperText, required, size, onBlur, disabled, readOnly } = view.props;
  const taughtHelper =
    helperText ??
    (!parseGeoValue(currentValue) && !readOnly ? t('Search, tap the map, or use your location.') : undefined);
  return (
    <FieldLayout
      id={view.id}
      label={label}
      labelProps={labelProps}
      error={resolvedError ?? view.displayError}
      helperText={view.inTableCell ? undefined : taughtHelper}
      required={required}
      size={size}
      knobProps={view.knobProps}
      onBlur={fieldBlur ?? onBlur}
      disabled={disabled}>
      <GeolocationValueSync
        value={currentValue}
        runReverse={view.controller.runReverse}
      />
      <GeoFormBody {...props} />
    </FieldLayout>
  );
};

/** Bare use falls back to the package navigation-arrow glyph. */
const DefaultLocationIcon = ({ color }: { color: string }) => (
  <NavigationArrowIcon
    size={16}
    color={color}
  />
);

/** Explicit `geocode`/`reverseGeocode` win over the `geocoder` bag, which wins over the nearest provider; `null` opts out. */
const useResolvedGeocoder = ({ geocode, reverseGeocode, geocoder }: GeolocationProps) => {
  const contextGeocoder = useGeocoder();
  return resolveGeocoder({
    geocode,
    reverseGeocode,
    geocoder: geocoder === undefined ? (contextGeocoder ?? undefined) : (geocoder ?? undefined),
  });
};

/** Everything the field's parts read: form wiring, platform flags, geocoder, controller and derived chrome. */
const useGeoView = (props: GeolocationProps) => {
  const { form, id: idProp, compact, required, validators, label, name, locationIcon, size, error } = props;
  const { disabled, readOnly } = props;
  const hydrationTouch = useTouchSurface();
  const { resolvedForm, knobProps, id } = useFormField({ form, id: idProp, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  const glyphColor = useGlyphColor();
  const inTableCell = useIsInTableCell();
  const viewportGtSm = useViewportGtSm();
  const { geocode, reverseGeocode } = useResolvedGeocoder(props);
  const listId = useId();
  const shouldUseSheet = !isWeb || !viewportGtSm;
  const controller = useGeoController({ geocode, reverseGeocode, disabled, readOnly, shouldUseSheet });
  const view: GeoView = {
    props,
    controller,
    id,
    listId,
    knobProps,
    glyphColor,
    locationIcon: locationIcon === undefined ? <DefaultLocationIcon color={glyphColor} /> : locationIcon,
    inTableCell,
    shouldUseSheet,
    // SAFETY: knobProps.sizeToken is always a Tamagui size token; the cast only narrows its string type.
    mapHeight: getFieldHeight((size ?? knobProps.sizeToken) as SizeTokens, props.compact ? 4 : 5, hydrationTouch),
    displayError: isErrorValue(error) ? error : controller.locate.preflightError,
  };
  return { view, resolvedForm, resolvedValidators };
};

export const Geolocation = (props: GeolocationProps) => {
  const { name, value, defaultValue, onChange, onBlur, skeleton } = props;
  const { view, resolvedForm, resolvedValidators } = useGeoView(props);

  if (skeleton) {
    return <GeoSkeleton view={view} />;
  }

  if (!resolvedForm || name === undefined || name === '') {
    return (
      <GeoFrame
        view={view}
        currentValue={value ?? ''}
        onValueChange={(v) => onChange?.(v)}
        resolvedError={undefined}
      />
    );
  }

  return (
    <Field
      form={resolvedForm}
      name={name}
      defaultValue={defaultValue}
      validators={resolvedValidators}>
      {(field) => (
        <GeoFrame
          view={view}
          currentValue={field.state.value || ''}
          onValueChange={(v) => {
            // SAFETY: the field is bound to this component's string value, so handleChange accepts the string it is given.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the field API's value type is erased to `never` for a form of unknown shape
            field.handleChange(v as never);
            onChange?.(v);
          }}
          resolvedError={getFieldError(field, view.displayError)}
          fieldBlur={mergeFieldHandler(field, 'handleBlur', onBlur)}
        />
      )}
    </Field>
  );
};
