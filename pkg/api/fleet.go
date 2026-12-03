package api

import (
	"context"
	"time"

	"connectrpc.com/connect"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	fleetv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1/collectorfleetmanagerv1connect"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// Fleet implements collectorfleetmanager.v1.FleetService: the calls the plugin UI
// needs on top of the public Fleet Management API.
type Fleet struct {
	collectorfleetmanagerv1connect.UnimplementedFleetServiceHandler
	Svc       *fleet.Service
	Pipelines *PipelineV2
}

func (h *Fleet) resolve(ctx context.Context, sel *fleetv1.CollectorSelection) ([]string, error) {
	if sel == nil {
		sel = &fleetv1.CollectorSelection{}
	}
	return selectionIDs(ctx, h.Svc, sel.GetFilter(), sel.GetSkipIds(), sel.ExpectedTotal)
}

func (h *Fleet) RemoveCollectors(ctx context.Context, r *connect.Request[fleetv1.CollectorSelection]) (*connect.Response[fleetv1.SelectionOutcome], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	ids, err := h.resolve(ctx, r.Msg)
	if err != nil {
		return nil, err
	}
	n, err := h.Svc.DeleteCollectors(ctx, ids)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&fleetv1.SelectionOutcome{Affected: int32(n)}), nil //nolint:gosec
}

func (h *Fleet) EditCollectors(ctx context.Context, r *connect.Request[fleetv1.EditCollectorsRequest]) (*connect.Response[fleetv1.SelectionOutcome], error) {
	if _, err := require(ctx, RoleEditor); err != nil {
		return nil, err
	}
	ids, err := h.resolve(ctx, r.Msg.GetSelection())
	if err != nil {
		return nil, err
	}
	n, err := h.Svc.BulkUpdateCollectors(ctx, ids, opsFromV2(r.Msg.GetOps()))
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&fleetv1.SelectionOutcome{Affected: int32(n)}), nil //nolint:gosec
}

func (h *Fleet) RenderConfig(ctx context.Context, r *connect.Request[fleetv1.RenderConfigRequest]) (*connect.Response[fleetv1.RenderConfigResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	content, hash, err := h.Svc.PreviewConfig(ctx, r.Msg.GetCollectorId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&fleetv1.RenderConfigResponse{Config: content, Hash: hash}), nil
}

func (h *Fleet) GetCollectorRuntime(ctx context.Context, r *connect.Request[fleetv1.GetCollectorRuntimeRequest]) (*connect.Response[fleetv1.CollectorRuntime], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	c, err := h.Svc.GetCollector(ctx, r.Msg.GetCollectorId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&fleetv1.CollectorRuntime{
		Health:        h.Svc.CollectorStatus(c, time.Now().UTC()),
		LastSeen:      ts(c.LastSeen),
		ConfigStatus:  remoteConfigStatusV1(c),
		RunningConfig: effectiveConfigV1(c),
	}), nil
}

func (h *Fleet) ListAssignedPipelines(ctx context.Context, r *connect.Request[fleetv1.ListAssignedPipelinesRequest]) (*connect.Response[fleetv1.ListAssignedPipelinesResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	c, err := h.Svc.GetCollector(ctx, r.Msg.GetCollectorId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	ps, err := h.Svc.MatchingPipelinesFor(ctx, c.ID, c.LocalAttributes, c.RemoteAttributes, c.CollectorType, false)
	if err != nil {
		return nil, toConnectErr(err)
	}
	out := &fleetv1.ListAssignedPipelinesResponse{}
	for _, p := range ps {
		if r.Msg.Enabled != nil && p.Enabled != *r.Msg.Enabled {
			continue
		}
		out.Pipelines = append(out.Pipelines, pipelineToV2(p))
	}
	return connect.NewResponse(out), nil
}

func (h *Fleet) CheckPipeline(ctx context.Context, r *connect.Request[fleetv1.CheckPipelineRequest]) (*connect.Response[fleetv1.CheckPipelineResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	m := r.Msg
	d := checkContents(m.GetContents(), int32(m.GetConfigType()))
	if m.GetName() != "" {
		if err := fleet.ValidatePipelineName(m.GetName()); err != nil {
			d = append(d, &fleetv1.Diagnostic{Message: err.Error()})
		}
	}
	if _, err := fleet.CanonicalMatchers(m.GetMatchers()); err != nil {
		d = append(d, &fleetv1.Diagnostic{Message: err.Error()})
	}
	return connect.NewResponse(&fleetv1.CheckPipelineResponse{Ok: len(d) == 0, Diagnostics: d}), nil
}

func (h *Fleet) ListHistory(ctx context.Context, r *connect.Request[fleetv1.ListHistoryRequest]) (*connect.Response[fleetv1.ListHistoryResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	m := r.Msg
	f := store.RevisionFilter{}
	if m.GetPipelineId() != "" {
		id, err := fleet.ParsePipelineID(m.GetPipelineId())
		if err != nil {
			return nil, toConnectErr(err)
		}
		f.PipelineID = &id
	}
	if m.Since != nil {
		t := m.Since.AsTime()
		f.CreatedAfter = &t
	}
	if m.Until != nil {
		t := m.Until.AsTime()
		f.CreatedBefore = &t
	}
	revs, next, err := h.Pipelines.listRevisions(ctx, f, m.GetPageToken(), m.GetPageSize())
	if err != nil {
		return nil, err
	}
	out := &fleetv1.ListHistoryResponse{NextPageToken: next}
	for _, rv := range revs {
		out.Revisions = append(out.Revisions, revisionToEntry(rv))
	}
	return connect.NewResponse(out), nil
}

func (h *Fleet) GetHistoryEntry(ctx context.Context, r *connect.Request[fleetv1.GetHistoryEntryRequest]) (*connect.Response[fleetv1.HistoryEntry], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	rv, err := h.Pipelines.getRevision(ctx, r.Msg.GetRevisionId())
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(revisionToEntry(rv)), nil
}

func (h *Fleet) GetFleetSummary(ctx context.Context, _ *connect.Request[fleetv1.GetFleetSummaryRequest]) (*connect.Response[fleetv1.FleetSummary], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	cs, err := h.Svc.Store().ListCollectors(ctx)
	if err != nil {
		return nil, toConnectErr(err)
	}
	ps, err := h.Svc.Store().ListPipelines(ctx)
	if err != nil {
		return nil, toConnectErr(err)
	}
	now := time.Now().UTC()
	out := &fleetv1.FleetSummary{
		Collectors:          int32(len(cs)), //nolint:gosec
		CollectorsByHealth:  map[string]int32{},
		CollectorsByType:    map[string]int32{},
		CollectorsByVersion: map[string]int32{},
		CollectorsByOs:      map[string]int32{},
		Pipelines:           int32(len(ps)), //nolint:gosec
	}
	active := int32(0)
	for _, c := range cs {
		health := h.Svc.CollectorStatus(c, now)
		switch {
		case !fleet.IsActive(c):
			health = "inactive"
		case health == "":
			health = "unknown"
		}
		if fleet.IsActive(c) {
			active++
		}
		out.CollectorsByHealth[health]++
		typ := "ALLOY"
		if c.CollectorType == fleet.CollectorTypeOtel {
			typ = "OTEL"
		}
		out.CollectorsByType[typ]++
		attrs := fleet.MatchingAttributes(c.ID, c.LocalAttributes, c.RemoteAttributes)
		if v := attrs["collector.version"]; v != "" {
			out.CollectorsByVersion[v]++
		}
		if v := attrs["collector.os"]; v != "" {
			out.CollectorsByOs[v]++
		}
		if _, hash, err := h.Svc.PreviewConfig(ctx, c.ID); err == nil {
			if c.LastHash == hash && c.RCStatus != rcStatusFailed {
				out.CollectorsInSync++
			} else {
				out.CollectorsOutOfSync++
			}
		}
	}
	o := h.Svc.Options()
	out.CollectorQuota = &fleetv1.Quota{Used: active, Limit: int32(o.MaxCollectors)}       //nolint:gosec
	out.PipelineQuota = &fleetv1.Quota{Used: int32(len(ps)), Limit: int32(o.MaxPipelines)} //nolint:gosec
	return connect.NewResponse(out), nil
}

// rcStatusFailed is collector.v1.RemoteConfigStatuses_FAILED.
const rcStatusFailed = 3
