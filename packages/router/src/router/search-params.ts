/** A params patch: arrays set repeated-key values joined by commas (what URLSearchParams stringifies them to). */
type ParamsPatch = Record<string, string | string[] | null | undefined>;

/** Applies a params patch to `searchParams` in place: null/undefined deletes the key, anything else sets it. */
export const applyParamsPatch = (searchParams: URLSearchParams, params?: ParamsPatch | null): URLSearchParams => {
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null) {
      searchParams.delete(key);
    } else {
      // URLSearchParams stringifies, so arrays become comma-joined exactly as passing them straight in did.
      searchParams.set(key, Array.isArray(value) ? value.join(',') : value);
    }
  }
  return searchParams;
};

type MergedParams = Record<string, string | string[] | undefined>;

/** Route params first, then search params; a key present in both becomes an array of every value. */
export const mergeRouteAndSearchParams = (
  routeParams: Record<string, string | undefined>,
  searchParams: Iterable<[string, string]>,
) => {
  const params: MergedParams = {};
  for (const [key, value] of Object.entries(routeParams)) {
    if (value !== undefined) {
      params[key] = value;
    }
  }
  for (const [key, value] of searchParams) {
    const existing = params[key];
    if (existing !== undefined && existing !== '') {
      params[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      params[key] = value;
    }
  }
  return params;
};
