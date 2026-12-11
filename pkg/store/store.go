// Package store persists collectors, pipelines and pipeline revisions in an
// embedded SQLite database (pure Go, no CGO).
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	_ "modernc.org/sqlite" // registers the "sqlite" driver
)

// ErrNotFound is returned when a row does not exist.
var ErrNotFound = errors.New("not found")

// ErrAlreadyExists is returned when a unique constraint is violated.
var ErrAlreadyExists = errors.New("already exists")

// Store wraps the SQLite database.
type Store struct {
	db *sql.DB
}

const schema = `
CREATE TABLE IF NOT EXISTS pipelines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE,
  contents      TEXT NOT NULL DEFAULT '',
  matchers      TEXT NOT NULL DEFAULT '[]',
  enabled       INTEGER NOT NULL DEFAULT 1,
  metadata      TEXT NOT NULL DEFAULT '',
  source_type   INTEGER NOT NULL DEFAULT 0,
  source_ns     TEXT NOT NULL DEFAULT '',
  config_type   INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pipeline_revisions (
  revision_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  pipeline_id   INTEGER NOT NULL,
  pipeline_name TEXT NOT NULL,
  snapshot      TEXT NOT NULL,
  operation     INTEGER NOT NULL,
  author        TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_pipeline ON pipeline_revisions(pipeline_id, revision_id);
CREATE TABLE IF NOT EXISTS collectors (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL DEFAULT '',
  local_attributes   TEXT NOT NULL DEFAULT '{}',
  remote_attributes  TEXT NOT NULL DEFAULT '{}',
  enabled            INTEGER NOT NULL DEFAULT 1,
  collector_type     INTEGER NOT NULL DEFAULT 1,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  marked_inactive_at INTEGER NOT NULL DEFAULT 0,
  last_seen          INTEGER NOT NULL DEFAULT 0,
  last_hash          TEXT NOT NULL DEFAULT '',
  rc_status          INTEGER NOT NULL DEFAULT 0,
  rc_error           TEXT NOT NULL DEFAULT '',
  effective_config   TEXT NOT NULL DEFAULT '',
  capabilities       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

// Open opens (and creates if needed) the database at path.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// SQLite allows one writer; a single connection keeps writes serialized.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema + networkSchema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return &Store{db: db}, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// ---------------------------------------------------------------------------
// Pipelines

// Pipeline is a stored configuration pipeline.
type Pipeline struct {
	ID         int64
	Name       string
	Contents   string
	Matchers   []string
	Enabled    bool
	Metadata   string // JSON object, empty when unset
	SourceType int32
	SourceNS   string
	ConfigType int32
	CreatedAt  time.Time
	UpdatedAt  time.Time
}

// IDString returns the pipeline id as the API exposes it.
func (p *Pipeline) IDString() string { return strconv.FormatInt(p.ID, 10) }

const pipelineCols = `id, name, contents, matchers, enabled, metadata, source_type, source_ns, config_type, created_at, updated_at`

func scanPipeline(sc interface{ Scan(...any) error }) (*Pipeline, error) {
	var p Pipeline
	var matchers string
	var enabled int
	var created, updated int64
	if err := sc.Scan(&p.ID, &p.Name, &p.Contents, &matchers, &enabled, &p.Metadata, &p.SourceType, &p.SourceNS, &p.ConfigType, &created, &updated); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	_ = json.Unmarshal([]byte(matchers), &p.Matchers)
	if p.Matchers == nil {
		p.Matchers = []string{}
	}
	p.Enabled = enabled != 0
	p.CreatedAt = time.UnixMilli(created).UTC()
	p.UpdatedAt = time.UnixMilli(updated).UTC()
	return &p, nil
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// CreatePipeline inserts p and fills in its id and timestamps.
func (s *Store) CreatePipeline(ctx context.Context, p *Pipeline) error {
	now := time.Now().UTC()
	if p.CreatedAt.IsZero() {
		p.CreatedAt = now
	}
	p.UpdatedAt = now
	if p.Matchers == nil {
		p.Matchers = []string{}
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO pipelines (name, contents, matchers, enabled, metadata, source_type, source_ns, config_type, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
		p.Name, p.Contents, mustJSON(p.Matchers), b2i(p.Enabled), p.Metadata, p.SourceType, p.SourceNS, p.ConfigType, p.CreatedAt.UnixMilli(), p.UpdatedAt.UnixMilli())
	if err != nil {
		if isUnique(err) {
			return ErrAlreadyExists
		}
		return err
	}
	p.ID, err = res.LastInsertId()
	return err
}

// UpdatePipeline replaces all mutable fields of the pipeline with p.ID.
func (s *Store) UpdatePipeline(ctx context.Context, p *Pipeline) error {
	p.UpdatedAt = time.Now().UTC()
	if p.Matchers == nil {
		p.Matchers = []string{}
	}
	res, err := s.db.ExecContext(ctx, `UPDATE pipelines SET name=?, contents=?, matchers=?, enabled=?, metadata=?, source_type=?, source_ns=?, config_type=?, updated_at=? WHERE id=?`,
		p.Name, p.Contents, mustJSON(p.Matchers), b2i(p.Enabled), p.Metadata, p.SourceType, p.SourceNS, p.ConfigType, p.UpdatedAt.UnixMilli(), p.ID)
	if err != nil {
		if isUnique(err) {
			return ErrAlreadyExists
		}
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// GetPipeline returns the pipeline with id.
func (s *Store) GetPipeline(ctx context.Context, id int64) (*Pipeline, error) {
	return scanPipeline(s.db.QueryRowContext(ctx, `SELECT `+pipelineCols+` FROM pipelines WHERE id=?`, id))
}

// GetPipelineByName returns the pipeline with name.
func (s *Store) GetPipelineByName(ctx context.Context, name string) (*Pipeline, error) {
	return scanPipeline(s.db.QueryRowContext(ctx, `SELECT `+pipelineCols+` FROM pipelines WHERE name=?`, name))
}

// ListPipelines returns every pipeline ordered by name.
func (s *Store) ListPipelines(ctx context.Context) ([]*Pipeline, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+pipelineCols+` FROM pipelines ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []*Pipeline
	for rows.Next() {
		p, err := scanPipeline(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// DeletePipeline removes the pipeline with id.
func (s *Store) DeletePipeline(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM pipelines WHERE id=?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// CountPipelines returns the number of stored pipelines.
func (s *Store) CountPipelines(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM pipelines`).Scan(&n)
	return n, err
}

// ---------------------------------------------------------------------------
// Revisions

// Revision operations, matching pipeline.v2.PipelineRevision.Operation.
const (
	OpInsert int32 = 1
	OpUpdate int32 = 2
	OpDelete int32 = 3
)

// Revision is one historical snapshot of a pipeline.
type Revision struct {
	ID           int64
	PipelineID   int64
	PipelineName string
	Snapshot     *Pipeline
	Operation    int32
	Author       string
	CreatedAt    time.Time
}

// snapshotJSON is the persisted form of a pipeline snapshot.
type snapshotJSON struct {
	ID         int64     `json:"id"`
	Name       string    `json:"name"`
	Contents   string    `json:"contents"`
	Matchers   []string  `json:"matchers"`
	Enabled    bool      `json:"enabled"`
	Metadata   string    `json:"metadata"`
	SourceType int32     `json:"sourceType"`
	SourceNS   string    `json:"sourceNs"`
	ConfigType int32     `json:"configType"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// AddRevision records a snapshot of p.
func (s *Store) AddRevision(ctx context.Context, p *Pipeline, op int32, author string) error {
	snap := snapshotJSON{p.ID, p.Name, p.Contents, p.Matchers, p.Enabled, p.Metadata, p.SourceType, p.SourceNS, p.ConfigType, p.CreatedAt, p.UpdatedAt}
	_, err := s.db.ExecContext(ctx, `INSERT INTO pipeline_revisions (pipeline_id, pipeline_name, snapshot, operation, author, created_at) VALUES (?,?,?,?,?,?)`,
		p.ID, p.Name, mustJSON(snap), op, author, time.Now().UTC().UnixMilli())
	return err
}

// RevisionFilter narrows ListRevisions.
type RevisionFilter struct {
	PipelineID    *int64
	PipelineName  string
	Operation     int32
	Author        string
	CreatedAfter  *time.Time
	CreatedBefore *time.Time
}

func scanRevision(sc interface{ Scan(...any) error }) (*Revision, error) {
	var r Revision
	var snap string
	var created int64
	if err := sc.Scan(&r.ID, &r.PipelineID, &r.PipelineName, &snap, &r.Operation, &r.Author, &created); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var sj snapshotJSON
	_ = json.Unmarshal([]byte(snap), &sj)
	r.Snapshot = &Pipeline{ID: sj.ID, Name: sj.Name, Contents: sj.Contents, Matchers: sj.Matchers, Enabled: sj.Enabled, Metadata: sj.Metadata,
		SourceType: sj.SourceType, SourceNS: sj.SourceNS, ConfigType: sj.ConfigType, CreatedAt: sj.CreatedAt, UpdatedAt: sj.UpdatedAt}
	r.CreatedAt = time.UnixMilli(created).UTC()
	return &r, nil
}

const revisionCols = `revision_id, pipeline_id, pipeline_name, snapshot, operation, author, created_at`

// ListRevisions returns matching revisions, newest first, plus the total match count.
func (s *Store) ListRevisions(ctx context.Context, f RevisionFilter, offset, limit int) ([]*Revision, int, error) {
	where := " WHERE 1=1"
	var args []any
	if f.PipelineID != nil {
		where += " AND pipeline_id=?"
		args = append(args, *f.PipelineID)
	}
	if f.PipelineName != "" {
		// Free-text search across the pipeline name, its id and its matchers.
		where += " AND (pipeline_name LIKE ? OR CAST(pipeline_id AS TEXT) = ? OR json_extract(snapshot, '$.matchers') LIKE ?)"
		args = append(args, "%"+f.PipelineName+"%", f.PipelineName, "%"+f.PipelineName+"%")
	}
	if f.Operation != 0 {
		where += " AND operation=?"
		args = append(args, f.Operation)
	}
	if f.Author != "" {
		where += " AND author=?"
		args = append(args, f.Author)
	}
	if f.CreatedAfter != nil {
		where += " AND created_at>=?"
		args = append(args, f.CreatedAfter.UnixMilli())
	}
	if f.CreatedBefore != nil {
		where += " AND created_at<=?"
		args = append(args, f.CreatedBefore.UnixMilli())
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM pipeline_revisions`+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	q := `SELECT ` + revisionCols + ` FROM pipeline_revisions` + where + ` ORDER BY revision_id DESC`
	if limit > 0 {
		q += fmt.Sprintf(" LIMIT %d OFFSET %d", limit, offset)
	}
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, 0, err
	}
	defer func() { _ = rows.Close() }()
	var out []*Revision
	for rows.Next() {
		r, err := scanRevision(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, r)
	}
	return out, total, rows.Err()
}

// GetRevision returns one revision.
func (s *Store) GetRevision(ctx context.Context, id int64) (*Revision, error) {
	return scanRevision(s.db.QueryRowContext(ctx, `SELECT `+revisionCols+` FROM pipeline_revisions WHERE revision_id=?`, id))
}

// ---------------------------------------------------------------------------
// Collectors

// Collector is a registered collector and its last reported state.
type Collector struct {
	ID               string
	Name             string
	LocalAttributes  map[string]string
	RemoteAttributes map[string]string
	Enabled          bool
	CollectorType    int32
	CreatedAt        time.Time
	UpdatedAt        time.Time
	MarkedInactiveAt time.Time // zero when active
	LastSeen         time.Time // zero when never seen
	LastHash         string
	RCStatus         int32
	RCError          string
	EffectiveConfig  string // JSON-encoded AgentConfigMap (protojson)
	Capabilities     uint64
}

const collectorCols = `id, name, local_attributes, remote_attributes, enabled, collector_type, created_at, updated_at, marked_inactive_at, last_seen, last_hash, rc_status, rc_error, effective_config, capabilities`

func msToTime(ms int64) time.Time {
	if ms == 0 {
		return time.Time{}
	}
	return time.UnixMilli(ms).UTC()
}

func timeToMS(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.UnixMilli()
}

func scanCollector(sc interface{ Scan(...any) error }) (*Collector, error) {
	var c Collector
	var local, remote string
	var enabled int
	var created, updated, inactive, seen int64
	var caps int64
	if err := sc.Scan(&c.ID, &c.Name, &local, &remote, &enabled, &c.CollectorType, &created, &updated, &inactive, &seen, &c.LastHash, &c.RCStatus, &c.RCError, &c.EffectiveConfig, &caps); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	c.LocalAttributes = map[string]string{}
	c.RemoteAttributes = map[string]string{}
	_ = json.Unmarshal([]byte(local), &c.LocalAttributes)
	_ = json.Unmarshal([]byte(remote), &c.RemoteAttributes)
	c.Enabled = enabled != 0
	c.CreatedAt = msToTime(created)
	c.UpdatedAt = msToTime(updated)
	c.MarkedInactiveAt = msToTime(inactive)
	c.LastSeen = msToTime(seen)
	c.Capabilities = uint64(caps) //nolint:gosec // stored from a uint64
	return &c, nil
}

// GetCollector returns the collector with id.
func (s *Store) GetCollector(ctx context.Context, id string) (*Collector, error) {
	return scanCollector(s.db.QueryRowContext(ctx, `SELECT `+collectorCols+` FROM collectors WHERE id=?`, id))
}

// ListCollectors returns every collector ordered by id.
func (s *Store) ListCollectors(ctx context.Context) ([]*Collector, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+collectorCols+` FROM collectors ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []*Collector
	for rows.Next() {
		c, err := scanCollector(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// CountCollectors returns the number of stored collectors.
func (s *Store) CountCollectors(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM collectors`).Scan(&n)
	return n, err
}

// InsertCollector creates c; it fails with ErrAlreadyExists if the id is taken.
func (s *Store) InsertCollector(ctx context.Context, c *Collector) error {
	now := time.Now().UTC()
	if c.CreatedAt.IsZero() {
		c.CreatedAt = now
	}
	c.UpdatedAt = now
	_, err := s.db.ExecContext(ctx, `INSERT INTO collectors (`+collectorCols+`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		c.ID, c.Name, mustJSON(nonNil(c.LocalAttributes)), mustJSON(nonNil(c.RemoteAttributes)), b2i(c.Enabled), c.CollectorType,
		timeToMS(c.CreatedAt), timeToMS(c.UpdatedAt), timeToMS(c.MarkedInactiveAt), timeToMS(c.LastSeen), c.LastHash, c.RCStatus, c.RCError, c.EffectiveConfig, int64(c.Capabilities)) //nolint:gosec
	if isUnique(err) {
		return ErrAlreadyExists
	}
	return err
}

// SaveCollector writes every field of c (the row must exist). When touch is
// true updated_at is bumped; heartbeat-only writes leave it alone.
func (s *Store) SaveCollector(ctx context.Context, c *Collector, touch bool) error {
	if touch {
		c.UpdatedAt = time.Now().UTC()
	}
	res, err := s.db.ExecContext(ctx, `UPDATE collectors SET name=?, local_attributes=?, remote_attributes=?, enabled=?, collector_type=?, updated_at=?, marked_inactive_at=?, last_seen=?, last_hash=?, rc_status=?, rc_error=?, effective_config=?, capabilities=? WHERE id=?`,
		c.Name, mustJSON(nonNil(c.LocalAttributes)), mustJSON(nonNil(c.RemoteAttributes)), b2i(c.Enabled), c.CollectorType, timeToMS(c.UpdatedAt),
		timeToMS(c.MarkedInactiveAt), timeToMS(c.LastSeen), c.LastHash, c.RCStatus, c.RCError, c.EffectiveConfig, int64(c.Capabilities), c.ID) //nolint:gosec
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteCollector removes the collector with id.
func (s *Store) DeleteCollector(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM collectors WHERE id=?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// MarkInactive flags collectors not seen since cutoff as inactive.
func (s *Store) MarkInactive(ctx context.Context, cutoff time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE collectors SET marked_inactive_at=? WHERE marked_inactive_at=0 AND ((last_seen>0 AND last_seen<?) OR (last_seen=0 AND created_at<?))`,
		time.Now().UTC().UnixMilli(), cutoff.UnixMilli(), cutoff.UnixMilli())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// DeleteInactiveBefore removes collectors marked inactive before cutoff.
func (s *Store) DeleteInactiveBefore(ctx context.Context, cutoff time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM collectors WHERE marked_inactive_at>0 AND marked_inactive_at<?`, cutoff.UnixMilli())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ---------------------------------------------------------------------------
// Settings (tenant-level key/value)

// GetSetting returns the value for key or "" when unset.
func (s *Store) GetSetting(ctx context.Context, key string) (string, error) {
	var v string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key=?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

// SetSetting stores value under key.
func (s *Store) SetSetting(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value)
	return err
}

func nonNil(m map[string]string) map[string]string {
	if m == nil {
		return map[string]string{}
	}
	return m
}

func isUnique(err error) bool {
	return err != nil && (strings.Contains(err.Error(), "UNIQUE constraint"))
}
