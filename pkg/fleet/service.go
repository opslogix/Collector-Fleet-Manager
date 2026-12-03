// Package fleet holds the Fleet Management domain logic: pipeline lifecycle,
// collector registration and polling, matching and health.
package fleet

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// Error kinds returned by the service; the API layer maps them to RPC codes.
var (
	ErrInvalid       = errors.New("invalid argument")
	ErrNotFound      = errors.New("not found")
	ErrAlreadyExists = errors.New("already exists")
	ErrLimit         = errors.New("resource exhausted")
	ErrPrecondition  = errors.New("failed precondition")
)

func invalidf(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalid, fmt.Sprintf(format, a...))
}

// Health status values as exposed by the API.
const (
	StatusHealthy = "healthy"
	StatusWarning = "warning"
	StatusError   = "error"
	StatusUnknown = ""
)

// Remote config status values (collector.v1.RemoteConfigStatuses).
const (
	RCUnset    int32 = 0
	RCApplied  int32 = 1
	RCApplying int32 = 2
	RCFailed   int32 = 3
)

// Options tune limits and health thresholds.
type Options struct {
	MaxPipelines        int
	MaxCollectors       int
	MaxLocalAttributes  int
	UnhealthyAfter      time.Duration
	InactiveAfter       time.Duration
	DeleteInactiveAfter time.Duration // 0 disables deletion
	CollectorRPS        int
	APIRPS              int
}

// DefaultOptions mirrors the limits a Grafana Cloud stack reports.
func DefaultOptions() Options {
	return Options{
		MaxPipelines:        200,
		MaxCollectors:       5000,
		MaxLocalAttributes:  50,
		UnhealthyAfter:      5 * time.Minute,
		InactiveAfter:       3 * time.Hour,
		DeleteInactiveAfter: 30 * 24 * time.Hour,
		CollectorRPS:        84,
		APIRPS:              3,
	}
}

// Service implements Fleet Management on top of a Store.
type Service struct {
	st   *store.Store
	opts Options
	mu   sync.Mutex // serializes read-modify-write sequences
}

// NewService returns a Service.
func NewService(st *store.Store, opts Options) *Service {
	return &Service{st: st, opts: opts}
}

// Options returns the effective options.
func (s *Service) Options() Options { return s.opts }

// Store exposes the underlying store.
func (s *Service) Store() *store.Store { return s.st }

func mapStoreErr(err error) error {
	switch {
	case errors.Is(err, store.ErrNotFound):
		return fmt.Errorf("%w: %v", ErrNotFound, err)
	case errors.Is(err, store.ErrAlreadyExists):
		return fmt.Errorf("%w: %v", ErrAlreadyExists, err)
	}
	return err
}

// ---------------------------------------------------------------------------
// Pipelines

// ParsePipelineID parses an API pipeline id.
func ParsePipelineID(id string) (int64, error) {
	n, err := strconv.ParseInt(strings.TrimSpace(id), 10, 64)
	if err != nil || n <= 0 {
		return 0, invalidf("%q is not a valid pipeline id", id)
	}
	return n, nil
}

func (s *Service) normalizePipeline(p *store.Pipeline) error {
	if err := ValidatePipelineName(p.Name); err != nil {
		return invalidf("%v", err)
	}
	ms, err := CanonicalMatchers(p.Matchers)
	if err != nil {
		return invalidf("%v", err)
	}
	p.Matchers = ms
	if p.ConfigType == 0 {
		p.ConfigType = ConfigTypeAlloy
	}
	if p.Metadata != "" {
		var m map[string]any
		if err := json.Unmarshal([]byte(p.Metadata), &m); err != nil {
			return invalidf("metadata must be a JSON object")
		}
	}
	errs := ValidateAlloy(p.Contents)
	if p.ConfigType == ConfigTypeOtel {
		errs = ValidateOtelYAML(p.Contents)
	}
	{
		if len(errs) > 0 {
			e := errs[0]
			if e.Line > 0 {
				return invalidf("pipeline contents failed validation at %d:%d: %s", e.Line, e.Column, e.Message)
			}
			return invalidf("pipeline contents failed validation: %s", e.Message)
		}
	}
	return nil
}

// CreatePipeline validates and stores p; validateOnly skips persistence.
func (s *Service) CreatePipeline(ctx context.Context, p *store.Pipeline, author string, validateOnly bool) (*store.Pipeline, error) {
	if err := s.normalizePipeline(p); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if n, err := s.st.CountPipelines(ctx); err == nil && n >= s.opts.MaxPipelines {
		return nil, fmt.Errorf("%w: cannot create more than %d pipelines", ErrLimit, s.opts.MaxPipelines)
	}
	if existing, err := s.st.GetPipelineByName(ctx, p.Name); err == nil && existing != nil {
		return nil, fmt.Errorf("%w: pipeline name %q is already taken", ErrAlreadyExists, p.Name)
	}
	if validateOnly {
		return p, nil
	}
	if err := s.st.CreatePipeline(ctx, p); err != nil {
		return nil, mapStoreErr(err)
	}
	_ = s.st.AddRevision(ctx, p, store.OpInsert, author)
	return p, nil
}

// UpdatePipeline replaces the pipeline identified by p.ID.
func (s *Service) UpdatePipeline(ctx context.Context, p *store.Pipeline, author string, validateOnly bool) (*store.Pipeline, error) {
	if err := s.normalizePipeline(p); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, err := s.st.GetPipeline(ctx, p.ID)
	if err != nil {
		return nil, mapStoreErr(err)
	}
	if other, err := s.st.GetPipelineByName(ctx, p.Name); err == nil && other.ID != p.ID {
		return nil, fmt.Errorf("%w: pipeline name %q is already taken", ErrAlreadyExists, p.Name)
	}
	p.CreatedAt = cur.CreatedAt
	if validateOnly {
		return p, nil
	}
	if err := s.st.UpdatePipeline(ctx, p); err != nil {
		return nil, mapStoreErr(err)
	}
	_ = s.st.AddRevision(ctx, p, store.OpUpdate, author)
	return p, nil
}

// UpsertPipeline creates or updates a pipeline by name.
func (s *Service) UpsertPipeline(ctx context.Context, p *store.Pipeline, author string, validateOnly bool) (*store.Pipeline, error) {
	existing, err := s.st.GetPipelineByName(ctx, p.Name)
	if err == nil {
		p.ID = existing.ID
		return s.UpdatePipeline(ctx, p, author, validateOnly)
	}
	return s.CreatePipeline(ctx, p, author, validateOnly)
}

// DeletePipeline removes a pipeline and records the deletion.
func (s *Service) DeletePipeline(ctx context.Context, id int64, author string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, err := s.st.GetPipeline(ctx, id)
	if err != nil {
		return mapStoreErr(err)
	}
	if err := s.st.DeletePipeline(ctx, id); err != nil {
		return mapStoreErr(err)
	}
	_ = s.st.AddRevision(ctx, cur, store.OpDelete, author)
	return nil
}

// GetPipeline returns one pipeline.
func (s *Service) GetPipeline(ctx context.Context, id int64) (*store.Pipeline, error) {
	p, err := s.st.GetPipeline(ctx, id)
	return p, mapStoreErr(err)
}

// GetPipelineByName returns one pipeline by name.
func (s *Service) GetPipelineByName(ctx context.Context, name string) (*store.Pipeline, error) {
	p, err := s.st.GetPipelineByName(ctx, name)
	return p, mapStoreErr(err)
}

// PipelineFilter narrows ListPipelines.
type PipelineFilter struct {
	Name         string
	Enabled      *bool
	MetadataType string
}

// PipelineSort selects the ListPipelines ordering.
type PipelineSort int

// Sort orders for pipelines.
const (
	PipelineSortName PipelineSort = iota
	PipelineSortLastModified
)

// ListPipelines returns filtered and sorted pipelines.
func (s *Service) ListPipelines(ctx context.Context, f PipelineFilter, by PipelineSort, desc bool) ([]*store.Pipeline, error) {
	all, err := s.st.ListPipelines(ctx)
	if err != nil {
		return nil, err
	}
	out := all[:0]
	for _, p := range all {
		if f.Name != "" && !strings.Contains(strings.ToLower(p.Name), strings.ToLower(f.Name)) {
			continue
		}
		if f.Enabled != nil && p.Enabled != *f.Enabled {
			continue
		}
		if f.MetadataType != "" {
			var md map[string]any
			_ = json.Unmarshal([]byte(p.Metadata), &md)
			if t, _ := md["type"].(string); t != f.MetadataType {
				continue
			}
		}
		out = append(out, p)
	}
	sort.SliceStable(out, func(i, j int) bool {
		var less bool
		if by == PipelineSortLastModified {
			less = out[i].UpdatedAt.Before(out[j].UpdatedAt)
		} else {
			less = out[i].Name < out[j].Name
		}
		if desc {
			return !less
		}
		return less
	})
	return out, nil
}

// SyncPipelines makes the pipelines owned by a source namespace equal to the
// given set: missing ones are created, changed ones updated, extra ones deleted.
func (s *Service) SyncPipelines(ctx context.Context, sourceType int32, ns string, want []*store.Pipeline, author string) error {
	if sourceType == 0 || ns == "" {
		return invalidf("both a source type and a namespace must be set")
	}
	all, err := s.st.ListPipelines(ctx)
	if err != nil {
		return err
	}
	keep := map[string]bool{}
	for _, p := range want {
		p.SourceType, p.SourceNS = sourceType, ns
		keep[p.Name] = true
		if _, err := s.UpsertPipeline(ctx, p, author, false); err != nil {
			return fmt.Errorf("pipeline %q: %w", p.Name, err)
		}
	}
	for _, p := range all {
		if p.SourceType == sourceType && p.SourceNS == ns && !keep[p.Name] {
			if err := s.DeletePipeline(ctx, p.ID, author); err != nil {
				return err
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// Collectors

// CollectorStatus computes the health of a collector at now.
func (s *Service) CollectorStatus(c *store.Collector, now time.Time) string {
	if c.LastSeen.IsZero() {
		return StatusUnknown
	}
	if c.RCStatus == RCFailed {
		return StatusError
	}
	if now.Sub(c.LastSeen) > s.opts.UnhealthyAfter {
		return StatusWarning
	}
	return StatusHealthy
}

// IsActive reports whether the collector has not been marked inactive.
func IsActive(c *store.Collector) bool { return c.MarkedInactiveAt.IsZero() }

func (s *Service) checkLocalAttributes(attrs map[string]string) error {
	if len(attrs) > s.opts.MaxLocalAttributes {
		return invalidf("%d local attributes supplied; the limit is %d", len(attrs), s.opts.MaxLocalAttributes)
	}
	return nil
}

// RegisterCollector creates or refreshes a collector reporting from the field.
func (s *Service) RegisterCollector(ctx context.Context, id, name string, local map[string]string, collectorType int32) error {
	if strings.TrimSpace(id) == "" {
		return invalidf("a collector id must be provided")
	}
	if err := s.checkLocalAttributes(local); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now().UTC()
	c, err := s.st.GetCollector(ctx, id)
	if errors.Is(err, store.ErrNotFound) {
		if n, _ := s.st.CountCollectors(ctx); n >= s.opts.MaxCollectors {
			return fmt.Errorf("%w: cannot register more than %d collectors", ErrLimit, s.opts.MaxCollectors)
		}
		if collectorType == 0 {
			collectorType = CollectorTypeAlloy
		}
		return mapStoreErr(s.st.InsertCollector(ctx, &store.Collector{
			ID: id, Name: name, LocalAttributes: local, RemoteAttributes: map[string]string{},
			Enabled: true, CollectorType: collectorType, LastSeen: now,
		}))
	}
	if err != nil {
		return err
	}
	c.LocalAttributes = nonNilMap(local)
	if name != "" {
		c.Name = name
	}
	c.LastSeen = now
	c.MarkedInactiveAt = time.Time{}
	return s.st.SaveCollector(ctx, c, true)
}

// UnregisterCollector marks a collector inactive at its own request.
func (s *Service) UnregisterCollector(ctx context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.st.GetCollector(ctx, id)
	if err != nil {
		return mapStoreErr(err)
	}
	c.MarkedInactiveAt = time.Now().UTC()
	return s.st.SaveCollector(ctx, c, false)
}

// PollRequest is what a collector reports when asking for its configuration.
type PollRequest struct {
	ID              string
	Local           map[string]string
	Hash            string
	RCStatus        *int32 // nil when unchanged since the previous poll
	RCError         string
	EffectiveConfig string // JSON; empty when unchanged
	CollectorType   int32
}

// PollResponse is the configuration answer.
type PollResponse struct {
	Content     string
	Hash        string
	NotModified bool
}

// GetConfig handles a collector poll: it records the heartbeat and returns the
// assembled configuration, or NotModified when the collector already has it.
func (s *Service) GetConfig(ctx context.Context, req PollRequest) (*PollResponse, error) {
	if strings.TrimSpace(req.ID) == "" {
		return nil, invalidf("a collector id must be provided")
	}
	if err := s.checkLocalAttributes(req.Local); err != nil {
		return nil, err
	}
	s.mu.Lock()
	c, err := s.st.GetCollector(ctx, req.ID)
	now := time.Now().UTC()
	if errors.Is(err, store.ErrNotFound) {
		if n, _ := s.st.CountCollectors(ctx); n >= s.opts.MaxCollectors {
			s.mu.Unlock()
			return nil, fmt.Errorf("%w: cannot register more than %d collectors", ErrLimit, s.opts.MaxCollectors)
		}
		ct := req.CollectorType
		if ct == 0 {
			ct = CollectorTypeAlloy
		}
		c = &store.Collector{ID: req.ID, Name: req.ID, LocalAttributes: nonNilMap(req.Local), RemoteAttributes: map[string]string{}, Enabled: true, CollectorType: ct}
		if err := s.st.InsertCollector(ctx, c); err != nil {
			s.mu.Unlock()
			return nil, mapStoreErr(err)
		}
	} else if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	if req.Local != nil {
		c.LocalAttributes = req.Local
	}
	c.LastSeen = now
	c.MarkedInactiveAt = time.Time{}
	if req.RCStatus != nil {
		c.RCStatus = *req.RCStatus
		c.RCError = req.RCError
	}
	if req.EffectiveConfig != "" {
		c.EffectiveConfig = req.EffectiveConfig
	}
	content, hash, err := s.configFor(ctx, c)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	c.LastHash = req.Hash
	saveErr := s.st.SaveCollector(ctx, c, false)
	s.mu.Unlock()
	if saveErr != nil {
		return nil, saveErr
	}
	if req.Hash != "" && req.Hash == hash {
		return &PollResponse{Hash: hash, NotModified: true}, nil
	}
	return &PollResponse{Content: content, Hash: hash}, nil
}

func (s *Service) configFor(ctx context.Context, c *store.Collector) (string, string, error) {
	if !c.Enabled {
		return "", HashConfig(""), nil
	}
	all, err := s.st.ListPipelines(ctx)
	if err != nil {
		return "", "", err
	}
	attrs := MatchingAttributes(c.ID, c.LocalAttributes, c.RemoteAttributes)
	content := AssembleConfig(MatchingPipelines(all, attrs, c.CollectorType, true), c.CollectorType)
	return content, HashConfig(content), nil
}

// PreviewConfig returns the configuration a collector would receive now.
func (s *Service) PreviewConfig(ctx context.Context, id string) (string, string, error) {
	c, err := s.st.GetCollector(ctx, id)
	if err != nil {
		return "", "", mapStoreErr(err)
	}
	return s.configFor(ctx, c)
}

// MatchingPipelinesFor returns pipelines matching the supplied attributes.
func (s *Service) MatchingPipelinesFor(ctx context.Context, id string, local, remote map[string]string, configType int32, onlyEnabled bool) ([]*store.Pipeline, error) {
	if id != "" && local == nil && remote == nil {
		c, err := s.st.GetCollector(ctx, id)
		if err != nil {
			return nil, mapStoreErr(err)
		}
		local, remote = c.LocalAttributes, c.RemoteAttributes
	}
	all, err := s.st.ListPipelines(ctx)
	if err != nil {
		return nil, err
	}
	ct := int32(0)
	if configType == ConfigTypeOtel {
		ct = CollectorTypeOtel
	} else if configType == ConfigTypeAlloy {
		ct = CollectorTypeAlloy
	}
	return MatchingPipelines(all, MatchingAttributes(id, local, remote), ct, onlyEnabled), nil
}

// GetCollector returns one collector.
func (s *Service) GetCollector(ctx context.Context, id string) (*store.Collector, error) {
	c, err := s.st.GetCollector(ctx, id)
	return c, mapStoreErr(err)
}

// CollectorFilter narrows ListCollectors.
type CollectorFilter struct {
	Matchers       []string
	Statuses       []string
	IDContains     string
	CollectorType  int32
	ActivityStates []string
}

// CollectorSort selects the ListCollectors ordering.
type CollectorSort int

// Sort orders for collectors.
const (
	CollectorSortID CollectorSort = iota
	CollectorSortLastModified
)

// ListCollectors returns filtered and sorted collectors.
func (s *Service) ListCollectors(ctx context.Context, f CollectorFilter, by CollectorSort, desc bool) ([]*store.Collector, error) {
	ms, err := ParseMatchers(f.Matchers)
	if err != nil {
		return nil, invalidf("%v", err)
	}
	all, err := s.st.ListCollectors(ctx)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	statusSet := toSet(f.Statuses)
	activitySet := toSet(f.ActivityStates)
	out := all[:0]
	for _, c := range all {
		if f.IDContains != "" && !strings.Contains(strings.ToLower(c.ID), strings.ToLower(f.IDContains)) &&
			!strings.Contains(strings.ToLower(c.Name), strings.ToLower(f.IDContains)) {
			continue
		}
		if f.CollectorType != 0 && c.CollectorType != f.CollectorType {
			continue
		}
		if len(statusSet) > 0 && !statusSet[s.CollectorStatus(c, now)] {
			continue
		}
		if len(activitySet) > 0 {
			state := "active"
			if !IsActive(c) {
				state = "inactive"
			}
			if !activitySet[state] {
				continue
			}
		}
		if !MatchAllFilter(ms, MatchingAttributes(c.ID, c.LocalAttributes, c.RemoteAttributes)) {
			continue
		}
		out = append(out, c)
	}
	sort.SliceStable(out, func(i, j int) bool {
		var less bool
		if by == CollectorSortLastModified {
			less = out[i].UpdatedAt.Before(out[j].UpdatedAt)
		} else {
			less = out[i].ID < out[j].ID
		}
		if desc {
			return !less
		}
		return less
	})
	return out, nil
}

// CreateCollector pre-registers a collector from the API.
func (s *Service) CreateCollector(ctx context.Context, c *store.Collector) (*store.Collector, error) {
	if strings.TrimSpace(c.ID) == "" {
		return nil, invalidf("a collector id must be provided")
	}
	if err := validateRemoteAttributes(c.RemoteAttributes); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if n, _ := s.st.CountCollectors(ctx); n >= s.opts.MaxCollectors {
		return nil, fmt.Errorf("%w: cannot register more than %d collectors", ErrLimit, s.opts.MaxCollectors)
	}
	if c.CollectorType == 0 {
		c.CollectorType = CollectorTypeAlloy
	}
	if err := s.st.InsertCollector(ctx, c); err != nil {
		return nil, mapStoreErr(err)
	}
	return c, nil
}

// UpdateCollector applies editable fields (name, remote attributes, enabled).
func (s *Service) UpdateCollector(ctx context.Context, upd *store.Collector, enabledSet bool) (*store.Collector, error) {
	if err := validateRemoteAttributes(upd.RemoteAttributes); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.st.GetCollector(ctx, upd.ID)
	if err != nil {
		return nil, mapStoreErr(err)
	}
	if upd.Name != "" {
		c.Name = upd.Name
	}
	c.RemoteAttributes = nonNilMap(upd.RemoteAttributes)
	if enabledSet {
		c.Enabled = upd.Enabled
	}
	if err := s.st.SaveCollector(ctx, c, true); err != nil {
		return nil, err
	}
	return c, nil
}

// Operation is a patch applied to collector remote attributes.
type Operation struct {
	Op       int32 // 1 add, 2 remove, 3 replace, 4 move, 5 copy
	Path     string
	From     string
	Value    string
	OldValue *string
}

// attributeKey extracts the attribute name from a patch path such as
// "remoteAttributes.team" or "/remote_attributes/team".
func attributeKey(path string) (string, error) {
	p := strings.TrimPrefix(path, "/")
	for _, prefix := range []string{"remoteAttributes.", "remote_attributes.", "remoteAttributes/", "remote_attributes/"} {
		if strings.HasPrefix(p, prefix) {
			k := strings.TrimPrefix(p, prefix)
			if k == "" {
				break
			}
			return k, nil
		}
	}
	return "", invalidf("cannot modify %q: operations may only target remote attributes", path)
}

func applyOps(attrs map[string]string, ops []Operation) error {
	for _, op := range ops {
		key, err := attributeKey(op.Path)
		if err != nil {
			return err
		}
		switch op.Op {
		case 1: // ADD
			attrs[key] = op.Value
		case 3: // REPLACE
			if op.OldValue != nil {
				if cur, ok := attrs[key]; ok && cur != *op.OldValue {
					return fmt.Errorf("%w: attribute %q was modified by another request", ErrPrecondition, key)
				}
			}
			attrs[key] = op.Value
		case 2: // REMOVE
			delete(attrs, key)
		case 4, 5: // MOVE, COPY
			from, err := attributeKey(op.From)
			if err != nil {
				return err
			}
			v, ok := attrs[from]
			if !ok {
				continue
			}
			attrs[key] = v
			if op.Op == 4 {
				delete(attrs, from)
			}
		default:
			return invalidf("unsupported operation %d", op.Op)
		}
	}
	return validateRemoteAttributes(attrs)
}

// BulkUpdateCollectors applies ops to each collector's remote attributes.
func (s *Service) BulkUpdateCollectors(ctx context.Context, ids []string, ops []Operation) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cs := make([]*store.Collector, 0, len(ids))
	for _, id := range ids {
		c, err := s.st.GetCollector(ctx, id)
		if err != nil {
			return 0, mapStoreErr(fmt.Errorf("collector %q: %w", id, err))
		}
		if c.RemoteAttributes == nil {
			c.RemoteAttributes = map[string]string{}
		}
		if err := applyOps(c.RemoteAttributes, ops); err != nil {
			return 0, err
		}
		cs = append(cs, c)
	}
	for _, c := range cs {
		if err := s.st.SaveCollector(ctx, c, true); err != nil {
			return 0, err
		}
	}
	return len(cs), nil
}

// DeleteCollectors removes collectors by id.
func (s *Service) DeleteCollectors(ctx context.Context, ids []string) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for _, id := range ids {
		if err := s.st.DeleteCollector(ctx, id); err != nil {
			if errors.Is(err, store.ErrNotFound) {
				continue
			}
			return n, err
		}
		n++
	}
	return n, nil
}

// Reconcile marks silent collectors inactive and purges long-inactive ones.
func (s *Service) Reconcile(ctx context.Context) error {
	now := time.Now().UTC()
	if s.opts.InactiveAfter > 0 {
		if _, err := s.st.MarkInactive(ctx, now.Add(-s.opts.InactiveAfter)); err != nil {
			return err
		}
	}
	if s.opts.DeleteInactiveAfter > 0 {
		if _, err := s.st.DeleteInactiveBefore(ctx, now.Add(-s.opts.DeleteInactiveAfter)); err != nil {
			return err
		}
	}
	return nil
}

// AttributeValues collects distinct attribute values across collectors.
func (s *Service) AttributeValues(ctx context.Context) (local, remote map[string][]string, err error) {
	all, err := s.st.ListCollectors(ctx)
	if err != nil {
		return nil, nil, err
	}
	lset := map[string]map[string]bool{}
	rset := map[string]map[string]bool{}
	add := func(m map[string]map[string]bool, k, v string) {
		if m[k] == nil {
			m[k] = map[string]bool{}
		}
		m[k][v] = true
	}
	for _, c := range all {
		add(lset, CollectorIDAttribute, c.ID)
		for k, v := range c.LocalAttributes {
			add(lset, k, v)
		}
		for k, v := range c.RemoteAttributes {
			add(rset, k, v)
		}
	}
	flatten := func(m map[string]map[string]bool) map[string][]string {
		out := make(map[string][]string, len(m))
		for k, vs := range m {
			for v := range vs {
				out[k] = append(out[k], v)
			}
			sort.Strings(out[k])
		}
		return out
	}
	return flatten(lset), flatten(rset), nil
}

func validateRemoteAttributes(attrs map[string]string) error {
	if len(attrs) > 100 {
		return invalidf("%d remote attributes supplied; the limit is 100", len(attrs))
	}
	for k, v := range attrs {
		if !attrNameRe.MatchString(k) {
			return invalidf("%q is not a valid attribute name", k)
		}
		if strings.HasPrefix(k, "collector.") {
			return invalidf("attribute %q uses the reserved prefix \"collector.\"", k)
		}
		if len(k) > maxNameLen {
			return invalidf("attribute name %q is longer than %d characters", k, maxNameLen)
		}
		if len(v) > maxValueLen {
			return invalidf("attribute values are limited to %d characters", maxValueLen)
		}
	}
	return nil
}

func toSet(in []string) map[string]bool {
	if len(in) == 0 {
		return nil
	}
	m := make(map[string]bool, len(in))
	for _, v := range in {
		m[strings.ToLower(v)] = true
	}
	return m
}

func nonNilMap(m map[string]string) map[string]string {
	if m == nil {
		return map[string]string{}
	}
	return m
}
