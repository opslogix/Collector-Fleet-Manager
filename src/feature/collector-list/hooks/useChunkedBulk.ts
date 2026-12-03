import { useCallback, useRef, useState } from 'react';

import { BULK_CHUNK_SIZE } from '../constants';
import { chunk } from '../utils/bulkOps';

export interface BulkOutcome {
  successCount: number;
  failedIds: string[];
  firstError?: unknown;
}

export interface BulkProgress {
  isPending: boolean;
  completedChunks: number;
  totalChunks: number;
}

/**
 * Runs a bulk action over ids in chunks, sequentially, reporting progress. A failing chunk does not
 * stop the remaining chunks, so the caller can report a partial success and keep the failed ids selected.
 */
export function useChunkedBulk() {
  const [progress, setProgress] = useState<BulkProgress>({ isPending: false, completedChunks: 0, totalChunks: 0 });
  const running = useRef(false);

  const run = useCallback(
    async (ids: string[], action: (chunkIds: string[]) => Promise<unknown>): Promise<BulkOutcome> => {
      if (running.current) {
        return { successCount: 0, failedIds: [] };
      }
      running.current = true;
      const chunks = chunk(ids, BULK_CHUNK_SIZE);
      setProgress({ isPending: true, completedChunks: 0, totalChunks: chunks.length });
      const outcome: BulkOutcome = { successCount: 0, failedIds: [] };
      try {
        for (let i = 0; i < chunks.length; i++) {
          try {
            await action(chunks[i]);
            outcome.successCount += chunks[i].length;
          } catch (err) {
            outcome.failedIds.push(...chunks[i]);
            outcome.firstError ??= err;
          }
          setProgress({ isPending: true, completedChunks: i + 1, totalChunks: chunks.length });
        }
      } finally {
        running.current = false;
        setProgress((p) => ({ ...p, isPending: false }));
      }
      return outcome;
    },
    []
  );

  /** Single-call variant (e.g. filter-based selection calls), reported as one chunk. */
  const runOnce = useCallback(async <T>(action: () => Promise<T>): Promise<T> => {
    running.current = true;
    setProgress({ isPending: true, completedChunks: 0, totalChunks: 1 });
    try {
      return await action();
    } finally {
      running.current = false;
      setProgress({ isPending: false, completedChunks: 1, totalChunks: 1 });
    }
  }, []);

  return { run, runOnce, progress };
}
