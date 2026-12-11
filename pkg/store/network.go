package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// Network discovery: scan definitions, the device inventory built from what
// the scans find, and the LLDP/CDP neighbors those devices report.
const networkSchema = `
CREATE TABLE IF NOT EXISTS network_scans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  config      TEXT NOT NULL DEFAULT '{}',
  learned     TEXT NOT NULL DEFAULT '[]',
  dirty       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS network_devices (
  address       TEXT PRIMARY KEY,
  sys_name      TEXT NOT NULL DEFAULT '',
  sys_descr     TEXT NOT NULL DEFAULT '',
  sys_object_id TEXT NOT NULL DEFAULT '',
  sys_location  TEXT NOT NULL DEFAULT '',
  sys_contact   TEXT NOT NULL DEFAULT '',
  uptime_secs   REAL NOT NULL DEFAULT 0,
  scan_id       INTEGER NOT NULL DEFAULT 0,
  collector_id  TEXT NOT NULL DEFAULT '',
  found_via     TEXT NOT NULL DEFAULT '',
  snmp_ok       INTEGER NOT NULL DEFAULT 0,
  state         TEXT NOT NULL DEFAULT 'new',
  first_seen    INTEGER NOT NULL,
  last_seen     INTEGER NOT NULL,
  last_polled   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS network_neighbors (
  device_address  TEXT NOT NULL,
  protocol        TEXT NOT NULL,
  local_key       TEXT NOT NULL,
  local_port      TEXT NOT NULL DEFAULT '',
  remote_name     TEXT NOT NULL DEFAULT '',
  remote_port     TEXT NOT NULL DEFAULT '',
  remote_address  TEXT NOT NULL DEFAULT '',
  remote_platform TEXT NOT NULL DEFAULT '',
  remote_chassis  TEXT NOT NULL DEFAULT '',
  last_seen       INTEGER NOT NULL,
  PRIMARY KEY (device_address, protocol, local_key)
);
`

// NetworkScan is a stored discovery definition. Config is the scan's settings
// as JSON (owned by the network package); Learned lists addresses added from
// neighbor tables.
type NetworkScan struct {
	ID        int64
	Name      string
	Config    string
	Learned   []string
	Dirty     bool
	CreatedAt time.Time
	UpdatedAt time.Time
}

const scanCols = `id, name, config, learned, dirty, created_at, updated_at`

func scanNetworkScan(sc interface{ Scan(...any) error }) (*NetworkScan, error) {
	var n NetworkScan
	var learned string
	var dirty int
	var created, updated int64
	if err := sc.Scan(&n.ID, &n.Name, &n.Config, &learned, &dirty, &created, &updated); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	n.Learned = decodeStrings(learned)
	n.Dirty = dirty != 0
	n.CreatedAt = msToTime(created)
	n.UpdatedAt = msToTime(updated)
	return &n, nil
}

func decodeStrings(s string) []string {
	var out []string
	if err := json.Unmarshal([]byte(s), &out); err != nil || out == nil {
		return []string{}
	}
	return out
}

// CreateNetworkScan inserts a scan and sets its ID.
func (s *Store) CreateNetworkScan(ctx context.Context, n *NetworkScan) error {
	now := time.Now().UTC()
	n.CreatedAt, n.UpdatedAt = now, now
	res, err := s.db.ExecContext(ctx, `INSERT INTO network_scans (name, config, learned, dirty, created_at, updated_at) VALUES (?,?,?,?,?,?)`,
		n.Name, n.Config, mustJSON(nonNilStrings(n.Learned)), b2i(n.Dirty), now.UnixMilli(), now.UnixMilli())
	if err != nil {
		if isUnique(err) {
			return ErrAlreadyExists
		}
		return err
	}
	n.ID, err = res.LastInsertId()
	return err
}

// UpdateNetworkScan saves every field of a scan.
func (s *Store) UpdateNetworkScan(ctx context.Context, n *NetworkScan) error {
	n.UpdatedAt = time.Now().UTC()
	res, err := s.db.ExecContext(ctx, `UPDATE network_scans SET name=?, config=?, learned=?, dirty=?, updated_at=? WHERE id=?`,
		n.Name, n.Config, mustJSON(nonNilStrings(n.Learned)), b2i(n.Dirty), n.UpdatedAt.UnixMilli(), n.ID)
	if err != nil {
		if isUnique(err) {
			return ErrAlreadyExists
		}
		return err
	}
	if k, _ := res.RowsAffected(); k == 0 {
		return ErrNotFound
	}
	return nil
}

// GetNetworkScan returns one scan.
func (s *Store) GetNetworkScan(ctx context.Context, id int64) (*NetworkScan, error) {
	return scanNetworkScan(s.db.QueryRowContext(ctx, `SELECT `+scanCols+` FROM network_scans WHERE id=?`, id))
}

// ListNetworkScans returns all scans ordered by name.
func (s *Store) ListNetworkScans(ctx context.Context) ([]*NetworkScan, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+scanCols+` FROM network_scans ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []*NetworkScan
	for rows.Next() {
		n, err := scanNetworkScan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// DeleteNetworkScan removes a scan. Devices it found stay in the inventory.
func (s *Store) DeleteNetworkScan(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM network_scans WHERE id=?`, id)
	if err != nil {
		return err
	}
	if k, _ := res.RowsAffected(); k == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------------------------------------------------------------------------
// Devices

// Device states set by users.
const (
	DeviceStateNew          = "new"
	DeviceStateAcknowledged = "acknowledged"
	DeviceStateIgnored      = "ignored"
)

// NetworkDevice is one entry of the device inventory, keyed by management address.
type NetworkDevice struct {
	Address     string
	SysName     string
	SysDescr    string
	SysObjectID string
	SysLocation string
	SysContact  string
	UptimeSecs  float64
	ScanID      int64
	CollectorID string
	FoundVia    string // "scan", "lldp" or "cdp"
	SNMPOK      bool   // answered SNMP at least once
	State       string
	FirstSeen   time.Time
	LastSeen    time.Time
	LastPolled  time.Time // last time SNMP data arrived
}

const deviceCols = `address, sys_name, sys_descr, sys_object_id, sys_location, sys_contact, uptime_secs, scan_id, collector_id, found_via, snmp_ok, state, first_seen, last_seen, last_polled`

func scanDevice(sc interface{ Scan(...any) error }) (*NetworkDevice, error) {
	var d NetworkDevice
	var ok int
	var first, last, polled int64
	if err := sc.Scan(&d.Address, &d.SysName, &d.SysDescr, &d.SysObjectID, &d.SysLocation, &d.SysContact, &d.UptimeSecs,
		&d.ScanID, &d.CollectorID, &d.FoundVia, &ok, &d.State, &first, &last, &polled); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	d.SNMPOK = ok != 0
	d.FirstSeen, d.LastSeen, d.LastPolled = msToTime(first), msToTime(last), msToTime(polled)
	return &d, nil
}

// GetNetworkDevice returns one device.
func (s *Store) GetNetworkDevice(ctx context.Context, address string) (*NetworkDevice, error) {
	return scanDevice(s.db.QueryRowContext(ctx, `SELECT `+deviceCols+` FROM network_devices WHERE address=?`, address))
}

// ListNetworkDevices returns the whole inventory.
func (s *Store) ListNetworkDevices(ctx context.Context) ([]*NetworkDevice, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+deviceCols+` FROM network_devices ORDER BY address`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []*NetworkDevice
	for rows.Next() {
		d, err := scanDevice(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// DevicePoll is what one SNMP poll reported about a device. Empty fields keep
// their stored value, so data split over several remote_write requests merges.
type DevicePoll struct {
	Address     string
	SysName     string
	SysDescr    string
	SysObjectID string
	SysLocation string
	SysContact  string
	UptimeSecs  *float64
	ScanID      int64
	CollectorID string
	At          time.Time
}

// RecordDevicePoll inserts or updates a device that answered SNMP.
func (s *Store) RecordDevicePoll(ctx context.Context, p DevicePoll) error {
	at := p.At.UnixMilli()
	uptime, hasUptime := 0.0, 0
	if p.UptimeSecs != nil {
		uptime, hasUptime = *p.UptimeSecs, 1
	}
	_, err := s.db.ExecContext(ctx, `
INSERT INTO network_devices (address, sys_name, sys_descr, sys_object_id, sys_location, sys_contact, uptime_secs,
  scan_id, collector_id, found_via, snmp_ok, state, first_seen, last_seen, last_polled)
VALUES (?,?,?,?,?,?,?,?,?,'',1,'new',?,?,?)
ON CONFLICT(address) DO UPDATE SET
  sys_name      = CASE WHEN excluded.sys_name      != '' THEN excluded.sys_name      ELSE sys_name END,
  sys_descr     = CASE WHEN excluded.sys_descr     != '' THEN excluded.sys_descr     ELSE sys_descr END,
  sys_object_id = CASE WHEN excluded.sys_object_id != '' THEN excluded.sys_object_id ELSE sys_object_id END,
  sys_location  = CASE WHEN excluded.sys_location  != '' THEN excluded.sys_location  ELSE sys_location END,
  sys_contact   = CASE WHEN excluded.sys_contact   != '' THEN excluded.sys_contact   ELSE sys_contact END,
  uptime_secs   = CASE WHEN ? = 1 THEN excluded.uptime_secs ELSE uptime_secs END,
  scan_id       = CASE WHEN excluded.scan_id != 0 THEN excluded.scan_id ELSE scan_id END,
  collector_id  = CASE WHEN excluded.collector_id != '' THEN excluded.collector_id ELSE collector_id END,
  snmp_ok       = 1,
  last_seen     = MAX(last_seen, excluded.last_seen),
  last_polled   = MAX(last_polled, excluded.last_polled)`,
		p.Address, p.SysName, p.SysDescr, p.SysObjectID, p.SysLocation, p.SysContact, uptime,
		p.ScanID, p.CollectorID, at, at, at, hasUptime)
	return err
}

// RecordNeighborDevice adds a device known only from a neighbor table. An
// existing device just gets its last-seen time and, if it has none, a name.
func (s *Store) RecordNeighborDevice(ctx context.Context, address, name, via string, scanID int64, collectorID string, at time.Time) error {
	ms := at.UnixMilli()
	_, err := s.db.ExecContext(ctx, `
INSERT INTO network_devices (address, sys_name, scan_id, collector_id, found_via, snmp_ok, state, first_seen, last_seen)
VALUES (?,?,?,?,?,0,'new',?,?)
ON CONFLICT(address) DO UPDATE SET
  sys_name  = CASE WHEN sys_name = '' THEN excluded.sys_name ELSE sys_name END,
  last_seen = MAX(last_seen, excluded.last_seen)`,
		address, name, scanID, collectorID, via, ms, ms)
	return err
}

// SetNetworkDeviceState sets the user-chosen state of devices.
func (s *Store) SetNetworkDeviceState(ctx context.Context, addresses []string, state string) (int64, error) {
	if len(addresses) == 0 {
		return 0, nil
	}
	args := []any{state}
	for _, a := range addresses {
		args = append(args, a)
	}
	res, err := s.db.ExecContext(ctx, `UPDATE network_devices SET state=? WHERE address IN (`+placeholders(len(addresses))+`)`, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// DeleteNetworkDevices removes devices and their neighbor entries.
func (s *Store) DeleteNetworkDevices(ctx context.Context, addresses []string) (int64, error) {
	if len(addresses) == 0 {
		return 0, nil
	}
	args := make([]any, len(addresses))
	for i, a := range addresses {
		args[i] = a
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM network_neighbors WHERE device_address IN (`+placeholders(len(addresses))+`)`, args...); err != nil {
		return 0, err
	}
	res, err := s.db.ExecContext(ctx, `DELETE FROM network_devices WHERE address IN (`+placeholders(len(addresses))+`)`, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ---------------------------------------------------------------------------
// Neighbors

// NetworkNeighbor is one entry of a device's LLDP or CDP neighbor table.
type NetworkNeighbor struct {
	DeviceAddress  string
	Protocol       string // "lldp" or "cdp"
	LocalKey       string // table index, unique per device and protocol
	LocalPort      string
	RemoteName     string
	RemotePort     string
	RemoteAddress  string
	RemotePlatform string
	RemoteChassis  string
	LastSeen       time.Time
}

// UpsertNetworkNeighbor saves a neighbor entry. Empty fields keep stored values.
func (s *Store) UpsertNetworkNeighbor(ctx context.Context, n NetworkNeighbor) error {
	_, err := s.db.ExecContext(ctx, `
INSERT INTO network_neighbors (device_address, protocol, local_key, local_port, remote_name, remote_port, remote_address, remote_platform, remote_chassis, last_seen)
VALUES (?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(device_address, protocol, local_key) DO UPDATE SET
  local_port      = CASE WHEN excluded.local_port      != '' THEN excluded.local_port      ELSE local_port END,
  remote_name     = CASE WHEN excluded.remote_name     != '' THEN excluded.remote_name     ELSE remote_name END,
  remote_port     = CASE WHEN excluded.remote_port     != '' THEN excluded.remote_port     ELSE remote_port END,
  remote_address  = CASE WHEN excluded.remote_address  != '' THEN excluded.remote_address  ELSE remote_address END,
  remote_platform = CASE WHEN excluded.remote_platform != '' THEN excluded.remote_platform ELSE remote_platform END,
  remote_chassis  = CASE WHEN excluded.remote_chassis  != '' THEN excluded.remote_chassis  ELSE remote_chassis END,
  last_seen       = MAX(last_seen, excluded.last_seen)`,
		n.DeviceAddress, n.Protocol, n.LocalKey, n.LocalPort, n.RemoteName, n.RemotePort, n.RemoteAddress, n.RemotePlatform, n.RemoteChassis, n.LastSeen.UnixMilli())
	return err
}

// ListNetworkNeighbors returns neighbor entries, for one device or (address "") all.
func (s *Store) ListNetworkNeighbors(ctx context.Context, address string) ([]*NetworkNeighbor, error) {
	q := `SELECT device_address, protocol, local_key, local_port, remote_name, remote_port, remote_address, remote_platform, remote_chassis, last_seen FROM network_neighbors`
	var args []any
	if address != "" {
		q += ` WHERE device_address=?`
		args = append(args, address)
	}
	q += ` ORDER BY device_address, protocol, local_key`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []*NetworkNeighbor
	for rows.Next() {
		var n NetworkNeighbor
		var seen int64
		if err := rows.Scan(&n.DeviceAddress, &n.Protocol, &n.LocalKey, &n.LocalPort, &n.RemoteName, &n.RemotePort,
			&n.RemoteAddress, &n.RemotePlatform, &n.RemoteChassis, &seen); err != nil {
			return nil, err
		}
		n.LastSeen = msToTime(seen)
		out = append(out, &n)
	}
	return out, rows.Err()
}

// PruneNetworkNeighbors drops neighbor entries not reported since cutoff.
func (s *Store) PruneNetworkNeighbors(ctx context.Context, cutoff time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM network_neighbors WHERE last_seen < ?`, cutoff.UnixMilli())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

func nonNilStrings(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}
