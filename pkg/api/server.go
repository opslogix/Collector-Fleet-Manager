package api

import (
	"context"
	"net/http"

	"connectrpc.com/connect"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1/collectorv1connect"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v2/collectorv2connect"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/collectorfleetmanager/v1/collectorfleetmanagerv1connect"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v1/pipelinev1connect"
	"github.com/opslogix/collectorfleetmanager/pkg/gen/pipeline/v2/pipelinev2connect"
)

// Register mounts the public Fleet Management services and CollectorFleetManager's
// own FleetService on mux. Paths follow the
// connect convention "/<package>.<Service>/<Method>", so a remotecfg url of
// ".../api/plugins/<plugin-id>/resources" resolves the same way it does
// against the hosted service.
func Register(mux *http.ServeMux, svc *fleet.Service, endpoints func(ctx context.Context) fleet.SelfMonitoringEndpoints) {
	opts := []connect.HandlerOption{}
	cv2 := &CollectorV2{Svc: svc}
	pv2 := &PipelineV2{Svc: svc, Endpoints: endpoints}

	for _, mount := range []func() (string, http.Handler){
		func() (string, http.Handler) {
			return collectorv1connect.NewCollectorServiceHandler(&CollectorV1{Svc: svc, V2: cv2}, opts...)
		},
		func() (string, http.Handler) { return collectorv2connect.NewCollectorServiceHandler(cv2, opts...) },
		func() (string, http.Handler) {
			return pipelinev1connect.NewPipelineServiceHandler(&PipelineV1{V2: pv2}, opts...)
		},
		func() (string, http.Handler) { return pipelinev2connect.NewPipelineServiceHandler(pv2, opts...) },
		func() (string, http.Handler) {
			return collectorfleetmanagerv1connect.NewFleetServiceHandler(&Fleet{Svc: svc, Pipelines: pv2}, opts...)
		},
	} {
		path, h := mount()
		mux.Handle(path, h)
	}
}
