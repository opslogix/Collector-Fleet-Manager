package network

import (
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"net/netip"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/klauspost/compress/snappy"
	"google.golang.org/protobuf/encoding/protowire"
)

// Series is one time series of a Prometheus remote_write request, reduced to
// its labels and newest sample.
type Series struct {
	Labels    map[string]string
	Value     float64
	Timestamp time.Time
}

// Name returns the metric name.
func (s Series) Name() string { return s.Labels["__name__"] }

// MaxBodyBytes caps the size of one decompressed remote_write request.
const MaxBodyBytes = 32 << 20

// DecodeWriteRequest decodes a snappy-compressed remote_write (v1) body. Only
// labels and samples are read; metadata and exemplars are skipped.
func DecodeWriteRequest(body []byte) ([]Series, error) {
	n, err := snappy.DecodedLen(body)
	if err != nil {
		return nil, fmt.Errorf("decode snappy: %w", err)
	}
	if n > MaxBodyBytes {
		return nil, fmt.Errorf("request too large: %d bytes", n)
	}
	raw, err := snappy.Decode(nil, body)
	if err != nil {
		return nil, fmt.Errorf("decode snappy: %w", err)
	}
	var out []Series
	err = eachField(raw, func(num protowire.Number, typ protowire.Type, v []byte) error {
		if num != 1 || typ != protowire.BytesType {
			return nil
		}
		s, err := decodeTimeSeries(v)
		if err != nil {
			return err
		}
		if s != nil {
			out = append(out, *s)
		}
		return nil
	})
	return out, err
}

func decodeTimeSeries(b []byte) (*Series, error) {
	s := Series{Labels: map[string]string{}}
	var newest int64 = math.MinInt64
	hasSample := false
	err := eachField(b, func(num protowire.Number, typ protowire.Type, v []byte) error {
		if typ != protowire.BytesType {
			return nil
		}
		switch num {
		case 1: // Label
			var name, value string
			if err := eachField(v, func(n protowire.Number, t protowire.Type, lv []byte) error {
				if t == protowire.BytesType {
					switch n {
					case 1:
						name = string(lv)
					case 2:
						value = string(lv)
					}
				}
				return nil
			}); err != nil {
				return err
			}
			if name != "" {
				s.Labels[name] = value
			}
		case 2: // Sample
			var val float64
			var ts int64
			if err := eachRaw(v, func(n protowire.Number, t protowire.Type, data []byte) error {
				switch {
				case n == 1 && t == protowire.Fixed64Type:
					u, _ := protowire.ConsumeFixed64(data)
					val = math.Float64frombits(u)
				case n == 2 && t == protowire.VarintType:
					u, _ := protowire.ConsumeVarint(data)
					ts = int64(u)
				}
				return nil
			}); err != nil {
				return err
			}
			if ts >= newest {
				newest, s.Value, hasSample = ts, val, true
			}
		}
		return nil
	})
	if err != nil || !hasSample || math.IsNaN(s.Value) {
		// Stale markers are NaN; they carry no facts.
		return nil, err
	}
	s.Timestamp = time.UnixMilli(newest).UTC()
	return &s, nil
}

// eachField calls fn for every field, passing the payload of length-delimited
// fields (other wire types get nil).
func eachField(b []byte, fn func(protowire.Number, protowire.Type, []byte) error) error {
	return eachRaw(b, func(num protowire.Number, typ protowire.Type, data []byte) error {
		if typ == protowire.BytesType {
			v, n := protowire.ConsumeBytes(data)
			if n < 0 {
				return errors.New("malformed protobuf")
			}
			return fn(num, typ, v)
		}
		return fn(num, typ, nil)
	})
}

// eachRaw calls fn with the undecoded value bytes of every field.
func eachRaw(b []byte, fn func(protowire.Number, protowire.Type, []byte) error) error {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			return errors.New("malformed protobuf")
		}
		b = b[n:]
		m := protowire.ConsumeFieldValue(num, typ, b)
		if m < 0 {
			return errors.New("malformed protobuf")
		}
		if err := fn(num, typ, b[:m]); err != nil {
			return err
		}
		b = b[m:]
	}
	return nil
}

// ---------------------------------------------------------------------------
// Interpreting the series

// Poll is everything one batch of series said about one polled device.
type Poll struct {
	Address     string
	ScanID      int64
	CollectorID string
	At          time.Time
	SysName     string
	SysDescr    string
	SysObjectID string
	SysLocation string
	SysContact  string
	UptimeSecs  *float64
	Neighbors   []Neighbor
	// HasSystem is true when the batch held at least one system-group value.
	HasSystem bool
}

// Neighbor is one LLDP or CDP neighbor entry of a polled device.
type Neighbor struct {
	Protocol       string
	LocalKey       string
	LocalPort      string
	RemoteName     string
	RemotePort     string
	RemoteAddress  string
	RemotePlatform string
	RemoteChassis  string
	At             time.Time
}

type polled struct {
	poll       *Poll
	lldp       map[string]*Neighbor
	cdp        map[string]*Neighbor
	lldpLocal  map[string]string // lldpLocPortNum -> port id
	ifNames    map[string]string // ifIndex -> name
	lldpLocKey map[string]string // neighbor key -> lldpRemLocalPortNum
	cdpIfIndex map[string]string // neighbor key -> cdpCacheIfIndex
}

// Interpret groups series by device and extracts system facts and neighbors.
// Series without a cfm_address label are ignored.
func Interpret(series []Series) []*Poll {
	byAddr := map[string]*polled{}
	get := func(s Series) *polled {
		addr := s.Labels[LabelAddress]
		p, ok := byAddr[addr]
		if !ok {
			scanID, _ := strconv.ParseInt(s.Labels[LabelScan], 10, 64)
			p = &polled{
				poll: &Poll{Address: addr, ScanID: scanID, CollectorID: s.Labels["collector_id"]},
				lldp: map[string]*Neighbor{}, cdp: map[string]*Neighbor{},
				lldpLocal: map[string]string{}, ifNames: map[string]string{},
				lldpLocKey: map[string]string{}, cdpIfIndex: map[string]string{},
			}
			byAddr[addr] = p
		}
		if s.Timestamp.After(p.poll.At) {
			p.poll.At = s.Timestamp
		}
		return p
	}
	lldpNeighbor := func(p *polled, s Series) *Neighbor {
		key := s.Labels["lldpRemLocalPortNum"] + "." + s.Labels["lldpRemIndex"]
		n, ok := p.lldp[key]
		if !ok {
			n = &Neighbor{Protocol: "lldp", LocalKey: key}
			p.lldp[key] = n
			p.lldpLocKey[key] = s.Labels["lldpRemLocalPortNum"]
		}
		if s.Timestamp.After(n.At) {
			n.At = s.Timestamp
		}
		return n
	}
	cdpNeighbor := func(p *polled, s Series) *Neighbor {
		key := s.Labels["cdpCacheIfIndex"] + "." + s.Labels["cdpCacheDeviceIndex"]
		n, ok := p.cdp[key]
		if !ok {
			n = &Neighbor{Protocol: "cdp", LocalKey: key}
			p.cdp[key] = n
			p.cdpIfIndex[key] = s.Labels["cdpCacheIfIndex"]
		}
		if s.Timestamp.After(n.At) {
			n.At = s.Timestamp
		}
		return n
	}

	for _, s := range series {
		if s.Labels[LabelAddress] == "" {
			continue
		}
		name := s.Name()
		str := strings.TrimSpace(s.Labels[name])
		switch name {
		case MetricSysDescr:
			p := get(s)
			p.poll.SysDescr, p.poll.HasSystem = str, true
		case MetricSysObjectID:
			p := get(s)
			p.poll.SysObjectID, p.poll.HasSystem = normalizeOID(str), true
		case MetricSysName:
			p := get(s)
			p.poll.SysName, p.poll.HasSystem = str, true
		case MetricSysLocation:
			p := get(s)
			p.poll.SysLocation, p.poll.HasSystem = str, true
		case MetricSysContact:
			p := get(s)
			p.poll.SysContact, p.poll.HasSystem = str, true
		case MetricSysUpTime:
			p := get(s)
			v := s.Value / 100
			p.poll.UptimeSecs, p.poll.HasSystem = &v, true
		case MetricLLDPLocPort:
			get(s).lldpLocal[s.Labels["lldpLocPortNum"]] = str
		case MetricIfName:
			get(s).ifNames[s.Labels["ifIndex"]] = str
		case MetricLLDPSysName:
			lldpNeighbor(get(s), s).RemoteName = str
		case MetricLLDPPort:
			lldpNeighbor(get(s), s).RemotePort = str
		case MetricLLDPChassis:
			lldpNeighbor(get(s), s).RemoteChassis = formatChassis(str)
		case MetricLLDPManAddr:
			if a := decodeAddress(s.Labels["lldpRemManAddr"]); a != "" {
				n := lldpNeighbor(get(s), s)
				// Prefer IPv4 when a neighbor reports several addresses.
				if n.RemoteAddress == "" || strings.Contains(n.RemoteAddress, ":") {
					n.RemoteAddress = a
				}
			}
		case MetricCDPAddress:
			if a := decodeAddress(str); a != "" {
				cdpNeighbor(get(s), s).RemoteAddress = a
			}
		case MetricCDPDeviceID:
			cdpNeighbor(get(s), s).RemoteName = str
		case MetricCDPPort:
			cdpNeighbor(get(s), s).RemotePort = str
		case MetricCDPPlatform:
			cdpNeighbor(get(s), s).RemotePlatform = str
		}
	}

	out := make([]*Poll, 0, len(byAddr))
	for _, p := range byAddr {
		for key, n := range p.lldp {
			n.LocalPort = p.lldpLocal[p.lldpLocKey[key]]
			p.poll.Neighbors = append(p.poll.Neighbors, *n)
		}
		for key, n := range p.cdp {
			n.LocalPort = p.ifNames[p.cdpIfIndex[key]]
			p.poll.Neighbors = append(p.poll.Neighbors, *n)
		}
		sort.Slice(p.poll.Neighbors, func(i, j int) bool {
			a, b := p.poll.Neighbors[i], p.poll.Neighbors[j]
			return a.Protocol+a.LocalKey < b.Protocol+b.LocalKey
		})
		out = append(out, p.poll)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Address < out[j].Address })
	return out
}

func normalizeOID(s string) string {
	s = strings.TrimPrefix(strings.TrimSpace(s), ".")
	if b, ok := hexBytes(s); ok {
		// Some agents return the OID as an octet string.
		return string(b)
	}
	return s
}

// hexBytes decodes snmp_exporter's "0x0AFA000B" rendering of octet strings.
func hexBytes(s string) ([]byte, bool) {
	if !strings.HasPrefix(s, "0x") && !strings.HasPrefix(s, "0X") {
		return nil, false
	}
	b, err := hex.DecodeString(strings.ReplaceAll(s[2:], " ", ""))
	if err != nil {
		return nil, false
	}
	return b, true
}

// decodeAddress reads an IPv4/IPv6 address given as hex octets or as text.
// A leading length byte (as in a length-prefixed index) is tolerated.
func decodeAddress(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if b, ok := hexBytes(s); ok {
		if (len(b) == 5 && b[0] == 4) || (len(b) == 17 && b[0] == 16) {
			b = b[1:]
		}
		if a, ok := netip.AddrFromSlice(b); ok && (len(b) == 4 || len(b) == 16) {
			return a.Unmap().String()
		}
		return ""
	}
	if a, err := netip.ParseAddr(s); err == nil {
		return a.Unmap().String()
	}
	return ""
}

// formatChassis turns a hex chassis id into a MAC address when it is 6 bytes.
func formatChassis(s string) string {
	b, ok := hexBytes(s)
	if !ok {
		return s
	}
	if len(b) == 6 {
		parts := make([]string, 6)
		for i, x := range b {
			parts[i] = fmt.Sprintf("%02x", x)
		}
		return strings.Join(parts, ":")
	}
	if printable(b) {
		return string(b)
	}
	return s
}

func printable(b []byte) bool {
	for _, c := range b {
		if c < 0x20 || c > 0x7e {
			return false
		}
	}
	return len(b) > 0
}
