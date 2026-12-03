package fleet

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"sort"
	"strings"

	"github.com/opslogix/collectorfleetmanager/pkg/store"
)

// Collector and config types, matching the enum values of the v2 API.
const (
	CollectorTypeAlloy int32 = 1
	CollectorTypeOtel  int32 = 2
	ConfigTypeAlloy    int32 = 1
	ConfigTypeOtel     int32 = 2
)

// CollectorIDAttribute is the reserved attribute carrying a collector's id.
const CollectorIDAttribute = "collector.ID"

var pipelineNameRe = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

// ValidatePipelineName checks that name can label an Alloy `declare` block.
func ValidatePipelineName(name string) error {
	if name == "" {
		return fmt.Errorf("a pipeline name must be provided")
	}
	if len(name) > 128 {
		return fmt.Errorf("pipeline name is longer than 128 characters")
	}
	if !pipelineNameRe.MatchString(name) {
		return fmt.Errorf("pipeline name %q is not allowed: only letters, digits and underscores may be used, and the first character cannot be a digit", name)
	}
	return nil
}

// MatchingAttributes returns the attribute set pipelines are matched against:
// local attributes, overridden by remote attributes, plus the reserved id.
func MatchingAttributes(id string, local, remote map[string]string) map[string]string {
	out := make(map[string]string, len(local)+len(remote)+1)
	for k, v := range local {
		out[k] = v
	}
	for k, v := range remote {
		out[k] = v
	}
	out[CollectorIDAttribute] = id
	return out
}

// configTypeFor maps a collector type to the pipeline config type it consumes.
func configTypeFor(collectorType int32) int32 {
	if collectorType == CollectorTypeOtel {
		return ConfigTypeOtel
	}
	return ConfigTypeAlloy
}

// MatchingPipelines returns the enabled pipelines assigned to a collector,
// sorted by name.
func MatchingPipelines(pipelines []*store.Pipeline, attrs map[string]string, collectorType int32, onlyEnabled bool) []*store.Pipeline {
	want := configTypeFor(collectorType)
	var out []*store.Pipeline
	for _, p := range pipelines {
		if onlyEnabled && !p.Enabled {
			continue
		}
		ct := p.ConfigType
		if ct == 0 {
			ct = ConfigTypeAlloy
		}
		if collectorType != 0 && ct != want {
			continue
		}
		ms, err := ParseMatchers(p.Matchers)
		if err != nil {
			continue
		}
		if MatchAll(ms, attrs) {
			out = append(out, p)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// AssembleConfig renders the configuration served to a collector. Each Alloy
// pipeline becomes a custom component declaration plus a "default" instance,
// so component paths look like /remotecfg/<pipeline>.default/<component>.
func AssembleConfig(pipelines []*store.Pipeline, collectorType int32) string {
	if len(pipelines) == 0 {
		return ""
	}
	var b strings.Builder
	if collectorType == CollectorTypeOtel {
		for i, p := range pipelines {
			if i > 0 {
				b.WriteString("\n---\n")
			}
			fmt.Fprintf(&b, "# pipeline: %s\n%s\n", p.Name, strings.TrimRight(p.Contents, "\n"))
		}
		return b.String()
	}
	for i, p := range pipelines {
		if i > 0 {
			b.WriteString("\n")
		}
		fmt.Fprintf(&b, "declare %q {\n", p.Name)
		for _, line := range strings.Split(strings.TrimRight(p.Contents, "\n"), "\n") {
			if line == "" {
				b.WriteString("\n")
				continue
			}
			b.WriteString("\t" + line + "\n")
		}
		b.WriteString("}\n\n")
		fmt.Fprintf(&b, "%s %q { }\n", p.Name, "default")
	}
	return b.String()
}

// HashConfig returns the content hash a collector echoes back on its next poll.
func HashConfig(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}
