import { useEffect, useState } from 'react';

export const SLOW_START_MS = 3000;

/**
 * Returns true only while a request remains pending past `delayMs`.
 * Clears its timer automatically when the request settles or the component unmounts.
 */
export function useSlowStart(isPending: boolean, delayMs = SLOW_START_MS): boolean {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    if (!isPending) {
      setIsSlow(false);
      return;
    }
    const id = window.setTimeout(() => setIsSlow(true), delayMs);
    return () => window.clearTimeout(id);
  }, [isPending, delayMs]);

  return isPending && isSlow;
}
