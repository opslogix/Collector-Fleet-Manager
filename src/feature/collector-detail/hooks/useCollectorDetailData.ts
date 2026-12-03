import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import { queryKeys } from '../../../api/keys';
import { collectorClient, fleetClient } from '../../../api/transport';
import { RemoteConfigStatuses } from '../../../gen/collector/v2/collector_pb';
import { isOtelCollector } from '../../collector-list/utils/collector';
import {
  decodeEffectiveConfig,
  deriveRemoteConfigStatus,
  isPendingRollout,
  normalizeConfig,
} from '../utils/remoteConfigStatus';

/** Poll fast while a rollout is in flight, slowly otherwise. */
const UNSETTLED_POLL_MS = 10_000;
const SETTLED_POLL_MS = 30_000;
/** A pending rollout older than this is reported as "taking longer than expected". */
export const STALE_ROLLOUT_THRESHOLD_MS = 2 * 60 * 1000;

const MAX_PENDING_ENTRIES = 200;
/** When each collector's current rollout started, kept across drawer re-opens. */
const pendingSince = new Map<string, { since: number; serverConfig: string | undefined }>();

export function useCollectorDetailData(collectorId: string) {
  const collectorQuery = useQuery({
    queryKey: queryKeys.collector(collectorId),
    queryFn: () => collectorClient.getCollector({ id: collectorId }),
  });
  const collector = collectorQuery.data;
  const isOtel = isOtelCollector(collector?.collectorType);

  // Read by refetchInterval after each fetch; updated once the status is derived below.
  const settledRef = useRef(false);
  const pollInterval = () => (settledRef.current ? SETTLED_POLL_MS : UNSETTLED_POLL_MS);

  const stateQuery = useQuery({
    queryKey: queryKeys.collectorState(collectorId),
    queryFn: () => fleetClient.getCollectorRuntime({ collectorId }),
    refetchInterval: pollInterval,
  });
  const state = stateQuery.data;

  const configQuery = useQuery({
    queryKey: queryKeys.collectorConfig(collectorId),
    queryFn: () => fleetClient.renderConfig({ collectorId }),
    enabled: !!collector,
    refetchInterval: pollInterval,
  });

  const effectiveConfig = useMemo(
    () => normalizeConfig(decodeEffectiveConfig(state?.runningConfig)) ?? '',
    [state?.runningConfig]
  );
  const serverConfig = normalizeConfig(configQuery.data?.config);
  const rawStatus = state?.configStatus?.status as RemoteConfigStatuses | undefined;
  const status = isOtel ? null : deriveRemoteConfigStatus(rawStatus, serverConfig, effectiveConfig);
  const configurationError = !isOtel && rawStatus === RemoteConfigStatuses.RemoteConfigStatuses_FAILED;
  const isRolloutPending = !isOtel && isPendingRollout(serverConfig, effectiveConfig, status);

  const isSettled =
    status === RemoteConfigStatuses.RemoteConfigStatuses_FAILED ||
    status === RemoteConfigStatuses.RemoteConfigStatuses_UNSET ||
    (status === RemoteConfigStatuses.RemoteConfigStatuses_APPLIED && serverConfig === effectiveConfig);
  useEffect(() => {
    settledRef.current = isSettled;
  }, [isSettled]);

  const isRolloutStale = useRolloutStaleness(collectorId, isRolloutPending, serverConfig);

  return {
    collector,
    collectorError: collectorQuery.error,
    isCollectorPending: collectorQuery.isPending,
    state,
    stateError: stateQuery.error,
    isStatePending: stateQuery.isPending,
    serverConfig,
    serverConfigError: configQuery.error,
    isServerConfigFetching: configQuery.isFetching,
    effectiveConfig,
    status,
    rawStatus,
    configurationError,
    errorMessage: state?.configStatus?.errorMessage,
    isRolloutPending,
    isRolloutStale,
    isOtel,
  };
}

export type CollectorDetailData = ReturnType<typeof useCollectorDetailData>;

function useRolloutStaleness(collectorId: string, isPending: boolean, serverConfig: string | undefined): boolean {
  const key = `${collectorId}|${serverConfig ?? ''}`;
  // Key of the rollout that went stale (set from a timer, never synchronously in the effect).
  const [staleFor, setStaleFor] = useState<string | null>(null);

  useEffect(() => {
    if (!isPending) {
      if (serverConfig !== undefined) {
        pendingSince.delete(collectorId);
      }
      return;
    }
    let entry = pendingSince.get(collectorId);
    if (!entry || entry.serverConfig !== serverConfig) {
      if (!entry && pendingSince.size >= MAX_PENDING_ENTRIES) {
        const oldest = pendingSince.keys().next().value;
        if (oldest !== undefined) {
          pendingSince.delete(oldest);
        }
      }
      entry = { since: Date.now(), serverConfig };
      pendingSince.set(collectorId, entry);
    }
    const remaining = Math.max(0, STALE_ROLLOUT_THRESHOLD_MS - (Date.now() - entry.since));
    const timer = setTimeout(() => setStaleFor(key), remaining);
    return () => clearTimeout(timer);
  }, [collectorId, isPending, serverConfig, key]);

  return isPending && staleFor === key;
}
