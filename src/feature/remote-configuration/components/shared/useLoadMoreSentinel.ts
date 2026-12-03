import { useEffect, useRef } from 'react';

/** Calls `onLoadMore` when the returned element scrolls into view (infinite scrolling). */
export function useLoadMoreSentinel<T extends HTMLElement>(enabled: boolean, onLoadMore: () => void) {
  const ref = useRef<T | null>(null);
  const callback = useRef(onLoadMore);

  useEffect(() => {
    callback.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          callback.current();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);

  return ref;
}
