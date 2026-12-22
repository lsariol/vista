package dashboard

import (
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// Traffic is every hostname's requests at the edge and the origin, from Tide; the two are never added.
type Traffic struct {
	Range        string                  `json:"range"` // the page range it covers, a day at least
	From         time.Time               `json:"from"`
	To           time.Time               `json:"to"`
	Bucket       string                  `json:"bucket"` // hour or day
	Buckets      []source.TideHostBucket `json:"buckets"`
	EdgeCoverage source.TideEdgeCoverage `json:"edge_coverage"`
	Coverage     source.TideCoverage     `json:"coverage"`
	GeneratedAt  time.Time               `json:"generated_at"`
	Hosts        []TrafficHost           `json:"hosts"`
}

// TrafficHost is one hostname, with its Vista project and Tide's, which is set even when no Vista project matches.
type TrafficHost struct {
	Host        string                 `json:"host"`
	Project     *string                `json:"project"`            // nil when none, or more than one, could own it
	Projects    []string               `json:"projects,omitempty"` // when Tide counts several Vista projects as one and no label says which owns the host
	TideProject *string                `json:"tide_project"`
	TideName    *string                `json:"tide_project_name"`
	Analytics   *string                `json:"analytics"` // audience or operational-only, Tide's policy for it now; nil without an owner
	Edge        *source.TideHostEdge   `json:"edge"`      // nil: no edge figures cover the range
	Origin      *source.TideHostOrigin `json:"origin"`    // nil: Tide has never read a request line for the host
	// Per bucket, in Buckets' order: zero where the bucket is covered and had no traffic, nil where it isn't covered.
	EdgeTrend   []*int64 `json:"edge_trend,omitempty"`
	OriginTrend []*int64 `json:"origin_trend,omitempty"`
}

// buildTraffic turns Tide's /v1/hosts answer into traffic per host, naming hosts by Vista's projects.
func buildTraffic(r string, env *source.TideEnvelope[source.TideHosts], projects []string, labels map[string][]string) *Traffic {
	if env == nil {
		return nil
	}
	d := env.Data
	t := &Traffic{Range: r, Buckets: d.Buckets, EdgeCoverage: d.EdgeCoverage, Coverage: env.Coverage, GeneratedAt: env.GeneratedAt,
		Hosts: make([]TrafficHost, 0, len(d.Hosts))}
	if t.Buckets == nil {
		t.Buckets = []source.TideHostBucket{}
	}
	if env.Range != nil {
		t.From, t.To, t.Bucket = env.Range.From, env.Range.To, env.Range.Bucket
	}
	byTide := map[string]source.TideHostProject{}
	for _, p := range d.Projects {
		byTide[p.ID] = p
	}
	match := matchTide(d.Projects, projects)
	for _, h := range d.Hosts {
		row := TrafficHost{Host: h.Host, TideProject: h.Project, Analytics: h.Analytics, Edge: h.Edge, Origin: h.Origin}
		if h.Project != nil {
			row.Project, row.Projects = ownerOf(match[*h.Project], labels[h.Host])
			if p, ok := byTide[*h.Project]; ok && p.Name != "" {
				row.TideName = &p.Name
			}
		}
		if h.Edge != nil {
			row.EdgeTrend = alignTrend(h.Trend, d.Buckets, func(b source.TideHostBucket) bool { return b.EdgeHours > 0 },
				func(p source.TideHostPoint) *int64 { return p.EdgeRequests })
		}
		if h.Origin != nil {
			row.OriginTrend = alignTrend(h.Trend, d.Buckets, func(b source.TideHostBucket) bool { return b.OriginObserved },
				func(p source.TideHostPoint) *int64 { return p.OriginRequests })
		}
		t.Hosts = append(t.Hosts, row)
	}
	return t
}

// matchTide is, per Tide project, every Vista project its ID or an alias (a compose name) names.
func matchTide(tide []source.TideHostProject, projects []string) map[string][]string {
	out := map[string][]string{}
	for _, p := range tide {
		for _, name := range append([]string{p.ID}, p.Aliases...) {
			if slices.Contains(projects, name) && !slices.Contains(out[p.ID], name) {
				out[p.ID] = append(out[p.ID], name)
			}
		}
	}
	return out
}

// ownerOf picks a host's Vista project: the only match, or the one whose own labels list the host; otherwise every match.
func ownerOf(matches, labelled []string) (*string, []string) {
	if len(matches) == 1 {
		return &matches[0], nil
	}
	var owners []string
	for _, m := range matches {
		if slices.Contains(labelled, m) {
			owners = append(owners, m)
		}
	}
	if len(owners) == 1 {
		return &owners[0], nil
	}
	return nil, matches
}

// serviceHosts is a service's hostnames from its labels: its public address first, then its aliases.
func serviceHosts(s source.MonitorService) []string {
	out := []string{}
	if s.PublicURL != nil {
		if u, err := url.Parse(*s.PublicURL); err == nil && u.Hostname() != "" {
			out = append(out, strings.ToLower(u.Hostname()))
		}
	}
	for _, a := range s.HostAliases {
		if a = strings.ToLower(a); a != "" && !slices.Contains(out, a) {
			out = append(out, a)
		}
	}
	return out
}

// hostLabels is, per hostname, the projects whose services list it in their labels.
func hostLabels(p *source.SonarProjects) map[string][]string {
	out := map[string][]string{}
	if p == nil {
		return out
	}
	for _, proj := range p.Projects {
		for _, svc := range proj.Services {
			for _, h := range serviceHosts(svc) {
				if !slices.Contains(out[h], proj.Project) {
					out[h] = append(out[h], proj.Project)
				}
			}
		}
	}
	return out
}

// TideIdentity is how Tide counts a Vista project: under its own ID, alone or together with others.
type TideIdentity struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	SharedWith []string `json:"shared_with"` // the other Vista projects in the same Tide project
}

// tideIdentities is each Vista project's Tide project; one Tide doesn't know is left out.
func tideIdentities(env *source.TideEnvelope[source.TideHosts], projects []string) map[string]*TideIdentity {
	out := map[string]*TideIdentity{}
	if env == nil {
		return out
	}
	match := matchTide(env.Data.Projects, projects)
	for _, p := range env.Data.Projects {
		for _, name := range match[p.ID] {
			t := &TideIdentity{ID: p.ID, Name: p.Name, SharedWith: []string{}}
			for _, other := range match[p.ID] {
				if other != name {
					t.SharedWith = append(t.SharedWith, other)
				}
			}
			out[name] = t
		}
	}
	return out
}

// alignTrend puts a host's points on every bucket: a missing one is zero where covered, unknown (nil) where not.
func alignTrend(points []source.TideHostPoint, buckets []source.TideHostBucket, covered func(source.TideHostBucket) bool,
	value func(source.TideHostPoint) *int64) []*int64 {
	at := make(map[time.Time]source.TideHostPoint, len(points))
	for _, p := range points {
		at[p.Start.UTC()] = p
	}
	out := make([]*int64, len(buckets))
	for i, b := range buckets {
		if !covered(b) {
			continue
		}
		var n int64
		if p, ok := at[b.Start.UTC()]; ok && value(p) != nil {
			n = *value(p)
		}
		out[i] = &n
	}
	return out
}

// projectTraffic is a project's hosts, totals only, with the ones it may share.
func projectTraffic(t *Traffic, name string) []TrafficHost {
	if t == nil {
		return nil
	}
	var out []TrafficHost
	for _, h := range t.Hosts {
		if h.Project != nil && *h.Project == name || slices.Contains(h.Projects, name) {
			h.EdgeTrend, h.OriginTrend = nil, nil
			out = append(out, h)
		}
	}
	return out
}
