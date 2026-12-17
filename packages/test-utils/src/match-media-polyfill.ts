import 'matchmedia-polyfill';

const noop = () => {
  // Intentionally empty: stub for listener APIs the polyfill omits.
};

// matchmedia-polyfill (jsdom) omits the listener API Tamagui's media driver
// subscribes with. Tamagui captures window.matchMedia at module load, so this
// module must be imported before anything that pulls in tamagui.
const LISTENER_APIS = ['addListener', 'removeListener', 'addEventListener', 'removeEventListener'] as const;

const withListenerApi = (mql: MediaQueryList): MediaQueryList => {
  for (const api of LISTENER_APIS) {
    mql[api] ??= noop;
  }
  return mql;
};

const baseMatchMedia = window.matchMedia?.bind(window);
window.matchMedia = (query: string) =>
  withListenerApi(baseMatchMedia?.(query) ?? ({ matches: false, media: query } as MediaQueryList));
