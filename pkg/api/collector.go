package api

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protojson"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	collectorv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1/collectorv1connect"
	collectorv2 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2/collectorv2connect"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// CollectorV2 implements collector.v2.CollectorService.
type CollectorV2 struct {
	collectorv2connect.UnimplementedCollectorServiceHandler
	Svc *fleet.Service
}

func (h *CollectorV2) GetCollector(ctx context.Context, r *connect.Request[collectorv2.GetCollectorRequest]) (*connect.Response[collectorv2.Collector], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	c, err := h.Svc.GetCollector(ctx, r.Msg.GetId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV2(h.Svc, c, true)), nil
}

func collectorFilterV2(f *collectorv2.ListCollectorsFilter) fleet.CollectorFilter {
	if f == nil {
		return fleet.CollectorFilter{}
	}
	return fleet.CollectorFilter{
		Matchers: f.GetMatchers(), Statuses: f.GetStatuses(), IDContains: f.GetId(),
		CollectorType: int32(f.GetCollectorType()), ActivityStates: f.GetActivityStates(),
	}
}

func (h *CollectorV2) ListCollectors(ctx context.Context, r *connect.Request[collectorv2.ListCollectorsRequest]) (*connect.Response[collectorv2.ListCollectorsResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	by := fleet.CollectorSortID
	if r.Msg.GetSortBy() == collectorv2.ListCollectorsRequest_SORT_BY_LAST_MODIFIED {
		by = fleet.CollectorSortLastModified
	}
	cs, err := h.Svc.ListCollectors(ctx, collectorFilterV2(r.Msg.Filter), by, r.Msg.GetSortDescending())
	if err != nil {
		return nil, toConnectErr(err)
	}
	from, to, next := pageBounds(r.Msg.GetPageToken(), r.Msg.GetPageSize(), len(cs))
	out := &collectorv2.ListCollectorsResponse{NextPageToken: next}
	for _, c := range cs[from:to] {
		out.Collectors = append(out.Collectors, collectorToV2(h.Svc, c, r.Msg.GetIncludeState()))
	}
	return connect.NewResponse(out), nil
}

func (h *CollectorV2) CountCollectors(ctx context.Context, r *connect.Request[collectorv2.CountCollectorsRequest]) (*connect.Response[collectorv2.CountCollectorsResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	cs, err := h.Svc.ListCollectors(ctx, collectorFilterV2(r.Msg.Filter), fleet.CollectorSortID, false)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv2.CountCollectorsResponse{Count: int32(len(cs))}), nil //nolint:gosec
}

func collectorFromV2(c *collectorv2.Collector) (*store.Collector, bool, error) {
	if c == nil {
		return nil, false, connect.NewError(connect.CodeInvalidArgument, errors.New("collector is required"))
	}
	out := &store.Collector{
		ID: c.GetId(), Name: c.GetName(), LocalAttributes: nonNil(c.LocalAttributes), RemoteAttributes: nonNil(c.RemoteAttributes),
		Enabled: true, CollectorType: int32(c.GetCollectorType()),
	}
	if c.Enabled != nil {
		out.Enabled = *c.Enabled
	}
	return out, c.Enabled != nil, nil
}

func (h *CollectorV2) CreateCollector(ctx context.Context, r *connect.Request[collectorv2.CreateCollectorRequest]) (*connect.Response[collectorv2.Collector], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	c, _, err := collectorFromV2(r.Msg.Collector)
	if err != nil {
		return nil, err
	}
	out, err := h.Svc.CreateCollector(ctx, c)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV2(h.Svc, out, true)), nil
}

func (h *CollectorV2) UpdateCollector(ctx context.Context, r *connect.Request[collectorv2.UpdateCollectorRequest]) (*connect.Response[collectorv2.Collector], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	c, enabledSet, err := collectorFromV2(r.Msg.Collector)
	if err != nil {
		return nil, err
	}
	out, err := h.Svc.UpdateCollector(ctx, c, enabledSet)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV2(h.Svc, out, true)), nil
}

func (h *CollectorV2) BulkUpdateCollectors(ctx context.Context, r *connect.Request[collectorv2.BulkUpdateCollectorsRequest]) (*connect.Response[collectorv2.BulkUpdateCollectorsResponse], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	if _, err := h.Svc.BulkUpdateCollectors(ctx, r.Msg.GetIds(), opsFromV2(r.Msg.GetOps())); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv2.BulkUpdateCollectorsResponse{}), nil
}

// selectionIDs resolves a filter-based selection to collector IDs.
func selectionIDs(ctx context.Context, svc *fleet.Service, f *collectorv2.ListCollectorsFilter, exclude []string, expected *int32) ([]string, error) {
	cs, err := svc.ListCollectors(ctx, collectorFilterV2(f), fleet.CollectorSortID, false)
	if err != nil {
		return nil, toConnectErr(err)
	}
	ex := map[string]bool{}
	for _, id := range exclude {
		ex[id] = true
	}
	var ids []string
	for _, c := range cs {
		if !ex[c.ID] {
			ids = append(ids, c.ID)
		}
	}
	if expected != nil && int(*expected) != len(ids) {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("the set of matching collectors changed; refresh and try again"))
	}
	return ids, nil
}

func (h *CollectorV2) BulkDeleteCollectors(ctx context.Context, r *connect.Request[collectorv2.BulkDeleteCollectorsRequest]) (*connect.Response[collectorv2.BulkDeleteCollectorsResponse], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	if _, err := h.Svc.DeleteCollectors(ctx, r.Msg.GetIds()); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv2.BulkDeleteCollectorsResponse{}), nil
}

func (h *CollectorV2) DeleteCollector(ctx context.Context, r *connect.Request[collectorv2.DeleteCollectorRequest]) (*connect.Response[collectorv2.DeleteCollectorResponse], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	n, err := h.Svc.DeleteCollectors(ctx, []string{r.Msg.GetId()})
	if err != nil {
		return nil, toConnectErr(err)
	}
	if n == 0 {
		return nil, connect.NewError(connect.CodeNotFound, errors.New("collector not found"))
	}
	return connect.NewResponse(&collectorv2.DeleteCollectorResponse{}), nil
}

func attributeValues[T any](m map[string][]string, mk func([]string) T) map[string]T {
	out := make(map[string]T, len(m))
	for k, vs := range m {
		out[k] = mk(vs)
	}
	return out
}

func (h *CollectorV2) ListCollectorAttributes(ctx context.Context, _ *connect.Request[collectorv2.ListCollectorAttributesRequest]) (*connect.Response[collectorv2.ListCollectorAttributesResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	local, remote, err := h.Svc.AttributeValues(ctx)
	if err != nil {
		return nil, toConnectErr(err)
	}
	mk := func(vs []string) *collectorv2.Attributes {
		a := &collectorv2.Attributes{}
		for _, v := range vs {
			a.Values = append(a.Values, &collectorv2.Value{Value: v})
		}
		return a
	}
	return connect.NewResponse(&collectorv2.ListCollectorAttributesResponse{
		LocalAttributes: attributeValues(local, mk), RemoteAttributes: attributeValues(remote, mk),
	}), nil
}

// ---------------------------------------------------------------------------
// collector.v1 — the protocol Alloy's remotecfg block speaks, plus the
// documented public CRUD API.

// CollectorV1 implements collector.v1.CollectorService.
type CollectorV1 struct {
	collectorv1connect.UnimplementedCollectorServiceHandler
	Svc *fleet.Service
	V2  *CollectorV2
}

func (h *CollectorV1) GetConfig(ctx context.Context, r *connect.Request[collectorv1.GetConfigRequest]) (*connect.Response[collectorv1.GetConfigResponse], error) {
	m := r.Msg
	local := m.LocalAttributes
	// Older Alloy releases send the deprecated Attributes field.
	if len(local) == 0 && len(m.Attributes) > 0 { //nolint:staticcheck // read for older collectors
		local = m.Attributes //nolint:staticcheck // read for older collectors
	}
	req := fleet.PollRequest{ID: m.GetId(), Local: local, Hash: m.GetHash()}
	if m.RemoteConfigStatus != nil {
		st := int32(m.RemoteConfigStatus.GetStatus())
		req.RCStatus, req.RCError = &st, m.RemoteConfigStatus.GetErrorMessage()
	}
	if m.EffectiveConfig != nil {
		if b, err := protojson.Marshal(m.EffectiveConfig); err == nil {
			req.EffectiveConfig = string(b)
		}
	}
	res, err := h.Svc.GetConfig(ctx, req)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv1.GetConfigResponse{Content: res.Content, Hash: res.Hash, NotModified: res.NotModified}), nil
}

func (h *CollectorV1) RegisterCollector(ctx context.Context, r *connect.Request[collectorv1.RegisterCollectorRequest]) (*connect.Response[collectorv1.RegisterCollectorResponse], error) {
	local := r.Msg.LocalAttributes
	if len(local) == 0 && len(r.Msg.Attributes) > 0 {
		local = r.Msg.Attributes
	}
	if err := h.Svc.RegisterCollector(ctx, r.Msg.GetId(), r.Msg.GetName(), local, fleet.CollectorTypeAlloy); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv1.RegisterCollectorResponse{}), nil
}

func (h *CollectorV1) UnregisterCollector(ctx context.Context, r *connect.Request[collectorv1.UnregisterCollectorRequest]) (*connect.Response[collectorv1.UnregisterCollectorResponse], error) {
	if err := h.Svc.UnregisterCollector(ctx, r.Msg.GetId()); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv1.UnregisterCollectorResponse{}), nil
}

func (h *CollectorV1) GetCollector(ctx context.Context, r *connect.Request[collectorv1.GetCollectorRequest]) (*connect.Response[collectorv1.Collector], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	c, err := h.Svc.GetCollector(ctx, r.Msg.GetId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV1(c)), nil
}

func (h *CollectorV1) ListCollectors(ctx context.Context, r *connect.Request[collectorv1.ListCollectorsRequest]) (*connect.Response[collectorv1.Collectors], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	cs, err := h.Svc.ListCollectors(ctx, fleet.CollectorFilter{Matchers: r.Msg.GetMatchers()}, fleet.CollectorSortID, false)
	if err != nil {
		return nil, toConnectErr(err)
	}
	out := &collectorv1.Collectors{}
	for _, c := range cs {
		out.Collectors = append(out.Collectors, collectorToV1(c))
	}
	return connect.NewResponse(out), nil
}

func collectorFromV1(c *collectorv1.Collector) (*store.Collector, bool, error) {
	if c == nil {
		return nil, false, connect.NewError(connect.CodeInvalidArgument, errors.New("collector is required"))
	}
	remote := c.RemoteAttributes
	if len(remote) == 0 {
		remote = c.AttributeOverrides //nolint:staticcheck // still sent by older clients
	}
	out := &store.Collector{
		ID: c.GetId(), Name: c.GetName(), LocalAttributes: nonNil(c.LocalAttributes), RemoteAttributes: nonNil(remote),
		Enabled: true, CollectorType: int32(c.GetCollectorType()),
	}
	if c.Enabled != nil {
		out.Enabled = *c.Enabled
	}
	return out, c.Enabled != nil, nil
}

func (h *CollectorV1) CreateCollector(ctx context.Context, r *connect.Request[collectorv1.CreateCollectorRequest]) (*connect.Response[collectorv1.Collector], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	c, _, err := collectorFromV1(r.Msg.Collector)
	if err != nil {
		return nil, err
	}
	out, err := h.Svc.CreateCollector(ctx, c)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV1(out)), nil
}

func (h *CollectorV1) UpdateCollector(ctx context.Context, r *connect.Request[collectorv1.UpdateCollectorRequest]) (*connect.Response[collectorv1.Collector], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	c, enabledSet, err := collectorFromV1(r.Msg.Collector)
	if err != nil {
		return nil, err
	}
	out, err := h.Svc.UpdateCollector(ctx, c, enabledSet)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(collectorToV1(out)), nil
}

func (h *CollectorV1) BulkUpdateCollectors(ctx context.Context, r *connect.Request[collectorv1.BulkUpdateCollectorsRequest]) (*connect.Response[collectorv1.BulkUpdateCollectorsResponse], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	if _, err := h.Svc.BulkUpdateCollectors(ctx, r.Msg.GetIds(), opsFromV1(r.Msg.GetOps())); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&collectorv1.BulkUpdateCollectorsResponse{}), nil
}

func (h *CollectorV1) BulkDeleteCollectors(ctx context.Context, r *connect.Request[collectorv1.BulkDeleteCollectorsRequest]) (*connect.Response[collectorv1.BulkDeleteCollectorsResponse], error) {
	if _, err := h.V2.BulkDeleteCollectors(ctx, connect.NewRequest(&collectorv2.BulkDeleteCollectorsRequest{Ids: r.Msg.GetIds()})); err != nil {
		return nil, err
	}
	return connect.NewResponse(&collectorv1.BulkDeleteCollectorsResponse{}), nil
}

func (h *CollectorV1) DeleteCollector(ctx context.Context, r *connect.Request[collectorv1.DeleteCollectorRequest]) (*connect.Response[collectorv1.DeleteCollectorResponse], error) {
	if _, err := h.V2.DeleteCollector(ctx, connect.NewRequest(&collectorv2.DeleteCollectorRequest{Id: r.Msg.GetId()})); err != nil {
		return nil, err
	}
	return connect.NewResponse(&collectorv1.DeleteCollectorResponse{}), nil
}

func (h *CollectorV1) ListCollectorAttributes(ctx context.Context, _ *connect.Request[collectorv1.ListCollectorAttributesRequest]) (*connect.Response[collectorv1.ListCollectorAttributesResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	local, remote, err := h.Svc.AttributeValues(ctx)
	if err != nil {
		return nil, toConnectErr(err)
	}
	mk := func(vs []string) *collectorv1.Attributes {
		a := &collectorv1.Attributes{}
		for _, v := range vs {
			a.Values = append(a.Values, &collectorv1.Value{Value: v})
		}
		return a
	}
	merged := map[string][]string{}
	for k, v := range local {
		merged[k] = append(merged[k], v...)
	}
	for k, v := range remote {
		merged[k] = append(merged[k], v...)
	}
	return connect.NewResponse(&collectorv1.ListCollectorAttributesResponse{
		//nolint:staticcheck // filled for clients that still read the deprecated field
		Attributes: attributeValues(merged, mk), AttributeOverrides: attributeValues(remote, mk), LocalAttributes: attributeValues(local, mk),
	}), nil
}
