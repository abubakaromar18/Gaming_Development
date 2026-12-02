package main

import "testing"

func TestRequireLoopback(t *testing.T) {
	for _, ok := range []string{"127.0.0.1:8080", "localhost:9000", "[::1]:80", "127.0.0.5:1"} {
		if err := requireLoopback(ok); err != nil {
			t.Errorf("%s: %v", ok, err)
		}
	}
	for _, bad := range []string{":8080", "0.0.0.0:8080", "192.168.1.10:80", "example.com:80", "nonsense"} {
		if err := requireLoopback(bad); err == nil {
			t.Errorf("%s should be rejected", bad)
		}
	}
}
