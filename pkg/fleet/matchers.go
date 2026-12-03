package fleet

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// MatchType is a Prometheus-style matcher operator.
type MatchType string

// Supported matcher operators.
const (
	MatchEqual     MatchType = "="
	MatchNotEqual  MatchType = "!="
	MatchRegexp    MatchType = "=~"
	MatchNotRegexp MatchType = "!~"
)

// Matcher selects collectors by one attribute.
type Matcher struct {
	Name  string
	Type  MatchType
	Value string
	re    *regexp.Regexp
}

// Limits mirrored from Fleet Management's documented attribute rules.
const (
	MaxMatchersPerPipeline = 10
	maxNameLen             = 63
	maxValueLen            = 63
)

var attrNameRe = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_.\-/]*$`)

// ParseMatcher parses `name<op>value`, where value may be double-quoted.
func ParseMatcher(s string) (*Matcher, error) {
	s = strings.TrimSpace(s)
	idx, op := -1, MatchType("")
	for i := 0; i < len(s); i++ {
		switch {
		case strings.HasPrefix(s[i:], "=~"):
			idx, op = i, MatchRegexp
		case strings.HasPrefix(s[i:], "!~"):
			idx, op = i, MatchNotRegexp
		case strings.HasPrefix(s[i:], "!="):
			idx, op = i, MatchNotEqual
		case s[i] == '=':
			idx, op = i, MatchEqual
		}
		if idx >= 0 {
			break
		}
	}
	if idx <= 0 {
		return nil, fmt.Errorf("cannot parse matcher %q: write it as <attribute><operator><value>, where the operator is =, !=, =~ or !~", s)
	}
	name := strings.TrimSpace(s[:idx])
	raw := strings.TrimSpace(s[idx+len(op):])
	value := raw
	if strings.HasPrefix(raw, `"`) {
		uq, err := strconv.Unquote(raw)
		if err != nil {
			return nil, fmt.Errorf("cannot parse matcher %q: the value has malformed quotes", s)
		}
		value = uq
	}
	if !attrNameRe.MatchString(name) {
		return nil, fmt.Errorf("cannot parse matcher %q: %q is not a valid attribute name", s, name)
	}
	if len(name) > maxNameLen {
		return nil, fmt.Errorf("cannot parse matcher %q: attribute names are limited to %d characters", s, maxNameLen)
	}
	m := &Matcher{Name: name, Type: op, Value: value}
	if op == MatchRegexp || op == MatchNotRegexp {
		re, err := regexp.Compile("^(?:" + value + ")$")
		if err != nil {
			return nil, fmt.Errorf("cannot parse matcher %q: %w", s, err)
		}
		m.re = re
	} else if len(value) > maxValueLen {
		return nil, fmt.Errorf("cannot parse matcher %q: attribute values are limited to %d characters", s, maxValueLen)
	}
	return m, nil
}

// ParseMatchers parses a list of matchers.
func ParseMatchers(in []string) ([]*Matcher, error) {
	out := make([]*Matcher, 0, len(in))
	for _, s := range in {
		if strings.TrimSpace(s) == "" {
			continue
		}
		m, err := ParseMatcher(s)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}

// String renders the matcher in its canonical, quoted wire form.
func (m *Matcher) String() string {
	return m.Name + string(m.Type) + strconv.Quote(m.Value)
}

// Matches reports whether attrs satisfies m. Missing attributes compare as
// the empty string, as in Prometheus.
func (m *Matcher) Matches(attrs map[string]string) bool {
	v := attrs[m.Name]
	switch m.Type {
	case MatchEqual:
		return v == m.Value
	case MatchNotEqual:
		return v != m.Value
	case MatchRegexp:
		return m.re.MatchString(v)
	case MatchNotRegexp:
		return !m.re.MatchString(v)
	}
	return false
}

// MatchAll reports whether every matcher matches. An empty matcher set
// matches nothing: a pipeline without matchers is not assigned anywhere.
func MatchAll(ms []*Matcher, attrs map[string]string) bool {
	if len(ms) == 0 {
		return false
	}
	for _, m := range ms {
		if !m.Matches(attrs) {
			return false
		}
	}
	return true
}

// MatchAllFilter is MatchAll for list filters, where an empty set matches everything.
func MatchAllFilter(ms []*Matcher, attrs map[string]string) bool {
	for _, m := range ms {
		if !m.Matches(attrs) {
			return false
		}
	}
	return true
}

// CanonicalMatchers parses and re-renders matchers in quoted wire form.
func CanonicalMatchers(in []string) ([]string, error) {
	ms, err := ParseMatchers(in)
	if err != nil {
		return nil, err
	}
	if len(ms) > MaxMatchersPerPipeline {
		return nil, fmt.Errorf("%d matchers given, but a pipeline accepts at most %d", len(ms), MaxMatchersPerPipeline)
	}
	out := make([]string, len(ms))
	for i, m := range ms {
		out[i] = m.String()
	}
	return out, nil
}
