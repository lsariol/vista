package source

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"strconv"
	"time"

	"github.com/lsariol/vista/internal/config"
)

// Set is every source Vista reads, each behind a short cache and asked only when a page asks.
type Set struct {
	SonarStatus    *Cached[SonarStatus]
	SonarHost      map[string]*Cached[SonarHost] // by range
	SonarProjects  *Cached[SonarProjects]
	Conditions     *Cached[SonarConditions]
	Databases      *Cached[SonarDatabases]
	Disk           *Cached[SonarDisk]
	Apps           *Cached[SonarApps]
	States         map[string]*Cached[SonarStates] // by range
	BlackboxStatus *Cached[BlackboxStatus]
	LogSources     *Cached[[]LogSource]
	RecentErrors   *Cached[[]LogRecord]            // the newest error lines, last 24 hours
	Gaps           map[string]*Cached[[]LogGap]    // by range
	ErrorCounts    map[string]*Cached[ErrorCounts] // by range
	ErrorGroups    map[string]*Cached[ErrorGroups] // by range

	LighthouseProjects *Cached[[]LighthouseProject]
	Deployments        map[string]*Cached[[]LighthouseDeployment] // by range

	TideStatus *Cached[TideEnvelope[TideStatus]]           // Tide's own health, for the Sources page
	Hosts      map[string]*Cached[TideEnvelope[TideHosts]] // operational traffic per host, by HostsRange

	sonar      *apiClient    // nil when Sonar isn't connected
	blackbox   *apiClient    // nil when Blackbox isn't connected
	lighthouse *apiClient    // nil when Lighthouse isn't connected
	tide       *apiClient    // nil when Tide isn't connected; never cached past TideStatus
	tideSem    chan struct{} // bounds Vista's calls to Tide at once
}

// Sonar's and Blackbox's Cove keys for Vista's tokens, named in error messages.
const (
	SonarTokenKey      = "SHARED_SONAR_VISTA_TOKEN"
	BlackboxTokenKey   = "SHARED_BLACKBOX_VISTA_TOKEN"
	LighthouseTokenKey = "SHARED_LIGHTHOUSE_VISTA_TOKEN"
)

// NewSet builds the sources the configuration connects.
func NewSet(cfg config.Config, log *slog.Logger) *Set {
	s := &Set{
		SonarHost:   map[string]*Cached[SonarHost]{},
		States:      map[string]*Cached[SonarStates]{},
		Hosts:       map[string]*Cached[TideEnvelope[TideHosts]]{},
		Gaps:        map[string]*Cached[[]LogGap]{},
		ErrorCounts: map[string]*Cached[ErrorCounts]{},
		ErrorGroups: map[string]*Cached[ErrorGroups]{},
		Deployments: map[string]*Cached[[]LighthouseDeployment]{},
	}

	if cfg.SonarURL != "" && cfg.SonarToken != "" {
		s.sonar = newAPIClient("Sonar", cfg.SonarURL, cfg.SonarToken, SonarTokenKey)
	}
	sonar := s.sonar
	sonarMissing := "Set VISTA_SONAR_URL and VISTA_SONAR_TOKEN (Cove key " + SonarTokenKey + ")."
	s.SonarStatus = NewCached("sonar", "Sonar", 10*time.Second, fetchOrNil(sonar, sonarStatus), sonarMissing, log)
	for _, r := range Ranges {
		var fetch func(context.Context) (SonarHost, error)
		if sonar != nil {
			fetch = sonarHost(sonar, r)
		}
		s.SonarHost[r] = NewCached("sonar", "Sonar", 30*time.Second, fetch, sonarMissing, log)
		s.States[r] = NewCached("sonar", "Sonar", 30*time.Second, fetchOrNil(sonar, sonarStates(r)), sonarMissing, log)
	}
	s.SonarProjects = NewCached("sonar", "Sonar", 10*time.Second, fetchOrNil(sonar, sonarProjects), sonarMissing, log)
	s.Conditions = NewCached("sonar", "Sonar", 10*time.Second, fetchOrNil(sonar, sonarConditions), sonarMissing, log)
	s.Databases = NewCached("sonar", "Sonar", 30*time.Second, fetchOrNil(sonar, sonarDatabases), sonarMissing, log)
	s.Disk = NewCached("sonar", "Sonar", 5*time.Minute, fetchOrNil(sonar, sonarDisk), sonarMissing, log)
	s.Apps = NewCached("sonar", "Sonar", time.Minute, fetchOrNil(sonar, sonarApps), sonarMissing, log)

	if cfg.BlackboxURL != "" && cfg.BlackboxToken != "" {
		s.blackbox = newAPIClient("Blackbox", cfg.BlackboxURL, cfg.BlackboxToken, BlackboxTokenKey)
	}
	bbMissing := "Set VISTA_BLACKBOX_URL and VISTA_BLACKBOX_TOKEN (Cove key " + BlackboxTokenKey + ")."
	s.BlackboxStatus = NewCached("blackbox", "Blackbox", 15*time.Second, fetchOrNil(s.blackbox, blackboxStatus), bbMissing, log)
	s.LogSources = NewCached("blackbox", "Blackbox", time.Minute, fetchOrNil(s.blackbox, blackboxSources), bbMissing, log)
	s.RecentErrors = NewCached("blackbox", "Blackbox", 30*time.Second, fetchOrNil(s.blackbox, blackboxRecentErrors), bbMissing, log)
	for _, r := range Ranges {
		d, _ := RangeDuration(r)
		var gaps func(context.Context) ([]LogGap, error)
		if s.blackbox != nil {
			gaps = blackboxGaps(s.blackbox, d)
		}
		s.Gaps[r] = NewCached("blackbox", "Blackbox", time.Minute, gaps, bbMissing, log)
		s.ErrorCounts[r] = NewCached("blackbox", "Blackbox", time.Minute, fetchOrNil(s.blackbox, blackboxErrorCounts(d)), bbMissing, log)
		s.ErrorGroups[r] = NewCached("blackbox", "Blackbox", time.Minute, fetchOrNil(s.blackbox, blackboxErrorGroups(d)), bbMissing, log)
	}

	if cfg.LighthouseURL != "" && cfg.LighthouseToken != "" {
		s.lighthouse = newAPIClient("Lighthouse", cfg.LighthouseURL, cfg.LighthouseToken, LighthouseTokenKey)
	}
	lhMissing := "Set VISTA_LIGHTHOUSE_URL and VISTA_LIGHTHOUSE_TOKEN (Cove key " + LighthouseTokenKey + ")."
	s.LighthouseProjects = NewCached("lighthouse", "Lighthouse", 30*time.Second, fetchOrNil(s.lighthouse, lighthouseProjects), lhMissing, log)
	for _, r := range Ranges {
		d, _ := RangeDuration(r)
		var deploys func(context.Context) ([]LighthouseDeployment, error)
		if s.lighthouse != nil {
			deploys = lighthouseDeployments(s.lighthouse, d)
		}
		s.Deployments[r] = NewCached("lighthouse", "Lighthouse", 30*time.Second, deploys, lhMissing, log)
	}

	s.tideSem = make(chan struct{}, tideSlots)
	if cfg.TideURL != "" && cfg.TideToken != "" {
		s.tide = newAPIClient("Tide", cfg.TideURL, cfg.TideToken, TideTokenKey)
		s.tide.http.Timeout = tideTimeout
	}
	tideMissing := "Set VISTA_TIDE_URL and VISTA_TIDE_TOKEN (Cove key " + TideTokenKey + ")."
	var tideStatus func(context.Context) (TideEnvelope[TideStatus], error)
	if s.tide != nil {
		tideStatus = func(ctx context.Context) (TideEnvelope[TideStatus], error) {
			return TideGet[TideStatus](ctx, s, "/v1/status", TideQuery{})
		}
	}
	s.TideStatus = NewCached("tide", "Tide", 15*time.Second, tideStatus, tideMissing, log)
	for _, r := range Ranges {
		hr := HostsRange(r)
		if s.Hosts[hr] != nil {
			continue
		}
		var hosts func(context.Context) (TideEnvelope[TideHosts], error)
		if s.tide != nil {
			hosts = tideHosts(s, hr)
		}
		s.Hosts[hr] = NewCached("tide", "Tide", 5*time.Minute, hosts, tideMissing, log)
	}
	return s
}

// TideConnected reports whether Vista has Tide's address and token.
func (s *Set) TideConnected() bool { return s.tide != nil }

// LighthouseConnected reports whether Vista has Lighthouse's address and token.
func (s *Set) LighthouseConnected() bool { return s.lighthouse != nil }

// fetchOrNil returns make(c), or nil when the client isn't connected.
func fetchOrNil[T any](c *apiClient, make func(*apiClient) func(context.Context) (T, error)) func(context.Context) (T, error) {
	if c == nil {
		return nil
	}
	return make(c)
}

// ErrLogsNotConnected means Vista has no Blackbox token.
var ErrLogsNotConnected = errors.New("Blackbox isn't connected: set VISTA_BLACKBOX_URL and VISTA_BLACKBOX_TOKEN (Cove key " + BlackboxTokenKey + ")")

// ErrLighthouseNotConnected means Vista has no Lighthouse token.
var ErrLighthouseNotConnected = errors.New("Lighthouse isn't connected: set VISTA_LIGHTHOUSE_URL and VISTA_LIGHTHOUSE_TOKEN (Cove key " + LighthouseTokenKey + ")")

// ErrSonarNotConnected means Vista has no Sonar token.
var ErrSonarNotConnected = errors.New("Sonar isn't connected: set VISTA_SONAR_URL and VISTA_SONAR_TOKEN (Cove key " + SonarTokenKey + ")")

// Usage returns one project's resource use over a range, uncached.
func (s *Set) Usage(ctx context.Context, project, r string) (SonarUsage, error) {
	if s.sonar == nil {
		return SonarUsage{}, ErrSonarNotConnected
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var u SonarUsage
	err := s.sonar.getJSON(ctx, "/v1/monitor/usage", url.Values{"range": {r}, "project": {project}}, &u)
	return u, err
}

// Deployment returns one deploy with its steps, uncached.
func (s *Set) Deployment(ctx context.Context, id int64) (LighthouseDeploymentDetail, error) {
	if s.lighthouse == nil {
		return LighthouseDeploymentDetail{}, ErrLighthouseNotConnected
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var d LighthouseDeploymentDetail
	err := s.lighthouse.getJSON(ctx, "/v1/deployments/"+strconv.FormatInt(id, 10), nil, &d)
	return d, err
}

// Releases returns a project's version tags, newest first, uncached.
func (s *Set) Releases(ctx context.Context, project string) ([]LighthouseRelease, error) {
	if s.lighthouse == nil {
		return nil, ErrLighthouseNotConnected
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var a struct {
		Releases []LighthouseRelease `json:"releases"`
	}
	err := s.lighthouse.getJSON(ctx, "/v1/releases", url.Values{"project": {project}, "limit": {"20"}}, &a)
	return a.Releases, err
}

// LogQuery is a validated log search.
type LogQuery struct {
	From, To                   time.Time
	Projects, Services, Fields []string
	Version, Level, Stream, Q  string
	Order, Cursor              string
	Limit                      int
}

// SearchLogs runs a log search on Blackbox, uncached.
func (s *Set) SearchLogs(ctx context.Context, q LogQuery) (LogPage, error) {
	if s.blackbox == nil {
		return LogPage{}, ErrLogsNotConnected
	}
	v := url.Values{}
	if !q.From.IsZero() {
		v.Set("from", q.From.UTC().Format(time.RFC3339))
	}
	if !q.To.IsZero() {
		v.Set("to", q.To.UTC().Format(time.RFC3339))
	}
	for _, p := range q.Projects {
		v.Add("project", p)
	}
	for _, sv := range q.Services {
		v.Add("service", sv)
	}
	for _, f := range q.Fields {
		v.Add("field", f)
	}
	for key, val := range map[string]string{"version": q.Version, "level": q.Level, "stream": q.Stream, "q": q.Q, "order": q.Order, "cursor": q.Cursor} {
		if val != "" {
			v.Set(key, val)
		}
	}
	if q.Limit > 0 {
		v.Set("limit", strconv.Itoa(q.Limit))
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var page LogPage
	err := s.blackbox.getJSON(ctx, "/v1/logs", v, &page)
	return page, err
}

// LogContext returns the lines around record id.
func (s *Set) LogContext(ctx context.Context, id int64, before, after int) (LogContext, error) {
	if s.blackbox == nil {
		return LogContext{}, ErrLogsNotConnected
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var c LogContext
	err := s.blackbox.getJSON(ctx, "/v1/logs/"+strconv.FormatInt(id, 10)+"/context",
		url.Values{"before": {strconv.Itoa(before)}, "after": {strconv.Itoa(after)}}, &c)
	return c, err
}
