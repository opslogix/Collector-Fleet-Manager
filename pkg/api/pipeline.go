package api

import (
	"context"
	"errors"
	"strconv"

	"connectrpc.com/connect"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	fleetv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1"
	pipelinev1 "github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v1"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v1/pipelinev1connect"
	pipelinev2 "github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2/pipelinev2connect"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// PipelineV2 implements pipeline.v2.PipelineService.
type PipelineV2 struct {
	pipelinev2connect.UnimplementedPipelineServiceHandler
	Svc *fleet.Service
	// Endpoints returns the destinations for generated self-monitoring pipelines.
	Endpoints func(ctx context.Context) fleet.SelfMonitoringEndpoints
}

func (h *PipelineV2) GetPipeline(ctx context.Context, r *connect.Request[pipelinev2.GetPipelineRequest]) (*connect.Response[pipelinev2.Pipeline], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	id, err := fleet.ParsePipelineID(r.Msg.GetId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	p, err := h.Svc.GetPipeline(ctx, id)
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(pipelineToV2(p)), nil
}

func (h *PipelineV2) GetPipelineID(ctx context.Context, r *connect.Request[pipelinev2.GetPipelineIDRequest]) (*connect.Response[pipelinev2.GetPipelineIDResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	p, err := h.Svc.GetPipelineByName(ctx, r.Msg.GetName())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&pipelinev2.GetPipelineIDResponse{Id: p.IDString()}), nil
}

func pipelineFilterV2(f *pipelinev2.ListPipelinesFilter) fleet.PipelineFilter {
	if f == nil {
		return fleet.PipelineFilter{}
	}
	return fleet.PipelineFilter{Name: f.GetName(), Enabled: f.Enabled}
}

func (h *PipelineV2) ListPipelines(ctx context.Context, r *connect.Request[pipelinev2.ListPipelinesRequest]) (*connect.Response[pipelinev2.ListPipelinesResponse], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	by := fleet.PipelineSortName
	if r.Msg.GetSortBy() == pipelinev2.ListPipelinesRequest_SORT_BY_LAST_MODIFIED {
		by = fleet.PipelineSortLastModified
	}
	ps, err := h.Svc.ListPipelines(ctx, pipelineFilterV2(r.Msg.Filter), by, r.Msg.GetSortDescending())
	if err != nil {
		return nil, toConnectErr(err)
	}
	from, to, next := pageBounds(r.Msg.GetPageToken(), r.Msg.GetPageSize(), len(ps))
	out := &pipelinev2.ListPipelinesResponse{NextPageToken: next}
	for _, p := range ps[from:to] {
		out.Pipelines = append(out.Pipelines, pipelineToV2(p))
	}
	return connect.NewResponse(out), nil
}

func (h *PipelineV2) createAlloyPipelines(ctx context.Context, e fleet.SelfMonitoringEndpoints) ([]*store.Pipeline, error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	if h.Endpoints != nil {
		def := h.Endpoints(ctx)
		if e.PrometheusURL == "" {
			e.PrometheusURL, e.PrometheusUsername = def.PrometheusURL, def.PrometheusUsername
		}
		if e.LokiURL == "" {
			e.LokiURL, e.LokiUsername = def.LokiURL, def.LokiUsername
		}
		if e.OTLPEndpoint == "" {
			e.OTLPEndpoint = def.OTLPEndpoint
		}
	}
	if e.PrometheusURL == "" && e.LokiURL == "" {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("no metrics or logs endpoint configured: set them in the plugin configuration"))
	}
	var created []*store.Pipeline
	for _, p := range fleet.SelfMonitoringPipelines(e) {
		if _, err := h.Svc.GetPipelineByName(ctx, p.Name); err == nil {
			continue // never overwrite a user-edited generated pipeline
		}
		cp, err := h.Svc.CreatePipeline(ctx, p, author, false)
		if err != nil {
			return nil, toConnectErr(err)
		}
		created = append(created, cp)
	}
	return created, nil
}

func (h *PipelineV2) CreatePipeline(ctx context.Context, r *connect.Request[pipelinev2.CreatePipelineRequest]) (*connect.Response[pipelinev2.Pipeline], error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	p, err := pipelineFromV2(r.Msg.Pipeline)
	if err != nil {
		return nil, err
	}
	p.ID = 0
	out, err := h.Svc.CreatePipeline(ctx, p, author, r.Msg.GetValidateOnly())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(pipelineToV2(out)), nil
}

func (h *PipelineV2) UpdatePipeline(ctx context.Context, r *connect.Request[pipelinev2.UpdatePipelineRequest]) (*connect.Response[pipelinev2.Pipeline], error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	p, err := pipelineFromV2(r.Msg.Pipeline)
	if err != nil {
		return nil, err
	}
	if p.ID == 0 {
		existing, err := h.Svc.GetPipelineByName(ctx, p.Name)
		if err != nil {
			return nil, toConnectErr(err)
		}
		p.ID = existing.ID
	}
	out, err := h.Svc.UpdatePipeline(ctx, p, author, r.Msg.GetValidateOnly())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(pipelineToV2(out)), nil
}

func (h *PipelineV2) UpsertPipeline(ctx context.Context, r *connect.Request[pipelinev2.UpsertPipelineRequest]) (*connect.Response[pipelinev2.Pipeline], error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	p, err := pipelineFromV2(r.Msg.Pipeline)
	if err != nil {
		return nil, err
	}
	out, err := h.Svc.UpsertPipeline(ctx, p, author, r.Msg.GetValidateOnly())
	if err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(pipelineToV2(out)), nil
}

func (h *PipelineV2) DeletePipeline(ctx context.Context, r *connect.Request[pipelinev2.DeletePipelineRequest]) (*connect.Response[pipelinev2.DeletePipelineResponse], error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	id, err := fleet.ParsePipelineID(r.Msg.GetId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	if err := h.Svc.DeletePipeline(ctx, id, author); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&pipelinev2.DeletePipelineResponse{}), nil
}

func (h *PipelineV2) bulkDelete(ctx context.Context, ids []string) (int, error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, s := range ids {
		id, err := fleet.ParsePipelineID(s)
		if err != nil {
			return n, toConnectErr(err)
		}
		if err := h.Svc.DeletePipeline(ctx, id, author); err != nil {
			if errors.Is(err, fleet.ErrNotFound) {
				continue
			}
			return n, toConnectErr(err)
		}
		n++
	}
	return n, nil
}

func (h *PipelineV2) BulkDeletePipelines(ctx context.Context, r *connect.Request[pipelinev2.BulkDeletePipelinesRequest]) (*connect.Response[pipelinev2.BulkDeletePipelinesResponse], error) {
	if _, err := h.bulkDelete(ctx, r.Msg.GetIds()); err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev2.BulkDeletePipelinesResponse{}), nil
}

// checkContents validates pipeline contents and returns any problems found.
func checkContents(contents string, configType int32) []*fleetv1.Diagnostic {
	errs := fleet.ValidateAlloy(contents)
	if configType == fleet.ConfigTypeOtel {
		errs = fleet.ValidateOtelYAML(contents)
	}
	out := make([]*fleetv1.Diagnostic, 0, len(errs))
	for _, e := range errs {
		out = append(out, &fleetv1.Diagnostic{
			Message: e.Message,
			Line:    int32(e.Line), Column: int32(e.Column), //nolint:gosec
			EndLine: int32(e.EndLine), EndColumn: int32(e.EndColumn), //nolint:gosec
		})
	}
	return out
}

func revisionToV2(rv *store.Revision) *pipelinev2.PipelineRevision {
	out := &pipelinev2.PipelineRevision{
		RevisionId: strconv.FormatInt(rv.ID, 10),
		Snapshot:   pipelineToV2(rv.Snapshot),
		CreatedAt:  ts(rv.CreatedAt),
		Operation:  pipelinev2.PipelineRevision_Operation(rv.Operation),
	}
	return out
}

func revisionToEntry(rv *store.Revision) *fleetv1.HistoryEntry {
	return &fleetv1.HistoryEntry{
		RevisionId: strconv.FormatInt(rv.ID, 10),
		Snapshot:   pipelineToV2(rv.Snapshot),
		CreatedAt:  ts(rv.CreatedAt),
		Operation:  pipelinev2.PipelineRevision_Operation(rv.Operation),
		Author:     rv.Author,
	}
}

func (h *PipelineV2) ListPipelinesRevisions(ctx context.Context, _ *connect.Request[pipelinev2.ListPipelinesRevisionsRequest]) (*connect.Response[pipelinev2.PipelineRevisions], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	revs, err := h.allRevisions(ctx, store.RevisionFilter{})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev2.PipelineRevisions{PipelineRevisions: revs}), nil
}

// allRevisions returns every revision matching f, newest first.
func (h *PipelineV2) allRevisions(ctx context.Context, f store.RevisionFilter) ([]*pipelinev2.PipelineRevision, error) {
	var out []*pipelinev2.PipelineRevision
	token := ""
	for {
		revs, next, err := h.listRevisions(ctx, f, token, maxPageSize)
		if err != nil {
			return nil, err
		}
		for _, rv := range revs {
			out = append(out, revisionToV2(rv))
		}
		if next == "" {
			return out, nil
		}
		token = next
	}
}

// listRevisions returns one page of stored revisions, newest first.
func (h *PipelineV2) listRevisions(ctx context.Context, f store.RevisionFilter, token string, size int32) ([]*store.Revision, string, error) {
	off, _ := strconv.Atoi(token)
	n := int(size)
	if n <= 0 {
		n = defaultPageSize
	}
	if n > maxPageSize {
		n = maxPageSize
	}
	revs, total, err := h.Svc.Store().ListRevisions(ctx, f, off, n)
	if err != nil {
		return nil, "", toConnectErr(err)
	}
	next := ""
	if off+n < total {
		next = strconv.Itoa(off + n)
	}
	return revs, next, nil
}

func (h *PipelineV2) ListPipelineRevisions(ctx context.Context, r *connect.Request[pipelinev2.ListPipelineRevisionsRequest]) (*connect.Response[pipelinev2.PipelineRevisions], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	id, err := fleet.ParsePipelineID(r.Msg.GetId())
	if err != nil {
		return nil, toConnectErr(err)
	}
	revs, err := h.allRevisions(ctx, store.RevisionFilter{PipelineID: &id})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev2.PipelineRevisions{PipelineRevisions: revs}), nil
}

func (h *PipelineV2) GetPipelineRevision(ctx context.Context, r *connect.Request[pipelinev2.GetPipelineRevisionRequest]) (*connect.Response[pipelinev2.PipelineRevision], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	rv, err := h.getRevision(ctx, r.Msg.GetRevisionId())
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(revisionToV2(rv)), nil
}

func (h *PipelineV2) getRevision(ctx context.Context, revisionID string) (*store.Revision, error) {
	id, err := strconv.ParseInt(revisionID, 10, 64)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid revision id"))
	}
	rv, err := h.Svc.Store().GetRevision(ctx, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return nil, connect.NewError(connect.CodeNotFound, err)
		}
		return nil, toConnectErr(err)
	}
	return rv, nil
}

func (h *PipelineV2) SyncPipelines(ctx context.Context, r *connect.Request[pipelinev2.SyncPipelinesRequest]) (*connect.Response[pipelinev2.SyncPipelinesResponse], error) {
	author, err := require(ctx, RoleEditor)
	if err != nil {
		return nil, err
	}
	src := r.Msg.GetSource()
	var want []*store.Pipeline
	for _, p := range r.Msg.GetPipelines() {
		sp, err := pipelineFromV2(p)
		if err != nil {
			return nil, err
		}
		sp.ID = 0
		want = append(want, sp)
	}
	if err := h.Svc.SyncPipelines(ctx, int32(src.GetType()), src.GetNamespace(), want, author); err != nil {
		return nil, toConnectErr(err)
	}
	return connect.NewResponse(&pipelinev2.SyncPipelinesResponse{}), nil
}

// ---------------------------------------------------------------------------
// pipeline.v1 — the documented public API; it delegates to v2.

// PipelineV1 implements pipeline.v1.PipelineService.
type PipelineV1 struct {
	pipelinev1connect.UnimplementedPipelineServiceHandler
	V2 *PipelineV2
}

func toV1Pipeline(p *pipelinev2.Pipeline) *pipelinev1.Pipeline {
	out := &pipelinev1.Pipeline{}
	convertSameShape(p, out)
	return out
}

func toV2Pipeline(p *pipelinev1.Pipeline) *pipelinev2.Pipeline {
	if p == nil {
		return nil
	}
	out := &pipelinev2.Pipeline{}
	convertSameShape(p, out)
	return out
}

func (h *PipelineV1) GetPipeline(ctx context.Context, r *connect.Request[pipelinev1.GetPipelineRequest]) (*connect.Response[pipelinev1.Pipeline], error) {
	res, err := h.V2.GetPipeline(ctx, connect.NewRequest(&pipelinev2.GetPipelineRequest{Id: r.Msg.GetId()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(toV1Pipeline(res.Msg)), nil
}

func (h *PipelineV1) GetPipelineID(ctx context.Context, r *connect.Request[pipelinev1.GetPipelineIDRequest]) (*connect.Response[pipelinev1.GetPipelineIDResponse], error) {
	res, err := h.V2.GetPipelineID(ctx, connect.NewRequest(&pipelinev2.GetPipelineIDRequest{Name: r.Msg.GetName()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev1.GetPipelineIDResponse{Id: res.Msg.GetId()}), nil
}

func (h *PipelineV1) ListPipelines(ctx context.Context, r *connect.Request[pipelinev1.ListPipelinesRequest]) (*connect.Response[pipelinev1.Pipelines], error) {
	if _, err := require(ctx, RoleViewer); err != nil {
		return nil, err
	}
	m := r.Msg
	var ps []*store.Pipeline
	var err error
	if len(m.LocalAttributes) > 0 || len(m.RemoteAttributes) > 0 || m.ConfigType != nil {
		id := m.LocalAttributes["collector.ID"]
		ps, err = h.V2.Svc.MatchingPipelinesFor(ctx, id, nonNil(m.LocalAttributes), nonNil(m.RemoteAttributes), int32(m.GetConfigType()), false)
	} else {
		ps, err = h.V2.Svc.ListPipelines(ctx, fleet.PipelineFilter{}, fleet.PipelineSortName, false)
	}
	if err != nil {
		return nil, toConnectErr(err)
	}
	out := &pipelinev1.Pipelines{}
	for _, p := range ps {
		if m.Enabled != nil && p.Enabled != *m.Enabled {
			continue
		}
		out.Pipelines = append(out.Pipelines, toV1Pipeline(pipelineToV2(p)))
	}
	return connect.NewResponse(out), nil
}

func (h *PipelineV1) CreatePipeline(ctx context.Context, r *connect.Request[pipelinev1.CreatePipelineRequest]) (*connect.Response[pipelinev1.Pipeline], error) {
	res, err := h.V2.CreatePipeline(ctx, connect.NewRequest(&pipelinev2.CreatePipelineRequest{Pipeline: toV2Pipeline(r.Msg.Pipeline), ValidateOnly: r.Msg.GetValidateOnly()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(toV1Pipeline(res.Msg)), nil
}

func (h *PipelineV1) UpdatePipeline(ctx context.Context, r *connect.Request[pipelinev1.UpdatePipelineRequest]) (*connect.Response[pipelinev1.Pipeline], error) {
	res, err := h.V2.UpdatePipeline(ctx, connect.NewRequest(&pipelinev2.UpdatePipelineRequest{Pipeline: toV2Pipeline(r.Msg.Pipeline), ValidateOnly: r.Msg.GetValidateOnly()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(toV1Pipeline(res.Msg)), nil
}

func (h *PipelineV1) UpsertPipeline(ctx context.Context, r *connect.Request[pipelinev1.UpsertPipelineRequest]) (*connect.Response[pipelinev1.Pipeline], error) {
	res, err := h.V2.UpsertPipeline(ctx, connect.NewRequest(&pipelinev2.UpsertPipelineRequest{Pipeline: toV2Pipeline(r.Msg.Pipeline), ValidateOnly: r.Msg.GetValidateOnly()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(toV1Pipeline(res.Msg)), nil
}

func (h *PipelineV1) DeletePipeline(ctx context.Context, r *connect.Request[pipelinev1.DeletePipelineRequest]) (*connect.Response[pipelinev1.DeletePipelineResponse], error) {
	if _, err := h.V2.DeletePipeline(ctx, connect.NewRequest(&pipelinev2.DeletePipelineRequest{Id: r.Msg.GetId()})); err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev1.DeletePipelineResponse{}), nil
}

func (h *PipelineV1) BulkDeletePipelines(ctx context.Context, r *connect.Request[pipelinev1.BulkDeletePipelinesRequest]) (*connect.Response[pipelinev1.BulkDeletePipelinesResponse], error) {
	if _, err := h.V2.bulkDelete(ctx, r.Msg.GetIds()); err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev1.BulkDeletePipelinesResponse{}), nil
}

func revisionsToV1(in []*pipelinev2.PipelineRevision) *pipelinev1.PipelineRevisions {
	out := &pipelinev1.PipelineRevisions{}
	for _, rv := range in {
		v1 := &pipelinev1.PipelineRevision{}
		convertSameShape(rv, v1)
		out.PipelineRevisions = append(out.PipelineRevisions, v1)
	}
	return out
}

func (h *PipelineV1) ListPipelinesRevisions(ctx context.Context, _ *connect.Request[pipelinev1.ListPipelinesRevisionsRequest]) (*connect.Response[pipelinev1.PipelineRevisions], error) {
	res, err := h.V2.ListPipelinesRevisions(ctx, connect.NewRequest(&pipelinev2.ListPipelinesRevisionsRequest{}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(revisionsToV1(res.Msg.PipelineRevisions)), nil
}

func (h *PipelineV1) ListPipelineRevisions(ctx context.Context, r *connect.Request[pipelinev1.ListPipelineRevisionsRequest]) (*connect.Response[pipelinev1.PipelineRevisions], error) {
	res, err := h.V2.ListPipelineRevisions(ctx, connect.NewRequest(&pipelinev2.ListPipelineRevisionsRequest{Id: r.Msg.GetId()}))
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(revisionsToV1(res.Msg.PipelineRevisions)), nil
}

func (h *PipelineV1) GetPipelineRevision(ctx context.Context, r *connect.Request[pipelinev1.GetPipelineRevisionRequest]) (*connect.Response[pipelinev1.PipelineRevision], error) {
	res, err := h.V2.GetPipelineRevision(ctx, connect.NewRequest(&pipelinev2.GetPipelineRevisionRequest{RevisionId: r.Msg.GetRevisionId()}))
	if err != nil {
		return nil, err
	}
	out := &pipelinev1.PipelineRevision{}
	convertSameShape(res.Msg, out)
	return connect.NewResponse(out), nil
}

func (h *PipelineV1) SyncPipelines(ctx context.Context, r *connect.Request[pipelinev1.SyncPipelinesRequest]) (*connect.Response[pipelinev1.SyncPipelinesResponse], error) {
	req := &pipelinev2.SyncPipelinesRequest{}
	convertSameShape(r.Msg, req)
	if _, err := h.V2.SyncPipelines(ctx, connect.NewRequest(req)); err != nil {
		return nil, err
	}
	return connect.NewResponse(&pipelinev1.SyncPipelinesResponse{}), nil
}

func nonNil(m map[string]string) map[string]string {
	if m == nil {
		return map[string]string{}
	}
	return m
}

func (h *PipelineV2) CreateAlloyPipelines(ctx context.Context, r *connect.Request[pipelinev2.CreateAlloyPipelinesRequest]) (*connect.Response[pipelinev2.CreateAlloyPipelinesResponse], error) {
	m := r.Msg
	ps, err := h.createAlloyPipelines(ctx, fleet.SelfMonitoringEndpoints{
		PrometheusURL: m.GetMimirUrl(), PrometheusUsername: m.GetMimirUsername(),
		LokiURL: m.GetLokiUrl(), LokiUsername: m.GetLokiUsername(), OTLPEndpoint: m.GetOtlpEndpoint(),
	})
	if err != nil {
		return nil, err
	}
	out := &pipelinev2.Pipelines{}
	for _, p := range ps {
		out.Pipelines = append(out.Pipelines, pipelineToV2(p))
	}
	return connect.NewResponse(&pipelinev2.CreateAlloyPipelinesResponse{Pipelines: out}), nil
}

func (h *PipelineV1) CreateAlloyPipelines(ctx context.Context, r *connect.Request[pipelinev1.CreateAlloyPipelinesRequest]) (*connect.Response[pipelinev1.CreateAlloyPipelinesResponse], error) {
	req := &pipelinev2.CreateAlloyPipelinesRequest{}
	convertSameShape(r.Msg, req)
	res, err := h.V2.CreateAlloyPipelines(ctx, connect.NewRequest(req))
	if err != nil {
		return nil, err
	}
	out := &pipelinev1.CreateAlloyPipelinesResponse{}
	convertSameShape(res.Msg, out)
	return connect.NewResponse(out), nil
}
