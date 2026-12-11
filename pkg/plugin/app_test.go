package plugin

import (
	"context"
	"encoding/base64"
	"net/url"
	"testing"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"google.golang.org/protobuf/proto"

	collectorv1 "github.com/opslogix/collectorfleetmanager/pkg/gen/collector/v1"
)

type captureSender struct{ res *backend.CallResourceResponse }

func (c *captureSender) Send(r *backend.CallResourceResponse) error { c.res = r; return nil }

// Alloy calls GetConfig as a connect GET request; the SDK adapter delivers it without a body.
func TestGetConfigOverConnectGet(t *testing.T) {
	inst, err := NewApp(context.Background(), backend.AppInstanceSettings{JSONData: []byte(`{"dataPath":"` + t.TempDir() + `"}`)})
	if err != nil {
		t.Fatal(err)
	}
	app := inst.(*App)
	defer app.Dispose()

	msg, _ := proto.Marshal(&collectorv1.GetConfigRequest{Id: "host-1", LocalAttributes: map[string]string{"collector.os": "linux"}})
	q := url.Values{"connect": {"v1"}, "encoding": {"proto"}, "base64": {"1"}, "message": {base64.RawURLEncoding.EncodeToString(msg)}}
	path := "collector.v1.CollectorService/GetConfig"
	sender := &captureSender{}
	err = app.CallResource(context.Background(), &backend.CallResourceRequest{
		Path: path, Method: "GET", URL: path + "?" + q.Encode(),
		Headers: map[string][]string{},
	}, sender)
	if err != nil {
		t.Fatal(err)
	}
	if sender.res == nil || sender.res.Status != 200 {
		t.Fatalf("unexpected response: %+v", sender.res)
	}
	var out collectorv1.GetConfigResponse
	if err := proto.Unmarshal(sender.res.Body, &out); err != nil {
		t.Fatal(err)
	}
	if out.Hash == "" {
		t.Fatal("expected a config hash")
	}
}

func TestOrgIDFromNamespace(t *testing.T) {
	for ns, want := range map[string]int64{
		"":           1,
		"default":    1,
		"org-1":      1,
		"org-7":      7,
		"org-x":      1,
		"org-0":      1,
		"stacks-123": 1,
	} {
		if got := orgIDFromNamespace(ns); got != want {
			t.Errorf("orgIDFromNamespace(%q) = %d, want %d", ns, got, want)
		}
	}
}
