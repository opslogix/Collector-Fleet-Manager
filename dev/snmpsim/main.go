// Command snmpsim is a tiny SNMP v2c agent for testing network discovery. It
// answers GET, GETNEXT and GETBULK from a built-in device profile with the
// system group, ifName, and LLDP/CDP neighbor tables.
//
//	snmpsim -device core-sw1 -listen :161 -community public
package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/netip"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gosnmp/gosnmp"
)

type value struct {
	typ gosnmp.Asn1BER
	val any
}

type mib struct {
	oids   []string // sorted by OID order
	values map[string]value
}

func (m *mib) set(oid string, v value) {
	if _, ok := m.values[oid]; !ok {
		m.oids = append(m.oids, oid)
	}
	m.values[oid] = v
}

func (m *mib) sort() {
	sort.Slice(m.oids, func(i, j int) bool { return oidLess(m.oids[i], m.oids[j]) })
}

func oidLess(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(x) && i < len(y); i++ {
		p, _ := strconv.ParseUint(x[i], 10, 64)
		q, _ := strconv.ParseUint(y[i], 10, 64)
		if p != q {
			return p < q
		}
	}
	return len(x) < len(y)
}

// next returns the first OID strictly after oid.
func (m *mib) next(oid string) (string, bool) {
	i := sort.Search(len(m.oids), func(i int) bool { return oidLess(oid, m.oids[i]) })
	if i >= len(m.oids) {
		return "", false
	}
	return m.oids[i], true
}

func str(s string) value  { return value{gosnmp.OctetString, []byte(s)} }
func raw(b []byte) value  { return value{gosnmp.OctetString, b} }
func integer(n int) value { return value{gosnmp.Integer, n} }
func oidValue(s string) value {
	return value{gosnmp.ObjectIdentifier, "." + strings.TrimPrefix(s, ".")}
}

type lldpNeighbor struct {
	localPort int
	name      string
	port      string
	chassis   []byte
	address   string
}

type cdpNeighbor struct {
	ifIndex  int
	deviceID string
	port     string
	platform string
	address  string
}

type profile struct {
	descr, objectID, location, contact string
	ports                              map[int]string // ifIndex / LLDP port number -> name
	lldp                               []lldpNeighbor
	cdp                                []cdpNeighbor
}

var profiles = map[string]profile{
	"core-sw1": {
		descr:    "Cisco IOS Software, C3750E Software (C3750E-UNIVERSALK9-M), Version 15.0(2)SE11, RELEASE SOFTWARE (fc3)\r\nTechnical Support: http://www.cisco.com/techsupport",
		objectID: "1.3.6.1.4.1.9.1.516",
		location: "Amsterdam DC1, rack A3",
		contact:  "noc@example.net",
		ports:    map[int]string{1: "Gi1/0/1", 2: "Gi1/0/2", 24: "Gi1/0/24"},
		lldp: []lldpNeighbor{
			{localPort: 2, name: "access-sw2", port: "1", chassis: []byte{0x00, 0x1a, 0x1e, 0x00, 0x12, 0x34}, address: "10.250.0.12"},
		},
		cdp: []cdpNeighbor{
			{ifIndex: 24, deviceID: "fw1.example.net", port: "port1", platform: "FortiGate-60F", address: "10.250.1.1"},
		},
	},
	"access-sw2": {
		descr:    "Aruba JL256A 2930F-48G-PoE+-4SFP+ Switch, revision WC.16.10.0012, ROM WC.16.01.0008",
		objectID: "1.3.6.1.4.1.11.2.3.7.11.181",
		location: "Amsterdam DC1, floor 2",
		ports:    map[int]string{1: "1", 7: "7"},
		lldp: []lldpNeighbor{
			{localPort: 1, name: "core-sw1", port: "Gi1/0/2", chassis: []byte{0x00, 0x1b, 0x2c, 0xaa, 0xbb, 0xcc}, address: "10.250.0.11"},
			// An access point that does not answer SNMP: it stays neighbor-only.
			{localPort: 7, name: "ap-lobby", port: "eth0", chassis: []byte{0x24, 0x5a, 0x4c, 0x01, 0x02, 0x03}, address: "10.250.0.31"},
		},
	},
	"fw1": {
		descr:    "FortiGate-60F v7.2.5,build1517,230606 (GA.F)",
		objectID: "1.3.6.1.4.1.12356.101.1.6005",
		location: "Amsterdam DC1, rack A3",
		ports:    map[int]string{1: "port1", 2: "wan1"},
		// Points outside the network: must not be followed by default.
		lldp: []lldpNeighbor{
			{localPort: 2, name: "isp-gw", port: "ge-0/0/1", chassis: []byte{0x00, 0x05, 0x85, 0x11, 0x22, 0x33}, address: "203.0.113.1"},
		},
	},
}

func ipBytes(s string) []byte {
	a := netip.MustParseAddr(s)
	return a.AsSlice()
}

func build(p profile, name string, started time.Time) *mib {
	m := &mib{values: map[string]value{}}
	m.set("1.3.6.1.2.1.1.1.0", str(p.descr))
	m.set("1.3.6.1.2.1.1.2.0", oidValue(p.objectID))
	m.set("1.3.6.1.2.1.1.3.0", value{gosnmp.TimeTicks, uint32(time.Since(started) / (10 * time.Millisecond))})
	m.set("1.3.6.1.2.1.1.4.0", str(p.contact))
	m.set("1.3.6.1.2.1.1.5.0", str(name))
	m.set("1.3.6.1.2.1.1.6.0", str(p.location))
	for idx, port := range p.ports {
		m.set(fmt.Sprintf("1.3.6.1.2.1.31.1.1.1.1.%d", idx), str(port))
		m.set(fmt.Sprintf("1.0.8802.1.1.2.1.3.7.1.3.%d", idx), str(port))
	}
	for i, n := range p.lldp {
		key := fmt.Sprintf("0.%d.%d", n.localPort, i+1) // timeMark.localPortNum.remIndex
		m.set("1.0.8802.1.1.2.1.4.1.1.5."+key, raw(n.chassis))
		m.set("1.0.8802.1.1.2.1.4.1.1.7."+key, str(n.port))
		m.set("1.0.8802.1.1.2.1.4.1.1.9."+key, str(n.name))
		b := ipBytes(n.address)
		parts := make([]string, len(b))
		for j, x := range b {
			parts[j] = strconv.Itoa(int(x))
		}
		// lldpRemManAddrSubtype (1 = ipV4) then the length-prefixed address.
		m.set(fmt.Sprintf("1.0.8802.1.1.2.1.4.2.1.3.%s.1.%d.%s", key, len(b), strings.Join(parts, ".")), integer(2))
	}
	for i, n := range p.cdp {
		key := fmt.Sprintf("%d.%d", n.ifIndex, i+1)
		m.set("1.3.6.1.4.1.9.9.23.1.2.1.1.4."+key, raw(ipBytes(n.address)))
		m.set("1.3.6.1.4.1.9.9.23.1.2.1.1.6."+key, str(n.deviceID))
		m.set("1.3.6.1.4.1.9.9.23.1.2.1.1.7."+key, str(n.port))
		m.set("1.3.6.1.4.1.9.9.23.1.2.1.1.8."+key, str(n.platform))
	}
	m.sort()
	return m
}

func pdu(oid string, v value) gosnmp.SnmpPDU {
	return gosnmp.SnmpPDU{Name: "." + oid, Type: v.typ, Value: v.val}
}

func answer(m *mib, req *gosnmp.SnmpPacket) []gosnmp.SnmpPDU {
	var out []gosnmp.SnmpPDU
	getNext := func(oid string) gosnmp.SnmpPDU {
		n, ok := m.next(oid)
		if !ok {
			return gosnmp.SnmpPDU{Name: "." + oid, Type: gosnmp.EndOfMibView}
		}
		return pdu(n, m.values[n])
	}
	switch req.PDUType {
	case gosnmp.GetRequest:
		for _, v := range req.Variables {
			oid := strings.TrimPrefix(v.Name, ".")
			if val, ok := m.values[oid]; ok {
				out = append(out, pdu(oid, val))
			} else {
				out = append(out, gosnmp.SnmpPDU{Name: v.Name, Type: gosnmp.NoSuchObject})
			}
		}
	case gosnmp.GetNextRequest:
		for _, v := range req.Variables {
			out = append(out, getNext(strings.TrimPrefix(v.Name, ".")))
		}
	case gosnmp.GetBulkRequest:
		nonRep := int(req.NonRepeaters)
		for i, v := range req.Variables {
			oid := strings.TrimPrefix(v.Name, ".")
			if i < nonRep {
				out = append(out, getNext(oid))
				continue
			}
			for r := 0; r < int(req.MaxRepetitions) && r < 100; r++ {
				p := getNext(oid)
				out = append(out, p)
				if p.Type == gosnmp.EndOfMibView {
					break
				}
				oid = strings.TrimPrefix(p.Name, ".")
			}
		}
	}
	return out
}

func main() {
	device := flag.String("device", "", "device profile: core-sw1, access-sw2 or fw1")
	listen := flag.String("listen", ":161", "UDP address to listen on")
	community := flag.String("community", "public", "accepted community")
	flag.Parse()
	p, ok := profiles[*device]
	if !ok {
		log.Fatalf("unknown device %q", *device)
	}
	conn, err := net.ListenPacket("udp", *listen)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("%s listening on %s", *device, conn.LocalAddr())
	log.Fatal(serve(conn, p, *device, *community))
}

// serve answers requests on conn until it fails.
func serve(conn net.PacketConn, p profile, name, community string) error {
	started := time.Now().Add(-73 * time.Hour)
	dec := &gosnmp.GoSNMP{Version: gosnmp.Version2c, Community: community}
	buf := make([]byte, 65535)
	for {
		n, addr, err := conn.ReadFrom(buf)
		if err != nil {
			return err
		}
		req, err := dec.SnmpDecodePacket(append([]byte(nil), buf[:n]...))
		if err != nil {
			log.Printf("bad packet from %s: %v", addr, err)
			continue
		}
		if req.Community != community {
			continue // like a real agent: silently drop
		}
		resp := &gosnmp.SnmpPacket{
			Version: req.Version, Community: req.Community, PDUType: gosnmp.GetResponse,
			RequestID: req.RequestID, Variables: answer(build(p, name, started), req),
		}
		out, err := resp.MarshalMsg()
		if err != nil {
			log.Printf("marshal: %v", err)
			continue
		}
		_, _ = conn.WriteTo(out, addr)
	}
}
