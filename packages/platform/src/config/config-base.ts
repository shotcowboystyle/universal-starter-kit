import type { IConfig } from './types';

/** Drops undefined values and stringifies the rest. */
export const reduceConfig = (
  source: Record<string, string | number | boolean | undefined> = {},
): Record<string, string> => {
  const reduced = new Map<string, string>();
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) {
      reduced.set(key, String(value));
    }
  }
  return Object.fromEntries(reduced);
};

/** `process.env` lookup for runtimes where `process` is always declared (native, Node). */
export const processEnvLookup = (key: string): string | undefined => process?.env?.[key];

export interface ConfigHooks {
  /** Reads one key from the environment; an env value wins over the stored one. */
  lookupEnv: (key: string) => string | undefined;
  /** Rewrites every resolved value on `get`; defaults to the value as is. */
  resolveValue?: (value: string) => string;
}

/** The platform-neutral store behind each platform's `Config`; the twins supply the initial layers and hooks. */
export class ConfigBase implements IConfig {
  private _config: Record<string, string>;

  private readonly _blacklist = new Set<string>();

  private readonly _hooks: ConfigHooks;

  constructor(initial: Record<string, string>, hooks: ConfigHooks) {
    this._config = initial;
    this._hooks = hooks;
  }

  private _lookupEnv(key: string): string | undefined {
    if (this._blacklist.has(key)) {
      return undefined;
    }
    return this._hooks.lookupEnv(key);
  }

  private _resolveConfig() {
    const resolve = this._hooks.resolveValue ?? ((value: string) => value);
    const resolved = new Map<string, string>();
    for (const key of Object.keys(this._config)) {
      const fromEnv = this._lookupEnv(key);
      const value = fromEnv !== undefined && fromEnv !== '' ? fromEnv : this._config[key];
      if (value !== undefined) {
        resolved.set(key, resolve(value));
      }
    }
    return Object.fromEntries(resolved);
  }

  get(): Record<string, string>;
  get(key: string): string | undefined;
  get(key: string, defaultValue: string): string;
  get(key?: string, defaultValue?: string): Record<string, string> | string | undefined {
    const config = this._resolveConfig();
    if (key === undefined || key === '') {
      return config;
    }
    const value = config[key];
    return value === undefined || value === '' ? defaultValue : value;
  }

  set(key: string, value: string) {
    this._config[key] = value;
    return value;
  }

  add(value: Record<string, string>) {
    this._config = {
      ...this._config,
      ...value,
    };
    return this.get();
  }

  remove(key: string): string | undefined {
    const value = this.get(key);
    this._config = Object.fromEntries(Object.entries(this._config).filter(([existing]) => existing !== key));
    return value;
  }
}
