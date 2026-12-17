package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// strict decodes body into T, refusing fields Vista's types don't have.
func strict[T any](t *testing.T, path string, body []byte) T {
	t.Helper()
	var v T
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&v); err != nil {
		t.Fatalf("%s: %v\n%.400s", path, err, body)
	}
	return v
}

// TestTideStandIn answers every path in the shape of Tide's schema, version 1.
func TestTideStandIn(t *testing.T) {
	buildTide(time.Now().UTC())
	h := tideMux()
	get := func(path string) (int, []byte) {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer dev")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code, rec.Body.Bytes()
	}
	check := func(path string, decode func(string, []byte)) {
		code, body := get(path)
		if code != 200 {
			t.Fatalf("%s: %d %s", path, code, body)
		}
		decode(path, body)
	}
	from := time.Now().UTC().Add(-30 * 24 * time.Hour).Format(time.RFC3339)
	var visitors source.TideEnvelope[source.TideList[source.TideVisitor]]
	check("/v1/visitors?limit=5&from="+from, func(p string, b []byte) {
		visitors = strict[source.TideEnvelope[source.TideList[source.TideVisitor]]](t, p, b)
	})
	if len(visitors.Data.Items) != 5 || visitors.Data.NextCursor == nil {
		t.Fatalf("paging: %+v", visitors.Data)
	}
	check("/v1/visitors?limit=5&from="+from+"&cursor="+*visitors.Data.NextCursor, func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideVisitor]]](t, p, b) })
	vid := visitors.Data.Items[0].ID
	var detail source.TideEnvelope[source.TideVisitorDetail]
	check("/v1/visitors/"+vid, func(p string, b []byte) { detail = strict[source.TideEnvelope[source.TideVisitorDetail]](t, p, b) })
	if len(detail.Data.Addresses) != 1 || len(detail.Data.Sessions) == 0 {
		t.Fatalf("detail: %+v", detail.Data)
	}
	check("/v1/sessions/"+detail.Data.Sessions[0].ID, func(p string, b []byte) { strict[source.TideEnvelope[source.TideSessionDetail]](t, p, b) })
	check("/v1/overview?from="+from, func(p string, b []byte) { strict[source.TideEnvelope[source.TideOverview]](t, p, b) })
	check("/v1/overview?bucket=hour", func(p string, b []byte) { strict[source.TideEnvelope[source.TideOverview]](t, p, b) })
	check("/v1/traffic", func(p string, b []byte) { strict[source.TideEnvelope[source.TideTraffic]](t, p, b) })
	check("/v1/projects", func(p string, b []byte) { strict[source.TideEnvelope[[]source.TideProjectSummary]](t, p, b) })
	check("/v1/projects/mobasity", func(p string, b []byte) { strict[source.TideEnvelope[source.TideProjectDetail]](t, p, b) })
	check("/v1/sessions?visitor="+vid+"&from="+from, func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideSession]]](t, p, b) })
	check("/v1/events?kind=http&order=asc", func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideEvent]]](t, p, b) })
	check("/v1/referrals", func(p string, b []byte) { strict[source.TideEnvelope[source.TideReferrals]](t, p, b) })
	check("/v1/transitions", func(p string, b []byte) { strict[source.TideEnvelope[source.TideTransitions]](t, p, b) })
	check("/v1/security", func(p string, b []byte) { strict[source.TideEnvelope[source.TideSecurity]](t, p, b) })
	check("/v1/status", func(p string, b []byte) { strict[source.TideEnvelope[source.TideStatus]](t, p, b) })
	check("/v1/sources", func(p string, b []byte) { strict[source.TideEnvelope[[]source.TideSourceStatus]](t, p, b) })
	check("/v1/storage", func(p string, b []byte) { strict[source.TideEnvelope[source.TideStorage]](t, p, b) })
	// Addresses only in visitor detail.
	for _, p := range []string{"/v1/visitors", "/v1/events", "/v1/sessions", "/v1/overview"} {
		if _, b := get(p); strings.Contains(string(b), "198.51.100.") || strings.Contains(string(b), "203.0.113.") || strings.Contains(string(b), "2001:db8:") {
			t.Errorf("%s shows an address", p)
		}
	}
	if code, _ := get("/v1/sessions/00000000000000000000000000000000"); code != 404 {
		t.Errorf("unknown session: %d", code)
	}
}
