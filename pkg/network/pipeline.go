package network

import (
	"fmt"
	"net/netip"
	"strconv"
	"strings"
	"time"
)

// Endpoints tells generated pipelines where to send their results.
type Endpoints struct {
	// IngestURL is this plugin's remote_write receiver as collectors reach it.
	IngestURL string
	// MetricsURL and MetricsUsername describe the optional metrics backend.
	MetricsURL      string
	MetricsUsername string
}

// Metric names produced by the generated snmp_exporter modules. They all
// carry the cfm_ prefix so the inventory remote_write can keep just these.
const (
	MetricSysDescr     = "cfm_sysDescr"
	MetricSysObjectID  = "cfm_sysObjectID"
	MetricSysUpTime    = "cfm_sysUpTime"
	MetricSysContact   = "cfm_sysContact"
	MetricSysName      = "cfm_sysName"
	MetricSysLocation  = "cfm_sysLocation"
	MetricLLDPLocPort  = "cfm_lldpLocPortId"
	MetricLLDPChassis  = "cfm_lldpRemChassisId"
	MetricLLDPPort     = "cfm_lldpRemPortId"
	MetricLLDPSysName  = "cfm_lldpRemSysName"
	MetricLLDPManAddr  = "cfm_lldpRemManAddrIfSubtype"
	MetricIfName       = "cfm_ifName"
	MetricCDPAddress   = "cfm_cdpCacheAddress"
	MetricCDPDeviceID  = "cfm_cdpCacheDeviceId"
	MetricCDPPort      = "cfm_cdpCacheDevicePort"
	MetricCDPPlatform  = "cfm_cdpCachePlatform"
	LabelAddress       = "cfm_address"
	LabelScan          = "cfm_scan"
	LabelOrigin        = "cfm_origin"
	moduleSystem       = "cfm_system"
	moduleNeighbors    = "cfm_neighbors"
	collectorIDEnvName = "FLEET_COLLECTOR_ID"
	metricsKeyEnvName  = "FLEET_RW_API_KEY"
)

// systemModule polls the scalars of the SNMPv2-MIB system group with one GET.
const systemModule = `  cfm_system:
    get:
      - 1.3.6.1.2.1.1.1.0
      - 1.3.6.1.2.1.1.2.0
      - 1.3.6.1.2.1.1.3.0
      - 1.3.6.1.2.1.1.4.0
      - 1.3.6.1.2.1.1.5.0
      - 1.3.6.1.2.1.1.6.0
    metrics:
      - name: cfm_sysDescr
        oid: 1.3.6.1.2.1.1.1
        type: DisplayString
        help: Textual description of the device (SNMPv2-MIB sysDescr).
      - name: cfm_sysObjectID
        oid: 1.3.6.1.2.1.1.2
        type: DisplayString
        help: Vendor object identifier of the device (SNMPv2-MIB sysObjectID).
      - name: cfm_sysUpTime
        oid: 1.3.6.1.2.1.1.3
        type: gauge
        help: Time since the SNMP agent started, in hundredths of a second (SNMPv2-MIB sysUpTime).
      - name: cfm_sysContact
        oid: 1.3.6.1.2.1.1.4
        type: DisplayString
        help: Contact person for the device (SNMPv2-MIB sysContact).
      - name: cfm_sysName
        oid: 1.3.6.1.2.1.1.5
        type: DisplayString
        help: Administratively assigned name of the device (SNMPv2-MIB sysName).
      - name: cfm_sysLocation
        oid: 1.3.6.1.2.1.1.6
        type: DisplayString
        help: Physical location of the device (SNMPv2-MIB sysLocation).
`

// neighborsModule walks the LLDP-MIB and CISCO-CDP-MIB neighbor tables plus
// ifName, which names the local port of CDP entries.
const neighborsModule = `  cfm_neighbors:
    walk:
      - 1.0.8802.1.1.2.1.3.7.1.3
      - 1.0.8802.1.1.2.1.4.1.1.5
      - 1.0.8802.1.1.2.1.4.1.1.7
      - 1.0.8802.1.1.2.1.4.1.1.9
      - 1.0.8802.1.1.2.1.4.2.1.3
      - 1.3.6.1.2.1.31.1.1.1.1
      - 1.3.6.1.4.1.9.9.23.1.2.1.1.4
      - 1.3.6.1.4.1.9.9.23.1.2.1.1.6
      - 1.3.6.1.4.1.9.9.23.1.2.1.1.7
      - 1.3.6.1.4.1.9.9.23.1.2.1.1.8
    metrics:
      - name: cfm_lldpLocPortId
        oid: 1.0.8802.1.1.2.1.3.7.1.3
        type: DisplayString
        help: Identifier of a local port (LLDP-MIB lldpLocPortId).
        indexes:
          - labelname: lldpLocPortNum
            type: gauge
      - name: cfm_lldpRemChassisId
        oid: 1.0.8802.1.1.2.1.4.1.1.5
        type: OctetString
        help: Chassis identifier of an LLDP neighbor (LLDP-MIB lldpRemChassisId).
        indexes:
          - labelname: lldpRemTimeMark
            type: gauge
          - labelname: lldpRemLocalPortNum
            type: gauge
          - labelname: lldpRemIndex
            type: gauge
      - name: cfm_lldpRemPortId
        oid: 1.0.8802.1.1.2.1.4.1.1.7
        type: DisplayString
        help: Port identifier of an LLDP neighbor (LLDP-MIB lldpRemPortId).
        indexes:
          - labelname: lldpRemTimeMark
            type: gauge
          - labelname: lldpRemLocalPortNum
            type: gauge
          - labelname: lldpRemIndex
            type: gauge
      - name: cfm_lldpRemSysName
        oid: 1.0.8802.1.1.2.1.4.1.1.9
        type: DisplayString
        help: System name of an LLDP neighbor (LLDP-MIB lldpRemSysName).
        indexes:
          - labelname: lldpRemTimeMark
            type: gauge
          - labelname: lldpRemLocalPortNum
            type: gauge
          - labelname: lldpRemIndex
            type: gauge
      - name: cfm_lldpRemManAddrIfSubtype
        oid: 1.0.8802.1.1.2.1.4.2.1.3
        type: gauge
        help: Management address of an LLDP neighbor, carried in the index (LLDP-MIB lldpRemManAddrTable).
        indexes:
          - labelname: lldpRemTimeMark
            type: gauge
          - labelname: lldpRemLocalPortNum
            type: gauge
          - labelname: lldpRemIndex
            type: gauge
          - labelname: lldpRemManAddrSubtype
            type: gauge
          - labelname: lldpRemManAddr
            type: OctetString
      - name: cfm_ifName
        oid: 1.3.6.1.2.1.31.1.1.1.1
        type: DisplayString
        help: Name of an interface (IF-MIB ifName).
        indexes:
          - labelname: ifIndex
            type: gauge
      - name: cfm_cdpCacheAddress
        oid: 1.3.6.1.4.1.9.9.23.1.2.1.1.4
        type: OctetString
        help: Address of a CDP neighbor (CISCO-CDP-MIB cdpCacheAddress).
        indexes:
          - labelname: cdpCacheIfIndex
            type: gauge
          - labelname: cdpCacheDeviceIndex
            type: gauge
      - name: cfm_cdpCacheDeviceId
        oid: 1.3.6.1.4.1.9.9.23.1.2.1.1.6
        type: DisplayString
        help: Device identifier of a CDP neighbor (CISCO-CDP-MIB cdpCacheDeviceId).
        indexes:
          - labelname: cdpCacheIfIndex
            type: gauge
          - labelname: cdpCacheDeviceIndex
            type: gauge
      - name: cfm_cdpCacheDevicePort
        oid: 1.3.6.1.4.1.9.9.23.1.2.1.1.7
        type: DisplayString
        help: Port of a CDP neighbor (CISCO-CDP-MIB cdpCacheDevicePort).
        indexes:
          - labelname: cdpCacheIfIndex
            type: gauge
          - labelname: cdpCacheDeviceIndex
            type: gauge
      - name: cfm_cdpCachePlatform
        oid: 1.3.6.1.4.1.9.9.23.1.2.1.1.8
        type: DisplayString
        help: Platform of a CDP neighbor (CISCO-CDP-MIB cdpCachePlatform).
        indexes:
          - labelname: cdpCacheIfIndex
            type: gauge
          - labelname: cdpCacheDeviceIndex
            type: gauge
`

// authYAML returns the snmp_exporter auths section with %q placeholders and
// the environment variables that fill them, in order.
func authYAML(c *ScanConfig) (string, []string) {
	if c.Version == Version3 {
		y := "auths:\n  cfm:\n    version: 3\n    username: %q\n    security_level: " + c.SecurityLevel + "\n"
		envs := []string{c.UsernameEnv}
		if c.SecurityLevel != "noAuthNoPriv" {
			y += "    auth_protocol: " + c.AuthProtocol + "\n    password: %q\n"
			envs = append(envs, c.AuthPasswordEnv)
		}
		if c.SecurityLevel == "authPriv" {
			y += "    priv_protocol: " + c.PrivProtocol + "\n    priv_password: %q\n"
			envs = append(envs, c.PrivPasswordEnv)
		}
		return y, envs
	}
	return "auths:\n  cfm:\n    version: 2\n    community: %q\n", []string{c.CommunityEnv}
}

func targetAddress(addr string, port int) string {
	if a, err := netip.ParseAddr(addr); err == nil && a.Is6() {
		return "[" + a.String() + "]:" + strconv.Itoa(port)
	}
	return addr + ":" + strconv.Itoa(port)
}

func targetName(addr string) string {
	r := strings.NewReplacer(".", "_", ":", "_")
	return "t_" + r.Replace(addr)
}

// scrapeTimeout leaves room for two modules timing out on a silent address
// while staying below the interval.
func scrapeTimeout(c *ScanConfig) string {
	to, _ := time.ParseDuration(c.Timeout)
	d := 4*to + 10*time.Second
	if iv := c.IntervalDuration(); d >= iv {
		d = iv - time.Second
	}
	return d.String()
}

// GeneratePipeline renders the Alloy pipeline for a scan. targets are the
// expanded range addresses; learned are addresses added from neighbor tables.
func GeneratePipeline(scanID int64, c *ScanConfig, targets, learned []string, ep Endpoints) string {
	var b strings.Builder
	envNotes := []string{}
	authY, authEnvs := authYAML(c)
	for _, e := range authEnvs {
		envNotes = append(envNotes, e+": SNMP credential, resolved on the collector.")
	}
	if c.TokenEnv != "" {
		envNotes = append(envNotes, c.TokenEnv+": Grafana service account token used to report results to CollectorFleetManager.")
	}
	envNotes = append(envNotes, collectorIDEnvName+": identifier of this collector; must equal the id in its remotecfg block.")
	if c.SendMetrics && ep.MetricsURL != "" && ep.MetricsUsername != "" {
		envNotes = append(envNotes, metricsKeyEnvName+": password for the metrics endpoint.")
	}

	fmt.Fprintf(&b, "// Generated by CollectorFleetManager for the network discovery %q.\n", c.Name)
	b.WriteString("// Do not edit: the pipeline is rewritten whenever the discovery is saved or learns new neighbors.\n")
	if c.Description != "" {
		for _, l := range strings.Split(c.Description, "\n") {
			b.WriteString("// " + strings.TrimSpace(l) + "\n")
		}
	}
	b.WriteString("//\n// Each collector that runs it needs these environment variables:\n")
	for _, n := range envNotes {
		b.WriteString("//   * " + n + "\n")
	}
	fmt.Fprintf(&b, "//\n// Targets: %d from address ranges, %d learned from neighbor tables.\n\n", len(targets), len(learned))

	modules := moduleSystem
	yaml := authY + "modules:\n" + systemModule
	if c.Neighbors {
		modules += "," + moduleNeighbors
		yaml += neighborsModule
	}
	args := make([]string, 0, len(authEnvs)+1)
	args = append(args, strconv.Quote(yaml))
	for _, e := range authEnvs {
		args = append(args, fmt.Sprintf("sys.env(%q)", e))
	}

	b.WriteString("// SNMP polling. Silent addresses time out quickly and produce no data.\n")
	b.WriteString("prometheus.exporter.snmp \"discovery\" {\n")
	fmt.Fprintf(&b, "  config = string.format(\n    %s,\n  )\n\n", strings.Join(args, ",\n    "))
	fmt.Fprintf(&b, "  walk_param \"cfm\" {\n    timeout = %q\n    retries = 0\n  }\n\n", c.Timeout)
	b.WriteString("  targets = [\n")
	writeTarget := func(addr, origin string) {
		fmt.Fprintf(&b, "    {\"name\" = %q, \"address\" = %q, \"module\" = %q, \"auth\" = \"cfm\", \"walk_params\" = \"cfm\", %q = %q, %q = %q, %q = %q},\n",
			targetName(addr), targetAddress(addr, c.Port), modules, LabelAddress, addr, LabelScan, strconv.FormatInt(scanID, 10), LabelOrigin, origin)
	}
	for _, a := range targets {
		writeTarget(a, "range")
	}
	for _, a := range learned {
		writeTarget(a, "neighbor")
	}
	b.WriteString("  ]\n}\n\n")

	job := JobPrefix + c.Name
	fmt.Fprintf(&b, `// Give every target the same job so the results are easy to find.
discovery.relabel "discovery" {
  targets = prometheus.exporter.snmp.discovery.targets

  rule {
    target_label = "job"
    replacement  = %q
  }
}

`, job)

	forward := []string{"prometheus.remote_write.inventory.receiver"}
	sendMetrics := c.SendMetrics && ep.MetricsURL != ""
	if sendMetrics {
		forward = append(forward, "prometheus.remote_write.metrics.receiver")
	}
	fmt.Fprintf(&b, `prometheus.scrape "discovery" {
  targets         = discovery.relabel.discovery.output
  scrape_interval = %q
  scrape_timeout  = %q
  forward_to      = [%s]
}

`, c.Interval, scrapeTimeout(c), strings.Join(forward, ", "))

	auth := ""
	if c.TokenEnv != "" {
		auth = fmt.Sprintf("\n    authorization {\n      type        = \"Bearer\"\n      credentials = sys.env(%q)\n    }\n", c.TokenEnv)
	}
	fmt.Fprintf(&b, `// Device facts go to CollectorFleetManager, which keeps the inventory.
prometheus.remote_write "inventory" {
  endpoint {
    url = %q
%s
    write_relabel_config {
      source_labels = ["__name__"]
      regex         = "cfm_.*"
      action        = "keep"
    }
  }

  external_labels = {"collector_id" = sys.env(%q)}
}
`, ep.IngestURL, auth, collectorIDEnvName)

	if sendMetrics {
		mauth := ""
		if ep.MetricsUsername != "" {
			mauth = fmt.Sprintf("\n    basic_auth {\n      username = %q\n      password = sys.env(%q)\n    }\n", ep.MetricsUsername, metricsKeyEnvName)
		}
		fmt.Fprintf(&b, `
// Device metrics (uptime and the facts above) for dashboards.
prometheus.remote_write "metrics" {
  endpoint {
    url = %q
%s  }

  external_labels = {"collector_id" = sys.env(%q)}
}
`, ep.MetricsURL, mauth, collectorIDEnvName)
	}
	return b.String()
}
