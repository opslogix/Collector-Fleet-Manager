package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"connectrpc.com/connect"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	collectorv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1/collectorv1connect"
	collectorv2 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2/collectorv2connect"
	fleetv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1/collectorfleetmanagerv1connect"
	pipelinev2 "github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2/pipelinev2connect"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

func newServer(t *testing.T) *httptest.Server {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	mux := http.NewServeMux()
	Register(mux, fleet.NewService(st, fleet.DefaultOptions()), func(context.Context) fleet.SelfMonitoringEndpoints {
		return fleet.SelfMonitoringEndpoints{PrometheusURL: "http://mimir/api/v1/push", LokiURL: "http://loki/loki/api/v1/push"}
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

func TestAlloyFlowEndToEnd(t *testing.T) {
	srv := newServer(t)
	ctx := context.Background()
	// Alloy speaks binary protobuf by default; the UI speaks JSON.
	alloy := collectorv1connect.NewCollectorServiceClient(http.DefaultClient, srv.URL)
	pipes := pipelinev2connect.NewPipelineServiceClient(http.DefaultClient, srv.URL, connect.WithProtoJSON())
	cols := collectorv2connect.NewCollectorServiceClient(http.DefaultClient, srv.URL, connect.WithProtoJSON())

	local := map[string]string{"collector.os": "linux", "collector.version": "v1.9.0", "env": "prod"}
	if _, err := alloy.RegisterCollector(ctx, connect.NewRequest(&collectorv1.RegisterCollectorRequest{Id: "host-1", Name: "host-1", LocalAttributes: local})); err != nil {
		t.Fatal(err)
	}

	// No pipelines yet: empty config.
	res, err := alloy.GetConfig(ctx, connect.NewRequest(&collectorv1.GetConfigRequest{Id: "host-1", LocalAttributes: local}))
	if err != nil {
		t.Fatal(err)
	}
	if res.Msg.Content != "" {
		t.Fatalf("expected empty config, got %q", res.Msg.Content)
	}

	// Invalid contents are rejected with InvalidArgument.
	_, err = pipes.CreatePipeline(ctx, connect.NewRequest(&pipelinev2.CreatePipelineRequest{Pipeline: &pipelinev2.Pipeline{Name: "broken", Contents: "prometheus.exporter.self \"x\" {", Matchers: []string{`env="prod"`}}}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("want invalid argument, got %v", err)
	}

	created, err := pipes.CreatePipeline(ctx, connect.NewRequest(&pipelinev2.CreatePipelineRequest{Pipeline: &pipelinev2.Pipeline{
		Name: "self_metrics", Contents: "prometheus.exporter.self \"x\" { }", Matchers: []string{`env=prod`}, Enabled: ptr(true), ConfigType: pipelinev2.ConfigType_CONFIG_TYPE_ALLOY,
	}}))
	if err != nil {
		t.Fatal(err)
	}
	if created.Msg.GetId() == "" || created.Msg.Matchers[0] != `env="prod"` {
		t.Fatalf("unexpected pipeline %+v", created.Msg)
	}

	res, err = alloy.GetConfig(ctx, connect.NewRequest(&collectorv1.GetConfigRequest{Id: "host-1", LocalAttributes: local}))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(res.Msg.Content, `declare "self_metrics"`) || !strings.Contains(res.Msg.Content, `self_metrics "default" { }`) {
		t.Fatalf("unexpected config:\n%s", res.Msg.Content)
	}

	// Same hash → not modified; collector reports it applied the config.
	applied := &collectorv1.RemoteConfigStatus{Status: collectorv1.RemoteConfigStatuses_RemoteConfigStatuses_APPLIED}
	res2, err := alloy.GetConfig(ctx, connect.NewRequest(&collectorv1.GetConfigRequest{Id: "host-1", LocalAttributes: local, Hash: res.Msg.Hash, RemoteConfigStatus: applied}))
	if err != nil {
		t.Fatal(err)
	}
	if !res2.Msg.NotModified {
		t.Fatal("expected not_modified")
	}

	// Remote attributes from the UI change matching.
	if _, err := cols.BulkUpdateCollectors(ctx, connect.NewRequest(&collectorv2.BulkUpdateCollectorsRequest{
		Ids: []string{"host-1"}, Ops: []*collectorv2.Operation{{Op: collectorv2.Operation_REPLACE, Path: "remoteAttributes.env", Value: ptr("dev")}},
	})); err != nil {
		t.Fatal(err)
	}
	res3, err := alloy.GetConfig(ctx, connect.NewRequest(&collectorv1.GetConfigRequest{Id: "host-1", LocalAttributes: local, Hash: res.Msg.Hash}))
	if err != nil {
		t.Fatal(err)
	}
	if res3.Msg.NotModified || res3.Msg.Content != "" {
		t.Fatalf("remote override should unassign the pipeline, got %+v", res3.Msg)
	}

	list, err := cols.ListCollectors(ctx, connect.NewRequest(&collectorv2.ListCollectorsRequest{IncludeState: true, Filter: &collectorv2.ListCollectorsFilter{Statuses: []string{"healthy"}}}))
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Msg.Collectors) != 1 || list.Msg.Collectors[0].State.GetStatus() != "healthy" {
		t.Fatalf("unexpected list %+v", list.Msg)
	}

	revs, err := pipes.ListPipelineRevisions(ctx, connect.NewRequest(&pipelinev2.ListPipelineRevisionsRequest{Id: created.Msg.GetId()}))
	if err != nil || len(revs.Msg.PipelineRevisions) != 1 || revs.Msg.PipelineRevisions[0].Operation != pipelinev2.PipelineRevision_INSERT {
		t.Fatalf("revisions: %v %+v", err, revs)
	}

	boot, err := pipes.CreateAlloyPipelines(ctx, connect.NewRequest(&pipelinev2.CreateAlloyPipelinesRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	if n := len(boot.Msg.Pipelines.Pipelines); n != 4 {
		t.Fatalf("expected 4 self-monitoring pipelines, got %d", n)
	}
	for _, p := range boot.Msg.Pipelines.Pipelines {
		if p.Source.GetType() != pipelinev2.PipelineSource_SOURCE_TYPE_GRAFANA {
			t.Errorf("%s: wrong source %v", p.Name, p.Source)
		}
	}
}

func TestFleetService(t *testing.T) {
	srv := newServer(t)
	ctx := context.Background()
	alloy := collectorv1connect.NewCollectorServiceClient(http.DefaultClient, srv.URL)
	pipes := pipelinev2connect.NewPipelineServiceClient(http.DefaultClient, srv.URL, connect.WithProtoJSON())
	fl := collectorfleetmanagerv1connect.NewFleetServiceClient(http.DefaultClient, srv.URL, connect.WithProtoJSON())

	for _, id := range []string{"a-1", "a-2", "b-1"} {
		local := map[string]string{"collector.os": "linux", "collector.version": "v1.10.0"}
		if _, err := alloy.RegisterCollector(ctx, connect.NewRequest(&collectorv1.RegisterCollectorRequest{Id: id, LocalAttributes: local})); err != nil {
			t.Fatal(err)
		}
	}
	p, err := pipes.CreatePipeline(ctx, connect.NewRequest(&pipelinev2.CreatePipelineRequest{Pipeline: &pipelinev2.Pipeline{
		Name: "linux", Contents: "prometheus.exporter.self \"x\" { }", Matchers: []string{`collector.os="linux"`}, Enabled: ptr(true),
	}}))
	if err != nil {
		t.Fatal(err)
	}

	assigned, err := fl.ListAssignedPipelines(ctx, connect.NewRequest(&fleetv1.ListAssignedPipelinesRequest{CollectorId: "a-1", Enabled: ptr(true)}))
	if err != nil || len(assigned.Msg.Pipelines) != 1 {
		t.Fatalf("assigned: %v %+v", err, assigned)
	}
	cfg, err := fl.RenderConfig(ctx, connect.NewRequest(&fleetv1.RenderConfigRequest{CollectorId: "a-1"}))
	if err != nil || !strings.Contains(cfg.Msg.Config, `linux "default" { }`) || cfg.Msg.Hash == "" {
		t.Fatalf("render: %v %+v", err, cfg)
	}

	check, err := fl.CheckPipeline(ctx, connect.NewRequest(&fleetv1.CheckPipelineRequest{Contents: "logging {}\n"}))
	if err != nil || check.Msg.Ok || len(check.Msg.Diagnostics) == 0 || check.Msg.Diagnostics[0].Line == 0 {
		t.Fatalf("check: %v %+v", err, check)
	}

	hist, err := fl.ListHistory(ctx, connect.NewRequest(&fleetv1.ListHistoryRequest{PipelineId: p.Msg.GetId()}))
	if err != nil || len(hist.Msg.Revisions) != 1 || hist.Msg.Revisions[0].Operation != pipelinev2.PipelineRevision_INSERT {
		t.Fatalf("history: %v %+v", err, hist)
	}
	entry, err := fl.GetHistoryEntry(ctx, connect.NewRequest(&fleetv1.GetHistoryEntryRequest{RevisionId: hist.Msg.Revisions[0].RevisionId}))
	if err != nil || entry.Msg.Snapshot.GetName() != "linux" {
		t.Fatalf("history entry: %v %+v", err, entry)
	}

	// A selection whose size changed since the UI counted it is rejected.
	sel := &fleetv1.CollectorSelection{Filter: &collectorv2.ListCollectorsFilter{Id: ptr("a-")}, ExpectedTotal: ptr(int32(3))}
	if _, err := fl.RemoveCollectors(ctx, connect.NewRequest(sel)); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("want failed precondition, got %v", err)
	}
	edited, err := fl.EditCollectors(ctx, connect.NewRequest(&fleetv1.EditCollectorsRequest{
		Selection: &fleetv1.CollectorSelection{Filter: &collectorv2.ListCollectorsFilter{Id: ptr("a-")}, SkipIds: []string{"a-2"}},
		Ops:       []*collectorv2.Operation{{Op: collectorv2.Operation_ADD, Path: "remoteAttributes.team", Value: ptr("x")}},
	}))
	if err != nil || edited.Msg.Affected != 1 {
		t.Fatalf("edit: %v %+v", err, edited)
	}
	sel.ExpectedTotal = ptr(int32(2))
	removed, err := fl.RemoveCollectors(ctx, connect.NewRequest(sel))
	if err != nil || removed.Msg.Affected != 2 {
		t.Fatalf("remove: %v %+v", err, removed)
	}

	sum, err := fl.GetFleetSummary(ctx, connect.NewRequest(&fleetv1.GetFleetSummaryRequest{}))
	if err != nil || sum.Msg.Collectors != 1 || sum.Msg.Pipelines != 1 || sum.Msg.CollectorsByOs["linux"] != 1 || sum.Msg.CollectorQuota.GetUsed() != 1 {
		t.Fatalf("summary: %v %+v", err, sum)
	}
}
