/** Plugin jsonData, edited on the plugin configuration page. */
export interface AppJSONData {
  /** Prometheus-compatible data source with collector self-monitoring metrics (job="integrations/alloy"). */
  metricsDatasourceUid?: string;
  /** Loki data source with collector logs. */
  logsDatasourceUid?: string;
  /** remote_write endpoint used by generated self-monitoring pipelines. */
  metricsWriteUrl?: string;
  metricsWriteUsername?: string;
  /** Loki push endpoint used by generated self-monitoring pipelines. */
  logsWriteUrl?: string;
  logsWriteUsername?: string;
  otlpEndpoint?: string;
  /** Public URL collectors use to reach Grafana, when it differs from Grafana's root_url. */
  publicUrl?: string;
  unhealthyAfterSeconds?: number;
  inactiveAfterMinutes?: number;
  deleteInactiveAfterDays?: number;
  disableInactiveCollectorGc?: boolean;
  maxPipelines?: number;
  maxCollectors?: number;
  dataPath?: string;
}
