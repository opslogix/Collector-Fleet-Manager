import { useEffect, useState } from 'react';

import { queryKeys } from '../../../api/keys';
import { queryClient } from '../../../api/queryClient';
import { BOOST_DURATION_MS, BOOSTED_POLL_INTERVAL_MS, LIST_POLL_INTERVAL_MS } from '../constants';

const BOOST_EVENT = 'collectorfleetmanager:collector-list-boost';
let boostUntil = 0;

/**
 * After a mutation, poll the list quickly for a while so status / attribute changes made by the
 * server (or by the collector's next poll) show up without waiting for the regular interval.
 */
export function boostCollectorListPolling() {
  boostUntil = Date.now() + BOOST_DURATION_MS;
  window.dispatchEvent(new Event(BOOST_EVENT));
}

/** Invalidates every collector query (list, counts, detail, attributes) and boosts polling. */
export function invalidateCollectors() {
  queryClient.invalidateQueries({ queryKey: queryKeys.collectors });
  boostCollectorListPolling();
}

export function useCollectorListPollInterval(): number {
  const [boosted, setBoosted] = useState(() => Date.now() < boostUntil);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const evaluate = () => {
      const remaining = boostUntil - Date.now();
      setBoosted(remaining > 0);
      clearTimeout(timer);
      if (remaining > 0) {
        timer = setTimeout(evaluate, remaining);
      }
    };
    evaluate();
    window.addEventListener(BOOST_EVENT, evaluate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(BOOST_EVENT, evaluate);
    };
  }, []);

  return boosted ? BOOSTED_POLL_INTERVAL_MS : LIST_POLL_INTERVAL_MS;
}
