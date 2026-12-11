package network

import (
	"strconv"
	"strings"
)

// enterprisePrefix is the IANA private enterprise arc that sysObjectID values start with.
const enterprisePrefix = "1.3.6.1.4.1."

// vendors maps IANA private enterprise numbers to vendor names, for the
// makers most often found on company networks.
var vendors = map[int]string{
	2:     "IBM",
	9:     "Cisco",
	11:    "HPE",
	43:    "3Com",
	171:   "D-Link",
	207:   "Allied Telesis",
	232:   "HPE",
	311:   "Microsoft",
	318:   "APC",
	534:   "Eaton",
	674:   "Dell",
	789:   "NetApp",
	1588:  "Brocade",
	1916:  "Extreme Networks",
	1991:  "Brocade",
	2011:  "Huawei",
	2272:  "Nortel",
	2620:  "Check Point",
	2636:  "Juniper",
	3375:  "F5",
	3955:  "Linksys",
	4526:  "Netgear",
	5624:  "Enterasys",
	6027:  "Dell (Force10)",
	6486:  "Alcatel-Lucent",
	6527:  "Nokia",
	6876:  "VMware",
	8072:  "Net-SNMP",
	8741:  "SonicWall",
	9148:  "Acme Packet",
	11863: "TP-Link",
	12356: "Fortinet",
	12325: "pfSense / FreeBSD",
	13742: "Raritan",
	14179: "Cisco (Airespace)",
	14823: "Aruba",
	14988: "MikroTik",
	17713: "Cambium Networks",
	21839: "Palo Alto Networks",
	24681: "QNAP",
	25053: "Ruckus",
	25461: "Palo Alto Networks",
	25506: "H3C",
	26928: "Aerohive",
	29671: "Cisco Meraki",
	30065: "Arista",
	41112: "Ubiquiti",
	47196: "Sophos",
	6574:  "Synology",
	3224:  "Juniper (NetScreen)",
	2604:  "Sophos",
	89:    "RND (Radware)",
	10002: "Ubiquiti (Frogfoot)",
}

// Vendor returns the enterprise number and vendor name for a sysObjectID.
func Vendor(sysObjectID string) (int, string) {
	oid := strings.TrimPrefix(strings.TrimSpace(sysObjectID), ".")
	if !strings.HasPrefix(oid, enterprisePrefix) {
		return 0, ""
	}
	rest := strings.TrimPrefix(oid, enterprisePrefix)
	if i := strings.Index(rest, "."); i >= 0 {
		rest = rest[:i]
	}
	n, err := strconv.Atoi(rest)
	if err != nil {
		return 0, ""
	}
	if v, ok := vendors[n]; ok {
		return n, v
	}
	return n, "Enterprise " + rest
}

// Device kinds guessed from sysDescr and the vendor.
const (
	KindRouter      = "router"
	KindSwitch      = "switch"
	KindFirewall    = "firewall"
	KindWireless    = "wireless"
	KindServer      = "server"
	KindStorage     = "storage"
	KindPrinter     = "printer"
	KindPower       = "power"
	KindUnknown     = "unknown"
	firewallVendors = "Fortinet|Palo Alto Networks|Check Point|SonicWall|Sophos|pfSense / FreeBSD|Juniper (NetScreen)"
)

var kindKeywords = []struct {
	kind  string
	words []string
}{
	{KindFirewall, []string{"firewall", "fortigate", "pan-os", "asa ", "adaptive security", "sonicos", "pfsense", "opnsense"}},
	{KindWireless, []string{"access point", "wireless", "wlan", "aironet", "unifi ap", "airos"}},
	{KindPrinter, []string{"printer", "laserjet", "officejet", "jetdirect", "imagerunner", "bizhub"}},
	{KindPower, []string{"ups", "pdu", "smart-ups", "powerware", "network management card"}},
	{KindStorage, []string{"netapp", "storage", "nas", "diskstation", "qts"}},
	{KindSwitch, []string{"switch", "catalyst", "nexus", "c2960*", "c3560*", "c3650*", "c3750*", "c3850*", "c9200*", "c9300*", "c9400*", "c9500*", "ws-c*", "cat9k*", "procurve", "aruba os-cx", "arubaos-switch", "comware", "eos", "junos ex", "ex2300", "ex3400", "ex4300", "powerconnect", "sg350", "cbs"}},
	{KindRouter, []string{"router", "routeros", "isr", "asr", "ios xr", "junos", "edgeos", "vyos"}},
	{KindServer, []string{"linux", "windows", "freebsd", "esxi", "vmware", "ubuntu", "red hat"}},
}

// Kind makes a best-effort guess of what a device is.
func Kind(sysDescr, vendor string) string {
	d := strings.ToLower(sysDescr)
	for _, k := range kindKeywords {
		for _, w := range k.words {
			if containsWord(d, w) {
				return k.kind
			}
		}
	}
	for _, v := range strings.Split(firewallVendors, "|") {
		if vendor == v {
			return KindFirewall
		}
	}
	return KindUnknown
}

// Model returns a short model/OS line taken from sysDescr.
func Model(sysDescr string) string {
	line := strings.TrimSpace(strings.SplitN(sysDescr, "\n", 2)[0])
	line = strings.TrimSpace(strings.SplitN(line, "\r", 2)[0])
	if len(line) > 120 {
		line = line[:117] + "..."
	}
	return line
}

// containsWord reports whether w occurs in s with no letter or digit
// directly before or after it, so "nas" does not match the host "nas01". A
// trailing * matches a prefix: "c3750*" matches "C3750E".
func containsWord(s, w string) bool {
	prefix := strings.HasSuffix(w, "*")
	w = strings.TrimSuffix(w, "*")
	for i := 0; ; {
		j := strings.Index(s[i:], w)
		if j < 0 {
			return false
		}
		start, end := i+j, i+j+len(w)
		if (start == 0 || !isAlnum(s[start-1])) && (prefix || end == len(s) || !isAlnum(s[end])) {
			return true
		}
		i = start + 1
	}
}

func isAlnum(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
}
