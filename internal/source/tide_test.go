package source

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/lsariol/vista/internal/config"
)

// tideFixtures is Tide's published example answers for schema version 2, as of Tide v0.1.2.
const tideFixtures = "testdata/tide/v1"

// fixture is one of Tide's example answers: its status and body.
type fixture struct {
	Status int             `json:"status"`
	Body   json.RawMessage `json:"body"`
}

// readFixture reads one of Tide's golden answers.
func readFixture(t *testing.T, name string) fixture {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(tideFixtures, name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return f
}

// strictRoundTrip decodes body into T, refusing unknown fields, and checks re-encoding matches, keys in drop aside.
func strictRoundTrip[T any](t *testing.T, name string, body []byte, drop ...string) T {
	t.Helper()
	var v T
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&v); err != nil {
		t.Fatalf("%s: Vista's types don't match Tide's answer: %v", name, err)
	}
	again, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var want, got any
	_ = json.Unmarshal(body, &want)
	_ = json.Unmarshal(again, &got)
	for _, m := range []any{want, got} {
		for _, k := range drop {
			delete(m.(map[string]any)["data"].(map[string]any), k)
		}
	}
	if !reflect.DeepEqual(want, got) {
		t.Errorf("%s: a field is lost or renamed on the way through Vista:\nwant %s\ngot  %s", name, body, again)
	}
	return v
}

// withoutAPIStats drops data.api, which the golden files name differently; TestTideSchemaProperties checks it.
func withoutAPIStats(t *testing.T, body []byte) []byte {
	var m map[string]any
	if err := json.Unmarshal(body, &m); err != nil {
		t.Fatal(err)
	}
	delete(m["data"].(map[string]any), "api")
	out, _ := json.Marshal(m)
	return out
}

// TestTideFixtures decodes every example answer Tide publishes into Vista's types, strictly and without loss.
func TestTideFixtures(t *testing.T) {
	envelopes := map[string]func(t *testing.T, name string, b []byte){
		"overview":               rt[TideEnvelope[TideOverview]],
		"overview-default-range": rt[TideEnvelope[TideOverview]],
		"overview-project":       rt[TideEnvelope[TideOverview]],
		"traffic":                rt[TideEnvelope[TideTraffic]],
		"traffic-automated":      rt[TideEnvelope[TideTraffic]],
		"agents":                 rt[TideEnvelope[TideAgents]],
		"agent":                  rt[TideEnvelope[TideAgentDetail]],
		"catalog":                rt[TideEnvelope[TideCatalog]],
		"hosts":                  rt[TideEnvelope[TideHosts]],
		"projects":               rt[TideEnvelope[[]TideProjectSummary]],
		"project":                rt[TideEnvelope[TideProjectDetail]],
		"visitors":               rt[TideEnvelope[TideList[TideVisitor]]],
		"visitor":                rt[TideEnvelope[TideVisitorDetail]],
		"sessions":               rt[TideEnvelope[TideList[TideSession]]],
		"session":                rt[TideEnvelope[TideSessionDetail]],
		"events-page-1":          rt[TideEnvelope[TideList[TideEvent]]],
		"events-auth":            rt[TideEnvelope[TideList[TideEvent]]],
		"referrals":              rt[TideEnvelope[TideReferrals]],
		"transitions":            rt[TideEnvelope[TideTransitions]],
		"security":               rt[TideEnvelope[TideSecurity]],
		"sources":                rt[TideEnvelope[[]TideSourceStatus]],
		"storage":                rt[TideEnvelope[TideStorage]],
		"status": func(t *testing.T, name string, b []byte) {
			strictRoundTrip[TideEnvelope[TideStatus]](t, name, withoutAPIStats(t, b), "api")
		},
		"status-source-problems": func(t *testing.T, name string, b []byte) {
			strictRoundTrip[TideEnvelope[TideStatus]](t, name, withoutAPIStats(t, b), "api")
		},
	}
	for name, check := range envelopes {
		f := readFixture(t, name)
		if f.Status != http.StatusOK {
			t.Errorf("%s: status %d", name, f.Status)
		}
		check(t, name, f.Body)
	}
	for _, name := range []string{"coverage-complete_within_observed_scope", "coverage-disabled", "coverage-partial-gap",
		"coverage-partial-never-answered", "coverage-partial", "coverage-sampled", "coverage-stale", "coverage-unknown"} {
		c := strictRoundTrip[TideCoverage](t, name, readFixture(t, name).Body)
		if want := strings.TrimPrefix(strings.TrimSuffix(strings.TrimSuffix(name, "-gap"), "-never-answered"), "coverage-"); c.State != want {
			t.Errorf("%s: state %q", name, c.State)
		}
	}
	// Every fixture is checked here or by TestTideErrors.
	files, _ := filepath.Glob(filepath.Join(tideFixtures, "*.json"))
	for _, f := range files {
		name := strings.TrimSuffix(filepath.Base(f), ".json")
		if envelopes[name] == nil && !strings.HasPrefix(name, "coverage-") && !strings.HasPrefix(name, "error-") &&
			name != "openapi" && name != "healthz" && name != "readyz-not-ready" {
			t.Errorf("fixture %s isn't checked", name)
		}
	}
}

// rt round-trips b strictly as T.
func rt[T any](t *testing.T, name string, b []byte) { strictRoundTrip[T](t, name, b) }

// TestTideSchemaProperties compares each of Vista's types with Tide's OpenAPI component of the same shape.
func TestTideSchemaProperties(t *testing.T) {
	doc := openAPI(t)
	types := map[string]any{
		"AIReferral": TideAIReferral{}, "AIServiceEntry": TideAIService{}, "APIStats": TideAPIStats{}, "Address": TideAddress{},
		"AgentBucket": TideAgentBucket{}, "AgentCount": TideAgentCount{}, "AgentDetail": TideAgentDetail{}, "AgentStats": TideAgentStats{},
		"Agents": TideAgents{}, "Audience": TideAudience{}, "AuthStats": TideAuthStats{}, "AutomatedBrief": TideAutomatedBrief{},
		"Backfill": TideBackfill{}, "BasisCounts": TideBasisCounts{}, "Bucket": TideBucket{}, "Bytes": TideBytes{},
		"Catalog": TideCatalog{}, "CatalogAgent": TideCatalogAgent{}, "CategoryEntry": TideCategory{}, "CategoryStats": TideCategoryStats{},
		"Change": TideChange{}, "ClassCounts": TideClassCounts{}, "Client": TideClient{},
		"CounterSemantics": TideCounterSemantics{}, "Coverage": TideCoverage{}, "DurableCounters": TideDurableCounters{},
		"Edge": TideEdge{}, "EdgeBrief": TideEdgeBrief{}, "EdgeBucket": TideEdgeBucket{}, "EdgeCoverage": TideEdgeCoverage{},
		"Engagement": TideEngagement{}, "Event": TideEvent{}, "EventClient": TideEventClient{},
		"Flow": TideFlow{}, "GapInfo": TideGap{}, "HostBucket": TideHostBucket{}, "HostEdge": TideHostEdge{},
		"HostOrigin": TideHostOrigin{}, "HostPoint": TideHostPoint{}, "HostProject": TideHostProject{}, "HostTotals": TideHostTotals{},
		"HostTraffic": TideHostTraffic{}, "Hosts": TideHosts{}, "Instrumentation": TideInstrumentation{}, "LandingStats": TideLanding{}, "Latency": TideLatency{},
		"ListOfEvent": TideList[TideEvent]{}, "ListOfSessionSummary": TideList[TideSession]{}, "ListOfVisitor": TideList[TideVisitor]{},
		"NamedCount": TideNamedCount{}, "Overlap": TideOverlap{}, "Overview": TideOverview{}, "Page": TidePage{},
		"Project": TideProject{}, "ProjectDetail": TideProjectDetail{}, "ProjectStats": TideProjectStats{},
		"ProjectSummary": TideProjectSummary{}, "Range": TideRange{}, "Ref": TideRef{}, "Referrals": TideReferrals{},
		"RouteStats": TideRoute{}, "Security": TideSecurity{}, "SecurityStats": TideSecurityStats{},
		"SessionDetail": TideSessionDetail{}, "SessionSummary": TideSession{}, "Source": TideRuntime{},
		"SourceCoverage": TideSourceCoverage{}, "SourceStatus": TideSourceStatus{},
		"Status": TideStatus{}, "StatusClasses": TideStatusClasses{}, "Step": TideStep{}, "Storage": TideStorage{},
		"StorageBrief": TideStorageBrief{}, "StorageSample": TideStorageSample{}, "Traffic": TideTraffic{}, "Transitions": TideTransitions{},
		"VerificationCounts": TideVerificationCounts{}, "VerificationSet": TideVerificationSet{},
		"Visitor": TideVisitor{}, "VisitorCount": TideVisitorCount{}, "VisitorDetail": TideVisitorDetail{},
		"WindowVisitor": TideWindowVisits{},
	}
	skip := map[string]bool{"ErrorBody": true, "Health": true, "Readiness": true} // read by tideError and TideProbe
	for name, schema := range doc.Components.Schemas {
		v, ok := types[name]
		if !ok {
			if !skip[name] {
				t.Errorf("Tide's schema %s has no Vista type", name)
			}
			continue
		}
		var want []string
		for p := range schema.Properties {
			want = append(want, p)
		}
		sort.Strings(want)
		if got := jsonFields(reflect.TypeOf(v)); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: Vista reads %v, Tide's schema has %v", name, got, want)
		}
	}
}

// openAPIDoc is the part of Tide's OpenAPI document the tests read.
type openAPIDoc struct {
	Paths      map[string]map[string]openAPIOp `json:"paths"`
	Components struct {
		Schemas map[string]struct {
			Properties map[string]json.RawMessage `json:"properties"`
		} `json:"schemas"`
	} `json:"components"`
}

// openAPIOp is one operation's parameters.
type openAPIOp struct {
	Parameters []struct {
		Name string `json:"name"`
		In   string `json:"in"`
	} `json:"parameters"`
}

// openAPI reads Tide's OpenAPI document.
func openAPI(t *testing.T) openAPIDoc {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(tideFixtures, "openapi.json"))
	if err != nil {
		t.Fatal(err)
	}
	var d openAPIDoc
	if err := json.Unmarshal(raw, &d); err != nil {
		t.Fatal(err)
	}
	return d
}

// jsonFields is a struct's JSON field names, embedded structs included.
func jsonFields(t reflect.Type) []string {
	var out []string
	for i := 0; i < t.NumField(); i++ {
		f := t.Field(i)
		if f.Anonymous {
			out = append(out, jsonFields(f.Type)...)
			continue
		}
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}

// TestTideErrors maps each of Tide's error answers to a code and a message Vista can show.
func TestTideErrors(t *testing.T) {
	files, _ := filepath.Glob(filepath.Join(tideFixtures, "error-*.json"))
	if len(files) < 10 {
		t.Fatalf("only %d error fixtures", len(files))
	}
	for _, f := range files {
		name := strings.TrimSuffix(filepath.Base(f), ".json")
		fx := readFixture(t, name)
		var body struct {
			Error struct{ Code, Message string } `json:"error"`
		}
		if err := json.Unmarshal(fx.Body, &body); err != nil {
			t.Fatal(err)
		}
		e := tideError(fx.Status, bytes.NewReader(fx.Body))
		if e.Status != fx.Status || e.Code != body.Error.Code || e.Message == "" {
			t.Errorf("%s: %+v", name, e)
		}
	}
	if e := tideError(500, strings.NewReader("<html>")); e.Code != "http_500" || !strings.HasPrefix(e.Message, "Tide:") {
		t.Errorf("unreadable body: %+v", e)
	}
	if e := tideError(401, strings.NewReader(`{"error":{"code":"unauthorized","message":"x"}}`)); !strings.Contains(e.Message, TideTokenKey) {
		t.Errorf("401 doesn't name the Cove key: %s", e.Message)
	}
	hold := `{"error":{"code":"on_hold","message":"Tide is on hold for maintenance: it serves no data until hold is off in its settings"}}`
	if e := tideError(503, strings.NewReader(hold)); e.Code != "on_hold" || strings.HasPrefix(e.Message, "Tide: Tide") {
		t.Errorf("hold names Tide once: %+v", e)
	}
}

// tideStandIn serves fixtures by path and records what Vista asked.
func tideStandIn(t *testing.T, routes map[string]string) (*Set, *[]*http.Request) {
	t.Helper()
	var seen []*http.Request
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r)
		name, ok := routes[r.URL.Path]
		if !ok {
			w.WriteHeader(404)
			w.Write([]byte(`{"error":{"code":"not_found","message":"nothing has that ID"}}`))
			return
		}
		f := readFixture(t, name)
		w.WriteHeader(f.Status)
		w.Write(f.Body)
	}))
	t.Cleanup(srv.Close)
	return NewSet(config.Config{TideURL: srv.URL, TideToken: "secret-token-for-tests-only-0123456789"}, quiet), &seen
}

// TestTideGet sends only checked parameters with the token, and checks the schema version.
func TestTideGet(t *testing.T) {
	s, seen := tideStandIn(t, map[string]string{"/v1/overview": "overview", "/v1/visitors/307e7f1b1c824354f6883bd4bb2feded": "visitor"})
	env, err := TideGet[TideOverview](context.Background(), s, "/v1/overview", TideQuery{Project: "example-site", Bucket: "hour"})
	if err != nil {
		t.Fatal(err)
	}
	ov := env.Data
	c := ov.TrafficClasses
	if ov.Requests.Current != 22 || c.Browser+c.Automated+c.Other+c.Unknown != ov.Requests.Current || env.Coverage.State != "partial" ||
		ov.Trend[0].Requests != nil || ov.Edge == nil || ov.Engagement.UnclassifiedPageViews != 1 {
		t.Errorf("%+v", env.Data)
	}
	r := (*seen)[0]
	if r.Header.Get("Authorization") != "Bearer secret-token-for-tests-only-0123456789" || r.URL.RawQuery != "bucket=hour&project=example-site" {
		t.Errorf("asked %s with %q", r.URL, r.Header.Get("Authorization"))
	}
	d, err := TideGet[TideVisitorDetail](context.Background(), s, "/v1/visitors/307e7f1b1c824354f6883bd4bb2feded", TideQuery{})
	if err != nil || len(d.Data.Addresses) != 1 || d.Data.Addresses[0].IP != "203.0.113.7" {
		t.Errorf("%+v %v", d.Data, err)
	}
	var te *TideError
	if _, err := TideGet[TideSessionDetail](context.Background(), s, "/v1/sessions/0123", TideQuery{}); !asTideError(err, &te) || te.Code != "not_found" {
		t.Errorf("404: %v", err)
	}
	if _, err := TideGet[TideOverview](context.Background(), NewSet(config.Config{}, quiet), "/v1/overview", TideQuery{}); err != ErrTideNotConnected {
		t.Errorf("not connected: %v", err)
	}
}

// asTideError says whether err is a *TideError, and sets te to it.
func asTideError(err error, te **TideError) bool {
	e, ok := err.(*TideError)
	*te = e
	return ok
}

// TestTideSchemaVersion refuses an answer in another schema version.
func TestTideSchemaVersion(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"schema_version":1,"data":{},"range":null,"coverage":{"state":"unknown","sources":[],"gaps":[],"notes":[]},"generated_at":"2026-12-15T00:00:00Z"}`))
	}))
	defer srv.Close()
	s := NewSet(config.Config{TideURL: srv.URL, TideToken: "t"}, quiet)
	if _, err := TideGet[TideOverview](context.Background(), s, "/v1/overview", TideQuery{}); err == nil || !strings.Contains(err.Error(), "schema version 1") {
		t.Errorf("got %v", err)
	}
}

// TestHideAddresses blanks address-shaped attribute values in event lists.
func TestHideAddresses(t *testing.T) {
	list := TideList[TideEvent]{Items: []TideEvent{{Attrs: map[string]any{"plan": "pro", "peer": "198.51.100.4", "nested": []any{"2001:db8::1", "198.51.100.4:443", 3.0}}}}}
	hideAddresses(&list)
	got, _ := json.Marshal(list.Items[0].Attrs)
	if strings.Contains(string(got), "198.51") || strings.Contains(string(got), "2001:db8") || !strings.Contains(string(got), `"plan":"pro"`) {
		t.Errorf("%s", got)
	}
}

// TestTideProbe reads liveness and readiness without a token.
func TestTideProbe(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			t.Error("the health probes carry the token")
		}
		switch r.URL.Path {
		case "/healthz":
			w.Write(readFixture(t, "healthz").Body)
		case "/readyz":
			w.WriteHeader(503)
			w.Write(readFixture(t, "readyz-not-ready").Body)
		}
	}))
	defer srv.Close()
	h, err := NewSet(config.Config{TideURL: srv.URL, TideToken: "t"}, quiet).TideProbe(context.Background())
	if err != nil || !h.Live || h.Ready || h.Reason == "" || h.Version != "v0.0.0-test" {
		t.Errorf("%+v %v", h, err)
	}
}

// TestTideRouteCountsUnknownWhenMissing passes on a path from a Tide before v0.1.4, which has no error counts, as unknown rather than zero.
func TestTideRouteCountsUnknownWhenMissing(t *testing.T) {
	var tr TideTraffic
	if err := json.Unmarshal([]byte(`{"top_routes":[{"path":"/","requests":3,"page_views":1}]}`), &tr); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(tr)
	if r := tr.Routes[0]; r.Errors4xx != nil || r.Errors5xx != nil || !strings.Contains(string(b), `"responses_5xx":null`) ||
		!strings.Contains(string(b), `"top_failing_routes":null`) {
		t.Errorf("missing counts: %s", b)
	}
}
