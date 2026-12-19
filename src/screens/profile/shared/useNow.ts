import { useEffect, useState } from 'react';

/** The current time, refreshed every `intervalMs` (countdowns, "Today, 2:05 PM"). */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
