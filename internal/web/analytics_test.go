package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/lsariol/vista/internal/config"
	"github.com/lsariol/vista/internal/source"
)

// tideFixtures is Tide's published example answers, shared with the source package's contract tests.
const tideFixtures = "../source/testdata/tide/v1"

// fixtureBody is a Tide fixture's status and body.
func fixtureBody(t *testing.T, name string) (int, []byte) {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(tideFixtures, name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Status int             `json:"status"`
		Body   json.RawMessage `json:"body"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f.Status, f.Body
}

// tideStandIn serves Tide's fixtures by path; override answers a path with another fixture.
type tideStandIn struct {
	mu       sync.Mutex
	seen     []string
	override map[string]string
}

var tidePaths = map[string]string{
	"/v1/overview": "overview", "/v1/traffic": "traffic", "/v1/projects": "projects", "/v1/projects/personal-site": "project",
	"/v1/visitors": "visitors", "/v1/visitors/307e7f1b1c824354f6883bd4bb2feded": "visitor", "/v1/sessions": "sessions",
	"/v1/sessions/c027a892971bf869a36b3316ce5c3516": "session", "/v1/events": "events-page-1", "/v1/referrals": "referrals",
	"/v1/transitions": "transitions", "/v1/security": "security", "/v1/sources": "sources", "/v1/storage": "storage",
	"/v1/status": "status", "/healthz": "healthz", "/readyz": "readyz-not-ready",
	"/v1/agents": "agents", "/v1/agents/gptbot": "agent", "/v1/catalog": "catalog", "/v1/hosts": "hosts",
}

// newTideHandler is Vista's handler reading a Tide stand-in that answers with the golden files.
func newTideHandler(t *testing.T) (http.Handler, *tideStandIn) {
	t.Helper()
	st := &tideStandIn{override: map[string]string{}}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		st.mu.Lock()
		st.seen = append(st.seen, r.URL.Path+"?"+r.URL.RawQuery)
		name, ok := st.override[r.URL.Path]
		st.mu.Unlock()
		if !ok {
			name, ok = tidePaths[r.URL.Path]
		}
		if !ok {
			name = "error-not-found"
		}
		status, body := fixtureBody(t, name)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		w.Write(body)
	}))
	t.Cleanup(srv.Close)
	cfg := config.Config{Env: "dev", Version: "v9.9.9", TideURL: srv.URL, TideToken: "tide-token-for-tests-0123456789abcdef"}
	return New(source.NewSet(cfg, quiet), quiet, cfg.Version), st
}

// asked is every path and query the stand-in was asked, in order.
func (st *tideStandIn) asked() []string {
	st.mu.Lock()
	defer st.mu.Unlock()
	return append([]string(nil), st.seen...)
}

// errorBody is Vista's error answer.
type errorBody struct {
	Error string `json:"error"`
	Code  string `json:"code"`
}

// decodeError reads Vista's error body.
func decodeError(t *testing.T, rec *httptest.ResponseRecorder) errorBody {
	t.Helper()
	var e errorBody
	if err := json.Unmarshal(rec.Body.Bytes(), &e); err != nil || e.Error == "" {
		t.Fatalf("not an error body: %s", rec.Body)
	}
	return e
}

// TestAnalyticsWithoutTide keeps every existing page working and says Tide isn't connected.
func TestAnalyticsWithoutTide(t *testing.T) {
	h, _ := newTestHandler(t, true)
	for _, path := range []string{"/api/v1/analytics/overview", "/api/v1/analytics/visitors/307e7f1b1c824354f6883bd4bb2feded", "/api/v1/analytics/status"} {
		rec := get(h, path)
		if e := decodeError(t, rec); rec.Code != 503 || e.Code != "not_connected" || !strings.Contains(e.Error, source.TideTokenKey) {
			t.Errorf("%s: %d %+v", path, rec.Code, e)
		}
	}
	rec := get(h, "/api/v1/analytics/health")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"connected":false`) {
		t.Errorf("health: %d %s", rec.Code, rec.Body)
	}
	for _, path := range []string{"/api/v1/overview", "/api/v1/activity", "/api/v1/incidents", "/api/v1/logs?q=x", "/api/v1/deployments/7", "/api/v1/projects/lys/usage"} {
		if rec := get(h, path); rec.Code != 200 {
			t.Errorf("%s: %d %s", path, rec.Code, rec.Body)
		}
	}
	var o struct {
		Sources []source.Status `json:"sources"`
	}
	json.Unmarshal(get(h, "/api/v1/overview").Body.Bytes(), &o)
	var ids []string
	for _, s := range o.Sources {
		ids = append(ids, s.ID+":"+string(s.State))
	}
	if strings.Join(ids, ",") != "sonar:ok,blackbox:ok,lighthouse:ok,tide:not_connected" {
		t.Errorf("sources: %v", ids)
	}
}

// TestAnalyticsReadsTide answers each path from Tide's typed answer, coverage included.
func TestAnalyticsReadsTide(t *testing.T) {
	h, st := newTideHandler(t)
	for path, want := range map[string]string{
		"/api/v1/analytics/overview?from=2026-03-02T00:00:00Z&to=2026-03-03T00:00:00Z&bucket=hour": `"state":"partial"`,
		"/api/v1/analytics/traffic?traffic=automated&verification=verified":                        `"not_logged":1`,
		"/api/v1/analytics/agents?category=ai&bucket=hour":                                         `"unidentified":[{"name":"ExampleBot","count":1}]`,
		"/api/v1/analytics/agents/gptbot?verification=failed":                                      `"verifiable":true`,
		"/api/v1/analytics/catalog":                                                                `"verification_lists"`,
		"/api/v1/analytics/hosts?project=example-site&bucket=day":                                  `"edge_coverage"`,
		"/api/v1/analytics/projects":                                                               `"example-web"`,
		"/api/v1/analytics/projects/personal-site":                                                 `"custom_events":[]`,
		"/api/v1/analytics/visitors?limit=50":                                                      `"label":"Visitor #307E…"`,
		"/api/v1/analytics/visitors/307e7f1b1c824354f6883bd4bb2feded":                              `"ip":"203.0.113.7"`,
		"/api/v1/analytics/sessions?visitor=307e7f1b1c824354f6883bd4bb2feded":                      `"returning":true`,
		"/api/v1/analytics/sessions/c027a892971bf869a36b3316ce5c3516":                              `"evidence":"observed_referrer"`,
		"/api/v1/analytics/events?kind=http&order=asc":                                             `"next_cursor":"c1.`,
		"/api/v1/analytics/referrals":                                                              `"direct_or_unknown_sessions":3`,
		"/api/v1/analytics/transitions":                                                            `"visitor_overlap"`,
		"/api/v1/analytics/security":                                                               `"estimated_events":10`,
		"/api/v1/analytics/sources":                                                                `"partition":"feed"`,
		"/api/v1/analytics/storage":                                                                `"warn_gb":4`,
		"/api/v1/analytics/status":                                                                 `"ingesting":true`,
	} {
		rec := get(h, path)
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), want) {
			t.Errorf("%s: %d, want %s in %.300s", path, rec.Code, want, rec.Body)
		}
		if rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("Content-Type") != "application/json" {
			t.Errorf("%s: headers %v", path, rec.Header())
		}
	}
	// Parameters are rebuilt from checked values, never copied.
	asked := strings.Join(st.asked(), "\n")
	for _, want := range []string{
		"/v1/overview?bucket=hour&from=2026-03-02T00%3A00%3A00Z&to=2026-03-03T00%3A00%3A00Z",
		"/v1/visitors?limit=50",
		"/v1/events?kind=http&order=asc",
		"/v1/traffic?traffic=automated&verification=verified",
		"/v1/agents?bucket=hour&category=ai",
		"/v1/agents/gptbot?verification=failed",
		"/v1/hosts?bucket=day&project=example-site",
	} {
		if !strings.Contains(asked, want) {
			t.Errorf("Tide wasn't asked %s; asked:\n%s", want, asked)
		}
	}
	rec := get(h, "/api/v1/analytics/health")
	if !strings.Contains(rec.Body.String(), `"ready":false`) || !strings.Contains(rec.Body.String(), `"live":true`) {
		t.Errorf("health: %s", rec.Body)
	}
}

// ipShaped finds anything that looks like an IPv4 or IPv6 address.
var ipShaped = regexp.MustCompile(`\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{0,4}){3,7}`)

// TestNoAddressOutsideVisitorDetail shows an address only in a visitor's own detail, uncached.
func TestNoAddressOutsideVisitorDetail(t *testing.T) {
	h, _ := newTideHandler(t)
	for _, path := range []string{"overview", "traffic", "projects", "projects/personal-site", "visitors", "sessions",
		"sessions/c027a892971bf869a36b3316ce5c3516", "events", "referrals", "transitions", "security", "sources", "storage", "status",
		"agents", "agents/gptbot", "catalog", "hosts"} {
		rec := get(h, "/api/v1/analytics/"+path)
		if m := ipShaped.FindString(rec.Body.String()); m != "" {
			t.Errorf("%s shows %q", path, m)
		}
	}
	rec := get(h, "/api/v1/analytics/visitors/307e7f1b1c824354f6883bd4bb2feded")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "203.0.113.7") {
		t.Fatalf("detail: %d %s", rec.Code, rec.Body)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("visitor detail can be cached: %v", rec.Header())
	}
}

// TestAnalyticsRefusals checks parameters before Tide is asked anything.
func TestAnalyticsRefusals(t *testing.T) {
	h, st := newTideHandler(t)
	for _, path := range []string{
		"/api/v1/analytics/overview?limit=5",                                           // not a parameter here
		"/api/v1/analytics/overview?url=http://elsewhere",                              // no forwarding of anything else
		"/api/v1/analytics/overview?project=a&project=b",                               // repeated
		"/api/v1/analytics/overview?from=yesterday",                                    // not RFC 3339
		"/api/v1/analytics/overview?from=2026-03-03T00:00:00Z&to=2026-03-02T00:00:00Z", // backwards
		"/api/v1/analytics/overview?from=2025-01-01T00:00:00Z&to=2026-03-02T00:00:00Z", // over 366 days
		"/api/v1/analytics/traffic?bucket=hour&from=2026-01-01T00:00:00Z&to=2026-03-02T00:00:00Z",
		"/api/v1/analytics/traffic?bucket=week",
		"/api/v1/analytics/overview?project=../../etc",
		"/api/v1/analytics/overview?host=a%20b",
		"/api/v1/analytics/events?kind=everything",
		"/api/v1/analytics/events?order=sideways",
		"/api/v1/analytics/events?limit=501",
		"/api/v1/analytics/events?limit=0",
		"/api/v1/analytics/events?cursor=%3Cscript%3E",
		"/api/v1/analytics/events?visitor=203.0.113.7",
		"/api/v1/analytics/sessions?session=c027a892971bf869a36b3316ce5c3516",
		"/api/v1/analytics/visitors/203.0.113.7",
		"/api/v1/analytics/visitors/307e7f1b1c824354f6883bd4bb2feded?from=2026-03-02T00:00:00Z",
		"/api/v1/analytics/sessions/NOT-AN-ID",
		"/api/v1/analytics/projects/a%20b",
		"/api/v1/analytics/traffic?traffic=browser_like", // removed in Tide v0.1.1
		"/api/v1/analytics/events?verification=maybe",
		"/api/v1/analytics/events?agent=a%20b",
		"/api/v1/analytics/sessions?category=ai", // sessions take traffic and agent only
		"/api/v1/analytics/overview?traffic=automated",
		"/api/v1/analytics/agents?traffic=automated",
		"/api/v1/analytics/agents/gptbot?category=ai",
		"/api/v1/analytics/agents/%3Cb%3E",
		"/api/v1/analytics/catalog?from=2026-03-02T00:00:00Z",
	} {
		rec := get(h, path)
		if rec.Code != 400 {
			t.Errorf("%s: %d %s", path, rec.Code, rec.Body)
			continue
		}
		decodeError(t, rec)
	}
	if asked := st.asked(); len(asked) != 0 {
		t.Errorf("Tide was asked %v", asked)
	}
	if rec := get(h, "/api/v1/analytics/nothing"); rec.Code != 404 {
		t.Errorf("unknown path: %d", rec.Code)
	}
}

// TestAnalyticsParamsMatchTide keeps each allow-list equal to the parameters Tide's OpenAPI document lists.
func TestAnalyticsParamsMatchTide(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join(tideFixtures, "openapi.json"))
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]struct {
			Parameters []struct{ Name, In string } `json:"parameters"`
		} `json:"paths"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	served := map[string]bool{}
	for _, rt := range tideRoutes {
		r := httptest.NewRequest("GET", "/", nil)
		r.SetPathValue("id", "00000000000000000000000000000000")
		tidePath, _ := rt.tidePath(r)
		tidePath = strings.Replace(tidePath, "00000000000000000000000000000000", "{id}", 1)
		served[tidePath] = true
		op, ok := doc.Paths[tidePath]["get"]
		if !ok {
			t.Errorf("%s reads %s, which Tide doesn't serve", rt.path, tidePath)
			continue
		}
		var want []string
		for _, p := range op.Parameters {
			if p.In == "query" {
				want = append(want, p.Name)
			}
		}
		got := append([]string(nil), rt.params...)
		sort.Strings(want)
		sort.Strings(got)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("%s: Vista takes %v, Tide takes %v", rt.path, got, want)
		}
	}
	for p := range doc.Paths {
		if strings.HasPrefix(p, "/v1/") && p != "/v1/openapi.json" && !served[p] {
			t.Errorf("Tide serves %s, which Vista doesn't read", p)
		}
	}
}

// TestAnalyticsTideProblems passes Tide's degraded answers on with their codes and safe messages.
func TestAnalyticsTideProblems(t *testing.T) {
	h, st := newTideHandler(t)
	cases := []struct {
		fixture, path string
		status        int
		code          string
	}{
		{"error-unavailable", "/v1/overview", 503, "unavailable"},
		{"error-timeout", "/v1/overview", 503, "timeout"},
		{"error-rate-limited", "/v1/overview", 503, "rate_limited"},
		{"error-unauthorized", "/v1/overview", 502, "unauthorized"},
		{"error-forbidden", "/v1/overview", 502, "forbidden"},
		{"error-invalid-cursor", "/v1/overview", 400, "invalid_cursor"},
		{"error-unknown-project", "/v1/overview", 404, "not_found"},
	}
	for _, c := range cases {
		st.mu.Lock()
		st.override = map[string]string{c.path: c.fixture}
		st.mu.Unlock()
		rec := get(h, "/api/v1/analytics/overview")
		if e := decodeError(t, rec); rec.Code != c.status || e.Code != c.code {
			t.Errorf("%s: %d %+v", c.fixture, rec.Code, e)
		}
	}
	// A session ID that changed: 404 with what to do, so the page can look the session up again.
	rec := get(h, "/api/v1/analytics/sessions/0000000000000000000000000000beef")
	if e := decodeError(t, rec); rec.Code != 404 || e.Code != "not_found" || !strings.Contains(e.Error, "late event") {
		t.Errorf("stale session: %d %+v", rec.Code, e)
	}
	// Partial and disabled coverage reach the page as Tide said them.
	st.mu.Lock()
	st.override = map[string]string{}
	st.mu.Unlock()
	body := get(h, "/api/v1/analytics/overview").Body.String()
	if !strings.Contains(body, `"state":"partial"`) || !strings.Contains(body, `"source":"cloudflare_edge"`) || !strings.Contains(body, `"requests":null`) {
		t.Errorf("coverage or nulls lost: %.400s", body)
	}
}

// TestAnalyticsTideDown says Tide can't be reached, as a 502, without breaking other pages.
func TestAnalyticsTideDown(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close() // nothing listens there now
	cfg := config.Config{Env: "dev", TideURL: srv.URL, TideToken: "t"}
	h := New(source.NewSet(cfg, quiet), quiet, "v")
	rec := get(h, "/api/v1/analytics/overview")
	if e := decodeError(t, rec); rec.Code != 502 || !strings.Contains(e.Error, "can't be reached") {
		t.Errorf("%d %+v", rec.Code, e)
	}
	if rec := get(h, "/api/v1/overview"); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"id":"tide","name":"Tide","state":"unavailable"`) {
		t.Errorf("overview: %d %.300s", rec.Code, rec.Body)
	}
}

// TestAnalyticsEscapesMarkup keeps markup from Tide inert: JSON-escaped, served as JSON, never sniffed.
func TestAnalyticsEscapesMarkup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"schema_version":2,"data":{"ai_referrals":[],"external_referrers":[{"name":"<img src=x onerror=alert(1)>","count":1}],"internal_referrers":[],
			"direct_or_unknown_sessions":0,"landing_pages":[{"page":{"project":null,"host":"a.example","path":"/<script>alert(1)</script>"},"sessions":1}]},
			"range":null,"coverage":{"state":"unknown","sources":[],"gaps":[],"notes":[]},"generated_at":"2026-12-15T00:00:00Z"}`))
	}))
	defer srv.Close()
	h := New(source.NewSet(config.Config{Env: "dev", TideURL: srv.URL, TideToken: "t"}, quiet), quiet, "v")
	rec := get(h, "/api/v1/analytics/referrals")
	if b := rec.Body.String(); strings.Contains(b, "<script>") || strings.Contains(b, "<img") || !strings.Contains(b, "\\u003cscript\\u003e") {
		t.Errorf("%s", b)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(rec.Header().Get("Content-Security-Policy"), "script-src 'self'") {
		t.Errorf("headers: %v", rec.Header())
	}
}

// TestScriptsKeepDataAsText checks the scripts put data on the page only as text, and store none of it.
func TestScriptsKeepDataAsText(t *testing.T) {
	stored := map[string]bool{}
	for _, name := range []string{"ui.js", "app.js", "pages.js", "analytics.js"} {
		b, err := static.ReadFile("static/" + name)
		if err != nil {
			t.Fatal(err)
		}
		js := string(b)
		for _, bad := range []string{"innerHTML", "outerHTML =", "insertAdjacentHTML", "document.write", "eval(", "new Function", "console.", "indexedDB", "postMessage"} {
			if strings.Contains(js, bad) {
				t.Errorf("%s uses %s", name, bad)
			}
		}
		for _, m := range regexp.MustCompile(`(?:store\.set|sessionStorage\.setItem)\(([^,]+),`).FindAllStringSubmatch(js, -1) {
			stored[m[1]] = true
		}
	}
	// Two choices, where each page was scrolled to, and the build it last reloaded for.
	want := map[string]bool{"'vista.range'": true, "'vista.nav.analytics'": true, "'vista.scrolls'": true, "'vista.reloadedFor'": true}
	if !reflect.DeepEqual(stored, want) {
		t.Errorf("the scripts store %v; want %v", stored, want)
	}
}
