package fleet

import (
	"strings"
	"testing"

	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

func TestParseMatcher(t *testing.T) {
	cases := []struct {
		in      string
		attrs   map[string]string
		matches bool
	}{
		{`collector.os="linux"`, map[string]string{"collector.os": "linux"}, true},
		{`collector.os="linux"`, map[string]string{"collector.os": "windows"}, false},
		{`collector.os!="linux"`, map[string]string{"collector.os": "windows"}, true},
		{`collector.ID=~".*test"`, map[string]string{"collector.ID": "my-test"}, true},
		{`collector.ID=~".*test"`, map[string]string{"collector.ID": "test-1"}, false},
		{`env!~"prod|staging"`, map[string]string{"env": "dev"}, true},
		{`env!~"prod|staging"`, map[string]string{"env": "prod"}, false},
		{`team=platform`, map[string]string{"team": "platform"}, true},
		{`missing=""`, map[string]string{}, true},
	}
	for _, c := range cases {
		m, err := ParseMatcher(c.in)
		if err != nil {
			t.Fatalf("%s: %v", c.in, err)
		}
		if got := m.Matches(c.attrs); got != c.matches {
			t.Errorf("%s on %v = %v, want %v", c.in, c.attrs, got, c.matches)
		}
	}
	for _, bad := range []string{"", "novalue", `=x`, `a=~"("`, `1abc="x"`} {
		if _, err := ParseMatcher(bad); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
}

func TestCanonicalMatchers(t *testing.T) {
	out, err := CanonicalMatchers([]string{`team=platform`, ` os =~ "lin.*" `})
	if err != nil {
		t.Fatal(err)
	}
	if out[0] != `team="platform"` || out[1] != `os=~"lin.*"` {
		t.Fatalf("got %v", out)
	}
}

func TestMatchingAndAssembly(t *testing.T) {
	ps := []*store.Pipeline{
		{Name: "b_pipe", Contents: "prometheus.exporter.self \"x\" { }", Matchers: []string{`collector.os="linux"`}, Enabled: true, ConfigType: ConfigTypeAlloy},
		{Name: "a_pipe", Contents: "// a\nlogging { }", Matchers: []string{`collector.ID=~".*"`}, Enabled: true, ConfigType: ConfigTypeAlloy},
		{Name: "disabled", Contents: "x", Matchers: []string{`collector.ID=~".*"`}, Enabled: false},
		{Name: "nomatchers", Contents: "x", Enabled: true},
		{Name: "otel", Contents: "x", Matchers: []string{`collector.ID=~".*"`}, Enabled: true, ConfigType: ConfigTypeOtel},
	}
	attrs := MatchingAttributes("host-1", map[string]string{"collector.os": "linux"}, map[string]string{"team": "a"})
	got := MatchingPipelines(ps, attrs, CollectorTypeAlloy, true)
	if len(got) != 2 || got[0].Name != "a_pipe" || got[1].Name != "b_pipe" {
		t.Fatalf("unexpected match set: %v", got)
	}
	cfg := AssembleConfig(got, CollectorTypeAlloy)
	for _, want := range []string{"declare \"a_pipe\" {\n\t// a\n\tlogging { }\n}\n\na_pipe \"default\" { }\n", "b_pipe \"default\" { }"} {
		if !strings.Contains(cfg, want) {
			t.Errorf("config missing %q:\n%s", want, cfg)
		}
	}
	if HashConfig(cfg) == HashConfig(cfg+" ") {
		t.Error("hash should change with content")
	}
}

func TestValidateOtelYAML(t *testing.T) {
	if errs := ValidateOtelYAML("receivers:\n  otlp:\n    protocols: {grpc: {}}\n"); len(errs) != 0 {
		t.Fatalf("valid YAML rejected: %v", errs)
	}
	errs := ValidateOtelYAML("receivers:\n  otlp: [\n")
	if len(errs) != 1 || errs[0].Line == 0 {
		t.Fatalf("expected a located error, got %v", errs)
	}
	if errs := ValidateAlloy("logging {}\n"); len(errs) != 1 {
		t.Fatalf("root config block must be rejected, got %v", errs)
	}
}
