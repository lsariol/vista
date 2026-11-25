package main

import "testing"

func TestHealthURL(t *testing.T) {
	for _, tc := range []struct{ listen, want string }{
		{":3010", "http://localhost:3010/healthz"},
		{"0.0.0.0:3010", "http://localhost:3010/healthz"},
		{"[::]:3010", "http://localhost:3010/healthz"},
		{"127.0.0.1:3010", "http://127.0.0.1:3010/healthz"},
		{"[::1]:3010", "http://[::1]:3010/healthz"},
		{"vista:3010", "http://vista:3010/healthz"},
	} {
		got, err := healthURL(tc.listen)
		if err != nil || got != tc.want {
			t.Errorf("healthURL(%q) = %q, %v; want %q", tc.listen, got, err, tc.want)
		}
	}
	for _, bad := range []string{"3010", "", "localhost:"} {
		if got, err := healthURL(bad); err == nil {
			t.Errorf("healthURL(%q) = %q; want an error", bad, got)
		}
	}
}
