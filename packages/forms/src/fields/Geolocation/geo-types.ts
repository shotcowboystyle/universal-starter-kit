import type { GeocodeResult } from './geocoder';

export type LocatePhase = 'idle' | 'locating' | 'error';
export type SearchStatus = 'idle' | 'searching' | 'results' | 'empty' | 'error';

export interface ResolvedAddress {
  key: string;
  label: string;
}

/** A search result the user picked, kept until the bound pair matches it. */
export interface SelectedPlace {
  key: string;
  place: GeocodeResult;
}

/** What the search input exposes on both platforms; `isFocused` exists on the native text input only. */
export interface SearchInputHandle {
  isFocused?: () => boolean;
  focus: (options?: FocusOptions) => void;
}

export const coordinateKey = ({ lat, lng }: { lat: number; lng: number }): string => `${lat},${lng}`;
