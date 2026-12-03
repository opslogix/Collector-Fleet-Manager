package fleet

import (
	"fmt"
	"strings"

	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// Source of the generated self-monitoring pipelines (pipeline.v2.PipelineSource).
const (
	SourceTypeGit       int32 = 1
	SourceTypeTerraform int32 = 2
	SourceTypeGrafana   int32 = 3

	BootstrapNamespace          = "fleet-management-init"
	SelfMonitoringPrefix        = "self_monitoring_"
	HostMetricsBootstrapName    = "host_metrics_otelcol"
	EnvCollectorID              = "FLEET_COLLECTOR_ID"
	EnvWriteAPIKey              = "FLEET_RW_API_KEY"
	EnvLogPath                  = "FLEET_LOG_PATH"
	selfMonitoringHeaderComment = `// Auto-created by CollectorFleetManager for collector self-monitoring.
//
//   * Edits to this pipeline's contents or matchers are kept; they are never reset automatically.
//   * Once every auto-created pipeline has been removed, a fresh default set is created again.
//   * Each Alloy instance that runs this pipeline needs these environment variables defined:
`
)

// SelfMonitoringEndpoints configures where generated pipelines send data.
type SelfMonitoringEndpoints struct {
	PrometheusURL      string // remote_write endpoint, e.g. http://mimir:9009/api/v1/push
	PrometheusUsername string
	LokiURL            string // push endpoint, e.g. http://loki:3100/loki/api/v1/push
	LokiUsername       string
	OTLPEndpoint       string
}

func authBlock(username, indent string) string {
	if username == "" {
		return ""
	}
	return fmt.Sprintf("\n%sbasic_auth {\n%s\tusername = %q\n%s\tpassword = sys.env(%q)\n%s}\n", indent, indent, username, indent, EnvWriteAPIKey, indent)
}

func header(extra ...string) string {
	var b strings.Builder
	b.WriteString(selfMonitoringHeaderComment)
	lines := append([]string{
		EnvWriteAPIKey + ": Secret used as the basic_auth password for the endpoint (only needed when it enforces authentication).",
		EnvCollectorID + ": Identifier of this collector; must equal the id set in its remotecfg block.",
	}, extra...)
	for _, l := range lines {
		b.WriteString("//     * " + l + "\n")
	}
	return b.String() + "\n"
}

func lokiWrite(e SelfMonitoringEndpoints) string {
	return fmt.Sprintf(`// Loki destination that receives the collected log lines.
loki.write "fleet_loki" {
	endpoint {
		url = %q
%s	}
}
`, e.LokiURL, authBlock(e.LokiUsername, "\t\t"))
}

const logLabelsComment = `//   * job: always "integrations/alloy", so standard Alloy dashboards pick the data up.
//   * collector_id: copied from the remotecfg id. The plugin's health views rely on it
//                   to tell which collector produced each log line or sample.
`

// SelfMonitoringPipelines returns the default pipelines that make collectors
// report their own metrics and logs, which power the health views.
func SelfMonitoringPipelines(e SelfMonitoringEndpoints) []*store.Pipeline {
	mk := func(name, matcher, contents string) *store.Pipeline {
		return &store.Pipeline{
			Name: name, Contents: contents, Matchers: []string{matcher}, Enabled: true,
			SourceType: SourceTypeGrafana, SourceNS: BootstrapNamespace, ConfigType: ConfigTypeAlloy,
		}
	}
	var out []*store.Pipeline
	if e.PrometheusURL != "" {
		metrics := header() + fmt.Sprintf(`// Expose this Alloy process's internal metrics as a scrape target.
prometheus.exporter.self "integrations_alloy_health" { }

// Labels attached to every self-metric series:
%s//   * instance: host name of the machine this collector runs on.
discovery.relabel "integrations_alloy_health" {
	targets = prometheus.exporter.self.integrations_alloy_health.targets

	rule {
		action       = "replace"
		target_label = "collector_id"
		replacement  = sys.env(%q)
	}

	rule {
		target_label = "instance"
		replacement  = constants.hostname
	}

	rule {
		target_label = "job"
		replacement  = "integrations/alloy"
	}
}

// Collect the labelled self-metrics and hand them to remote_write below.
prometheus.scrape "integrations_alloy_health" {
	targets    = discovery.relabel.integrations_alloy_health.output
	forward_to = [prometheus.remote_write.default.receiver]
	job_name   = "integrations/alloy"
}

// Destination for metrics (any endpoint that accepts Prometheus remote_write).
prometheus.remote_write "default" {
	endpoint {
		url = %q
%s	}
}
`, logLabelsComment, EnvCollectorID, e.PrometheusURL, authBlock(e.PrometheusUsername, "\t\t"))
		out = append(out, mk(SelfMonitoringPrefix+"metrics", `collector.os=~".*"`, metrics))
	}
	if e.LokiURL != "" {
		linux := header() + lokiWrite(e) + fmt.Sprintf(`
// Journal entries of the alloy.service systemd unit. Labels applied:
%sloki.source.journal "alloy_logs_unit" {
	matches    = "_SYSTEMD_UNIT=alloy.service"
	forward_to = [loki.write.fleet_loki.receiver]
	labels     = {"job" = "integrations/alloy", "collector_id" = sys.env(%q)}
}

// Journal entries tagged with the "alloy" syslog identifier. Labels applied:
%sloki.source.journal "alloy_logs_tag" {
	matches    = "SYSLOG_IDENTIFIER=alloy"
	forward_to = [loki.write.fleet_loki.receiver]
	labels     = {"job" = "integrations/alloy", "collector_id" = sys.env(%q)}
}
`, logLabelsComment, EnvCollectorID, logLabelsComment, EnvCollectorID)
		out = append(out, mk(SelfMonitoringPrefix+"logs_linux", `collector.os="linux"`, linux))

		macos := header(EnvLogPath+": Full path of the file Alloy writes its own log output to.") + lokiWrite(e) + fmt.Sprintf(`
// Resolve the log file location from the environment.
local.file_match "alloy_log_path" {
	path_targets = [{"__path__" = sys.env(%q)}]
}

// Follow that file line by line. Labels applied:
%sloki.source.file "alloy_logs" {
	targets    = local.file_match.alloy_log_path.targets
	forward_to = [loki.process.alloy_logs.receiver]
}

// Stamp each line with job and collector_id.
loki.process "alloy_logs" {
	stage.static_labels {
		values = {"job" = "integrations/alloy", "collector_id" = sys.env(%q)}
	}
	forward_to = [loki.write.fleet_loki.receiver]
}
`, EnvLogPath, logLabelsComment, EnvCollectorID)
		out = append(out, mk(SelfMonitoringPrefix+"logs_macos", `collector.os="darwin"`, macos))

		windows := header() + lokiWrite(e) + fmt.Sprintf(`
// Application event log entries emitted by the Alloy provider. Labels applied:
%sloki.source.windowsevent "alloy_logs" {
	eventlog_name          = "Application"
	xpath_query            = "*[System[Provider[@Name='Alloy']]]"
	poll_interval          = "1m"
	use_incoming_timestamp = true
	forward_to             = [loki.process.alloy_logs.receiver]
	labels                 = {"job" = "integrations/alloy", "collector_id" = sys.env(%q)}
}

// Unwrap the event so only its message text is sent on.
loki.process "alloy_logs" {
	stage.json {
		expressions = {"message" = ""}
	}
	stage.output {
		source = "message"
	}
	forward_to = [loki.write.fleet_loki.receiver]
}
`, logLabelsComment, EnvCollectorID)
		out = append(out, mk(SelfMonitoringPrefix+"logs_windows", `collector.os="windows"`, windows))
	}
	return out
}
