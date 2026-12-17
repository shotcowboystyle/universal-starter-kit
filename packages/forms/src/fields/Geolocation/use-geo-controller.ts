import { useCallback, useEffect, useRef, useState } from 'react';
import { isWeb } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { t } from '../../shared/t';

import { mapGeolocationError, preflightOnce } from './geo-locate';
import { coordinateKey } from './geo-types';
import type { LocatePhase, ResolvedAddress, SearchInputHandle, SearchStatus, SelectedPlace } from './geo-types';
import { detectGeoFormat, formatGeoValue, parseGeoValue } from './geo-value';
import type { GeocodeFn, GeocodeResult, ReverseGeocodeFn } from './geocoder';
import { clampLat, clampLng, formatPlace, parseLatLngPair } from './geocoder';
import { createNativeSearchFocus } from './native-search-focus';

const SEARCH_DEBOUNCE_MS = 300;
const LOCATE_TIMEOUT_MS = 10_000;
const ignoreChange = (_value: string): void => undefined;
const noCleanup = (): void => undefined;

/** Refs the async locate/search/reverse callbacks share; generations retire stale results. */
const useGeoRefs = () => {
  const onValueChangeRef = useRef<(value: string) => void>(ignoreChange);
  // The value being replaced, so an async locate writes back in the
  // format the doc arrived in instead of forcing this repo's compact format.
  const currentValueRef = useRef<string>('');
  const queryIsAddressRef = useRef(true);
  const selectedPlaceRef = useRef<SelectedPlace | null>(null);
  const searchGenRef = useRef(0);
  const reverseGenRef = useRef(0);
  const locateGenRef = useRef(0);
  useEffect(
    () => () => {
      locateGenRef.current += 1;
      reverseGenRef.current += 1;
      searchGenRef.current += 1;
    },
    [],
  );
  return {
    onValueChangeRef,
    currentValueRef,
    queryIsAddressRef,
    selectedPlaceRef,
    searchGenRef,
    reverseGenRef,
    locateGenRef,
  };
};

type GeoRefs = ReturnType<typeof useGeoRefs>;

/** Element and focus refs of the search box, plus the native focus tracker. */
const useSearchRefs = () => {
  const searchRootRef = useRef<TamaguiElement | null>(null);
  const searchInputRef = useRef<SearchInputHandle | null>(null);
  const sheetSearchInputRef = useRef<SearchInputHandle | null>(null);
  const closingSearchRef = useRef(false);
  // The input owns return focus. FloatingPanel's delayed restore would run
  // onFocus after dismissal and reopen its own results sheet.
  const skipResultsReturnFocusRef = useRef(true);
  // oxlint-disable-next-line react/hook-use-state -- a per-instance tracker created once; it is never replaced, so there is no setter to name
  const [nativeSearchFocus] = useState(createNativeSearchFocus);
  return {
    searchRootRef,
    searchInputRef,
    sheetSearchInputRef,
    closingSearchRef,
    skipResultsReturnFocusRef,
    nativeSearchFocus,
  };
};

interface SearchBoxInput {
  shouldUseSheet: boolean;
}

/** Query text, results panel state and dismissal (outside press, Escape, programmatic close). */
const useSearchBox = ({ shouldUseSheet }: SearchBoxInput) => {
  const [query, setQuery] = useState('');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [searchStatus, setSearchStatus] = useState<SearchStatus>('idle');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const searchRefs = useSearchRefs();
  const { nativeSearchFocus, closingSearchRef, searchInputRef, searchRootRef, sheetSearchInputRef } = searchRefs;

  const closeSearch = useCallback(
    (restoreFocus = true) => {
      if (!isWeb) {
        nativeSearchFocus.dismiss();
      }
      closingSearchRef.current = true;
      setResultsOpen(false);
      if (isWeb && restoreFocus) {
        searchInputRef.current?.focus({ preventScroll: true });
      }
      closingSearchRef.current = false;
    },
    [nativeSearchFocus, closingSearchRef, searchInputRef],
  );

  const bindSearchInput = useCallback(
    (node: SearchInputHandle | null) => {
      searchInputRef.current = node;
    },
    [searchInputRef],
  );

  const bindSheetSearchInput = useCallback(
    (node: SearchInputHandle | null) => {
      sheetSearchInputRef.current = node;
    },
    [sheetSearchInputRef],
  );

  const bindSearchRoot = useCallback(
    (node: TamaguiElement | null) => {
      searchRootRef.current = node;
    },
    [searchRootRef],
  );

  /** Returns focus to the search input without that focus reopening the results. */
  const refocusSearch = useCallback(
    (sheetHeader: boolean) => {
      const input = sheetHeader ? sheetSearchInputRef.current : searchInputRef.current;
      closingSearchRef.current = true;
      if (isWeb) {
        input?.focus({ preventScroll: true });
      }
      closingSearchRef.current = false;
    },
    [closingSearchRef, searchInputRef, sheetSearchInputRef],
  );

  useEffect(() => {
    if (!resultsOpen || shouldUseSheet) {
      return noCleanup;
    }
    const onDoc = (event: MouseEvent) => {
      const root = searchRootRef.current;
      if (root instanceof HTMLElement && event.target instanceof Node && root.contains(event.target)) {
        return;
      }
      closeSearch(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSearch();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [resultsOpen, shouldUseSheet, closeSearch, searchRootRef]);

  return {
    query,
    setQuery,
    resultsOpen,
    setResultsOpen,
    searchStatus,
    setSearchStatus,
    results,
    setResults,
    closeSearch,
    bindSearchRoot,
    bindSearchInput,
    bindSheetSearchInput,
    refocusSearch,
    ...searchRefs,
  };
};

type SearchBox = ReturnType<typeof useSearchBox>;

interface SearchRunInput {
  geocode: GeocodeFn | undefined;
  searchEnabled: boolean;
  refs: Pick<GeoRefs, 'searchGenRef' | 'queryIsAddressRef'>;
  box: Pick<SearchBox, 'query' | 'resultsOpen' | 'setSearchStatus' | 'setResults'>;
}

/** Debounced forward geocoding of the typed query. */
const useSearchRun = ({ geocode, searchEnabled, refs, box }: SearchRunInput) => {
  const { searchGenRef, queryIsAddressRef } = refs;
  const { query, resultsOpen, setSearchStatus, setResults } = box;
  const runSearch = useCallback(
    async (text: string) => {
      if (geocode === undefined) {
        return;
      }
      searchGenRef.current += 1;
      const gen = searchGenRef.current;
      setSearchStatus('searching');
      try {
        const next = await geocode({ query: text });
        if (gen !== searchGenRef.current) {
          return;
        }
        setResults(next);
        setSearchStatus(next.length > 0 ? 'results' : 'empty');
      } catch {
        if (gen !== searchGenRef.current) {
          return;
        }
        setResults([]);
        setSearchStatus('error');
      }
    },
    [geocode, searchGenRef, setResults, setSearchStatus],
  );

  useEffect(() => {
    searchGenRef.current += 1;
    if (!searchEnabled || !resultsOpen) {
      return noCleanup;
    }
    const trimmed = query.trim();
    if (queryIsAddressRef.current) {
      return noCleanup;
    }
    if (!trimmed || parseLatLngPair(trimmed)) {
      setSearchStatus('idle');
      setResults([]);
      return noCleanup;
    }
    const handle = setTimeout(() => {
      void runSearch(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(handle);
      searchGenRef.current += 1;
    };
  }, [query, resultsOpen, searchEnabled, runSearch, searchGenRef, queryIsAddressRef, setSearchStatus, setResults]);
};

interface AddressInput {
  reverseGeocode: ReverseGeocodeFn | undefined;
  refs: Pick<GeoRefs, 'reverseGenRef' | 'selectedPlaceRef' | 'queryIsAddressRef'>;
  setQuery: (query: string) => void;
}

/** The reverse-geocoded label of the bound pair, and the seam that mirrors it into the query. */
const useGeoAddress = ({ reverseGeocode, refs, setQuery }: AddressInput) => {
  const { reverseGenRef, selectedPlaceRef, queryIsAddressRef } = refs;
  const [address, setAddress] = useState<ResolvedAddress | null>(null);

  const applyAddress = useCallback(
    (next: ResolvedAddress | null, intoQuery: boolean) => {
      setAddress(next);
      if (intoQuery) {
        queryIsAddressRef.current = true;
        setQuery(next?.label ?? '');
      }
    },
    [queryIsAddressRef, setQuery],
  );

  const runReverse = useCallback(
    async (lat?: number, lng?: number) => {
      reverseGenRef.current += 1;
      const gen = reverseGenRef.current;
      if (lat === undefined || lng === undefined) {
        selectedPlaceRef.current = null;
        applyAddress(null, queryIsAddressRef.current);
        return;
      }
      const key = coordinateKey({ lat, lng });
      const selected = selectedPlaceRef.current;
      if (selected?.key === key) {
        applyAddress({ key, label: formatPlace(selected.place) }, queryIsAddressRef.current);
        return;
      }
      // A new bound pair must not inherit the old address while it resolves.
      // An independent typed query remains a draft across this transition.
      applyAddress(null, queryIsAddressRef.current);
      if (reverseGeocode === undefined) {
        return;
      }
      try {
        const result = await reverseGeocode({ lat, lng });
        if (gen !== reverseGenRef.current) {
          return;
        }
        applyAddress(result ? { key, label: formatPlace(result) } : null, queryIsAddressRef.current);
      } catch {
        if (gen !== reverseGenRef.current) {
          return;
        }
        applyAddress(null, queryIsAddressRef.current);
      }
    },
    [reverseGeocode, applyAddress, reverseGenRef, selectedPlaceRef, queryIsAddressRef],
  );

  return { address, applyAddress, runReverse };
};

interface LocateInput {
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  refs: Pick<
    GeoRefs,
    'locateGenRef' | 'onValueChangeRef' | 'currentValueRef' | 'selectedPlaceRef' | 'queryIsAddressRef'
  >;
  /** Runs once a position was written: closes the search and the cell editor. */
  onLocated: () => void;
}

/** Going read-only or disabled drops any locate in flight. */
const useInteractiveGuard = (interactive: boolean, locateGenRef: GeoRefs['locateGenRef'], reset: () => void) => {
  const interactiveRef = useRef(interactive);
  useEffect(() => {
    interactiveRef.current = interactive;
  }, [interactive]);
  // The phase resets during render so no stale error paints; the effect only
  // retires the generation, which a render must not write.
  const [wasInteractive, setWasInteractive] = useState(interactive);
  if (wasInteractive !== interactive) {
    setWasInteractive(interactive);
    if (!interactive) {
      reset();
    }
  }
  useEffect(() => {
    if (!interactive) {
      locateGenRef.current += 1;
    }
  }, [interactive, locateGenRef]);
  return interactiveRef;
};

/** "Use my location": preflight, then the device position, with phase/error state. */
const useLocate = ({ disabled, readOnly, refs, onLocated }: LocateInput) => {
  const { locateGenRef, onValueChangeRef, currentValueRef, selectedPlaceRef, queryIsAddressRef } = refs;
  const [locatePhase, setLocatePhase] = useState<LocatePhase>('idle');
  const [locateError, setLocateError] = useState<string | null>(null);
  const [preflightError, setPreflightError] = useState<string | undefined>();
  const preflightingRef = useRef(false);
  const resetLocate = useCallback(() => {
    setLocatePhase('idle');
    setLocateError(null);
  }, []);
  const interactiveRef = useInteractiveGuard(!disabled && !readOnly, locateGenRef, resetLocate);

  const cancelLocate = useCallback(() => {
    locateGenRef.current += 1;
    resetLocate();
  }, [locateGenRef, resetLocate]);

  const requestPosition = useCallback(() => {
    if (!interactiveRef.current) {
      return;
    }
    locateGenRef.current += 1;
    const gen = locateGenRef.current;
    if (navigator?.geolocation == null) {
      setLocateError(t('Geolocation unavailable: not supported in this browser.'));
      setLocatePhase('error');
      return;
    }
    setLocatePhase('locating');
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (gen !== locateGenRef.current || !interactiveRef.current) {
          return;
        }
        selectedPlaceRef.current = null;
        queryIsAddressRef.current = true;
        const lat = clampLat(position.coords.latitude);
        const lng = clampLng(position.coords.longitude);
        const previous = currentValueRef.current;
        onValueChangeRef.current(formatGeoValue({ lat, lng }, detectGeoFormat(previous), previous));
        resetLocate();
        onLocated();
      },
      (err) => {
        if (gen !== locateGenRef.current || !interactiveRef.current) {
          return;
        }
        setLocateError(mapGeolocationError(err));
        setLocatePhase('error');
      },
      { enableHighAccuracy: true, timeout: LOCATE_TIMEOUT_MS },
    );
  }, [
    interactiveRef,
    locateGenRef,
    selectedPlaceRef,
    queryIsAddressRef,
    currentValueRef,
    onValueChangeRef,
    resetLocate,
    onLocated,
  ]);

  const startLocate = useCallback(async () => {
    if (disabled || readOnly) {
      return;
    }
    if (preflightingRef.current || locatePhase === 'locating') {
      return;
    }
    preflightingRef.current = true;
    locateGenRef.current += 1;
    const gen = locateGenRef.current;
    const result = await preflightOnce(preflightingRef);
    if (gen !== locateGenRef.current || !interactiveRef.current) {
      return;
    }
    if (result.ok) {
      setPreflightError(undefined);
      requestPosition();
    } else {
      setPreflightError(result.reason);
      resetLocate();
    }
  }, [disabled, readOnly, locatePhase, requestPosition, locateGenRef, interactiveRef, resetLocate]);

  return { locatePhase, locateError, preflightError, cancelLocate, requestPosition, startLocate };
};

export interface GeoControllerInput {
  geocode: GeocodeFn | undefined;
  reverseGeocode: ReverseGeocodeFn | undefined;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  shouldUseSheet: boolean;
}

/**
 * Handlers handed to the map surface and the results list. `write` stamps a
 * proposed pair into the bound value in the format the doc arrived in.
 */
const createGeoHandlers = (
  controller: {
    refs: GeoRefs;
    box: SearchBox;
    locate: ReturnType<typeof useLocate>;
    applyAddress: ReturnType<typeof useGeoAddress>['applyAddress'];
    setCellOpen: (open: boolean) => void;
  },
  currentValue: string,
  onValueChange: (value: string) => void,
) => {
  const { refs, box, locate, applyAddress, setCellOpen } = controller;
  const { selectedPlaceRef, queryIsAddressRef, reverseGenRef, searchGenRef } = refs;
  refs.onValueChangeRef.current = onValueChange;
  refs.currentValueRef.current = currentValue;
  const format = detectGeoFormat(currentValue);
  const write = (lat: number, lng: number) => {
    locate.cancelLocate();
    onValueChange(formatGeoValue({ lat: clampLat(lat), lng: clampLng(lng) }, format, currentValue));
  };
  const writePair = (lat: number, lng: number) => {
    write(lat, lng);
    selectedPlaceRef.current = null;
    queryIsAddressRef.current = true;
  };
  const dismissSearch = () => {
    box.closeSearch();
    setCellOpen(false);
    box.setSearchStatus('idle');
  };
  return {
    coordinates: parseGeoValue(currentValue),
    handleCommitCoordinates: writePair,
    handleMapChange: writePair,
    handleUseMyLocation: () => {
      void locate.startLocate();
    },
    handleRetryLocate: () => {
      locate.requestPosition();
    },
    handleCloseLocate: locate.cancelLocate,
    handlePick: (result: GeocodeResult) => {
      reverseGenRef.current += 1;
      const place = { ...result, lat: clampLat(result.lat), lng: clampLng(result.lng) };
      selectedPlaceRef.current = { key: coordinateKey(place), place };
      write(result.lat, result.lng);
      // A controlled parent may reject or defer the proposal. Keep its
      // label as a query/candidate until the bound pair actually matches.
      queryIsAddressRef.current = true;
      box.setQuery(formatPlace(result));
      dismissSearch();
    },
    handlePickPair: (lat: number, lng: number) => {
      writePair(lat, lng);
      dismissSearch();
    },
    handleClear: () => {
      locate.cancelLocate();
      searchGenRef.current += 1;
      reverseGenRef.current += 1;
      selectedPlaceRef.current = null;
      onValueChange('');
      applyAddress(null, true);
      box.setQuery('');
      box.setResults([]);
      box.setSearchStatus('idle');
    },
  };
};

/** A keystroke in the search input: the text is now a draft query, not the bound address. */
const applyTypedQuery = (refs: GeoRefs, box: SearchBox, text: string) => {
  refs.searchGenRef.current += 1;
  refs.queryIsAddressRef.current = false;
  box.setResults([]);
  box.setSearchStatus('idle');
  box.setQuery(text);
};

export type GeoHandlers = ReturnType<typeof createGeoHandlers>;

/** All search/locate/reverse state of the field, plus the per-render handler factory. */
export const useGeoController = ({
  geocode,
  reverseGeocode,
  disabled,
  readOnly,
  shouldUseSheet,
}: GeoControllerInput) => {
  const searchEnabled = geocode !== undefined && !disabled && !readOnly;
  const refs = useGeoRefs();
  const [cellOpen, setCellOpen] = useState(false);
  const box = useSearchBox({ shouldUseSheet });
  useSearchRun({ geocode, searchEnabled, refs, box });
  const { address, applyAddress, runReverse } = useGeoAddress({ reverseGeocode, refs, setQuery: box.setQuery });
  const { closeSearch } = box;
  const onLocated = useCallback(() => {
    closeSearch();
    setCellOpen(false);
  }, [closeSearch]);
  const locate = useLocate({ disabled, readOnly, refs, onLocated });
  const makeHandlers = (currentValue: string, onValueChange: (value: string) => void) =>
    createGeoHandlers({ refs, box, locate, applyAddress, setCellOpen }, currentValue, onValueChange);

  const typeQuery = (text: string) => {
    applyTypedQuery(refs, box, text);
  };

  return { searchEnabled, refs, cellOpen, setCellOpen, box, address, runReverse, locate, makeHandlers, typeQuery };
};

export type GeoController = ReturnType<typeof useGeoController>;
