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

// TestTideStandIn answers every path in the shape of Tide's schema, version 2.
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
	var traffic source.TideEnvelope[source.TideTraffic]
	check("/v1/traffic?from="+from, func(p string, b []byte) { traffic = strict[source.TideEnvelope[source.TideTraffic]](t, p, b) })
	f := traffic.Data.Failing
	n := func(v *int64) int64 {
		if v == nil {
			t.Fatalf("a failing path without its counts: %+v", f)
		}
		return *v
	}
	if len(f) == 0 || n(f[0].Errors5xx) == 0 {
		t.Fatalf("failing paths: %+v", f)
	}
	for i := 1; i < len(f); i++ {
		if a, b := f[i-1], f[i]; n(a.Errors5xx) < n(b.Errors5xx) || n(a.Errors5xx) == n(b.Errors5xx) && n(a.Errors4xx) < n(b.Errors4xx) || n(b.Errors4xx)+n(b.Errors5xx) == 0 {
			t.Errorf("failing paths out of order at %d: %+v", i, f)
		}
	}
	check("/v1/projects", func(p string, b []byte) { strict[source.TideEnvelope[[]source.TideProjectSummary]](t, p, b) })
	check("/v1/traffic?traffic=automated&verification=verified", func(p string, b []byte) { strict[source.TideEnvelope[source.TideTraffic]](t, p, b) })
	check("/v1/projects/mobasity-web", func(p string, b []byte) { strict[source.TideEnvelope[source.TideProjectDetail]](t, p, b) })
	check("/v1/sessions?visitor="+vid+"&from="+from, func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideSession]]](t, p, b) })
	check("/v1/events?kind=http&order=asc", func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideEvent]]](t, p, b) })
	check("/v1/referrals", func(p string, b []byte) { strict[source.TideEnvelope[source.TideReferrals]](t, p, b) })
	check("/v1/transitions", func(p string, b []byte) { strict[source.TideEnvelope[source.TideTransitions]](t, p, b) })
	check("/v1/security", func(p string, b []byte) { strict[source.TideEnvelope[source.TideSecurity]](t, p, b) })
	check("/v1/agents?category=ai", func(p string, b []byte) { strict[source.TideEnvelope[source.TideAgents]](t, p, b) })
	check("/v1/agents/gptbot?from="+from, func(p string, b []byte) { strict[source.TideEnvelope[source.TideAgentDetail]](t, p, b) })
	check("/v1/catalog", func(p string, b []byte) { strict[source.TideEnvelope[source.TideCatalog]](t, p, b) })
	check("/v1/sessions?traffic=automated&agent=gptbot&from="+from, func(p string, b []byte) { strict[source.TideEnvelope[source.TideList[source.TideSession]]](t, p, b) })
	check("/v1/status", func(p string, b []byte) { strict[source.TideEnvelope[source.TideStatus]](t, p, b) })
	check("/v1/sources", func(p string, b []byte) { strict[source.TideEnvelope[[]source.TideSourceStatus]](t, p, b) })
	t.Setenv("DEVSOURCES_TIDE", "partial")
	check("/v1/status", func(p string, b []byte) {
		st := strict[source.TideEnvelope[source.TideStatus]](t, p, b).Data
		found := false
		for _, x := range st.Sources {
			found = found || x.Source == "sonar" && x.Capability == "reference" && x.Runtime != nil && len(x.Runtime.Warnings) == 1
		}
		if !found || len(st.Attention) != 2 || !strings.HasPrefix(st.Attention[1], "sonar: ") {
			t.Errorf("Sonar's project list and its warning: %+v", st.Attention)
		}
	})
	t.Setenv("DEVSOURCES_TIDE", "")
	check("/v1/storage", func(p string, b []byte) { strict[source.TideEnvelope[source.TideStorage]](t, p, b) })
	// Addresses only in visitor detail.
	for _, p := range []string{"/v1/visitors", "/v1/events", "/v1/sessions", "/v1/overview", "/v1/agents", "/v1/agents/gptbot", "/v1/hosts"} {
		if _, b := get(p); strings.Contains(string(b), "198.51.100.") || strings.Contains(string(b), "203.0.113.") || strings.Contains(string(b), "2001:db8:") {
			t.Errorf("%s shows an address", p)
		}
	}
	if code, _ := get("/v1/sessions/00000000000000000000000000000000"); code != 404 {
		t.Errorf("unknown session: %d", code)
	}
	if code, _ := get("/v1/agents/nobody"); code != 404 {
		t.Errorf("unknown agent: %d", code)
	}
}

// TestTideStandInHosts answers /v1/hosts as Tide does: edge and origin apart, imported hours, trends with only busy buckets.
func TestTideStandInHosts(t *testing.T) {
	now := time.Now().UTC()
	buildTide(now)
	h := tideMux()
	get := func(path string) source.TideEnvelope[source.TideHosts] {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer dev")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 200 {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.Bytes())
		}
		return strict[source.TideEnvelope[source.TideHosts]](t, path, rec.Body.Bytes())
	}
	from := now.Add(-40 * 24 * time.Hour).Truncate(24 * time.Hour)
	d := get("/v1/hosts?bucket=day&from=" + from.Format(time.RFC3339) + "&to=" + now.Format(time.RFC3339)).Data
	if d.EdgeCoverage.DetailedFrom == nil || len(d.EdgeCoverage.HistoricalSources) != 1 {
		t.Fatalf("edge coverage: %+v", d.EdgeCoverage)
	}
	if d.Totals.Edge == nil || d.Totals.Edge.Historical == 0 || d.Totals.Edge.Requests != d.Totals.Edge.Included+d.Totals.Edge.Excluded+d.Totals.Edge.Historical {
		t.Fatalf("edge totals: %+v", d.Totals.Edge)
	}
	if d.Totals.Origin == nil || d.Totals.Origin.Requests != d.Totals.Origin.Included+d.Totals.Origin.Excluded {
		t.Fatalf("origin totals: %+v", d.Totals.Origin)
	}
	byHost := map[string]source.TideHostTraffic{}
	for _, x := range d.Hosts {
		byHost[x.Host] = x
	}
	if x := byHost["vista.mobasity.test"]; x.Project == nil || *x.Project != "vista" || x.Analytics == nil || *x.Analytics != "operational-only" ||
		x.Origin != nil || x.Edge == nil || x.Edge.Included != 0 {
		t.Errorf("an operational-only host, its project from Sonar's labels: %+v", x)
	}
	if x := byHost["old.mobasity.test"]; x.Project != nil || x.Analytics != nil {
		t.Errorf("unattributed host: %+v", x)
	}
	if x := byHost["www.mobasity.test"]; x.Project == nil || *x.Project != "mobasity" || x.Origin == nil || x.Analytics == nil || *x.Analytics != "audience" {
		t.Errorf("attributed host: %+v", x)
	}
	for _, x := range d.Hosts {
		for _, p := range x.Trend {
			if p.EdgeRequests == nil && p.OriginRequests == nil {
				t.Errorf("%s: a trend point with no traffic at %s", x.Host, p.Start)
			}
		}
	}
	if len(d.Projects) == 0 || len(d.Projects[0].Aliases) == 0 && d.Projects[0].ID != "lys" {
		t.Errorf("projects: %+v", d.Projects)
	}
	for _, p := range d.Projects {
		if unlogged := p.ID == "plop" || p.ID == "vista" || p.ID == "status"; (p.Origin == nil) != unlogged || p.Edge == nil {
			t.Errorf("project %s: origin %+v, edge %+v", p.ID, p.Origin, p.Edge)
		}
	}
	gap := false
	for _, b := range d.Buckets {
		gap = gap || (b.EdgeHours > 0 && b.EdgeHours < b.Hours && b.Start.Before(*d.EdgeCoverage.DetailedFrom))
	}
	if !gap {
		t.Error("no bucket shows the gap in Sonar's history")
	}
	one := get("/v1/hosts?host=lys.test,unknown.test").Data
	if len(one.Hosts) != 2 || one.Hosts[1].Host != "unknown.test" || one.Hosts[1].Origin != nil {
		t.Errorf("named hosts: %+v", one.Hosts)
	}
	t.Setenv("DEVSOURCES_TIDE", "noedge")
	if n := get("/v1/hosts").Data; n.Totals.Edge != nil || n.EdgeCoverage.DetailedFrom != nil {
		t.Errorf("without the edge: %+v %+v", n.Totals.Edge, n.EdgeCoverage)
	}
}
