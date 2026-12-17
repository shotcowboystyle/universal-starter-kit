import constants from 'expo-constants';

import { ConfigBase, processEnvLookup, reduceConfig } from './config-base';
import { resolveDevOrigin } from './dev-origin';

export class Config extends ConfigBase {
  constructor(config: Record<string, string | undefined> = {}) {
    super(
      {
        ...reduceConfig(constants.expoConfig?.extra ?? {}),
        ...reduceConfig(config),
      },
      { lookupEnv: processEnvLookup, resolveValue: (value) => resolveDevOrigin(value) },
    );
  }
}
