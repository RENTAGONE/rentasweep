// Small data hook: abortable, shows stale data while refreshing, never invents values.
import { useCallback, useEffect, useRef, useState } from "react";

export interface Loadable<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): Loadable<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    fn(controller.signal)
      .then((d) => {
        if (mine === seq.current) setData(d);
      })
      .catch((e) => {
        // A cancelled or superseded request must never overwrite newer results.
        if (controller.signal.aborted || mine !== seq.current) return;
        setError(e);
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, reload };
}
