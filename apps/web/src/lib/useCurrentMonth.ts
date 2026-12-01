import { useEffect, useState } from 'react';
import { monthOf } from './dates';

/** Milliseconds from `now` to the next local midnight. */
function untilNextDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/**
 * `YYYY-MM` of the device's local date. It changes when the local clock passes midnight into a
 * new month while the page is open, and is read again when the page becomes visible (a device
 * that slept through midnight fires no timer on time).
 */
export function useCurrentMonth(): string {
  const [month, setMonth] = useState(() => monthOf(new Date()));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      setMonth(monthOf(new Date()));
      // One day at most, well under the 2^31 ms limit of setTimeout; a small margin lands past midnight.
      timer = setTimeout(refresh, untilNextDay(new Date()) + 1000);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return month;
}
