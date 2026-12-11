package main

import (
	"net"
	"strings"
	"testing"
	"time"

	"github.com/gosnmp/gosnmp"
)

func TestAgentAnswersWalks(t *testing.T) {
	conn, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	go func() { _ = serve(conn, profiles["core-sw1"], "core-sw1", "public") }()

	port := uint16(conn.LocalAddr().(*net.UDPAddr).Port)
	c := &gosnmp.GoSNMP{Target: "127.0.0.1", Port: port, Community: "public", Version: gosnmp.Version2c, Timeout: 2 * time.Second, Retries: 1}
	if err := c.Connect(); err != nil {
		t.Fatal(err)
	}
	defer c.Conn.Close()

	res, err := c.Get([]string{".1.3.6.1.2.1.1.5.0", ".1.3.6.1.2.1.1.2.0", ".1.3.6.1.2.1.1.9.0"})
	if err != nil {
		t.Fatal(err)
	}
	if string(res.Variables[0].Value.([]byte)) != "core-sw1" || res.Variables[1].Value.(string) != ".1.3.6.1.4.1.9.1.516" || res.Variables[2].Type != gosnmp.NoSuchObject {
		t.Fatalf("unexpected GET answer %+v", res.Variables)
	}

	var names []string
	if err := c.BulkWalk(".1.0.8802.1.1.2.1.4.2.1.3", func(p gosnmp.SnmpPDU) error {
		names = append(names, p.Name)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(names) != 1 || !strings.HasSuffix(names[0], ".0.2.1.1.4.10.250.0.12") {
		t.Fatalf("unexpected management address walk %v", names)
	}

	names = nil
	if err := c.Walk(".1.3.6.1.4.1.9.9.23.1.2.1.1", func(p gosnmp.SnmpPDU) error {
		names = append(names, p.Name)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(names) != 4 {
		t.Fatalf("unexpected CDP walk %v", names)
	}

	// A wrong community gets no answer.
	c.Community = "wrong"
	c.Retries = 0
	c.Timeout = 300 * time.Millisecond
	if _, err := c.Get([]string{".1.3.6.1.2.1.1.5.0"}); err == nil {
		t.Fatal("answered a wrong community")
	}
}
