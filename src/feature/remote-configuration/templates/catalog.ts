import { ConfigType } from '../../../gen/pipeline/v2/pipeline_pb';

/**
 * Built-in configuration templates.
 *
 * Grafana Cloud generates its templates from the integrations catalog, which an OSS Grafana cannot
 * reach. These templates are self-contained Alloy (or OpenTelemetry Collector) pipelines with
 * placeholder endpoints that must be adjusted before the pipeline is rolled out.
 */

export enum Platform {
  Linux = 'linux',
  MacOS = 'darwin',
  Windows = 'windows',
  Kubernetes = 'kubernetes',
  Docker = 'docker',
}

export const PLATFORM_OPTIONS: Array<{ label: string; value: Platform }> = [
  { label: 'Linux', value: Platform.Linux },
  { label: 'macOS', value: Platform.MacOS },
  { label: 'Windows', value: Platform.Windows },
  { label: 'Kubernetes', value: Platform.Kubernetes },
  { label: 'Docker', value: Platform.Docker },
];

const ALL_PLATFORMS = [Platform.Linux, Platform.MacOS, Platform.Windows, Platform.Kubernetes, Platform.Docker];
const HOST_PLATFORMS = [Platform.Linux, Platform.MacOS, Platform.Windows, Platform.Docker];

export type TemplateCategory =
  'Hosts' | 'Containers' | 'Logs' | 'Databases' | 'Web servers' | 'Messaging' | 'Network' | 'Telemetry' | 'Collector';

export interface ConfigurationTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  configType: ConfigType;
  platforms: Platform[];
  /** Name suggested for the pipeline (valid pipeline name). */
  defaultName: string;
  keywords?: string[];
  docsUrl?: string;
  contents: string;
}

// Example endpoints, shared by every template.
const PROM_URL = 'http://prometheus:9090/api/v1/write';
const LOKI_URL = 'http://loki:3100/loki/api/v1/push';
const OTLP_URL = 'http://tempo:4317';

const ENDPOINT_NOTE = `// The URLs used below are examples only: point them at your own backends before rolling out.
// Backends behind authentication need an extra block inside endpoint, e.g.
// basic_auth { username = "..." password = sys.env("...") }`;

/** Environment variable that holds the collector's remotecfg id (see the README's "Connect a collector"). */
export const COLLECTOR_ID_ENV = 'FLEET_COLLECTOR_ID';

// external_labels stamps collector_id on every series this pipeline sends, so the Discovered hosts
// tab can tell which collector found each scrape target.
const promWrite = (label = 'default') => `prometheus.remote_write "${label}" {
  endpoint {
    url = "${PROM_URL}"
  }

  external_labels = {"collector_id" = sys.env("${COLLECTOR_ID_ENV}")}
}`;

const lokiWrite = (label = 'default') => `loki.write "${label}" {
  endpoint {
    url = "${LOKI_URL}"
  }
}`;

const ALLOY_DOCS = 'https://grafana.com/docs/alloy/latest/reference/components/';

export const CONFIGURATION_TEMPLATES: ConfigurationTemplate[] = [
  {
    id: 'otlp-receiver',
    name: 'OTLP receiver (OpenTelemetry)',
    description:
      'Opens gRPC and HTTP OTLP listeners for applications. Incoming data is batched, then metrics go to Prometheus, logs to Loki and traces to an OTLP backend.',
    category: 'Telemetry',
    configType: ConfigType.ALLOY,
    platforms: ALL_PLATFORMS,
    defaultName: 'otlp_receiver',
    keywords: ['otel', 'opentelemetry', 'otlp', 'traces', 'tempo', 'application'],
    docsUrl: `${ALLOY_DOCS}otelcol/otelcol.receiver.otlp/`,
    contents: `// Applications send OTLP here; metrics end up in Prometheus, logs in Loki and traces in Tempo.
${ENDPOINT_NOTE}

otelcol.receiver.otlp "default" {
  grpc {
    endpoint = "0.0.0.0:4317"
  }

  http {
    endpoint = "0.0.0.0:4318"
  }

  output {
    metrics = [otelcol.processor.batch.default.input]
    logs    = [otelcol.processor.batch.default.input]
    traces  = [otelcol.processor.batch.default.input]
  }
}

otelcol.processor.batch "default" {
  output {
    metrics = [otelcol.exporter.prometheus.default.input]
    logs    = [otelcol.exporter.loki.default.input]
    traces  = [otelcol.exporter.otlp.traces.input]
  }
}

otelcol.exporter.prometheus "default" {
  forward_to = [prometheus.remote_write.default.receiver]
}

otelcol.exporter.loki "default" {
  forward_to = [loki.write.default.receiver]
}

otelcol.exporter.otlp "traces" {
  client {
    endpoint = "${OTLP_URL}"

    tls {
      insecure = true
    }
  }
}

${promWrite()}

${lokiWrite()}
`,
  },
  {
    id: 'linux-node',
    name: 'Linux host (node_exporter)',
    description:
      'Uses the node_exporter built into Alloy to report CPU, memory, disk, filesystem and network usage of a Linux machine.',
    category: 'Hosts',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux],
    defaultName: 'linux_node_metrics',
    keywords: ['node', 'node_exporter', 'unix', 'host', 'cpu', 'memory', 'disk'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.unix/`,
    contents: `// Machine-level metrics for Linux, gathered by Alloy's built-in node_exporter.
${ENDPOINT_NOTE}

prometheus.exporter.unix "node" {
  disable_collectors = ["ipvs", "btrfs", "infiniband", "xfs", "zfs"]

  filesystem {
    fs_types_exclude     = "^(autofs|binfmt_misc|bpf|cgroup2?|configfs|debugfs|devpts|devtmpfs|tmpfs|fusectl|hugetlbfs|iso9660|mqueue|nsfs|overlay|proc|procfs|pstore|rpc_pipefs|securityfs|selinuxfs|squashfs|sysfs|tracefs)$"
    mount_points_exclude = "^/(dev|proc|run/credentials/.+|sys|var/lib/docker/.+)($|/)"
  }
}

discovery.relabel "node" {
  targets = prometheus.exporter.unix.node.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/node_exporter"
  }
}

prometheus.scrape "node" {
  targets         = discovery.relabel.node.output
  scrape_interval = "60s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'macos-node',
    name: 'macOS host',
    description: 'Reports CPU, memory, disk and network usage of a Mac.',
    category: 'Hosts',
    configType: ConfigType.ALLOY,
    platforms: [Platform.MacOS],
    defaultName: 'macos_node_metrics',
    keywords: ['darwin', 'mac', 'host', 'node_exporter', 'unix'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.unix/`,
    contents: `// Machine-level metrics for macOS, gathered by Alloy's built-in node_exporter.
${ENDPOINT_NOTE}

prometheus.exporter.unix "macos" {
  enable_collectors  = ["boottime", "cpu", "diskstats", "filesystem", "loadavg", "meminfo", "netdev", "time", "uname"]
  disable_collectors = ["thermal"]
}

discovery.relabel "macos" {
  targets = prometheus.exporter.unix.macos.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/macos-node"
  }
}

prometheus.scrape "macos" {
  targets         = discovery.relabel.macos.output
  scrape_interval = "60s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'windows',
    name: 'Windows (windows_exporter)',
    description:
      'Gathers performance counters through the windows_exporter built into Alloy, and forwards entries from the System and Application event logs to Loki.',
    category: 'Hosts',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Windows],
    defaultName: 'windows_metrics_and_logs',
    keywords: ['windows_exporter', 'event log', 'eventlog', 'host', 'wmi'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.windows/`,
    contents: `// Performance counters plus System/Application event log entries for Windows machines.
${ENDPOINT_NOTE}

prometheus.exporter.windows "default" {
  enabled_collectors = ["cpu", "cs", "logical_disk", "memory", "net", "os", "service", "system", "time"]
}

discovery.relabel "windows" {
  targets = prometheus.exporter.windows.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/windows_exporter"
  }
}

prometheus.scrape "windows" {
  targets         = discovery.relabel.windows.output
  scrape_interval = "60s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

loki.source.windowsevent "system" {
  eventlog_name = "System"
  labels        = { job = "integrations/windows_exporter", instance = constants.hostname }
  forward_to    = [loki.write.default.receiver]
}

loki.source.windowsevent "application" {
  eventlog_name = "Application"
  labels        = { job = "integrations/windows_exporter", instance = constants.hostname }
  forward_to    = [loki.write.default.receiver]
}

${promWrite()}

${lokiWrite()}
`,
  },
  {
    id: 'docker',
    name: 'Docker containers (cAdvisor and logs)',
    description:
      'Reports resource usage for each container through the built-in cAdvisor, and streams the output of all running containers to Loki.',
    category: 'Containers',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.Docker],
    defaultName: 'docker_containers',
    keywords: ['cadvisor', 'container', 'logs', 'docker'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.cadvisor/`,
    contents: `// Per-container usage (via cAdvisor) and container output. The Docker socket must be readable by Alloy.
${ENDPOINT_NOTE}

prometheus.exporter.cadvisor "docker" {
  docker_host      = "unix:///var/run/docker.sock"
  storage_duration = "5m"
}

discovery.relabel "cadvisor" {
  targets = prometheus.exporter.cadvisor.docker.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/docker"
  }
}

prometheus.scrape "cadvisor" {
  targets         = discovery.relabel.cadvisor.output
  scrape_interval = "60s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

discovery.docker "containers" {
  host = "unix:///var/run/docker.sock"
}

discovery.relabel "containers" {
  targets = discovery.docker.containers.targets

  rule {
    source_labels = ["__meta_docker_container_name"]
    regex         = "/(.*)"
    target_label  = "container"
  }
}

loki.source.docker "containers" {
  host          = "unix:///var/run/docker.sock"
  targets       = discovery.docker.containers.targets
  relabel_rules = discovery.relabel.containers.rules
  labels        = { job = "integrations/docker", instance = constants.hostname }
  forward_to    = [loki.write.default.receiver]
}

${promWrite()}

${lokiWrite()}
`,
  },
  {
    id: 'kubernetes',
    name: 'Kubernetes pods and nodes',
    description:
      'Meant for Alloy deployed inside the cluster with suitable RBAC permissions. Gathers metrics from opted-in pods and from kubelet/cAdvisor on each node, along with pod output and cluster events.',
    category: 'Containers',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Kubernetes],
    defaultName: 'kubernetes_monitoring',
    keywords: ['k8s', 'pods', 'kubelet', 'cadvisor', 'events', 'cluster'],
    docsUrl: `${ALLOY_DOCS}discovery/discovery.kubernetes/`,
    contents: `// Cluster monitoring: metrics, pod output and events. Deploy Alloy inside the cluster; its service
// account needs list access to pods, nodes and events, plus permission to proxy to nodes.
${ENDPOINT_NOTE}

// Only pods that opt in through the prometheus.io/scrape: "true" annotation are scraped.
discovery.kubernetes "pods" {
  role = "pod"
}

discovery.relabel "annotated_pods" {
  targets = discovery.kubernetes.pods.targets

  rule {
    source_labels = ["__meta_kubernetes_pod_annotation_prometheus_io_scrape"]
    regex         = "true"
    action        = "keep"
  }

  rule {
    source_labels = ["__meta_kubernetes_namespace"]
    target_label  = "namespace"
  }

  rule {
    source_labels = ["__meta_kubernetes_pod_name"]
    target_label  = "pod"
  }

  rule {
    source_labels = ["__meta_kubernetes_pod_container_name"]
    target_label  = "container"
  }

  rule {
    source_labels = ["__meta_kubernetes_pod_node_name"]
    target_label  = "node"
  }
}

prometheus.scrape "pods" {
  targets    = discovery.relabel.annotated_pods.output
  forward_to = [prometheus.remote_write.default.receiver]
}

// Per-node kubelet/cAdvisor metrics, fetched via the API server's node proxy.
discovery.kubernetes "nodes" {
  role = "node"
}

discovery.relabel "cadvisor" {
  targets = discovery.kubernetes.nodes.targets

  rule {
    target_label = "__address__"
    replacement  = "kubernetes.default.svc:443"
  }

  rule {
    source_labels = ["__meta_kubernetes_node_name"]
    regex         = "(.+)"
    target_label  = "__metrics_path__"
    replacement   = "/api/v1/nodes/$1/proxy/metrics/cadvisor"
  }

  rule {
    source_labels = ["__meta_kubernetes_node_name"]
    target_label  = "node"
  }
}

prometheus.scrape "cadvisor" {
  targets           = discovery.relabel.cadvisor.output
  scheme            = "https"
  bearer_token_file = "/var/run/secrets/kubernetes.io/serviceaccount/token"
  job_name          = "integrations/kubernetes/cadvisor"

  tls_config {
    ca_file = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt"
  }

  forward_to = [prometheus.remote_write.default.receiver]
}

// Container output read from the Kubernetes API.
discovery.relabel "pod_logs" {
  targets = discovery.kubernetes.pods.targets

  rule {
    source_labels = ["__meta_kubernetes_namespace"]
    target_label  = "namespace"
  }

  rule {
    source_labels = ["__meta_kubernetes_pod_name"]
    target_label  = "pod"
  }

  rule {
    source_labels = ["__meta_kubernetes_pod_container_name"]
    target_label  = "container"
  }
}

loki.source.kubernetes "pods" {
  targets    = discovery.relabel.pod_logs.output
  forward_to = [loki.write.default.receiver]
}

loki.source.kubernetes_events "cluster" {
  job_name   = "integrations/kubernetes/eventhandler"
  log_format = "logfmt"
  forward_to = [loki.write.default.receiver]
}

${promWrite()}

${lokiWrite()}
`,
  },
  {
    id: 'systemd-journal',
    name: 'systemd journal',
    description: 'Forwards journal entries to Loki, labelled by host, systemd unit and priority level.',
    category: 'Logs',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux],
    defaultName: 'systemd_journal_logs',
    keywords: ['journald', 'journal', 'systemd', 'logs'],
    docsUrl: `${ALLOY_DOCS}loki/loki.source.journal/`,
    contents: `// Entries from the local systemd journal.
${ENDPOINT_NOTE}

loki.relabel "journal" {
  forward_to = []

  rule {
    source_labels = ["__journal__systemd_unit"]
    target_label  = "unit"
  }

  rule {
    source_labels = ["__journal_priority_keyword"]
    target_label  = "level"
  }

  rule {
    source_labels = ["__journal__transport"]
    target_label  = "transport"
  }
}

loki.source.journal "default" {
  max_age       = "12h"
  relabel_rules = loki.relabel.journal.rules
  labels        = { job = "integrations/node_exporter", instance = constants.hostname }
  forward_to    = [loki.write.default.receiver]
}

${lokiWrite()}
`,
  },
  {
    id: 'file-logs',
    name: 'Log files',
    description: 'Follows every file that matches a path pattern, attaches fixed labels and sends the lines to Loki.',
    category: 'Logs',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.MacOS, Platform.Windows, Platform.Docker],
    defaultName: 'file_logs',
    keywords: ['tail', 'files', 'varlog', 'logs', 'glob'],
    docsUrl: `${ALLOY_DOCS}loki/loki.source.file/`,
    contents: `// Follows text log files. Change __path__ so the pattern matches the files you care about.
${ENDPOINT_NOTE}

local.file_match "logs" {
  path_targets = [{
    __path__ = "/var/log/*.log",
    job      = "varlogs",
    instance = constants.hostname,
  }]
}

loki.source.file "logs" {
  targets    = local.file_match.logs.targets
  forward_to = [loki.process.logs.receiver]
}

loki.process "logs" {
  stage.static_labels {
    values = {
      source = "file",
    }
  }

  forward_to = [loki.write.default.receiver]
}

${lokiWrite()}
`,
  },
  {
    id: 'prometheus-scrape',
    name: 'Static Prometheus targets',
    description:
      'Pulls metrics from a fixed list of endpoints that speak the Prometheus exposition format and pushes them out via remote_write.',
    category: 'Telemetry',
    configType: ConfigType.ALLOY,
    platforms: ALL_PLATFORMS,
    defaultName: 'prometheus_scrape',
    keywords: ['scrape', 'metrics', 'exporter', 'static', 'targets'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.scrape/`,
    contents: `// Fixed list of Prometheus endpoints; list each one as a separate entry.
${ENDPOINT_NOTE}

prometheus.scrape "static" {
  targets = [
    {"__address__" = "localhost:9100", "job" = "my_application"},
  ]
  scrape_interval = "30s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'alloy-self-monitoring',
    name: 'Alloy self-monitoring',
    description:
      'Makes each collector report its internal Alloy metrics, so you can track its health and how much CPU and memory it uses.',
    category: 'Collector',
    configType: ConfigType.ALLOY,
    platforms: ALL_PLATFORMS,
    defaultName: 'alloy_self_monitoring',
    keywords: ['alloy', 'self', 'health', 'agent', 'collector'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.self/`,
    contents: `// Internal metrics of the Alloy process itself.
${ENDPOINT_NOTE}

prometheus.exporter.self "alloy" { }

discovery.relabel "alloy" {
  targets = prometheus.exporter.self.alloy.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/alloy"
  }
}

prometheus.scrape "alloy" {
  targets         = discovery.relabel.alloy.output
  scrape_interval = "60s"
  forward_to      = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'mysql',
    name: 'MySQL',
    description: 'Monitors a MySQL server using the mysqld_exporter bundled with Alloy.',
    category: 'Databases',
    configType: ConfigType.ALLOY,
    platforms: HOST_PLATFORMS,
    defaultName: 'mysql_metrics',
    keywords: ['mysql', 'mariadb', 'database', 'sql'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.mysql/`,
    contents: `// MySQL monitoring. The connection string comes from MYSQL_DSN, which must be defined in the
// collector's environment (example value: "exporter:password@(localhost:3306)/").
${ENDPOINT_NOTE}

prometheus.exporter.mysql "default" {
  data_source_name = sys.env("MYSQL_DSN")
}

discovery.relabel "mysql" {
  targets = prometheus.exporter.mysql.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/mysql"
  }
}

prometheus.scrape "mysql" {
  targets    = discovery.relabel.mysql.output
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    description: 'Monitors a PostgreSQL server using the postgres_exporter bundled with Alloy.',
    category: 'Databases',
    configType: ConfigType.ALLOY,
    platforms: HOST_PLATFORMS,
    defaultName: 'postgres_metrics',
    keywords: ['postgres', 'postgresql', 'database', 'sql'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.postgres/`,
    contents: `// PostgreSQL monitoring. The connection string comes from POSTGRES_DSN, which must be defined in the
// collector's environment (example value: "postgresql://exporter:password@localhost:5432/postgres?sslmode=disable").
${ENDPOINT_NOTE}

prometheus.exporter.postgres "default" {
  data_source_names = [sys.env("POSTGRES_DSN")]
}

discovery.relabel "postgres" {
  targets = prometheus.exporter.postgres.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/postgres_exporter"
  }
}

prometheus.scrape "postgres" {
  targets    = discovery.relabel.postgres.output
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'redis',
    name: 'Redis',
    description: 'Monitors a Redis instance using the redis_exporter bundled with Alloy.',
    category: 'Databases',
    configType: ConfigType.ALLOY,
    platforms: HOST_PLATFORMS,
    defaultName: 'redis_metrics',
    keywords: ['redis', 'cache', 'valkey', 'key-value'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.redis/`,
    contents: `// Redis monitoring. Change redis_addr if the instance is not local.
${ENDPOINT_NOTE}

prometheus.exporter.redis "default" {
  redis_addr = "localhost:6379"
}

discovery.relabel "redis" {
  targets = prometheus.exporter.redis.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/redis"
  }
}

prometheus.scrape "redis" {
  targets    = discovery.relabel.redis.output
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'nginx',
    name: 'NGINX',
    description:
      'Reads metrics from a co-located nginx-prometheus-exporter and follows the NGINX access and error logs, turning the HTTP status code into a label.',
    category: 'Web servers',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.Docker],
    defaultName: 'nginx_monitoring',
    keywords: ['nginx', 'http', 'web server', 'access log', 'reverse proxy'],
    docsUrl: `${ALLOY_DOCS}loki/loki.process/`,
    contents: `// NGINX monitoring: metrics come from nginx-prometheus-exporter listening on :9113; logs are read from disk.
${ENDPOINT_NOTE}

prometheus.scrape "nginx" {
  targets = [
    {"__address__" = "localhost:9113", "instance" = constants.hostname},
  ]
  job_name   = "integrations/nginx"
  forward_to = [prometheus.remote_write.default.receiver]
}

local.file_match "nginx" {
  path_targets = [{
    __path__ = "/var/log/nginx/*.log",
    job      = "integrations/nginx",
    instance = constants.hostname,
  }]
}

loki.source.file "nginx" {
  targets    = local.file_match.nginx.targets
  forward_to = [loki.process.nginx.receiver]
}

loki.process "nginx" {
  stage.regex {
    expression = "\\"\\\\S+ \\\\S+ \\\\S+\\" (?P<status>\\\\d{3}) "
  }

  stage.labels {
    values = {
      status = "",
    }
  }

  forward_to = [loki.write.default.receiver]
}

${promWrite()}

${lokiWrite()}
`,
  },
  {
    id: 'apache-http',
    name: 'Apache HTTP Server',
    description: 'Reads the mod_status page through the apache_exporter bundled with Alloy.',
    category: 'Web servers',
    configType: ConfigType.ALLOY,
    platforms: HOST_PLATFORMS,
    defaultName: 'apache_http_metrics',
    keywords: ['apache', 'httpd', 'http', 'web server', 'mod_status'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.apache/`,
    contents: `// Apache HTTP Server monitoring. The server must have mod_status turned on.
${ENDPOINT_NOTE}

prometheus.exporter.apache "default" {
  scrape_uri = "http://localhost/server-status?auto"
}

discovery.relabel "apache" {
  targets = prometheus.exporter.apache.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/apache_http"
  }
}

prometheus.scrape "apache" {
  targets    = discovery.relabel.apache.output
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'kafka',
    name: 'Apache Kafka',
    description: 'Reports on brokers, topics and consumer groups using the kafka_exporter bundled with Alloy.',
    category: 'Messaging',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.Docker, Platform.Kubernetes],
    defaultName: 'kafka_metrics',
    keywords: ['kafka', 'broker', 'consumer lag', 'messaging', 'streaming'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.kafka/`,
    contents: `// Apache Kafka monitoring. List your brokers in kafka_uris.
${ENDPOINT_NOTE}

prometheus.exporter.kafka "default" {
  kafka_uris = ["localhost:9092"]
}

discovery.relabel "kafka" {
  targets = prometheus.exporter.kafka.default.targets

  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }

  rule {
    target_label = "job"
    replacement  = "integrations/kafka"
  }
}

prometheus.scrape "kafka" {
  targets    = discovery.relabel.kafka.output
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'snmp',
    name: 'SNMP devices',
    description: 'Queries switches, routers and other network gear over SNMP using the bundled snmp_exporter.',
    category: 'Network',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.Windows, Platform.Docker],
    defaultName: 'snmp_devices',
    keywords: ['snmp', 'network', 'switch', 'router', 'if_mib'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.snmp/`,
    contents: `// SNMP device polling. Each device gets its own target block.
${ENDPOINT_NOTE}

prometheus.exporter.snmp "devices" {
  target "core_switch" {
    address     = "192.168.1.2"
    module      = "if_mib"
    auth        = "public_v2"
  }
}

prometheus.scrape "snmp" {
  targets    = prometheus.exporter.snmp.devices.targets
  job_name   = "integrations/snmp"
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'blackbox',
    name: 'Blackbox probes',
    description:
      'Sends HTTP checks from the collector host to see whether URLs respond, how quickly, and when their TLS certificates expire.',
    category: 'Network',
    configType: ConfigType.ALLOY,
    platforms: ALL_PLATFORMS,
    defaultName: 'blackbox_probes',
    keywords: ['blackbox', 'probe', 'uptime', 'http', 'synthetic', 'ping'],
    docsUrl: `${ALLOY_DOCS}prometheus/prometheus.exporter.blackbox/`,
    contents: `// HTTP checks. Each URL to check gets its own target block.
${ENDPOINT_NOTE}

prometheus.exporter.blackbox "probes" {
  config = "{ modules: { http_2xx: { prober: http, timeout: 5s } } }"

  target {
    name    = "grafana"
    address = "https://grafana.com"
    module  = "http_2xx"
  }
}

prometheus.scrape "blackbox" {
  targets    = prometheus.exporter.blackbox.probes.targets
  job_name   = "integrations/blackbox"
  forward_to = [prometheus.remote_write.default.receiver]
}

${promWrite()}
`,
  },
  {
    id: 'syslog',
    name: 'Syslog receiver',
    description: 'Accepts RFC5424 syslog on TCP and UDP port 1514 and sends the messages to Loki.',
    category: 'Logs',
    configType: ConfigType.ALLOY,
    platforms: [Platform.Linux, Platform.MacOS, Platform.Docker, Platform.Kubernetes],
    defaultName: 'syslog_receiver',
    keywords: ['syslog', 'rsyslog', 'network', 'logs', 'rfc5424'],
    docsUrl: `${ALLOY_DOCS}loki/loki.source.syslog/`,
    contents: `// RFC5424 syslog listener. Configure rsyslog, syslog-ng or your network devices to send to these ports.
${ENDPOINT_NOTE}

loki.source.syslog "default" {
  listener {
    address  = "0.0.0.0:1514"
    protocol = "tcp"
    labels   = { job = "integrations/syslog", protocol = "tcp" }
  }

  listener {
    address  = "0.0.0.0:1514"
    protocol = "udp"
    labels   = { job = "integrations/syslog", protocol = "udp" }
  }

  forward_to = [loki.write.default.receiver]
}

${lokiWrite()}
`,
  },
  // OpenTelemetry Collector templates (YAML).
  {
    id: 'otel-otlp-gateway',
    name: 'OTLP gateway',
    description: 'Accepts OTLP on gRPC and HTTP, groups it into batches and relays all signals to one OTLP backend.',
    category: 'Telemetry',
    configType: ConfigType.OTEL,
    platforms: ALL_PLATFORMS,
    defaultName: 'otel_otlp_gateway',
    keywords: ['otlp', 'gateway', 'opentelemetry'],
    docsUrl: 'https://opentelemetry.io/docs/collector/configuration/',
    contents: `# OTLP relay. The exporter endpoint is only an example; set it to your own backend.
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch: {}

exporters:
  otlphttp:
    endpoint: http://otel-backend:4318

service:
  pipelines:
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlphttp]
    logs:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlphttp]
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlphttp]
`,
  },
  {
    id: 'otel-hostmetrics',
    name: 'Host metrics',
    description: 'Uses the hostmetrics receiver to report CPU, memory, disk, filesystem, network and load figures.',
    category: 'Hosts',
    configType: ConfigType.OTEL,
    platforms: [Platform.Linux, Platform.MacOS, Platform.Windows],
    defaultName: 'otel_host_metrics',
    keywords: ['hostmetrics', 'host', 'cpu', 'memory'],
    docsUrl: 'https://opentelemetry.io/docs/collector/configuration/',
    contents: `# Machine metrics sent out over OTLP. The exporter endpoint is only an example; set it to your own backend.
receivers:
  hostmetrics:
    collection_interval: 60s
    scrapers:
      cpu: {}
      memory: {}
      disk: {}
      filesystem: {}
      network: {}
      load: {}

processors:
  resourcedetection:
    detectors: [system]
  batch: {}

exporters:
  otlphttp:
    endpoint: http://otel-backend:4318

service:
  pipelines:
    metrics:
      receivers: [hostmetrics]
      processors: [resourcedetection, batch]
      exporters: [otlphttp]
`,
  },
];

export function getTemplate(id: string | undefined): ConfigurationTemplate | undefined {
  return id ? CONFIGURATION_TEMPLATES.find((t) => t.id === id) : undefined;
}

/** Templates for a collector type and platform, narrowed by a free-text search. */
export function filterTemplates(
  templates: ConfigurationTemplate[],
  { configType, platform, search }: { configType: ConfigType; platform?: Platform; search?: string }
): ConfigurationTemplate[] {
  const terms = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return templates.filter((t) => {
    if (t.configType !== configType) {
      return false;
    }
    if (platform && !t.platforms.includes(platform)) {
      return false;
    }
    if (terms.length === 0) {
      return true;
    }
    const haystack = [t.name, t.description, t.category, ...(t.keywords ?? [])].join(' ').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
