import { useSyncExternalStore } from "react";

/** A value kept in this tab's session storage and shared between components. */
export function createStore<T>(key: string, empty: T) {
  let value = empty;
  let loaded = false;
  const listeners = new Set<() => void>();

  const get = (): T => {
    if (!loaded) {
      loaded = true;
      try {
        const saved = sessionStorage.getItem(key);
        if (saved) value = JSON.parse(saved) as T;
      } catch {
        // Unreadable or blocked storage: start empty
      }
    }
    return value;
  };

  const set = (next: T) => {
    loaded = true;
    value = next;
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Private mode: the value lives until the page closes
    }
    listeners.forEach((listener) => listener());
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return { get, set, use: () => useSyncExternalStore(subscribe, get, () => empty) };
}

const never = () => () => {};

/** False while the page still shows the HTML the server sent. */
export function useHydrated(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
