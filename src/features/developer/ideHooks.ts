import { useCallback, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** A value kept in localStorage (layout preferences); storage may be unavailable. */
export function useStoredState<T>(key: string, fallback: T, valid: (value: unknown) => boolean) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed: unknown = raw === null ? fallback : JSON.parse(raw);
      return valid(parsed) ? (parsed as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Private mode: the preference lasts for this visit.
      }
    },
    [key],
  );
  return [value, update] as const;
}

/**
 * Height that takes an element from where it starts to the bottom of the window, so a
 * workspace fills the screen without scrolling the page. Null while `enabled` is off.
 */
export function useFillHeight(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  { gap = 20, min = 460 } = {},
) {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const measure = () => {
      const element = ref.current;
      if (!element) return;
      const top = element.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(min, Math.floor(window.innerHeight - top - gap)));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [ref, enabled, gap, min]);
  return enabled ? height : null;
}
