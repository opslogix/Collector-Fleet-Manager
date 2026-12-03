package plugin

import (
	"encoding/json"
	"net/http"
)

// handleInfo returns non-secret runtime facts the UI shows on the API tab.
func (a *App) handleInfo(w http.ResponseWriter, _ *http.Request) {
	o := a.svc.Options()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"unhealthyAfterSeconds": int(o.UnhealthyAfter.Seconds()),
		"inactiveAfterMinutes":  int(o.InactiveAfter.Minutes()),
		"maxPipelines":          o.MaxPipelines,
		"maxCollectors":         o.MaxCollectors,
		"selfMonitoringReady":   a.settings.MetricsWriteURL != "" || a.settings.LogsWriteURL != "",
	})
}

func (a *App) registerRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/info", a.handleInfo)
}
