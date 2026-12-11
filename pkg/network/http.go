package network

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"

	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// Role levels.
const (
	roleNone = iota
	roleViewer
	roleEditor
	roleAdmin
)

func caller(ctx context.Context) (string, int) {
	pc := backend.PluginConfigFromContext(ctx)
	if pc.User == nil {
		return "", roleAdmin
	}
	login := pc.User.Login
	if login == "" {
		login = pc.User.Email
	}
	level := map[string]int{"Viewer": roleViewer, "Editor": roleEditor, "Admin": roleAdmin}[pc.User.Role]
	return login, level
}

type apiError struct {
	Error string `json:"error"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, err error) {
	// Most remaining errors are pipeline validation or limit errors from the
	// fleet service, which the user can act on.
	status := http.StatusBadRequest
	switch {
	case errors.Is(err, store.ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, store.ErrAlreadyExists):
		status = http.StatusConflict
	}
	writeJSON(w, status, apiError{Error: err.Error()})
}

// guard wraps a handler with a minimum role.
func guard(level int, h func(w http.ResponseWriter, r *http.Request, login string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		login, have := caller(r.Context())
		if have < level {
			need := map[int]string{roleViewer: "Viewer", roleEditor: "Editor", roleAdmin: "Admin"}[level]
			writeJSON(w, http.StatusForbidden, apiError{Error: "this action requires the " + need + " role"})
			return
		}
		h(w, r, login)
	}
}

func pathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, invalidf("invalid discovery id %q", r.PathValue("id"))
	}
	return id, nil
}

func decodeBody(r *http.Request, v any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	if err := dec.Decode(v); err != nil {
		return invalidf("invalid request body: %v", err)
	}
	return nil
}

// ---------------------------------------------------------------------------
// JSON shapes

type scanJSON struct {
	ID           int64      `json:"id"`
	Config       ScanConfig `json:"config"`
	Learned      []string   `json:"learned"`
	TargetCount  int        `json:"targetCount"`
	PipelineName string     `json:"pipelineName"`
	PipelineID   string     `json:"pipelineId,omitempty"`
	Devices      int        `json:"devices"`
	Responding   int        `json:"responding"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}

// Device statuses derived from poll times.
const (
	StatusResponding    = "responding"
	StatusNotResponding = "not_responding"
	StatusNeighborOnly  = "neighbor_only"
)

type deviceJSON struct {
	Address          string    `json:"address"`
	SysName          string    `json:"sysName"`
	SysDescr         string    `json:"sysDescr"`
	SysObjectID      string    `json:"sysObjectId"`
	SysLocation      string    `json:"sysLocation"`
	SysContact       string    `json:"sysContact"`
	UptimeSeconds    float64   `json:"uptimeSeconds"`
	Vendor           string    `json:"vendor"`
	EnterpriseNumber int       `json:"enterpriseNumber,omitempty"`
	Kind             string    `json:"kind"`
	Model            string    `json:"model"`
	ScanID           int64     `json:"scanId"`
	ScanName         string    `json:"scanName"`
	CollectorID      string    `json:"collectorId"`
	FoundVia         string    `json:"foundVia"`
	SNMPOK           bool      `json:"snmpOk"`
	Status           string    `json:"status"`
	State            string    `json:"state"`
	FirstSeen        time.Time `json:"firstSeen"`
	LastSeen         time.Time `json:"lastSeen"`
	LastPolled       time.Time `json:"lastPolled,omitzero"`
	NeighborCount    int       `json:"neighborCount"`
}

type neighborJSON struct {
	DeviceAddress  string    `json:"deviceAddress"`
	Protocol       string    `json:"protocol"`
	LocalPort      string    `json:"localPort"`
	RemoteName     string    `json:"remoteName"`
	RemotePort     string    `json:"remotePort"`
	RemoteAddress  string    `json:"remoteAddress"`
	RemotePlatform string    `json:"remotePlatform"`
	RemoteChassis  string    `json:"remoteChassis"`
	RemoteKnown    bool      `json:"remoteKnown"`
	LastSeen       time.Time `json:"lastSeen"`
}

// DeviceStatus derives a device's status from when it last answered.
func DeviceStatus(d *store.NetworkDevice, interval time.Duration, now time.Time) string {
	if !d.SNMPOK {
		return StatusNeighborOnly
	}
	if interval <= 0 {
		interval, _ = time.ParseDuration(DefaultInterval)
	}
	// Allow for two missed polls before calling a device silent.
	if now.Sub(d.LastPolled) <= 3*interval {
		return StatusResponding
	}
	return StatusNotResponding
}

func (m *Manager) toDeviceJSON(d *store.NetworkDevice, scans map[int64]*Scan, neighbors map[string]int) deviceJSON {
	num, vendor := Vendor(d.SysObjectID)
	var interval time.Duration
	scanName := ""
	if s, ok := scans[d.ScanID]; ok {
		interval, scanName = s.Config.IntervalDuration(), s.Config.Name
	}
	return deviceJSON{
		Address: d.Address, SysName: d.SysName, SysDescr: d.SysDescr, SysObjectID: d.SysObjectID,
		SysLocation: d.SysLocation, SysContact: d.SysContact, UptimeSeconds: d.UptimeSecs,
		Vendor: vendor, EnterpriseNumber: num, Kind: Kind(d.SysDescr, vendor), Model: Model(d.SysDescr),
		ScanID: d.ScanID, ScanName: scanName, CollectorID: d.CollectorID, FoundVia: d.FoundVia, SNMPOK: d.SNMPOK,
		Status: DeviceStatus(d, interval, m.now()), State: d.State,
		FirstSeen: d.FirstSeen, LastSeen: d.LastSeen, LastPolled: d.LastPolled, NeighborCount: neighbors[d.Address],
	}
}

func (m *Manager) scanIndex(ctx context.Context) (map[int64]*Scan, error) {
	scans, err := m.ListScans(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[int64]*Scan, len(scans))
	for _, s := range scans {
		out[s.ID] = s
	}
	return out, nil
}

func (m *Manager) toScanJSON(ctx context.Context, s *Scan, devices []*store.NetworkDevice) scanJSON {
	out := scanJSON{
		ID: s.ID, Config: s.Config, Learned: s.Learned, TargetCount: s.Targets + len(s.Learned),
		PipelineName: PipelineName(s.Config.Name), CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
	if out.Learned == nil {
		out.Learned = []string{}
	}
	if p, err := m.pipes.GetPipelineByName(ctx, out.PipelineName); err == nil {
		out.PipelineID = p.IDString()
	}
	for _, d := range devices {
		if d.ScanID == s.ID {
			out.Devices++
			if DeviceStatus(d, s.Config.IntervalDuration(), m.now()) == StatusResponding {
				out.Responding++
			}
		}
	}
	return out
}

// ---------------------------------------------------------------------------
// Routes

// Register mounts the network API on mux under /network/.
func (m *Manager) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /network/scans", guard(roleViewer, m.handleListScans))
	mux.HandleFunc("POST /network/scans", guard(roleEditor, m.handleCreateScan))
	mux.HandleFunc("POST /network/scans/preview", guard(roleEditor, m.handlePreview))
	mux.HandleFunc("GET /network/scans/{id}", guard(roleViewer, m.handleGetScan))
	mux.HandleFunc("PUT /network/scans/{id}", guard(roleEditor, m.handleUpdateScan))
	mux.HandleFunc("DELETE /network/scans/{id}", guard(roleEditor, m.handleDeleteScan))
	mux.HandleFunc("DELETE /network/scans/{id}/learned", guard(roleEditor, m.handleClearLearned))
	mux.HandleFunc("GET /network/devices", guard(roleViewer, m.handleListDevices))
	mux.HandleFunc("GET /network/devices/{address}", guard(roleViewer, m.handleGetDevice))
	mux.HandleFunc("POST /network/devices/state", guard(roleEditor, m.handleSetState))
	mux.HandleFunc("POST /network/devices/delete", guard(roleEditor, m.handleDeleteDevices))
	mux.HandleFunc("GET /network/neighbors", guard(roleViewer, m.handleListNeighbors))
	// Collectors report with a Viewer service account token, like remotecfg.
	mux.HandleFunc("POST /network/write", guard(roleViewer, m.handleWrite))
}

func (m *Manager) handleListScans(w http.ResponseWriter, r *http.Request, _ string) {
	scans, err := m.ListScans(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	devices, err := m.st.ListNetworkDevices(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	out := make([]scanJSON, 0, len(scans))
	for _, s := range scans {
		out = append(out, m.toScanJSON(r.Context(), s, devices))
	}
	writeJSON(w, http.StatusOK, map[string]any{"scans": out})
}

func (m *Manager) handleGetScan(w http.ResponseWriter, r *http.Request, _ string) {
	id, err := pathID(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	s, err := m.GetScan(r.Context(), id)
	if err != nil {
		writeErr(w, err)
		return
	}
	devices, _ := m.st.ListNetworkDevices(r.Context())
	writeJSON(w, http.StatusOK, m.toScanJSON(r.Context(), s, devices))
}

func (m *Manager) handleCreateScan(w http.ResponseWriter, r *http.Request, login string) {
	var c ScanConfig
	if err := decodeBody(r, &c); err != nil {
		writeErr(w, err)
		return
	}
	s, err := m.CreateScan(r.Context(), c, login)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, m.toScanJSON(r.Context(), s, nil))
}

func (m *Manager) handleUpdateScan(w http.ResponseWriter, r *http.Request, login string) {
	id, err := pathID(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	var c ScanConfig
	if err := decodeBody(r, &c); err != nil {
		writeErr(w, err)
		return
	}
	s, err := m.UpdateScan(r.Context(), id, c, login)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, m.toScanJSON(r.Context(), s, nil))
}

func (m *Manager) handleDeleteScan(w http.ResponseWriter, r *http.Request, login string) {
	id, err := pathID(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	if err := m.DeleteScan(r.Context(), id, login); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{})
}

func (m *Manager) handleClearLearned(w http.ResponseWriter, r *http.Request, login string) {
	id, err := pathID(r)
	if err != nil {
		writeErr(w, err)
		return
	}
	s, err := m.ClearLearned(r.Context(), id, login)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, m.toScanJSON(r.Context(), s, nil))
}

func (m *Manager) handlePreview(w http.ResponseWriter, r *http.Request, _ string) {
	var req struct {
		ID     int64      `json:"id"`
		Config ScanConfig `json:"config"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeErr(w, err)
		return
	}
	contents, n, err := m.Preview(r.Context(), req.ID, req.Config)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"contents": contents, "targetCount": n, "config": req.Config})
}

func (m *Manager) neighborCounts(ctx context.Context) (map[string]int, []*store.NetworkNeighbor, error) {
	ns, err := m.st.ListNetworkNeighbors(ctx, "")
	if err != nil {
		return nil, nil, err
	}
	counts := map[string]int{}
	for _, n := range ns {
		counts[n.DeviceAddress]++
	}
	return counts, ns, nil
}

func (m *Manager) handleListDevices(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	devices, err := m.st.ListNetworkDevices(ctx)
	if err != nil {
		writeErr(w, err)
		return
	}
	scans, err := m.scanIndex(ctx)
	if err != nil {
		writeErr(w, err)
		return
	}
	counts, _, err := m.neighborCounts(ctx)
	if err != nil {
		writeErr(w, err)
		return
	}
	out := make([]deviceJSON, 0, len(devices))
	for _, d := range devices {
		out = append(out, m.toDeviceJSON(d, scans, counts))
	}
	writeJSON(w, http.StatusOK, map[string]any{"devices": out})
}

func (m *Manager) neighborsJSON(ctx context.Context, ns []*store.NetworkNeighbor) ([]neighborJSON, error) {
	devices, err := m.st.ListNetworkDevices(ctx)
	if err != nil {
		return nil, err
	}
	known := map[string]bool{}
	for _, d := range devices {
		known[d.Address] = true
	}
	out := make([]neighborJSON, 0, len(ns))
	for _, n := range ns {
		out = append(out, neighborJSON{
			DeviceAddress: n.DeviceAddress, Protocol: n.Protocol, LocalPort: n.LocalPort,
			RemoteName: n.RemoteName, RemotePort: n.RemotePort, RemoteAddress: n.RemoteAddress,
			RemotePlatform: n.RemotePlatform, RemoteChassis: n.RemoteChassis,
			RemoteKnown: n.RemoteAddress != "" && known[n.RemoteAddress], LastSeen: n.LastSeen,
		})
	}
	return out, nil
}

func (m *Manager) handleGetDevice(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	d, err := m.st.GetNetworkDevice(ctx, r.PathValue("address"))
	if err != nil {
		writeErr(w, err)
		return
	}
	scans, err := m.scanIndex(ctx)
	if err != nil {
		writeErr(w, err)
		return
	}
	ns, err := m.st.ListNetworkNeighbors(ctx, d.Address)
	if err != nil {
		writeErr(w, err)
		return
	}
	nj, err := m.neighborsJSON(ctx, ns)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"device":    m.toDeviceJSON(d, scans, map[string]int{d.Address: len(ns)}),
		"neighbors": nj,
	})
}

func (m *Manager) handleListNeighbors(w http.ResponseWriter, r *http.Request, _ string) {
	ns, err := m.st.ListNetworkNeighbors(r.Context(), "")
	if err != nil {
		writeErr(w, err)
		return
	}
	nj, err := m.neighborsJSON(r.Context(), ns)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"neighbors": nj})
}

func (m *Manager) handleSetState(w http.ResponseWriter, r *http.Request, _ string) {
	var req struct {
		Addresses []string `json:"addresses"`
		State     string   `json:"state"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeErr(w, err)
		return
	}
	switch req.State {
	case store.DeviceStateNew, store.DeviceStateAcknowledged, store.DeviceStateIgnored:
	default:
		writeErr(w, invalidf("state must be new, acknowledged or ignored"))
		return
	}
	n, err := m.st.SetNetworkDeviceState(r.Context(), req.Addresses, req.State)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": n})
}

func (m *Manager) handleDeleteDevices(w http.ResponseWriter, r *http.Request, _ string) {
	var req struct {
		Addresses []string `json:"addresses"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeErr(w, err)
		return
	}
	n, err := m.st.DeleteNetworkDevices(r.Context(), req.Addresses)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": n})
}

func (m *Manager) handleWrite(w http.ResponseWriter, r *http.Request, _ string) {
	body, err := io.ReadAll(io.LimitReader(r.Body, MaxBodyBytes+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiError{Error: err.Error()})
		return
	}
	if len(body) > MaxBodyBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, apiError{Error: "request too large"})
		return
	}
	series, err := DecodeWriteRequest(body)
	if err != nil {
		// remote_write treats 4xx as permanent and drops the batch.
		writeJSON(w, http.StatusBadRequest, apiError{Error: err.Error()})
		return
	}
	res, err := m.Ingest(r.Context(), series)
	if err != nil {
		log.DefaultLogger.Warn("network discovery ingest failed", "error", err)
		writeJSON(w, http.StatusInternalServerError, apiError{Error: err.Error()})
		return
	}
	if res.Learned > 0 {
		log.DefaultLogger.Info("network discovery learned new targets", "count", res.Learned)
	}
	w.WriteHeader(http.StatusNoContent)
}
