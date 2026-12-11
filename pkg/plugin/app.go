package plugin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
	"github.com/grafana/grafana-plugin-sdk-go/backend/resource/httpadapter"
	"github.com/grafana/grafana-plugin-sdk-go/config"

	"github.com/opslogix/collectorfleetmanager/pkg/api"
	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	"github.com/opslogix/collectorfleetmanager/pkg/network"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

var (
	_ backend.CallResourceHandler   = (*App)(nil)
	_ instancemgmt.InstanceDisposer = (*App)(nil)
	_ backend.CheckHealthHandler    = (*App)(nil)
)

// Settings is the plugin's jsonData.
type Settings struct {
	// PublicURL is Grafana's address as collectors reach it.
	PublicURL string `json:"publicUrl"`

	// DataPath overrides where the SQLite database is stored.
	DataPath string `json:"dataPath"`

	// Destinations for the generated self-monitoring pipelines.
	MetricsWriteURL      string `json:"metricsWriteUrl"`
	MetricsWriteUsername string `json:"metricsWriteUsername"`
	LogsWriteURL         string `json:"logsWriteUrl"`
	LogsWriteUsername    string `json:"logsWriteUsername"`
	OTLPEndpoint         string `json:"otlpEndpoint"`

	// Health thresholds and limits (zero keeps the default).
	UnhealthyAfterSeconds      int  `json:"unhealthyAfterSeconds"`
	InactiveAfterMinutes       int  `json:"inactiveAfterMinutes"`
	DeleteInactiveAfterDays    int  `json:"deleteInactiveAfterDays"`
	MaxPipelines               int  `json:"maxPipelines"`
	MaxCollectors              int  `json:"maxCollectors"`
	DisableInactiveCollectorGC bool `json:"disableInactiveCollectorGc"`
}

const pluginID = "opslogix-collectorfleetmanager-app"

// App is the CollectorFleetManager app instance (one per Grafana org).
type App struct {
	backend.CallResourceHandler
	settings  Settings
	st        *store.Store
	svc       *fleet.Service
	net       *network.Manager
	ingestURL string
	cancel    context.CancelFunc
}

func dataDir(s Settings) string {
	if s.DataPath != "" {
		return s.DataPath
	}
	if v := os.Getenv("CFM_DATA_PATH"); v != "" {
		return v
	}
	if v := os.Getenv("GF_PATHS_DATA"); v != "" {
		return filepath.Join(v, "collectorfleetmanager")
	}
	const grafanaDefault = "/var/lib/grafana"
	if fi, err := os.Stat(grafanaDefault); err == nil && fi.IsDir() {
		return filepath.Join(grafanaDefault, "collectorfleetmanager")
	}
	if d, err := os.UserCacheDir(); err == nil {
		return filepath.Join(d, "collectorfleetmanager")
	}
	return filepath.Join(os.TempDir(), "collectorfleetmanager")
}

func optionsFrom(s Settings) fleet.Options {
	o := fleet.DefaultOptions()
	if s.UnhealthyAfterSeconds > 0 {
		o.UnhealthyAfter = time.Duration(s.UnhealthyAfterSeconds) * time.Second
	}
	if s.InactiveAfterMinutes > 0 {
		o.InactiveAfter = time.Duration(s.InactiveAfterMinutes) * time.Minute
	}
	if s.DeleteInactiveAfterDays > 0 {
		o.DeleteInactiveAfter = time.Duration(s.DeleteInactiveAfterDays) * 24 * time.Hour
	}
	if s.DisableInactiveCollectorGC {
		o.DeleteInactiveAfter = 0
	}
	if s.MaxPipelines > 0 {
		o.MaxPipelines = s.MaxPipelines
	}
	if s.MaxCollectors > 0 {
		o.MaxCollectors = s.MaxCollectors
	}
	return o
}

// NewApp creates an App instance for the org in ctx.
func NewApp(ctx context.Context, settings backend.AppInstanceSettings) (instancemgmt.Instance, error) {
	var s Settings
	if len(settings.JSONData) > 0 {
		if err := json.Unmarshal(settings.JSONData, &s); err != nil {
			return nil, fmt.Errorf("parse plugin settings: %w", err)
		}
	}
	orgID := orgIDFromNamespace(backend.PluginConfigFromContext(ctx).Namespace)
	dbPath := filepath.Join(dataDir(s), fmt.Sprintf("org_%d.db", orgID))
	st, err := store.Open(dbPath)
	if err != nil {
		return nil, fmt.Errorf("open database %s: %w", dbPath, err)
	}
	log.DefaultLogger.Info("CollectorFleetManager database opened", "path", dbPath, "org", orgID)

	app := &App{settings: s, st: st, svc: fleet.NewService(st, optionsFrom(s))}
	mux := http.NewServeMux()
	api.Register(mux, app.svc, app.endpoints)
	app.ingestURL = ingestURL(ctx, s)
	app.net = network.NewManager(st, app.svc, app.networkEndpoints)
	app.net.Register(mux)
	app.registerRoutes(mux)
	app.CallResourceHandler = httpadapter.New(withBody(mux))

	bg, cancel := context.WithCancel(context.Background())
	app.cancel = cancel
	go app.reconcileLoop(bg)
	go app.networkLoop(bg)
	return app, nil
}

func (a *App) endpoints(context.Context) fleet.SelfMonitoringEndpoints {
	return fleet.SelfMonitoringEndpoints{
		PrometheusURL: a.settings.MetricsWriteURL, PrometheusUsername: a.settings.MetricsWriteUsername,
		LokiURL: a.settings.LogsWriteURL, LokiUsername: a.settings.LogsWriteUsername, OTLPEndpoint: a.settings.OTLPEndpoint,
	}
}

// networkEndpoints tells generated discovery pipelines where to report.
func (a *App) networkEndpoints(context.Context) network.Endpoints {
	return network.Endpoints{
		IngestURL:       a.ingestURL,
		MetricsURL:      a.settings.MetricsWriteURL,
		MetricsUsername: a.settings.MetricsWriteUsername,
	}
}

// orgIDFromNamespace maps a Grafana namespace to the org whose database the
// instance uses: "default" is org 1, "org-N" is org N, and a Cloud stack
// ("stacks-N") has a single org, 1. The number keeps existing org_N.db files.
func orgIDFromNamespace(ns string) int64 {
	if n, ok := strings.CutPrefix(ns, "org-"); ok {
		if id, err := strconv.ParseInt(n, 10, 64); err == nil && id > 0 {
			return id
		}
	}
	return 1
}

// ingestURL is the discovery report endpoint as collectors reach it. The
// background loop has no request context, so it is worked out once here.
func ingestURL(ctx context.Context, s Settings) string {
	base := s.PublicURL
	if base == "" {
		if cfg := config.GrafanaConfigFromContext(ctx); cfg != nil {
			base, _ = cfg.AppURL()
		}
	}
	if base == "" {
		base = "http://localhost:3000/"
	}
	id := backend.PluginConfigFromContext(ctx).PluginID
	if id == "" {
		id = pluginID
	}
	return strings.TrimRight(base, "/") + "/api/plugins/" + id + "/resources/network/write"
}

// networkLoop rewrites discovery pipelines whose learned targets changed and
// prunes stale neighbor rows.
func (a *App) networkLoop(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	n := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if err := a.net.FlushDirty(ctx); err != nil && ctx.Err() == nil {
			log.DefaultLogger.Warn("network discovery pipeline update failed", "error", err)
		}
		if n++; n%20 == 0 {
			if err := a.net.Maintain(ctx); err != nil && ctx.Err() == nil {
				log.DefaultLogger.Warn("network discovery maintenance failed", "error", err)
			}
		}
	}
}

func (a *App) reconcileLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		if err := a.svc.Reconcile(ctx); err != nil && ctx.Err() == nil {
			log.DefaultLogger.Warn("collector reconcile failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// Dispose stops background work and closes the database when settings change.
func (a *App) Dispose() {
	if a.cancel != nil {
		a.cancel()
	}
	if a.st != nil {
		_ = a.st.Close()
	}
}

// CheckHealth reports database reachability.
func (a *App) CheckHealth(ctx context.Context, _ *backend.CheckHealthRequest) (*backend.CheckHealthResult, error) {
	n, err := a.st.CountCollectors(ctx)
	if err != nil {
		return &backend.CheckHealthResult{Status: backend.HealthStatusError, Message: "database error: " + err.Error()}, nil
	}
	p, _ := a.st.CountPipelines(ctx)
	return &backend.CheckHealthResult{
		Status:  backend.HealthStatusOk,
		Message: fmt.Sprintf("CollectorFleetManager is running: %d collectors, %d pipelines", n, p),
	}, nil
}

// withBody gives bodiless requests an empty body. The SDK's HTTP adapter builds
// GET requests with a nil Body, which connect handlers close unconditionally;
// Alloy fetches its configuration with connect GET requests.
func withBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body == nil {
			r.Body = http.NoBody
		}
		next.ServeHTTP(w, r)
	})
}
