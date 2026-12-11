// Package api exposes the fleet service over connect-RPC, wire-compatible with
// the Grafana Fleet Management API (collector, pipeline, state, tenant).
package api

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"connectrpc.com/connect"
	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/structpb"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	collectorv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1"
	collectorv2 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2"
	pipelinev2 "github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// ---------------------------------------------------------------------------
// Errors and auth

func toConnectErr(err error) error {
	if err == nil {
		return nil
	}
	var ce *connect.Error
	if errors.As(err, &ce) {
		return err
	}
	switch {
	case errors.Is(err, fleet.ErrInvalid):
		return connect.NewError(connect.CodeInvalidArgument, err)
	case errors.Is(err, fleet.ErrNotFound):
		return connect.NewError(connect.CodeNotFound, err)
	case errors.Is(err, fleet.ErrAlreadyExists):
		return connect.NewError(connect.CodeAlreadyExists, err)
	case errors.Is(err, fleet.ErrLimit):
		return connect.NewError(connect.CodeResourceExhausted, err)
	case errors.Is(err, fleet.ErrPrecondition):
		return connect.NewError(connect.CodeFailedPrecondition, err)
	}
	return connect.NewError(connect.CodeInternal, err)
}

// Role levels used for authorization.
const (
	RoleNone   = 0
	RoleViewer = 1
	RoleEditor = 2
	RoleAdmin  = 3
)

func roleLevel(role string) int {
	switch role {
	case "Admin":
		return RoleAdmin
	case "Editor":
		return RoleEditor
	case "Viewer":
		return RoleViewer
	}
	return RoleNone
}

// caller returns the calling user's login and org-role level. Requests that
// carry no plugin context (tests, local tooling) are treated as admin.
func caller(ctx context.Context) (string, int) {
	pc := backend.PluginConfigFromContext(ctx)
	if pc.User == nil {
		return "", RoleAdmin
	}
	login := pc.User.Login
	if login == "" {
		login = pc.User.Email
	}
	if login == "" {
		login = "anonymous"
	}
	return login, roleLevel(pc.User.Role)
}

func require(ctx context.Context, level int) (string, error) {
	login, have := caller(ctx)
	if have < level {
		need := map[int]string{RoleViewer: "Viewer", RoleEditor: "Editor", RoleAdmin: "Admin"}[level]
		return login, connect.NewError(connect.CodePermissionDenied, errors.New("this action requires the "+need+" role"))
	}
	return login, nil
}

// ---------------------------------------------------------------------------
// Time helpers

func ts(t time.Time) *timestamppb.Timestamp {
	if t.IsZero() {
		return nil
	}
	return timestamppb.New(t)
}

func ptr[T any](v T) *T { return &v }

// ---------------------------------------------------------------------------
// Pipelines

func metadataToStruct(md string) *structpb.Struct {
	if md == "" {
		return nil
	}
	var m map[string]any
	if json.Unmarshal([]byte(md), &m) != nil {
		return nil
	}
	s, err := structpb.NewStruct(m)
	if err != nil {
		return nil
	}
	return s
}

func pipelineToV2(p *store.Pipeline) *pipelinev2.Pipeline {
	out := &pipelinev2.Pipeline{
		Name:       p.Name,
		Contents:   p.Contents,
		Matchers:   append([]string{}, p.Matchers...),
		CreatedAt:  ts(p.CreatedAt),
		UpdatedAt:  ts(p.UpdatedAt),
		Enabled:    ptr(p.Enabled),
		ConfigType: pipelinev2.ConfigType(p.ConfigType),
		Metadata:   metadataToStruct(p.Metadata),
	}
	if p.ID != 0 {
		out.Id = ptr(p.IDString())
	}
	if p.SourceType != 0 {
		out.Source = &pipelinev2.PipelineSource{Type: pipelinev2.PipelineSource_SourceType(p.SourceType), Namespace: p.SourceNS}
	}
	return out
}

func pipelineFromV2(p *pipelinev2.Pipeline) (*store.Pipeline, error) {
	if p == nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("pipeline is required"))
	}
	out := &store.Pipeline{
		Name:       p.GetName(),
		Contents:   p.GetContents(),
		Matchers:   p.GetMatchers(),
		Enabled:    true,
		ConfigType: int32(p.GetConfigType()),
	}
	if p.Enabled != nil {
		out.Enabled = *p.Enabled
	}
	if p.Id != nil && *p.Id != "" {
		id, err := strconv.ParseInt(*p.Id, 10, 64)
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid pipeline id"))
		}
		out.ID = id
	}
	if p.Metadata != nil {
		b, err := p.Metadata.MarshalJSON()
		if err == nil && string(b) != "{}" {
			out.Metadata = string(b)
		}
	}
	if p.Source != nil {
		out.SourceType = int32(p.Source.GetType())
		out.SourceNS = p.Source.GetNamespace()
	}
	return out, nil
}

// convertSameShape converts between messages that share field numbers and
// types (pipeline.v1 and pipeline.v2 are wire-identical).
func convertSameShape(src, dst proto.Message) {
	b, err := proto.Marshal(src)
	if err == nil {
		_ = proto.Unmarshal(b, dst)
	}
}

// ---------------------------------------------------------------------------
// Collectors

func remoteConfigStatusV2(c *store.Collector) *collectorv2.RemoteConfigStatus {
	return &collectorv2.RemoteConfigStatus{Status: collectorv2.RemoteConfigStatuses(c.RCStatus), ErrorMessage: c.RCError}
}

func remoteConfigStatusV1(c *store.Collector) *collectorv1.RemoteConfigStatus {
	return &collectorv1.RemoteConfigStatus{Status: collectorv1.RemoteConfigStatuses(c.RCStatus), ErrorMessage: c.RCError}
}

func effectiveConfigV1(c *store.Collector) *collectorv1.EffectiveConfig {
	if c.EffectiveConfig == "" {
		return nil
	}
	ec := &collectorv1.EffectiveConfig{}
	if protojson.Unmarshal([]byte(c.EffectiveConfig), ec) != nil {
		return nil
	}
	return ec
}

func collectorToV2(svc *fleet.Service, c *store.Collector, withState bool) *collectorv2.Collector {
	out := &collectorv2.Collector{
		Id:               c.ID,
		Name:             c.Name,
		LocalAttributes:  c.LocalAttributes,
		RemoteAttributes: c.RemoteAttributes,
		CreatedAt:        ts(c.CreatedAt),
		UpdatedAt:        ts(c.UpdatedAt),
		Enabled:          ptr(c.Enabled),
		MarkedInactiveAt: ts(c.MarkedInactiveAt),
		CollectorType:    collectorv2.CollectorType(c.CollectorType),
	}
	if withState {
		out.State = &collectorv2.CollectorState{
			Status:             svc.CollectorStatus(c, time.Now().UTC()),
			LastSeen:           ts(c.LastSeen),
			RemoteConfigStatus: remoteConfigStatusV2(c),
		}
		if c.Capabilities != 0 {
			out.State.Capabilities = ptr(c.Capabilities)
		}
	}
	return out
}

func collectorToV1(c *store.Collector) *collectorv1.Collector {
	attrs := fleet.MatchingAttributes(c.ID, c.LocalAttributes, c.RemoteAttributes)
	return &collectorv1.Collector{
		Id:                 c.ID,
		Name:               c.Name,
		RemoteAttributes:   c.RemoteAttributes,
		AttributeOverrides: c.RemoteAttributes, //nolint:staticcheck // kept for clients that read the deprecated field
		LocalAttributes:    c.LocalAttributes,
		Attributes:         attrs, //nolint:staticcheck // kept for clients that read the deprecated field
		CreatedAt:          ts(c.CreatedAt),
		UpdatedAt:          ts(c.UpdatedAt),
		Enabled:            ptr(c.Enabled),
		MarkedInactiveAt:   ts(c.MarkedInactiveAt),
		CollectorType:      collectorv1.CollectorType(c.CollectorType),
	}
}

func opsFromV2(in []*collectorv2.Operation) []fleet.Operation {
	out := make([]fleet.Operation, len(in))
	for i, o := range in {
		out[i] = fleet.Operation{Op: int32(o.GetOp()), Path: o.GetPath(), From: o.GetFrom(), Value: o.GetValue(), OldValue: o.OldValue}
	}
	return out
}

func opsFromV1(in []*collectorv1.Operation) []fleet.Operation {
	out := make([]fleet.Operation, len(in))
	for i, o := range in {
		out[i] = fleet.Operation{Op: int32(o.GetOp()), Path: o.GetPath(), From: o.GetFrom(), Value: o.GetValue(), OldValue: o.OldValue}
	}
	return out
}

// ---------------------------------------------------------------------------
// Pagination

const defaultPageSize = 100
const maxPageSize = 1000

func pageBounds(token string, size int32, total int) (int, int, string) {
	off, _ := strconv.Atoi(token)
	if off < 0 || off > total {
		off = 0
	}
	n := int(size)
	if n <= 0 {
		n = defaultPageSize
	}
	if n > maxPageSize {
		n = maxPageSize
	}
	end := off + n
	next := ""
	if end < total {
		next = strconv.Itoa(end)
	} else {
		end = total
	}
	return off, end, next
}
