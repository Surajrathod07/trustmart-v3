import { useEffect, useRef } from 'react';

/**
 * Lightweight cross-portal synchronization hook without WebSockets.
 * Refetches when the tab becomes visible, regains focus, or on a bounded interval while visible.
 */
export function useAutoSync(syncFn: () => Promise<void> | void, intervalMs = 5000): void {
  const fnRef = useRef(syncFn);
  fnRef.current = syncFn;

  useEffect(() => {
    const runIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void fnRef.current();
      }
    };

    const timer = window.setInterval(runIfVisible, intervalMs);
    window.addEventListener('focus', runIfVisible);
    document.addEventListener('visibilitychange', runIfVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', runIfVisible);
      document.removeEventListener('visibilitychange', runIfVisible);
    };
  }, [intervalMs]);
}
