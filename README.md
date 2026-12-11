# CollectorFleetManager

Fleet Management for Grafana OSS. CollectorFleetManager is a Grafana app plugin that lets you keep an
inventory of your [Grafana Alloy](https://grafana.com/docs/alloy/latest/) collectors and remotely
configure them with configuration pipelines, the way Grafana Cloud Fleet Management does.

The plugin has two halves:

- **A remote configuration server** in the plugin backend. It implements the public Fleet
  Management API (`collector.v1`, `collector.v2`, `pipeline.v1`, `pipeline.v2`) and Alloy's
  `remotecfg` protocol, so Alloy, the Fleet Management Terraform provider and API scripts can point
  at your own Grafana instead. The UI's extra calls live in a separate `collectorfleetmanager.v1`
  service.
- **The Fleet Management UI** under Connections: Overview, Inventory, Remote configuration, and API.

Data is stored in an embedded SQLite database (one file per Grafana organization).

## Requirements

- Grafana 13.2 or later.
- Grafana Alloy 1.5 or later on the collectors.
- Optional: a Prometheus-compatible database and Loki for collector health metrics and logs.

## Connect a collector

1. In Grafana, create a service account with the **Viewer** role and add a token.
2. Add a `remotecfg` block to the collector's Alloy configuration:

```alloy
remotecfg {
	url            = "https://grafana.example.com/api/plugins/opslogix-collectorfleetmanager-app/resources"
	id             = constants.hostname
	attributes     = {"env" = "production"}
	poll_frequency = "1m"

	authorization {
		type        = "Bearer"
		credentials = sys.env("FLEET_API_TOKEN")
	}
}
```

3. Set `FLEET_API_TOKEN` to the token and `FLEET_COLLECTOR_ID` to the same value as `id`
   (the generated self-monitoring pipelines use it as the `collector_id` label).

The collector registers itself and appears in **Connections > Fleet Management > Inventory**.

## Configure pipelines

A configuration pipeline is a piece of Alloy configuration plus attribute matchers such as
`env="production"` or `collector.os=~"linux|darwin"`. Each collector receives every enabled pipeline
whose matchers all match its attributes. A collector's attributes are its local attributes (from the
`remotecfg` block, plus `collector.os` and `collector.version` set by Alloy), its remote attributes
(edited in the Inventory), and the reserved `collector.ID`.

Each pipeline is delivered as a custom component, so its components appear in Alloy as
`/remotecfg/<pipeline>.default/<component>`.

## Discovered hosts

The **Discovered hosts** section lists the machines and devices behind the targets your collectors
scrape, similar to the discovered computers view in SCOM. It reads the `up` series from the metrics
data source set on the plugin configuration page (the collectors' own `job="integrations/alloy"`
series and network discovery polls are left out) and groups targets by host. The host name comes from a `hostname`, `host` or
`node` label when there is one, otherwise from `instance` without its scheme, port and path.

Each host gets a status:

| Status | Meaning |
| --- | --- |
| Managed | A collector in the Inventory runs on the host. It is matched by collector ID, a host-name attribute, or the `instance` of the collector's self-monitoring metrics. |
| Unmanaged | Other collectors see the host from the outside, but none runs on it. Network devices and managed databases are always in this group. |
| Unknown | Only an IP address (or no name) is known, so the host cannot be matched reliably. |

To show which collector found a target, every series needs a `collector_id` label. The built-in
templates add it through `external_labels` on their `prometheus.remote_write` block. In pipelines
you write yourself, add the same line:

```alloy
prometheus.remote_write "default" {
	endpoint {
		url = "http://prometheus:9090/api/v1/write"
	}

	external_labels = {"collector_id" = sys.env("FLEET_COLLECTOR_ID")}
}
```

## Network devices

The **Network devices** section keeps an inventory of switches, routers, firewalls and other SNMP
devices. You define a **discovery**: address ranges, the collector(s) that scan them, and SNMP v2c
or v3 credentials. The plugin turns it into a remote configuration pipeline
(`network_discovery_<name>`) with Alloy's `prometheus.exporter.snmp`. The collector polls every
address for the SNMPv2-MIB system group and, optionally, the LLDP and CDP neighbor tables, and sends
the answers with `prometheus.remote_write` to the plugin's `/network/write` endpoint. The plugin
stores the devices in its own database; no metrics backend is needed.

- **Devices** shows each device's vendor (from `sysObjectID`), type, model, location, uptime,
  status (responding, not responding, neighbor only) and first/last seen. Mark devices
  **acknowledged** or **ignored**, or forget them.
- **Neighbors** lists every LLDP/CDP link: which port connects to which device.
- **Follow neighbors** makes a discovery recursive: management addresses that neighbors report are
  added as targets (private addresses only, unless you set ranges to follow; at most 256 by default).

Credentials are never stored in Grafana. The pipeline reads them from environment variables on the
collector, `SNMP_COMMUNITY` by default (v3: `SNMP_USERNAME`, `SNMP_AUTH_PASSWORD`,
`SNMP_PRIV_PASSWORD`). Results are sent with the `FLEET_API_TOKEN` the collector already uses for
`remotecfg`; a Viewer service account token is enough. A discovery must have matchers, because every
matching collector polls all its addresses. At most 1024 addresses fit in one discovery.

## Plugin configuration

Open **Administration > Plugins > CollectorFleetManager** to set:

| Setting | Purpose |
| --- | --- |
| Metrics / Logs data source | Powers the collector health, resources and logs views, and the Discovered hosts tab. |
| Metrics remote_write URL / Logs push URL | Destinations for the generated self-monitoring pipelines. |
| Public Grafana URL | The URL shown in `remotecfg` snippets and used by network discovery pipelines to report back, if collectors reach Grafana by another name. |
| Health thresholds | When a silent collector turns to warning, becomes inactive, and is deleted. |
| Limits | Maximum pipelines and collectors. |

To show Fleet Management under **Connections**, add this to `grafana.ini`:

```ini
[navigation.app_sections]
opslogix-collectorfleetmanager-app = connections 50
```

## API

The API is served at `<grafana>/api/plugins/opslogix-collectorfleetmanager-app/resources` and accepts
connect-RPC with JSON or protobuf. Authenticate with a Grafana service account token. Reads need the
Viewer role and writes need Editor. Example:

```sh
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}' \
  https://grafana.example.com/api/plugins/opslogix-collectorfleetmanager-app/resources/pipeline.v1.PipelineService/ListPipelines
```

The API definitions are in [`proto/`](proto/). The public API files are Grafana Labs' Apache-2.0
definitions from [grafana/fleet-management-api](https://github.com/grafana/fleet-management-api) and
[grafana/alloy-remote-config](https://github.com/grafana/alloy-remote-config); see
[`proto/NOTICE.md`](proto/NOTICE.md) for sources and changes.

## Development

```sh
npm install
npm run dev               # frontend in watch mode
mage -v build:linux       # backend
docker compose up --build # Grafana, Prometheus, Loki and two Alloy collectors
```

The dev stack provisions the plugin with data sources and self-monitoring endpoints, and starts two
collectors (`alloy-prod-1`, `alloy-dev-1`) that register on start-up.

To try network discovery, build the SNMP simulator and start the `snmp` profile. It runs three
simulated devices on the `10.250.0.0/16` lab network that `alloy-prod-1` can reach: `core-sw1`
(10.250.0.11) and `access-sw2` (10.250.0.12) are LLDP neighbors, and `fw1` (10.250.1.1) is a CDP
neighbor of `core-sw1` that only a discovery following neighbors finds. Pass a Viewer service
account token so the collector can report:

```sh
npm run snmpsim:build
FLEET_API_TOKEN=<token> docker compose --profile snmp up -d
```

Then create a discovery for `10.250.0.0/24` with matcher `collector.ID="alloy-prod-1"`.

Protobuf code is generated from `proto/` with [buf](https://buf.build):

```sh
buf generate                              # Go: pkg/gen
buf generate --template buf.gen.ts.yaml   # TypeScript: src/gen
```

Run the tests with `go test ./pkg/...` and `npm run test:ci`.

When you deploy a new build to a Grafana server, raise `version` in `package.json` first (for example
with `npm version patch --no-git-tag-version`). Browsers load the plugin's `module.js` with the plugin
version as its cache key, so a build that keeps the old version can stay hidden behind the browser
cache for up to an hour. Lazy-loaded chunks already carry a content hash and need nothing extra.

## Relationship to Grafana Cloud

CollectorFleetManager is an independent, open-source implementation. It follows the publicly documented
Fleet Management API and Alloy's open-source `remotecfg` protocol so that tooling works against both.
It is not affiliated with or endorsed by Grafana Labs.

### Differences from Grafana Cloud Fleet Management

- **Left out:** the Data flow tab, Team access, Instrumentation Hub and the AI assistant. These
  depend on Grafana Cloud services.
- **Templates:** Grafana Cloud's integrations catalog can't be reached from a self-hosted Grafana.
  The pipeline wizard has 21 built-in templates instead, which point at example Prometheus and Loki
  addresses that you replace with your own.
- **Health:** a collector shows a warning when it stops checking in, and an error when it reports
  that a configuration failed to apply. Grafana Cloud derives health from its own telemetry.
- **Config banners:** Alloy 1.10 doesn't report whether it applied a configuration, so the banners
  that compare the server and collector configuration stay quiet with those versions.
- **Grafana version:** Grafana 13.2 or later is required, matching the official plugin template.
- **Signing:** the plugin is unsigned. Allow it in `grafana.ini` with
  `allow_loading_unsigned_plugins = opslogix-collectorfleetmanager-app` under `[plugins]`.
- **Look:** the screens follow the same layout so the workflow is familiar, but the wording, logo,
  icons and colours are CollectorFleetManager's own.

## License

CollectorFleetManager is licensed under the [GNU Affero General Public License v3.0](LICENSE).
The files under [`proto/`](proto/) that come from Grafana Labs keep their original Apache-2.0
license; see [`proto/LICENSE`](proto/LICENSE) and [`proto/NOTICE.md`](proto/NOTICE.md).
