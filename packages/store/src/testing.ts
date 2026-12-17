/**
 * Test-only helper: Node.js 24+ ships a built-in localStorage that shadows jsdom's Storage
 * (its setItem is undefined without --localstorage-file). Replace it with an in-memory mock
 * so persist middleware (and any other code) can use it normally.
 */
export const installMemoryLocalStorage = () => {
  const store = new Map<string, string>();
  const localStorageMock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (n: number) => [...store.keys()][n] ?? null,
  };

  for (const target of [globalThis, window]) {
    Object.defineProperty(target, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });
  }
};
