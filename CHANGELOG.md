# Changelog

## 1.2.0 (Unreleased)

- Network devices: SNMP discovery through generated pipelines, a device inventory with vendor, type
  and model, acknowledge/ignore, LLDP/CDP neighbors, and recursive discovery that follows neighbors.
- Discovered hosts and Network devices are sections of their own in the navigation, next to
  Fleet Management and Configuration.

## 1.1.0

- Discovered hosts: hosts behind the targets collectors scrape, marked managed, unmanaged or unknown.
- Built-in templates label every metric with `collector_id` (via `external_labels`), and the Kubernetes
  template adds a `node` label to pod and cAdvisor targets.

## 1.0.0

Initial release.
