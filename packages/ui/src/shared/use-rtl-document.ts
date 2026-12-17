import { useEffect } from 'react';

/**
 * Flip the host document to RTL for the lifetime of the calling component,
 * restoring whatever `dir` was set before. For stories that demonstrate
 * mirrored layouts; scopes the change to the story's mount.
 */
export const useRtlDocument = (): void => {
  useEffect(() => {
    const previous = document.documentElement.getAttribute('dir');
    document.documentElement.setAttribute('dir', 'rtl');
    return () => {
      if (previous === null) {
        document.documentElement.removeAttribute('dir');
      } else {
        document.documentElement.setAttribute('dir', previous);
      }
    };
  }, []);
};
