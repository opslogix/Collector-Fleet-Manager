# Protocol definitions

| Path | Source | License |
| --- | --- | --- |
| `collector/v2`, `pipeline/v1`, `pipeline/v2` | [grafana/fleet-management-api](https://github.com/grafana/fleet-management-api) `api/` at commit `e82287fda2c08b23215edc8f44253aed346e9d03`, unmodified except for removing the `go_package` option | Apache-2.0, Copyright Grafana Labs (see `LICENSE`) |
| `collector/v1` | The `collector.v1` files of [grafana/fleet-management-api](https://github.com/grafana/fleet-management-api) (commit above) and [grafana/alloy-remote-config](https://github.com/grafana/alloy-remote-config) (commit `39a09f328602f1f9fabf7bb54130e76d9ecd5ce0`), merged into one file so a single `CollectorService` serves both. The changes are described in the file header. | Apache-2.0, Copyright Grafana Labs (see `LICENSE`) |
| `collectorfleetmanager/v1` | Written for CollectorFleetManager | Apache-2.0, Copyright Opslogix |

`go_package` options are set by buf managed mode in `buf.gen.yaml`.
