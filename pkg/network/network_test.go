package network

import (
	"context"
	"math"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/klauspost/compress/snappy"
	"google.golang.org/protobuf/encoding/protowire"

	"github.com/opslogix/collectorfleetmanager/pkg/fleet"
	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

func TestExpandRanges(t *testing.T) {
	cases := []struct {
		name    string
		ranges  []string
		exclude []string
		want    []string
		wantErr bool
	}{
		{name: "single", ranges: []string{"10.0.0.5"}, want: []string{"10.0.0.5"}},
		{name: "cidr skips network and broadcast", ranges: []string{"10.0.0.0/30"}, want: []string{"10.0.0.1", "10.0.0.2"}},
		{name: "slash 31 keeps both", ranges: []string{"10.0.0.0/31"}, want: []string{"10.0.0.0", "10.0.0.1"}},
		{name: "dash range", ranges: []string{"10.0.0.1-10.0.0.3"}, want: []string{"10.0.0.1", "10.0.0.2", "10.0.0.3"}},
		{name: "short dash range", ranges: []string{"10.0.0.8-10"}, want: []string{"10.0.0.8", "10.0.0.9", "10.0.0.10"}},
		{name: "exclude and dedupe", ranges: []string{"10.0.0.1-3", "10.0.0.2"}, exclude: []string{"10.0.0.2"}, want: []string{"10.0.0.1", "10.0.0.3"}},
		{name: "exclude cidr", ranges: []string{"10.0.0.0/29"}, exclude: []string{"10.0.0.4/30"}, want: []string{"10.0.0.1", "10.0.0.2", "10.0.0.3"}},
		{name: "too many", ranges: []string{"10.0.0.0/16"}, wantErr: true},
		{name: "garbage", ranges: []string{"switch-1"}, wantErr: true},
		{name: "reversed", ranges: []string{"10.0.0.9-10.0.0.1"}, wantErr: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ExpandRanges(tc.ranges, tc.exclude, MaxRangeTargets)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected an error, got %v", got)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if strings.Join(got, ",") != strings.Join(tc.want, ",") {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestNormalizeDefaults(t *testing.T) {
	c := ScanConfig{Name: "core", Ranges: []string{"10.0.0.0/24"}, FollowNeighbors: true, Matchers: []string{`collector.ID="edge-1"`}}
	if err := c.Normalize(); err != nil {
		t.Fatal(err)
	}
	if c.Version != "2c" || c.CommunityEnv != "SNMP_COMMUNITY" || c.Port != 161 {
		t.Fatalf("unexpected defaults: %+v", c)
	}
	if c.Interval != DefaultInterval || c.TokenEnv != DefaultTokenEnv || !c.Neighbors || c.MaxLearned == 0 {
		t.Fatalf("unexpected defaults: %+v", c)
	}

	m := []string{`env="prod"`}
	bad := []ScanConfig{
		{Name: "", Matchers: m, Ranges: []string{"10.0.0.1"}},
		{Name: "a", Matchers: m, Ranges: nil},
		{Name: "a", Matchers: m, Ranges: []string{"10.0.0.1"}, Version: "1"},
		{Name: "a", Matchers: m, Ranges: []string{"10.0.0.1"}, CommunityEnv: "not valid"},
		{Name: "a", Matchers: m, Ranges: []string{"10.0.0.1"}, Interval: "soon"},
		{Name: "a", Ranges: []string{"10.0.0.1"}, Matchers: []string{" "}},
	}
	for i, b := range bad {
		if err := b.Normalize(); err == nil {
			t.Errorf("case %d: expected an error for %+v", i, b)
		}
	}
}

func TestMayFollow(t *testing.T) {
	c := ScanConfig{Exclude: []string{"10.9.9.9"}}
	if !c.MayFollow("10.1.2.3") || !c.MayFollow("192.168.1.1") {
		t.Fatal("private addresses should be followed by default")
	}
	if c.MayFollow("8.8.8.8") || c.MayFollow("10.9.9.9") || c.MayFollow("127.0.0.1") {
		t.Fatal("public, excluded and loopback addresses must not be followed")
	}
	c.FollowRanges = []string{"172.16.0.0/16"}
	if c.MayFollow("10.1.2.3") || !c.MayFollow("172.16.4.4") {
		t.Fatal("follow ranges should replace the private default")
	}
}

func TestGeneratedPipelineParses(t *testing.T) {
	for _, c := range []ScanConfig{
		{Name: "v2c", Matchers: []string{`env="prod"`}, Ranges: []string{"10.0.0.1-4"}},
		{Name: "v3", Matchers: []string{`env="prod"`}, Ranges: []string{"10.0.0.1"}, Version: "3", SecurityLevel: "authPriv", AuthProtocol: "SHA", PrivProtocol: "AES", FollowNeighbors: true, SendMetrics: true},
		{Name: "noauth_v3", Matchers: []string{`env="prod"`}, Ranges: []string{"10.0.0.1"}, Version: "3", SecurityLevel: "noAuthNoPriv"},
	} {
		t.Run(c.Name, func(t *testing.T) {
			if err := c.Normalize(); err != nil {
				t.Fatal(err)
			}
			targets, err := ExpandRanges(c.Ranges, c.Exclude, MaxRangeTargets)
			if err != nil {
				t.Fatal(err)
			}
			out := GeneratePipeline(7, &c, targets, []string{"10.0.5.5"}, Endpoints{
				IngestURL: "http://grafana:3000/api/plugins/x/resources/network/write", MetricsURL: "http://prom/api/v1/write", MetricsUsername: "123",
			})
			if errs := fleet.ValidateAlloy(out); len(errs) > 0 {
				t.Fatalf("generated pipeline does not parse: %v\n%s", errs, out)
			}
			for _, want := range []string{`prometheus.exporter.snmp "discovery"`, `"10.0.0.1:161"`, `"10.0.5.5:161"`, `cfm_origin`, `sys.env("FLEET_API_TOKEN")`} {
				if !strings.Contains(out, want) {
					t.Errorf("pipeline lacks %s:\n%s", want, out)
				}
			}
			if strings.Contains(out, `prometheus.remote_write "metrics"`) != c.SendMetrics {
				t.Errorf("metrics writer present=%v, want %v", !c.SendMetrics, c.SendMetrics)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// remote_write encoding helpers

type sample struct {
	labels map[string]string
	value  float64
}

func encodeWrite(ts time.Time, samples []sample) []byte {
	var req []byte
	for _, s := range samples {
		var series []byte
		for k, v := range s.labels {
			var l []byte
			l = protowire.AppendTag(l, 1, protowire.BytesType)
			l = protowire.AppendString(l, k)
			l = protowire.AppendTag(l, 2, protowire.BytesType)
			l = protowire.AppendString(l, v)
			series = protowire.AppendTag(series, 1, protowire.BytesType)
			series = protowire.AppendBytes(series, l)
		}
		var smp []byte
		smp = protowire.AppendTag(smp, 1, protowire.Fixed64Type)
		smp = protowire.AppendFixed64(smp, mathFloat64bits(s.value))
		smp = protowire.AppendTag(smp, 2, protowire.VarintType)
		smp = protowire.AppendVarint(smp, uint64(ts.UnixMilli()))
		series = protowire.AppendTag(series, 2, protowire.BytesType)
		series = protowire.AppendBytes(series, smp)
		req = protowire.AppendTag(req, 1, protowire.BytesType)
		req = protowire.AppendBytes(req, series)
	}
	return snappy.Encode(nil, req)
}

func dev(addr, metric string, extra map[string]string, value float64) sample {
	l := map[string]string{"__name__": metric, LabelAddress: addr, LabelScan: "1", "collector_id": "edge-1"}
	for k, v := range extra {
		l[k] = v
	}
	return sample{labels: l, value: value}
}

func coreSwitchSamples() []sample {
	a := "10.0.0.1"
	return []sample{
		dev(a, MetricSysName, map[string]string{MetricSysName: "core-sw1"}, 1),
		dev(a, MetricSysDescr, map[string]string{MetricSysDescr: "Cisco IOS Software, C3750E Software\nCompiled"}, 1),
		dev(a, MetricSysObjectID, map[string]string{MetricSysObjectID: "1.3.6.1.4.1.9.1.516"}, 1),
		dev(a, MetricSysUpTime, nil, 360000),
		dev(a, MetricLLDPLocPort, map[string]string{"lldpLocPortNum": "3", MetricLLDPLocPort: "Gi1/0/3"}, 1),
		dev(a, MetricLLDPSysName, map[string]string{"lldpRemLocalPortNum": "3", "lldpRemIndex": "1", MetricLLDPSysName: "access-sw2"}, 1),
		dev(a, MetricLLDPPort, map[string]string{"lldpRemLocalPortNum": "3", "lldpRemIndex": "1", MetricLLDPPort: "Gi0/1"}, 1),
		dev(a, MetricLLDPChassis, map[string]string{"lldpRemLocalPortNum": "3", "lldpRemIndex": "1", MetricLLDPChassis: "0x001122334455"}, 1),
		dev(a, MetricLLDPManAddr, map[string]string{"lldpRemLocalPortNum": "3", "lldpRemIndex": "1", "lldpRemManAddrSubtype": "1", "lldpRemManAddr": "0x0A000502"}, 2),
		dev(a, MetricIfName, map[string]string{"ifIndex": "10101", MetricIfName: "Gi1/0/1"}, 1),
		dev(a, MetricCDPDeviceID, map[string]string{"cdpCacheIfIndex": "10101", "cdpCacheDeviceIndex": "1", MetricCDPDeviceID: "fw1"}, 1),
		dev(a, MetricCDPAddress, map[string]string{"cdpCacheIfIndex": "10101", "cdpCacheDeviceIndex": "1", MetricCDPAddress: "0xC0A80101"}, 1),
		dev(a, MetricCDPPlatform, map[string]string{"cdpCacheIfIndex": "10101", "cdpCacheDeviceIndex": "1", MetricCDPPlatform: "Cisco ASA"}, 1),
		// A public neighbor address must never be learned by default.
		dev(a, MetricCDPAddress, map[string]string{"cdpCacheIfIndex": "10101", "cdpCacheDeviceIndex": "2", MetricCDPAddress: "0x08080808"}, 1),
		// Series without the address label are ignored.
		{labels: map[string]string{"__name__": "up"}, value: 1},
	}
}

func TestDecodeAndInterpret(t *testing.T) {
	now := time.Now().Truncate(time.Millisecond)
	series, err := DecodeWriteRequest(encodeWrite(now, coreSwitchSamples()))
	if err != nil {
		t.Fatal(err)
	}
	if len(series) != 15 {
		t.Fatalf("decoded %d series", len(series))
	}
	polls := Interpret(series)
	if len(polls) != 1 {
		t.Fatalf("got %d polls", len(polls))
	}
	p := polls[0]
	if p.SysName != "core-sw1" || p.SysObjectID != "1.3.6.1.4.1.9.1.516" || p.UptimeSecs == nil || *p.UptimeSecs != 3600 || p.CollectorID != "edge-1" || p.ScanID != 1 {
		t.Fatalf("unexpected poll %+v", p)
	}
	if len(p.Neighbors) != 3 {
		t.Fatalf("got %d neighbors: %+v", len(p.Neighbors), p.Neighbors)
	}
	cdp, lldp := p.Neighbors[0], p.Neighbors[2]
	if cdp.Protocol != "cdp" || cdp.RemoteName != "fw1" || cdp.RemoteAddress != "192.168.1.1" || cdp.LocalPort != "Gi1/0/1" || cdp.RemotePlatform != "Cisco ASA" {
		t.Fatalf("unexpected cdp neighbor %+v", cdp)
	}
	if lldp.Protocol != "lldp" || lldp.RemoteName != "access-sw2" || lldp.RemoteAddress != "10.0.5.2" || lldp.LocalPort != "Gi1/0/3" || lldp.RemoteChassis != "00:11:22:33:44:55" {
		t.Fatalf("unexpected lldp neighbor %+v", lldp)
	}
}

func TestDecodeAddress(t *testing.T) {
	for in, want := range map[string]string{
		"0x0A000001":                         "10.0.0.1",
		"0x040A000001":                       "10.0.0.1",
		"10.0.0.1":                           "10.0.0.1",
		"0x20010DB8000000000000000000000001": "2001:db8::1",
		"0x0102":                             "",
		"":                                   "",
	} {
		if got := decodeAddress(in); got != want {
			t.Errorf("decodeAddress(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestVendorAndKind(t *testing.T) {
	if n, v := Vendor(".1.3.6.1.4.1.9.1.516"); n != 9 || v != "Cisco" {
		t.Fatalf("got %d %q", n, v)
	}
	if n, v := Vendor("1.3.6.1.4.1.99999.1"); n != 99999 || v != "Enterprise 99999" {
		t.Fatalf("got %d %q", n, v)
	}
	if _, v := Vendor("1.3.6.1.2.1"); v != "" {
		t.Fatalf("non-enterprise OID gave vendor %q", v)
	}
	for descr, want := range map[string]string{
		"Cisco IOS Software, Catalyst L3 Switch Software": KindSwitch,
		"FortiGate-60F v7.2.5":                            KindFirewall,
		"RouterOS RB4011":                                 KindRouter,
		"Linux nas01 5.10":                                KindServer,
		"Cisco IOS Software, C3750E Software (C3750E-UNIVERSALK9-M)": KindSwitch,
		"Smart-UPS 1500":  KindPower,
		"HP LaserJet 400": KindPrinter,
	} {
		if got := Kind(descr, ""); got != want {
			t.Errorf("Kind(%q) = %q, want %q", descr, got, want)
		}
	}
	if Kind("PA-3220", "Palo Alto Networks") != KindFirewall {
		t.Error("firewall vendor should imply a firewall")
	}
}

// ---------------------------------------------------------------------------
// Manager with a real store and fleet service.

func newTestManager(t *testing.T) (*Manager, *fleet.Service, *store.Store) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	svc := fleet.NewService(st, fleet.DefaultOptions())
	m := NewManager(st, svc, func(context.Context) Endpoints {
		return Endpoints{IngestURL: "http://grafana:3000/api/plugins/x/resources/network/write"}
	})
	return m, svc, st
}

func TestManagerLifecycleAndLearning(t *testing.T) {
	ctx := context.Background()
	m, svc, st := newTestManager(t)

	s, err := m.CreateScan(ctx, ScanConfig{Name: "head_office", Enabled: true, Ranges: []string{"10.0.0.1-2"}, FollowNeighbors: true, Matchers: []string{`env="prod"`}}, "tester")
	if err != nil {
		t.Fatal(err)
	}
	p, err := svc.GetPipelineByName(ctx, PipelineName("head_office"))
	if err != nil {
		t.Fatalf("pipeline not created: %v", err)
	}
	if !p.Enabled || !strings.Contains(p.Contents, `"10.0.0.2:161"`) {
		t.Fatalf("unexpected pipeline: enabled=%v\n%s", p.Enabled, p.Contents)
	}
	if _, err := m.CreateScan(ctx, ScanConfig{Name: "head_office", Ranges: []string{"10.0.0.9"}, Matchers: []string{`env="prod"`}}, "tester"); err == nil {
		t.Fatal("duplicate name accepted")
	}

	series, err := DecodeWriteRequest(encodeWrite(time.Now(), coreSwitchSamples()))
	if err != nil {
		t.Fatal(err)
	}
	for i := range series {
		series[i].Labels[LabelScan] = itoa(s.ID)
	}
	res, err := m.Ingest(ctx, series)
	if err != nil {
		t.Fatal(err)
	}
	// 10.0.5.2 (LLDP) and 192.168.1.1 (CDP) are private and new; 8.8.8.8 is not followed.
	if res.Devices != 1 || res.Neighbors != 3 || res.Learned != 2 {
		t.Fatalf("unexpected ingest result %+v", res)
	}
	devices, err := st.ListNetworkDevices(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Every neighbor with an address is listed; only followable ones are polled.
	if len(devices) != 4 {
		t.Fatalf("expected the switch and three neighbor-only devices, got %d", len(devices))
	}
	for _, d := range devices {
		switch d.Address {
		case "10.0.0.1":
			if !d.SNMPOK || d.SysName != "core-sw1" || d.State != store.DeviceStateNew {
				t.Fatalf("unexpected switch %+v", d)
			}
		case "10.0.5.2", "192.168.1.1", "8.8.8.8":
			if d.SNMPOK || d.FoundVia != "core-sw1 (LLDP)" && d.FoundVia != "core-sw1 (CDP)" {
				t.Fatalf("unexpected neighbor device %+v", d)
			}
		default:
			t.Fatalf("unexpected device %s", d.Address)
		}
	}

	// The learned targets reach the pipeline on the next flush.
	if err := m.FlushDirty(ctx); err != nil {
		t.Fatal(err)
	}
	p, _ = svc.GetPipelineByName(ctx, PipelineName("head_office"))
	if !strings.Contains(p.Contents, `"10.0.5.2:161"`) || !strings.Contains(p.Contents, `"192.168.1.1:161"`) || strings.Contains(p.Contents, "8.8.8.8") {
		t.Fatalf("learned targets missing from pipeline:\n%s", p.Contents)
	}
	// Ingesting the same data again learns nothing new.
	if res, _ := m.Ingest(ctx, series); res.Learned != 0 {
		t.Fatalf("relearned %d targets", res.Learned)
	}

	// Acknowledge and ignore.
	if _, err := st.SetNetworkDeviceState(ctx, []string{"10.0.0.1"}, store.DeviceStateIgnored); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Ingest(ctx, series); err != nil {
		t.Fatal(err)
	}
	d, _ := st.GetNetworkDevice(ctx, "10.0.0.1")
	if d.State != store.DeviceStateIgnored {
		t.Fatalf("a new poll reset the state to %q", d.State)
	}

	// Rename moves the pipeline; clearing learned targets shrinks it again.
	cfg := s.Config
	cfg.Name = "hq"
	if _, err := m.UpdateScan(ctx, s.ID, cfg, "tester"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetPipelineByName(ctx, PipelineName("head_office")); err == nil {
		t.Fatal("old pipeline still exists after rename")
	}
	if _, err := m.ClearLearned(ctx, s.ID, "tester"); err != nil {
		t.Fatal(err)
	}
	p, err = svc.GetPipelineByName(ctx, PipelineName("hq"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(p.Contents, "10.0.5.2") {
		t.Fatal("cleared target still in pipeline")
	}

	if err := m.DeleteScan(ctx, s.ID, "tester"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetPipelineByName(ctx, PipelineName("hq")); err == nil {
		t.Fatal("pipeline survived scan deletion")
	}
}

func TestDeviceStatus(t *testing.T) {
	now := time.Now()
	d := &store.NetworkDevice{SNMPOK: true, LastPolled: now.Add(-10 * time.Minute)}
	if got := DeviceStatus(d, 5*time.Minute, now); got != StatusResponding {
		t.Fatalf("got %s", got)
	}
	if got := DeviceStatus(d, time.Minute, now); got != StatusNotResponding {
		t.Fatalf("got %s", got)
	}
	if got := DeviceStatus(&store.NetworkDevice{}, time.Minute, now); got != StatusNeighborOnly {
		t.Fatalf("got %s", got)
	}
}

func mathFloat64bits(f float64) uint64 { return math.Float64bits(f) }

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
