# CollectorFleetManager

Fleet Management for Grafana OSS. CollectorFleetManager is a Grafana app plugin that keeps an
inventory of your [Grafana Alloy](https://grafana.com/docs/alloy/latest/) collectors and configures
them remotely with configuration pipelines, the way Grafana Cloud Fleet Management does. On top of
that it shows which hosts your collectors scrape and keeps an inventory of your SNMP network devices.

![Fleet Management overview: collector health, versions, operating systems and pipeline counts](docs/images/fleet-overview.png)

The plugin adds four sections under **Connections > CollectorFleetManager**:

| Section                                | What it does                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [Fleet Management](#fleet-management)  | Overview of fleet health, the collector Inventory, Remote configuration pipelines and API access.      |
| [Discovered hosts](#discovered-hosts)  | The hosts behind the targets your collectors scrape, and whether a collector of your own runs on them. |
| [Network devices](#network-devices)    | SNMP discovery of switches, routers and firewalls, with their LLDP/CDP neighbors.                      |
| [Configuration](#plugin-configuration) | Data sources, endpoints, health thresholds and limits.                                                 |

Under the hood the plugin backend is a remote configuration server. It implements the public Fleet
Management API (`collector.v1`, `collector.v2`, `pipeline.v1`, `pipeline.v2`) and Alloy's
`remotecfg` protocol, so Alloy, the Fleet Management Terraform provider and API scripts can point at
your own Grafana instead of Grafana Cloud. Data is stored in an embedded SQLite database, one file
per Grafana organization.

## Requirements

- Grafana 13.2 or later.
- Grafana Alloy 1.5 or later on the collectors.
- Optional: a Prometheus-compatible database and Loki, for collector health, logs and Discovered
  hosts.

## Install

There are no published releases yet, so build the plugin from source, which needs Node.js, Go and
[mage](https://magefile.org), and copy the `dist/` folder to Grafana's plugin directory:

```sh
npm install && npm run build && mage -v build:linux
sudo cp -r dist /var/lib/grafana/plugins/opslogix-collectorfleetmanager-app
```

The plugin is unsigned, so allow it in `grafana.ini`. To show its sections under **Connections**,
like Grafana Cloud, add the `navigation.app_sections` entry as well:

```ini
[plugins]
allow_loading_unsigned_plugins = opslogix-collectorfleetmanager-app

[navigation.app_sections]
opslogix-collectorfleetmanager-app = connections 50
```

Restart Grafana, then enable the plugin under **Administration > Plugins > CollectorFleetManager**
and fill in its [configuration](#plugin-configuration).

## Fleet Management

### Connect a collector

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

The collector registers itself and appears in the **Inventory**. Open a collector to see its health,
logs, alerts and attributes, and the configuration it receives from its pipelines.

![A collector's detail drawer showing the configuration it receives](docs/images/collector-detail.png)

### Configure pipelines

A configuration pipeline is a piece of Alloy configuration plus attribute matchers such as
`env="production"` or `collector.os=~"linux|darwin"`. Each collector receives every enabled pipeline
whose matchers all match its attributes. A collector's attributes are its local attributes (from the
`remotecfg` block, plus `collector.os` and `collector.version` set by Alloy), its remote attributes
(edited in the Inventory), and the reserved `collector.ID`.

Create pipelines from scratch or from one of the 21 built-in templates. Every change is kept in the
pipeline history, where you can compare versions and restore an older one.

![The list of configuration pipelines with their matchers](docs/images/remote-configuration.png)

Each pipeline is delivered as a custom component, so its components appear in Alloy as
`/remotecfg/<pipeline>.default/<component>`.

## Discovered hosts

**Discovered hosts** lists the machines and devices behind the targets your collectors scrape,
similar to the discovered computers view in SCOM. It reads the `up` series from the metrics data
source set on the plugin configuration page and groups targets by host. The collectors' own
`job="integrations/alloy"` series and network discovery polls are left out. The host name comes from
a `hostname`, `host` or `node` label when there is one, otherwise from `instance` without its scheme,
port and path.

![Discovered hosts grouped by host, with the collector that scrapes them](docs/images/discovered-hosts.png)

Each host gets a status:

| Status    | Meaning                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Managed   | A collector in the Inventory runs on the host. It is matched by collector ID, a host-name attribute, or the `instance` of the collector's self-monitoring metrics. |
| Unmanaged | Other collectors see the host from the outside, but none runs on it. Network devices and managed databases are always in this group.                               |
| Unknown   | Only an IP address (or no name) is known, so the host cannot be matched reliably.                                                                                  |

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

**Network devices** keeps an inventory of switches, routers, firewalls and other SNMP devices.

![The network device inventory with vendor, type, status and how each device was found](docs/images/network-devices.png)

You define a **discovery**: address ranges, the collectors that scan them, and SNMP v2c or v3
credentials. The plugin turns it into a remote configuration pipeline (`network_discovery_<name>`)
with Alloy's `prometheus.exporter.snmp`. The collector polls every address for the SNMPv2-MIB system
group and, optionally, the LLDP and CDP neighbor tables, and sends the answers with
`prometheus.remote_write` to the plugin's `/network/write` endpoint. The plugin stores the devices in
its own database, so no metrics backend is needed.

![A discovery with its ranges, collector, target and device counts](docs/images/network-discoveries.png)

- **Devices** shows each device's vendor (from `sysObjectID`), type, model, location, uptime,
  status (responding, not responding, neighbor only) and first/last seen. Mark devices
  **acknowledged** or **ignored**, or forget them. Open a device to see all its details and
  neighbors.
- **Neighbors** lists every LLDP/CDP link: which port connects to which device.
- **Follow neighbors** makes a discovery recursive: management addresses that neighbors report are
  added as targets (private addresses only, unless you set ranges to follow; at most 256 by default).

![A device's details and its LLDP and CDP neighbors](docs/images/network-device-detail.png)

![All neighbor links found across the network](docs/images/network-neighbors.png)

Credentials are never stored in Grafana. The pipeline reads them from environment variables on the
collector, `SNMP_COMMUNITY` by default (v3: `SNMP_USERNAME`, `SNMP_AUTH_PASSWORD`,
`SNMP_PRIV_PASSWORD`). Results are sent with the `FLEET_API_TOKEN` the collector already uses for
`remotecfg`; a Viewer service account token is enough. A discovery must have matchers, because every
matching collector polls all its addresses. At most 1024 addresses fit in one discovery.

## Plugin configuration

Open **Administration > Plugins > CollectorFleetManager** to set:

| Setting                                  | Purpose                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Metrics / Logs data source               | Powers the collector health, resources and logs views, and Discovered hosts.                                                               |
| Metrics remote_write URL / Logs push URL | Destinations for the generated self-monitoring pipelines.                                                                                  |
| Public Grafana URL                       | The URL shown in `remotecfg` snippets and used by network discovery pipelines to report back, if collectors reach Grafana by another name. |
| Health thresholds                        | When a silent collector turns to warning, becomes inactive, and is deleted.                                                                |
| Limits                                   | Maximum pipelines and collectors.                                                                                                          |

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
collectors (`alloy-prod-1`, `alloy-dev-1`) that register on start-up. Grafana runs at
http://localhost:3000 with anonymous admin access.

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

Discovered hosts stays empty until a collector scrapes something. Roll out a pipeline that scrapes,
for example, `prometheus:9090`, `loki:3100` and `grafana:3000` and adds the `collector_id` label as
shown [above](#discovered-hosts).

Protobuf code is generated from `proto/` with [buf](https://buf.build):

```sh
buf generate                              # Go: pkg/gen
buf generate --template buf.gen.ts.yaml   # TypeScript: src/gen
```

Run the tests with `go test ./pkg/...` and `npm run test:ci`.

The screenshots in this README come from the dev stack. With the discovery and the scrape pipeline
above in place, retake them with `npm run screenshots` (uses the installed Google Chrome).

When you deploy a new build to a Grafana server, raise `version` in `package.json` first (for example
with `npm version patch --no-git-tag-version`). Browsers load the plugin's `module.js` with the plugin
version as its cache key, so a build that keeps the old version can stay hidden behind the browser
cache for up to an hour. Lazy-loaded chunks already carry a content hash and need nothing extra.

## Contributing

`develop` is the default branch. Branch from it and open pull requests against it; CI builds,
lints and tests every pull request and runs the end-to-end tests against several Grafana versions.
`main` is protected and only changes through pull requests from `develop` with passing checks.
Pushing a `v*` tag builds the plugin and creates a draft GitHub release with the plugin archive and
the matching `CHANGELOG.md` section as release notes.

## Relationship to Grafana Cloud

CollectorFleetManager is an independent, open-source implementation. It follows the publicly documented
Fleet Management API and Alloy's open-source `remotecfg` protocol so that tooling works against both.
It is not affiliated with or endorsed by Grafana Labs.

### Differences from Grafana Cloud Fleet Management

- **Added:** Discovered hosts and Network devices are not part of Grafana Cloud Fleet Management.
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
- **Signing:** the plugin is unsigned; see [Install](#install).
- **Look:** the screens follow the same layout so the workflow is familiar, but the wording, logo,
  icons and colours are CollectorFleetManager's own.

## License

CollectorFleetManager is licensed under the [GNU Affero General Public License v3.0](LICENSE).
The files under [`proto/`](proto/) that come from Grafana Labs keep their original Apache-2.0
license; see [`proto/LICENSE`](proto/LICENSE) and [`proto/NOTICE.md`](proto/NOTICE.md).
