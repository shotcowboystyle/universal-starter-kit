import { ConfigBase, reduceConfig } from './config-base';
import { bakedPublicConfig, readRuntimePublicConfig } from './runtime-config';

// `process` is UNDECLARED in the browser, where `process?.env` throws a
// ReferenceError rather than short-circuiting — this is why env lookup
// could never be the browser's only path to config.
const browserSafeEnvLookup = (key: string): string | undefined =>
  typeof process === 'undefined' ? undefined : process.env?.[key];

export class Config extends ConfigBase {
  constructor(config: Record<string, string | undefined> = {}) {
    super(
      {
        // 1. BUILD time: public config baked into the bundle via VITE_MP_CONFIG.
        //    Kept first (and kept working) so apps that bake their config in —
        //    native, static web — are unchanged.
        ...reduceConfig(bakedPublicConfig()),
        // 2. RUNTIME: the public payload the SSR document published into the
        //    browser (see runtime-config.ts). Wins over the bake so a redeployed
        //    container overrides a stale build-time value, and so an image built
        //    with an EMPTY build environment can still be configured per
        //    deployment. `process.env` is not reachable here.
        ...reduceConfig(readRuntimePublicConfig()),
        // 3. Explicit values handed to the constructor always win.
        ...reduceConfig(config),
      },
      { lookupEnv: browserSafeEnvLookup },
    );
  }
}
