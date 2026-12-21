package dashboard

import (
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// ptr is a pointer to v.
func ptr[T any](v T) *T { return &v }

// hostsFixture is Tide's own example answer for /v1/hosts.
func hostsFixture(t *testing.T) *source.TideEnvelope[source.TideHosts] {
	t.Helper()
	b, err := os.ReadFile("../source/testdata/tide/v1/hosts.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Body source.TideEnvelope[source.TideHosts] `json:"body"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	return &f.Body
}

// TestTrafficNamesHostsByVistaProjects matches Tide's projects to Vista's by ID or alias, and keeps unattributed hosts.
func TestTrafficNamesHostsByVistaProjects(t *testing.T) {
	tr := buildTraffic("24h", hostsFixture(t), []string{"example-web", "personal-site", "other"})
	by := map[string]TrafficHost{}
	for _, h := range tr.Hosts {
		by[h.Host] = h
	}
	if len(tr.Hosts) != 6 || tr.Bucket != "hour" || len(tr.Buckets) != 24 {
		t.Fatalf("hosts %d, bucket %q, buckets %d", len(tr.Hosts), tr.Bucket, len(tr.Buckets))
	}
	if h := by["www.example.com"]; h.Project == nil || *h.Project != "example-web" || h.TideName == nil || *h.TideName != "Example site" {
		t.Errorf("by alias: %+v", h)
	}
	if h := by["personal.example.com"]; h.Project == nil || *h.Project != "personal-site" {
		t.Errorf("by ID: %+v", h)
	}
	if h := by["status.example.com"]; h.Project != nil || h.TideProject == nil || *h.TideProject != "status-site" {
		t.Errorf("a Tide project Vista doesn't know keeps Tide's ID only: %+v", h)
	}
	if h := by["unknown.example.org"]; h.Project != nil || h.TideProject != nil || h.Edge == nil || h.Analytics != nil {
		t.Errorf("an unattributed host stays listed, with no policy: %+v", h)
	}
	if h := by["www.example.com"]; h.Analytics == nil || *h.Analytics != "audience" {
		t.Errorf("a host keeps Tide's policy: %+v", h)
	}
}

// TestTrafficKeepsOperationalHosts keeps an operational-only host, and its project from Sonar's labels, matched by ID.
func TestTrafficKeepsOperationalHosts(t *testing.T) {
	env := hostsFixture(t)
	env.Data.Hosts = append(env.Data.Hosts, source.TideHostTraffic{Host: "vista.example.com", Project: ptr("vista"), Analytics: ptr("operational-only"),
		Edge: &source.TideHostEdge{Requests: 40, Excluded: 40}})
	env.Data.Projects = append(env.Data.Projects, source.TideHostProject{ID: "vista", Name: "vista", Aliases: []string{}, Hosts: []string{"vista.example.com"}})
	tr := buildTraffic("24h", env, []string{"vista"})
	h := tr.Hosts[len(tr.Hosts)-1]
	if h.Project == nil || *h.Project != "vista" || h.Analytics == nil || *h.Analytics != "operational-only" {
		t.Errorf("operational host: %+v", h)
	}
}

// TestTrafficTrendTellsZeroFromUnknown fills the buckets Tide leaves out: zero where covered, nil where not.
func TestTrafficTrendTellsZeroFromUnknown(t *testing.T) {
	tr := buildTraffic("24h", hostsFixture(t), nil)
	by := map[string]TrafficHost{}
	for _, h := range tr.Hosts {
		by[h.Host] = h
	}
	at := func(v []*int64, hour int) string {
		if v == nil {
			return "no trend"
		}
		if v[hour] == nil {
			return "unknown"
		}
		b, _ := json.Marshal(*v[hour])
		return string(b)
	}
	old := by["old.example.net"]
	for hour, want := range map[int]string{0: "unknown", 10: "7", 11: "0", 15: "unknown"} {
		if got := at(old.EdgeTrend, hour); got != want {
			t.Errorf("old.example.net edge at %02d:00 = %s, want %s", hour, got, want)
		}
	}
	if old.Origin != nil || old.OriginTrend != nil {
		t.Errorf("a host Tide never read at the origin has no origin figures: %+v", old)
	}
	www := by["www.example.com"]
	for hour, want := range map[int]string{11: "unknown", 12: "10", 13: "4", 15: "0"} {
		if got := at(www.OriginTrend, hour); got != want {
			t.Errorf("www.example.com origin at %02d:00 = %s, want %s", hour, got, want)
		}
	}
	if got := at(www.EdgeTrend, 13); got != "8" {
		t.Errorf("www.example.com edge at 13:00 = %s", got)
	}
	// Edge and origin stay apart: nothing adds them.
	if www.Edge.Requests != 236 || www.Origin.Requests != 14 {
		t.Errorf("www.example.com: edge %d, origin %d", www.Edge.Requests, www.Origin.Requests)
	}
	if d := projectTraffic(tr, "nobody"); d != nil {
		t.Errorf("a project with no host: %+v", d)
	}
}

// TestHostsQueryAsksWholeBuckets asks Tide for whole buckets ending with the current one.
func TestHostsQueryAsksWholeBuckets(t *testing.T) {
	at := time.Date(2026, 12, 17, 14, 25, 0, 0, time.UTC)
	for r, want := range map[string][3]string{
		"1h":  {"2026-12-16T15:00:00Z", "2026-12-17T15:00:00Z", "hour"},
		"7d":  {"2026-12-10T15:00:00Z", "2026-12-17T15:00:00Z", "hour"},
		"30d": {"2026-11-18T00:00:00Z", "2026-12-18T00:00:00Z", "day"},
	} {
		q := source.HostsQuery(r, at)
		got := [3]string{q.From.Format(time.RFC3339), q.To.Format(time.RFC3339), q.Bucket}
		if got != want {
			t.Errorf("%s: %v, want %v", r, got, want)
		}
	}
}
