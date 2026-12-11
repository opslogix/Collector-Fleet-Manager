// Package network implements SNMP network discovery: scan definitions that
// are turned into Alloy pipelines, the remote_write endpoint those pipelines
// report to, and the device inventory and neighbor tables built from it.
package network

import (
	"errors"
	"fmt"
	"math/big"
	"net/netip"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Limits that keep a scan within what one collector can poll comfortably.
const (
	// DefaultTokenEnv is the variable the remotecfg install snippet already uses.
	DefaultTokenEnv   = "FLEET_API_TOKEN"
	MaxRangeTargets   = 1024 // addresses from ranges, after exclusions
	DefaultMaxLearned = 256  // addresses added from neighbor tables
	MaxLearnedLimit   = 1024
	MinInterval       = time.Minute
	DefaultInterval   = "30m"
	DefaultTimeout    = "2s"
	DefaultPort       = 161

	PipelinePrefix = "network_discovery_"
	// PipelineNamespace marks the generated pipelines (source GRAFANA).
	PipelineNamespace = "network-discovery"
	// JobPrefix is the job label of generated scrape targets.
	JobPrefix = "cfm/network-discovery/"
)

// SNMP versions.
const (
	Version2c = "2c"
	Version3  = "3"
)

// ScanConfig is a discovery definition as the UI edits it. Credentials are
// never stored: the fields ending in Env name environment variables that the
// collector resolves when it loads the pipeline.
type ScanConfig struct {
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Enabled     bool     `json:"enabled"`
	Ranges      []string `json:"ranges"`
	Exclude     []string `json:"exclude,omitempty"`
	Port        int      `json:"port,omitempty"`
	Matchers    []string `json:"matchers"`

	Version         string `json:"version"`
	CommunityEnv    string `json:"communityEnv,omitempty"`
	UsernameEnv     string `json:"usernameEnv,omitempty"`
	SecurityLevel   string `json:"securityLevel,omitempty"`
	AuthProtocol    string `json:"authProtocol,omitempty"`
	AuthPasswordEnv string `json:"authPasswordEnv,omitempty"`
	PrivProtocol    string `json:"privProtocol,omitempty"`
	PrivPasswordEnv string `json:"privPasswordEnv,omitempty"`

	Interval string `json:"interval,omitempty"`
	Timeout  string `json:"timeout,omitempty"`

	// Neighbors walks the LLDP and CDP neighbor tables of every device.
	Neighbors bool `json:"neighbors"`
	// FollowNeighbors adds neighbors' management addresses as new targets.
	FollowNeighbors bool `json:"followNeighbors"`
	// FollowRanges limits where FollowNeighbors may go. Empty means private
	// (RFC 1918 / ULA) addresses only.
	FollowRanges []string `json:"followRanges,omitempty"`
	MaxLearned   int      `json:"maxLearned,omitempty"`

	// TokenEnv holds the Grafana service account token the collector sends
	// results with. Empty sends them without authentication.
	TokenEnv string `json:"tokenEnv"`
	// SendMetrics also writes the device metrics to the plugin's metrics endpoint.
	SendMetrics bool `json:"sendMetrics"`
}

var (
	nameRe   = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]{0,39}$`)
	envRe    = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	levels   = map[string]bool{"noAuthNoPriv": true, "authNoPriv": true, "authPriv": true}
	authAlgs = map[string]bool{"MD5": true, "SHA": true, "SHA224": true, "SHA256": true, "SHA384": true, "SHA512": true}
	privAlgs = map[string]bool{"DES": true, "AES": true, "AES192": true, "AES256": true, "AES192C": true, "AES256C": true}
)

// ErrInvalid wraps validation failures.
var ErrInvalid = errors.New("invalid")

func invalidf(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalid, fmt.Sprintf(format, a...))
}

// Normalize fills defaults and validates the configuration.
func (c *ScanConfig) Normalize() error {
	c.Name = strings.TrimSpace(c.Name)
	if !nameRe.MatchString(c.Name) {
		return invalidf("name must start with a letter or underscore, contain only letters, digits and underscores, and be at most 40 characters")
	}
	c.Matchers = trimAll(c.Matchers)
	if len(c.Matchers) == 0 {
		// A pipeline without matchers goes to every collector, and every one
		// of them would poll the same devices.
		return invalidf("choose the collectors that run this discovery: add at least one matcher, such as collector.ID=\"edge-1\"")
	}
	c.Ranges = trimAll(c.Ranges)
	c.Exclude = trimAll(c.Exclude)
	c.FollowRanges = trimAll(c.FollowRanges)
	if len(c.Ranges) == 0 {
		return invalidf("add at least one address range")
	}
	if c.Port == 0 {
		c.Port = DefaultPort
	}
	if c.Port < 1 || c.Port > 65535 {
		return invalidf("port must be between 1 and 65535")
	}
	if c.Version == "" {
		c.Version = Version2c
	}
	switch c.Version {
	case Version2c:
		if c.CommunityEnv == "" {
			c.CommunityEnv = "SNMP_COMMUNITY"
		}
		if !envRe.MatchString(c.CommunityEnv) {
			return invalidf("community variable %q is not a valid environment variable name", c.CommunityEnv)
		}
	case Version3:
		if c.SecurityLevel == "" {
			c.SecurityLevel = "authPriv"
		}
		if !levels[c.SecurityLevel] {
			return invalidf("unknown security level %q", c.SecurityLevel)
		}
		if c.UsernameEnv == "" {
			c.UsernameEnv = "SNMP_USERNAME"
		}
		if !envRe.MatchString(c.UsernameEnv) {
			return invalidf("username variable %q is not a valid environment variable name", c.UsernameEnv)
		}
		if c.SecurityLevel != "noAuthNoPriv" {
			if c.AuthProtocol == "" {
				c.AuthProtocol = "SHA"
			}
			if !authAlgs[c.AuthProtocol] {
				return invalidf("unknown authentication protocol %q", c.AuthProtocol)
			}
			if c.AuthPasswordEnv == "" {
				c.AuthPasswordEnv = "SNMP_AUTH_PASSWORD"
			}
			if !envRe.MatchString(c.AuthPasswordEnv) {
				return invalidf("authentication password variable %q is not a valid environment variable name", c.AuthPasswordEnv)
			}
		}
		if c.SecurityLevel == "authPriv" {
			if c.PrivProtocol == "" {
				c.PrivProtocol = "AES"
			}
			if !privAlgs[c.PrivProtocol] {
				return invalidf("unknown privacy protocol %q", c.PrivProtocol)
			}
			if c.PrivPasswordEnv == "" {
				c.PrivPasswordEnv = "SNMP_PRIV_PASSWORD"
			}
			if !envRe.MatchString(c.PrivPasswordEnv) {
				return invalidf("privacy password variable %q is not a valid environment variable name", c.PrivPasswordEnv)
			}
		}
	default:
		return invalidf("SNMP version must be %q or %q", Version2c, Version3)
	}
	if c.TokenEnv == "" {
		c.TokenEnv = DefaultTokenEnv
	}
	if !envRe.MatchString(c.TokenEnv) {
		return invalidf("token variable %q is not a valid environment variable name", c.TokenEnv)
	}
	if c.Interval == "" {
		c.Interval = DefaultInterval
	}
	iv, err := time.ParseDuration(c.Interval)
	if err != nil || iv < MinInterval {
		return invalidf("interval must be a duration of at least %s, such as 30m or 1h", MinInterval)
	}
	if c.Timeout == "" {
		c.Timeout = DefaultTimeout
	}
	to, err := time.ParseDuration(c.Timeout)
	if err != nil || to < 500*time.Millisecond || to > 30*time.Second {
		return invalidf("timeout must be a duration between 500ms and 30s")
	}
	if c.MaxLearned == 0 {
		c.MaxLearned = DefaultMaxLearned
	}
	if c.MaxLearned < 0 || c.MaxLearned > MaxLearnedLimit {
		return invalidf("the neighbor target limit must be between 1 and %d", MaxLearnedLimit)
	}
	if c.FollowNeighbors {
		c.Neighbors = true
	}
	if _, err := ExpandRanges(c.Ranges, c.Exclude, MaxRangeTargets); err != nil {
		return err
	}
	for _, r := range c.FollowRanges {
		if _, err := parseRange(r); err != nil {
			return err
		}
	}
	if c.Matchers == nil {
		c.Matchers = []string{}
	}
	return nil
}

// IntervalDuration returns the parsed polling interval.
func (c *ScanConfig) IntervalDuration() time.Duration {
	d, err := time.ParseDuration(c.Interval)
	if err != nil || d <= 0 {
		d, _ = time.ParseDuration(DefaultInterval)
	}
	return d
}

// PipelineName is the name of the pipeline generated for a scan.
func PipelineName(scanName string) string { return PipelinePrefix + scanName }

func trimAll(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// ---------------------------------------------------------------------------
// Address ranges

// addrRange is an inclusive range of addresses of one family.
type addrRange struct{ from, to netip.Addr }

func (r addrRange) contains(a netip.Addr) bool {
	a = a.Unmap()
	return a.BitLen() == r.from.BitLen() && r.from.Compare(a) <= 0 && a.Compare(r.to) <= 0
}

func (r addrRange) size() *big.Int {
	f := new(big.Int).SetBytes(r.from.AsSlice())
	t := new(big.Int).SetBytes(r.to.AsSlice())
	return t.Sub(t, f).Add(t, big.NewInt(1))
}

// parseRange accepts "10.0.0.0/24", "10.0.0.5", "10.0.0.10-10.0.0.20" and
// "10.0.0.10-20". IPv4 CIDRs of /30 and wider skip the network and broadcast
// addresses.
// parseRange reads a CIDR, a single address or an a-b range. Scanned IPv4
// prefixes of /30 and wider skip their network and broadcast addresses;
// prefixes used to exclude or allow addresses keep them (see parseFilter).
func parseRange(s string) (addrRange, error) { return parseRangeHosts(s, true) }

func parseFilter(s string) (addrRange, error) { return parseRangeHosts(s, false) }

func parseRangeHosts(s string, hostsOnly bool) (addrRange, error) {
	s = strings.TrimSpace(s)
	if strings.Contains(s, "/") {
		p, err := netip.ParsePrefix(s)
		if err != nil {
			return addrRange{}, invalidf("%q is not a valid CIDR range", s)
		}
		p = p.Masked()
		from := p.Addr()
		to := lastAddr(p)
		if hostsOnly && from.Is4() && p.Bits() <= 30 {
			from, to = from.Next(), to.Prev()
		}
		return addrRange{from, to}, nil
	}
	if i := strings.Index(s, "-"); i > 0 {
		left, right := strings.TrimSpace(s[:i]), strings.TrimSpace(s[i+1:])
		from, err := netip.ParseAddr(left)
		if err != nil {
			return addrRange{}, invalidf("%q is not a valid address range", s)
		}
		to, err := netip.ParseAddr(right)
		if err != nil && from.Is4() {
			// Short form: 10.0.0.10-20 replaces the last octet.
			parts := strings.Split(left, ".")
			to, err = netip.ParseAddr(strings.Join(append(parts[:3], right), "."))
		}
		if err != nil || from.BitLen() != to.BitLen() || to.Compare(from) < 0 {
			return addrRange{}, invalidf("%q is not a valid address range", s)
		}
		return addrRange{from.Unmap(), to.Unmap()}, nil
	}
	a, err := netip.ParseAddr(s)
	if err != nil {
		return addrRange{}, invalidf("%q is not an IP address, range or CIDR", s)
	}
	a = a.Unmap()
	return addrRange{a, a}, nil
}

func lastAddr(p netip.Prefix) netip.Addr {
	b := p.Addr().AsSlice()
	for i := p.Bits(); i < len(b)*8; i++ {
		b[i/8] |= 1 << (7 - uint(i%8))
	}
	a, _ := netip.AddrFromSlice(b)
	return a
}

// ExpandRanges lists every address in ranges minus exclude, refusing more than max.
func ExpandRanges(ranges, exclude []string, max int) ([]string, error) {
	var ex []addrRange
	for _, e := range exclude {
		r, err := parseFilter(e)
		if err != nil {
			return nil, err
		}
		ex = append(ex, r)
	}
	seen := map[netip.Addr]bool{}
	var out []netip.Addr
	limit := big.NewInt(int64(max))
	for _, s := range ranges {
		r, err := parseRange(s)
		if err != nil {
			return nil, err
		}
		if r.size().Cmp(limit) > 0 {
			return nil, invalidf("%q holds more than %d addresses; split it over several discoveries or collectors", s, max)
		}
		for a := r.from; a.IsValid() && a.Compare(r.to) <= 0; a = a.Next() {
			excluded := false
			for _, e := range ex {
				if e.contains(a) {
					excluded = true
					break
				}
			}
			if !excluded && !seen[a] {
				seen[a] = true
				out = append(out, a)
				if len(out) > max {
					return nil, invalidf("the ranges hold more than %d addresses; split them over several discoveries or collectors", max)
				}
			}
			if a == r.to {
				break
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Less(out[j]) })
	str := make([]string, len(out))
	for i, a := range out {
		str[i] = a.String()
	}
	return str, nil
}

// MayFollow reports whether a neighbor address may become a target.
func (c *ScanConfig) MayFollow(address string) bool {
	a, err := netip.ParseAddr(address)
	if err != nil {
		return false
	}
	a = a.Unmap()
	if a.IsLoopback() || a.IsUnspecified() || a.IsLinkLocalUnicast() || a.IsMulticast() {
		return false
	}
	for _, e := range c.Exclude {
		if r, err := parseFilter(e); err == nil && r.contains(a) {
			return false
		}
	}
	if len(c.FollowRanges) == 0 {
		return a.IsPrivate()
	}
	for _, s := range c.FollowRanges {
		if r, err := parseFilter(s); err == nil && r.contains(a) {
			return true
		}
	}
	return false
}
