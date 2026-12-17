import { Preset } from '@repo/theme';
import type { ReactNode } from 'react';

// Polaris / Primer: the deeper a surface nests, the tighter its padding
// and control chrome. Compact density steps size+space down one level.
// Never wrap `density: "comfortable"` inside a compact ancestor — that
// would step nested controls UP.
export const NestedScale = ({ density, children }: { density: string; children: ReactNode }): ReactNode => {
  if (density === 'compact') {
    return children;
  }
  return <Preset overrides={{ density: 'compact' }}>{children}</Preset>;
};
