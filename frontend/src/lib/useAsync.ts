import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Load data with loading/error state and a reload function.
 * `loading` is true only for the first load or when deps change; `reload()`
 * refreshes in the background so the page (and its local state) stays mounted.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  const lastRun = useRef<unknown>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);

  useEffect(() => {
    let alive = true;
    const background = lastRun.current === run;
    lastRun.current = run;
    if (background) setRefreshing(true);
    else {
      setLoading(true);
      setError(null);
    }
    run()
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e) => alive && setError(e))
      .finally(() => {
        if (!alive) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      alive = false;
    };
  }, [run, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refreshing, reload, setData };
}
