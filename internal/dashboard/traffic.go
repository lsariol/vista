package dashboard

import (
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
	Project     *string                `json:"project"`
	TideProject *string                `json:"tide_project"`
	TideName    *string                `json:"tide_project_name"`
	Analytics   *string                `json:"analytics"` // audience or operational-only, Tide's policy for it now; nil without an owner
	Edge        *source.TideHostEdge   `json:"edge"`      // nil: no edge figures cover the range
	Origin      *source.TideHostOrigin `json:"origin"`    // nil: Tide has never read a request line for the host
	// Per bucket, in Buckets' order: zero where the bucket is covered and had no traffic, nil where it isn't covered.
	EdgeTrend   []*int64 `json:"edge_trend,omitempty"`
	OriginTrend []*int64 `json:"origin_trend,omitempty"`
}

// buildTraffic turns Tide's /v1/hosts answer into the Spark page's traffic, naming hosts by Vista's projects.
func buildTraffic(r string, env *source.TideEnvelope[source.TideHosts], projects []string) *Traffic {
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
	vista := map[string]bool{}
	for _, p := range projects {
		vista[p] = true
	}
	// A Tide project is a Vista project when its ID or one of its aliases (the compose project names) is a Vista project's name;
	// a project Tide made from Sonar's labels has the compose name as its ID. Every host's project is in the answer's projects.
	byTide := map[string]source.TideHostProject{}
	match := map[string]string{}
	for _, p := range d.Projects {
		byTide[p.ID] = p
		for _, name := range append([]string{p.ID}, p.Aliases...) {
			if vista[name] {
				match[p.ID] = name
				break
			}
		}
	}
	for _, h := range d.Hosts {
		row := TrafficHost{Host: h.Host, TideProject: h.Project, Analytics: h.Analytics, Edge: h.Edge, Origin: h.Origin}
		if h.Project != nil {
			if name, ok := match[*h.Project]; ok {
				row.Project = &name
			}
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

// projectTraffic is a project's hosts, totals only.
func projectTraffic(t *Traffic, name string) []TrafficHost {
	if t == nil {
		return nil
	}
	var out []TrafficHost
	for _, h := range t.Hosts {
		if h.Project != nil && *h.Project == name {
			h.EdgeTrend, h.OriginTrend = nil, nil
			out = append(out, h)
		}
	}
	return out
}
