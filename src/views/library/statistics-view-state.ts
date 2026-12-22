import { createContext, useContext, useLayoutEffect, useState } from "react";

// Harbor can evict an inactive library. Keep just the most recent view's
// controls in memory, never history, credentials or persistent search text.
type Controls = Map<string, unknown>;
const views = new Map<string, Controls>();
export const StatsScope = createContext("");

export function useStatsState<T>(name: string, initial: T) {
  const scope = useContext(StatsScope);
  const [value, setValue] = useState<T>(
    () => (views.get(scope)?.get(name) as T | undefined) ?? initial,
  );
  useLayoutEffect(() => {
    const controls = views.get(scope) ?? new Map();
    controls.set(name, value);
    views.set(scope, controls);
    if (views.size > 2)
      for (const key of views.keys()) {
        if (key !== scope && !scope.startsWith(key + "/") && !key.startsWith(scope + "/"))
          views.delete(key);
      }
  }, [scope, name, value]);
  return [value, setValue] as const;
}
