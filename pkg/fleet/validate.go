package fleet

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"

	"github.com/grafana/alloy/syntax/ast"
	"github.com/grafana/alloy/syntax/diag"
	"github.com/grafana/alloy/syntax/parser"
)

// ValidationError is one problem found in pipeline contents.
type ValidationError struct {
	Message   string
	Line      int
	Column    int
	EndLine   int
	EndColumn int
	Snippet   string
}

// configOnlyBlocks are root-level Alloy blocks that are not allowed inside a
// module, and therefore not inside a remotely delivered pipeline.
var configOnlyBlocks = map[string]bool{
	"logging": true, "tracing": true, "http": true, "remotecfg": true,
	"livedebugging": true, "foreach": false,
}

// ValidateAlloy checks pipeline contents for Alloy syntax errors and for
// blocks that cannot be used inside a remote configuration module.
func ValidateAlloy(contents string) []ValidationError {
	lines := strings.Split(contents, "\n")
	snippet := func(line int) string {
		if line >= 1 && line <= len(lines) {
			return lines[line-1]
		}
		return ""
	}
	file, err := parser.ParseFile("pipeline.alloy", []byte(contents))
	if err != nil {
		var diags diag.Diagnostics
		if errors.As(err, &diags) {
			out := make([]ValidationError, 0, len(diags))
			for _, d := range diags {
				out = append(out, ValidationError{
					Message: d.Message, Line: d.StartPos.Line, Column: d.StartPos.Column,
					EndLine: d.EndPos.Line, EndColumn: d.EndPos.Column, Snippet: snippet(d.StartPos.Line),
				})
			}
			return out
		}
		return []ValidationError{{Message: err.Error()}}
	}
	var out []ValidationError
	seen := map[string]int{}
	for _, stmt := range file.Body {
		switch s := stmt.(type) {
		case *ast.BlockStmt:
			name := strings.Join(s.Name, ".")
			pos := ast.StartPos(s).Position()
			if configOnlyBlocks[name] {
				out = append(out, ValidationError{
					Message: fmt.Sprintf("%q is a top-level Alloy block; pipelines are not allowed to contain it", name),
					Line:    pos.Line, Column: pos.Column, Snippet: snippet(pos.Line),
				})
			}
			key := name + "." + s.Label
			if prev, ok := seen[key]; ok {
				out = append(out, ValidationError{
					Message: fmt.Sprintf("duplicate component %q (first defined on line %d)", strings.TrimSuffix(key, "."), prev),
					Line:    pos.Line, Column: pos.Column, Snippet: snippet(pos.Line),
				})
			} else {
				seen[key] = pos.Line
			}
		case *ast.AttributeStmt:
			pos := ast.StartPos(s).Position()
			out = append(out, ValidationError{
				Message: fmt.Sprintf("attribute %q must be placed inside a block, not at the pipeline root", s.Name.Name),
				Line:    pos.Line, Column: pos.Column, Snippet: snippet(pos.Line),
			})
		}
	}
	return out
}

// ValidateOtelYAML checks that OpenTelemetry Collector contents are a YAML mapping.
func ValidateOtelYAML(contents string) []ValidationError {
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(contents), &doc); err != nil {
		ve := ValidationError{Message: err.Error()}
		var te *yaml.TypeError
		if m := yamlLineRe.FindStringSubmatch(err.Error()); m != nil {
			ve.Line, _ = strconv.Atoi(m[1])
			ve.Column = 1
		} else if errors.As(err, &te) {
			ve.Message = strings.Join(te.Errors, "; ")
		}
		return []ValidationError{ve}
	}
	if strings.TrimSpace(contents) != "" && doc == nil {
		return []ValidationError{{Message: "the OpenTelemetry Collector config has to be a YAML object of key/value pairs"}}
	}
	return nil
}

var yamlLineRe = regexp.MustCompile(`line (\d+)`)
