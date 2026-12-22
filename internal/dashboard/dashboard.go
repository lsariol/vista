// Package dashboard arranges the sources' answers for Vista's pages, judging nothing itself.
package dashboard

import (
	"fmt"
	"net/url"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// Health is a state as Vista shows it.
type Health string

const (
	Healthy  Health = "healthy"
	Updating Health = "updating"
	Degraded Health = "degraded"
	Down     Health = "down"
	Unknown  Health = "unknown"
)

// fromSonar maps Sonar's state names to Vista's.
func fromSonar(s string) Health {
	switch s {
	case "operational":
		return Healthy
	case "updating":
		return Updating
	case "degraded":
		return Degraded
	case "down":
		return Down
	}
	return Unknown
}

// infrastructure lists the projects Spark runs on, for projects without Sonar's group label.
var infrastructure = []string{"sparkdb", "cove", "lighthouse", "cloudflared", "sonar", "blackbox"}

// isInfrastructure follows Sonar's group label, or the built-in list without one.
func isInfrastructure(name string, group *string) bool {
	if group != nil {
		return *group == "infrastructure"
	}
	for _, n := range infrastructure {
		if n == name {
			return true
		}
	}
	return false
}

// Project is one project's row.
type Project struct {
	Name           string            `json:"name"`
	Infrastructure bool              `json:"infrastructure"`
	State          Health            `json:"state"`
	LastKnown      Health            `json:"last_known,omitempty"` // when State is unknown because Sonar's answer is old
	Version        *string           `json:"version"`
	Monitoring     string            `json:"monitoring"` // "outside check" or "containers only"
	ResponseMs     *int              `json:"response_ms"`
	Uptime30d      source.Uptime     `json:"uptime_30d"`
	Uptime90d      source.Uptime     `json:"uptime_90d"`
	Days           []source.SonarDay `json:"days"`
	LastDeploy     *Deploy           `json:"last_deploy"`
	Lighthouse     *DeployState      `json:"lighthouse"` // nil when Lighthouse can't be read or doesn't know it

	Services []ProjectService `json:"services"` // nil when Sonar's detail can't be read
	Tide     *TideIdentity    `json:"tide"`     // nil when Tide can't be read or doesn't list it

	// Sonar's and Blackbox's detail; nil or empty when they can't be read.
	StateSince      *time.Time             `json:"state_since"`
	StateSinceExact bool                   `json:"state_since_exact"`
	Checks          []source.MonitorCheck  `json:"checks"`
	Disk            *source.ProjectDiskUse `json:"disk"`
	Databases       []source.DatabaseNow   `json:"databases"`
	Traffic         []TrafficHost          `json:"traffic"` // its hosts, from Tide
	Errors          *source.ErrorTotal     `json:"errors"`
}

// ProjectService is one compose service, with the hostnames and analytics policy its labels give.
type ProjectService struct {
	Service   string   `json:"service"`
	State     Health   `json:"state"`
	Counted   bool     `json:"counted"` // false for one-off jobs
	PublicURL *string  `json:"public_url"`
	Hosts     []string `json:"hosts"`
	Analytics *string  `json:"analytics"` // audience or operational-only; nil when its label is invalid
}

// buildServices is a project's services from Sonar's detail.
func buildServices(p source.MonitorProject) []ProjectService {
	out := make([]ProjectService, 0, len(p.Services))
	for _, s := range p.Services {
		out = append(out, ProjectService{Service: s.Service, State: fromSonar(s.State), Counted: s.Counted, PublicURL: s.PublicURL,
			Hosts: serviceHosts(s), Analytics: s.Analytics})
	}
	return out
}

// Container is one container, as Sonar reports it.
type Container struct {
	Project string `json:"project"`
	Service string `json:"service"`
	source.ContainerState
}

// DeployState is how Lighthouse reports a project's deploys.
type DeployState struct {
	State       string     `json:"state"` // ok, failing, broken, stopped, not_deployed
	Mode        string     `json:"mode"`  // branch or releases
	Version     *string    `json:"version"`
	DeployedAt  *time.Time `json:"deployed_at"`
	LastError   *string    `json:"last_error"`
	LastErrorAt *time.Time `json:"last_error_at"`
}

// Deploy is Lighthouse's record of a deploy, or the container swap Sonar saw without Lighthouse.
type Deploy struct {
	Source  string    `json:"source"`       // Lighthouse or Sonar
	ID      int64     `json:"id,omitempty"` // Lighthouse's id, for its steps
	Project string    `json:"project"`
	Started time.Time `json:"started"`
	Ended   time.Time `json:"ended"`
	Seconds int       `json:"seconds"`
	From    *string   `json:"from"` // Sonar only: the version it replaced
	To      *string   `json:"to"`
	Outcome string    `json:"outcome"` // ok, failed, timed out, rolled back
	Step    *string   `json:"step,omitempty"`
	Error   *string   `json:"error,omitempty"`
	Trigger string    `json:"trigger,omitempty"`
}

// deployFrom is a container swap Sonar saw, as a Deploy.
func deployFrom(u source.SonarUpdate) Deploy {
	return Deploy{Source: "Sonar", Project: u.Project, Started: u.Started, Ended: u.Ended, Seconds: u.Seconds, From: u.From, To: u.To, Outcome: u.Outcome}
}

// lighthouseOutcome names Lighthouse's statuses the way Vista shows outcomes.
var lighthouseOutcome = map[string]string{"succeeded": "ok", "failed": "failed", "rolled_back": "rolled back"}

// deployFromLighthouse is Lighthouse's deploy record, as a Deploy.
func deployFromLighthouse(d source.LighthouseDeployment) Deploy {
	out := Deploy{Source: "Lighthouse", ID: d.ID, Project: d.Project, Started: d.StartedAt, Ended: d.FinishedAt,
		Seconds: int(d.FinishedAt.Sub(d.StartedAt).Seconds()), To: d.Version, Outcome: lighthouseOutcome[d.Status],
		Step: d.FailedStep, Error: d.Error, Trigger: d.Trigger}
	if out.Outcome == "" {
		out.Outcome = d.Status
	}
	if out.To == nil && d.SHA != nil && len(*d.SHA) >= 7 {
		sha := (*d.SHA)[:7]
		out.To = &sha
	}
	return out
}

// pickDeploys is Lighthouse's records when it answered, otherwise Sonar's swaps, oldest first.
func pickDeploys(lh []source.LighthouseDeployment, lhKnown bool, sonar *source.SonarHost) []Deploy {
	out := []Deploy{}
	switch {
	case lhKnown:
		for _, d := range lh {
			out = append(out, deployFromLighthouse(d))
		}
		sort.SliceStable(out, func(i, j int) bool { return out[i].Started.Before(out[j].Started) })
	case sonar != nil:
		for _, u := range sonar.Updates {
			out = append(out, deployFrom(u))
		}
	}
	return out
}

// deployDetail describes a deploy in one line.
func deployDetail(d Deploy) string {
	var s string
	if d.Source == "Sonar" {
		s = versionChange(d.From, d.To)
	} else if d.To != nil {
		s = "Version " + *d.To + "."
	}
	errText := ""
	if d.Error != nil {
		errText = clip(*d.Error, 200)
	}
	if d.Step != nil && *d.Step != "" && !strings.HasPrefix(errText, *d.Step+":") {
		s += " Failed at " + *d.Step + "."
	}
	if errText != "" {
		s += " " + strings.TrimSuffix(errText, ".") + "."
	}
	return strings.TrimSpace(s)
}

// clip shortens s to n runes on one line.
func clip(s string, n int) string {
	s = strings.Join(strings.Fields(s), " ")
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

// Attention is one thing that needs a look, most serious first.
type Attention struct {
	Level   string     `json:"level"` // down, degraded, unknown, warn, info
	Project string     `json:"project,omitempty"`
	Title   string     `json:"title"`
	Detail  string     `json:"detail,omitempty"`
	Source  string     `json:"source"`
	At      *time.Time `json:"at,omitempty"`
	Link    string     `json:"link,omitempty"` // a page in Vista
}

var levelRank = map[string]int{"down": 0, "degraded": 1, "unknown": 2, "warn": 3, "info": 4}

// Infra is one infrastructure project's state; Reported is false when Sonar leaves it out.
type Infra struct {
	Name     string  `json:"name"`
	State    Health  `json:"state"`
	Version  *string `json:"version"`
	Reported bool    `json:"reported"`
}

// Spark is the server's own health from Sonar's conditions, with the reasons when it's unknown.
type Spark struct {
	State      Health             `json:"state"`
	Reasons    []string           `json:"reasons"`
	Conditions []source.Condition `json:"conditions"`
	Collectors []source.Collector `json:"collectors"`
}

// Reading is one current measurement.
type Reading struct {
	Pct float64   `json:"pct"`
	At  time.Time `json:"at"`
}

// Host is the server's measurements.
type Host struct {
	CPU           *Reading           `json:"cpu"`
	Memory        *Reading           `json:"memory"`
	Now           *source.HostNow    `json:"now"`
	Range         string             `json:"range"`
	BucketSeconds int                `json:"bucket_seconds"`
	From          *time.Time         `json:"from"`
	To            *time.Time         `json:"to"`
	Points        []source.HostPoint `json:"points"`
	Network       []source.NetSeries `json:"network"`
	Deploys       []Deploy           `json:"deploys"`
	DeploySource  string             `json:"deploy_source"` // Lighthouse, or Sonar when Lighthouse can't be read
}

// Errors is Blackbox's error counts for the range.
type Errors struct {
	Bucket      string               `json:"bucket"` // hour or day
	Buckets     []source.ErrorBucket `json:"buckets"`
	Totals      []source.ErrorTotal  `json:"totals"`
	Groups      []source.ErrorGroup  `json:"groups"` // nil when Blackbox couldn't group them
	TotalGroups int64                `json:"total_groups"`
}

// Totals counts projects by state.
type Totals struct {
	Total    int `json:"total"`
	Healthy  int `json:"healthy"`
	Updating int `json:"updating"`
	Degraded int `json:"degraded"`
	Down     int `json:"down"`
	Unknown  int `json:"unknown"`
}

// LogsSummary is Blackbox's collection state.
type LogsSummary struct {
	StoredBytes    int64      `json:"stored_bytes"`
	MaxBytes       int64      `json:"max_bytes"`
	Oldest         *time.Time `json:"oldest"`
	LagSeconds     float64    `json:"lag_seconds"`
	StreamsOpen    int        `json:"streams_open"`
	StreamsRefused int        `json:"streams_refused"`
	Gaps24h        int64      `json:"gaps_24h"`
	Version        *string    `json:"version"`
}

// Overview is the Overview page, and the base of Projects, Spark and Sources.
type Overview struct {
	GeneratedAt    time.Time              `json:"generated_at"`
	Sources        []SourceView           `json:"sources"`
	Stale          map[string]StaleAnswer `json:"stale"` // by the field it fills, such as host or traffic
	Spark          Spark                  `json:"spark"`
	Host           Host                   `json:"host"`
	Totals         Totals                 `json:"totals"`
	Projects       []Project              `json:"projects"`
	Attention      []Attention            `json:"attention"` // what needs a look now
	Recovered      []Attention            `json:"recovered"` // the last 24 hours' failures that are over, newest first
	Infrastructure []Infra                `json:"infrastructure"`
	Logs           *LogsSummary           `json:"logs"`

	Containers []Container            `json:"containers"` // nil when Sonar's detail can't be read
	Databases  *source.DatabaseServer `json:"databases"`
	Disk       *source.DiskUseNow     `json:"disk"`
	Traffic    *Traffic               `json:"traffic"` // nil when Tide can't be read
	Errors     *Errors                `json:"errors"`  // nil when Blackbox can't be read

	TideVersion string `json:"tide_version,omitempty"` // Tide's own, from its last status answer
}

// SourceView is a source as Vista sees it: whether it answers, and what it reports about its own health.
type SourceView struct {
	source.Status
	Reported string      `json:"reported"` // ok, problems, unknown (no current answer) or none (it reports nothing about itself)
	Warnings []Attention `json:"warnings"` // its own reports, as the attention list shows them
}

// StaleAnswer is a section shown from a source's older answer, because the source isn't answering.
type StaleAnswer struct {
	Source string    `json:"source"`
	Since  time.Time `json:"since"` // when that answer was current
}

// Inputs are the sources' answers for one Overview; a nil pointer is a source with no answer.
type Inputs struct {
	Now          time.Time
	Range        string
	Status       *source.SonarStatus
	StatusState  source.Status
	History      *source.SonarHost             // the chosen range, with the host now
	Day          *source.SonarHost             // the last 24 hours, for failed deploys
	Deploys      []source.LighthouseDeployment // the chosen range
	DeploysKnown bool
	DayDeploys   []source.LighthouseDeployment // the last 24 hours
	DayKnown     bool
	DayStates    *source.SonarStates // the last 24 hours, for what already recovered
	Lighthouse   []source.LighthouseProject
	LHKnown      bool
	Gaps24h      []source.LogGap
	GapsKnown    bool
	Blackbox     *source.BlackboxStatus
	SourceStates []source.Status

	Projects    *source.SonarProjects
	Conditions  *source.SonarConditions
	CondCurrent bool // the conditions are Sonar's latest answer
	Databases   *source.SonarDatabases
	Disk        *source.SonarDisk
	Traffic     *source.TideEnvelope[source.TideHosts] // every host's traffic over HostsRange(Range)
	ErrorCounts *source.ErrorCounts
	ErrorGroups *source.ErrorGroups

	BlackboxCurrent bool                   // Blackbox is Blackbox's latest answer
	TideStatus      *source.TideStatus     // Tide's last /v1/status answer
	TideCurrent     bool                   // TideStatus is Tide's latest answer
	Stale           map[string]StaleAnswer // sections filled from an older answer
}

// BuildOverview assembles the Overview.
func BuildOverview(in Inputs) Overview {
	o := Overview{
		GeneratedAt: in.Now.UTC(),
		Projects:    []Project{},
		Stale:       map[string]StaleAnswer{},
		Attention:   []Attention{},
	}

	sonarCurrent := in.Status != nil && in.StatusState.State == source.OK
	dayDeploys := pickDeploys(in.DayDeploys, in.DayKnown, in.Day)
	lastDeploy := map[string]Deploy{}
	for _, d := range dayDeploys {
		lastDeploy[d.Project] = d // oldest first, so the newest wins
	}
	lhByKey := map[string]source.LighthouseProject{}
	if in.LHKnown {
		for _, p := range in.Lighthouse {
			lhByKey[p.Key()] = p
		}
	}
	detail := map[string]source.MonitorProject{}
	if in.Projects != nil {
		for _, p := range in.Projects.Projects {
			detail[p.Project] = p
		}
	}
	var names []string
	if in.Status != nil {
		for _, p := range in.Status.Projects {
			names = append(names, p.Project)
		}
	}
	o.Traffic = buildTraffic(source.HostsRange(in.Range), in.Traffic, names, hostLabels(in.Projects))
	tide := tideIdentities(in.Traffic, names)
	if in.Status != nil {
		for _, p := range in.Status.Projects {
			d, hasDetail := detail[p.Project]
			row := Project{
				Name:           p.Project,
				Infrastructure: isInfrastructure(p.Project, d.Group),
				State:          fromSonar(p.State),
				Version:        p.Version,
				Monitoring:     monitoring(p.Evidence),
				ResponseMs:     p.ResponseMs,
				Uptime30d:      p.Uptime30d,
				Uptime90d:      p.Uptime90d,
				Days:           p.Days,
			}
			if !sonarCurrent {
				row.LastKnown, row.State = row.State, Unknown
			}
			if d, ok := lastDeploy[p.Project]; ok {
				row.LastDeploy = &d
			}
			if lp, ok := lhByKey[p.Project]; ok {
				row.Lighthouse = &DeployState{State: lp.State, Mode: lp.DeployMode, Version: lp.DeployedVersion,
					DeployedAt: lp.DeployedAt, LastError: lp.LastError, LastErrorAt: lp.LastErrorAt}
			}
			if hasDetail {
				row.StateSince, row.StateSinceExact, row.Checks = d.StateSince, d.StateSinceExact, d.Checks
				row.Services = buildServices(d)
				if !sonarCurrent {
					for i := range row.Services {
						row.Services[i].State = Unknown
					}
				}
			}
			addDetail(&row, in)
			row.Tide = tide[p.Project]
			row.Traffic = projectTraffic(o.Traffic, p.Project)
			o.Projects = append(o.Projects, row)
		}
	}
	sort.Slice(o.Projects, func(i, j int) bool {
		a, b := o.Projects[i], o.Projects[j]
		if ra, rb := stateRank(a.State), stateRank(b.State); ra != rb {
			return ra < rb
		}
		return a.Name < b.Name
	})
	for _, p := range o.Projects {
		o.Totals.Total++
		switch p.State {
		case Healthy:
			o.Totals.Healthy++
		case Updating:
			o.Totals.Updating++
		case Degraded:
			o.Totals.Degraded++
		case Down:
			o.Totals.Down++
		default:
			o.Totals.Unknown++
		}
	}

	o.Host = buildHost(in)
	o.Host.DeploySource = "Sonar"
	if in.DeploysKnown {
		o.Host.DeploySource = "Lighthouse"
	}
	o.Infrastructure = buildInfra(o.Projects)
	o.Containers = buildContainers(in.Projects)
	if in.Databases != nil {
		o.Databases = in.Databases.Now
	}
	if in.Disk != nil {
		o.Disk = in.Disk.Now
	}
	o.Errors = buildErrors(in.ErrorCounts, in.ErrorGroups)
	if in.TideStatus != nil {
		o.TideVersion = in.TideStatus.Version
	}
	for k, v := range in.Stale {
		o.Stale[k] = v
	}
	if in.Blackbox != nil {
		b := in.Blackbox
		o.Logs = &LogsSummary{StoredBytes: b.StoredBytes, MaxBytes: b.MaxBytes, Oldest: b.Oldest, LagSeconds: b.LagSeconds,
			StreamsOpen: b.StreamsOpen, StreamsRefused: b.StreamsRefused, Gaps24h: b.Gaps24h, Version: b.Version}
	}
	o.Spark = buildSpark(in)
	o.Sources = sourceViews(in)
	o.Attention = buildAttention(in, o)
	o.Recovered = buildRecovered(in)
	return o
}

// NoteStale marks field as filled from an older answer when st is stale, keeping the oldest answer among its caches.
func NoteStale(stale map[string]StaleAnswer, field string, st source.Status) {
	if field == "" || st.State != source.Stale || st.LastOK == nil {
		return
	}
	if cur, ok := stale[field]; !ok || st.LastOK.Before(cur.Since) {
		stale[field] = StaleAnswer{Source: st.Name, Since: *st.LastOK}
	}
}

// sourceViews adds what each source reports about itself, judged only from its latest answers.
func sourceViews(in Inputs) []SourceView {
	var sonar, blackbox, tide []Attention
	sonarKnown := in.Status != nil && in.StatusState.State == source.OK
	if sonarKnown && !in.Status.Fresh {
		sonar = append(sonar, Attention{Level: "unknown", Title: "Sonar's measurements are out of date", Detail: "Every live state is unknown until its agent reports again.", Source: "Sonar", Link: "#/infrastructure"})
	}
	if in.Conditions != nil && in.CondCurrent {
		sonarKnown = true
		if in.Conditions.Fresh {
			for _, c := range in.Conditions.Conditions {
				if c.ID == "collector" {
					sonar = append(sonar, conditionAttention(c))
				}
			}
			for _, a := range in.Conditions.Attention {
				sonar = append(sonar, Attention{Level: "info", Title: "Sonar: " + a, Source: "Sonar", Link: "#/infrastructure"})
			}
		}
	}
	if in.Blackbox != nil && in.BlackboxCurrent {
		for _, a := range in.Blackbox.Attention {
			blackbox = append(blackbox, Attention{Level: "warn", Title: "Log collection: " + a, Source: "Blackbox", Link: "#/sources"})
		}
	}
	if in.TideStatus != nil && in.TideCurrent {
		for _, a := range in.TideStatus.Attention {
			tide = append(tide, tideAttention(a))
		}
	}
	reports := map[string]struct {
		known    bool
		warnings []Attention
	}{
		"sonar":    {sonarKnown, sonar},
		"blackbox": {in.Blackbox != nil && in.BlackboxCurrent, blackbox},
		"tide":     {in.TideStatus != nil && in.TideCurrent, tide},
	}
	merged := mergeSources(in.SourceStates)
	out := make([]SourceView, 0, len(merged))
	for _, s := range merged {
		v := SourceView{Status: s, Reported: "none", Warnings: []Attention{}}
		if r, ok := reports[s.ID]; ok {
			switch {
			case !r.known:
				v.Reported = "unknown"
			case len(r.warnings) > 0:
				v.Reported, v.Warnings = "problems", r.warnings
			default:
				v.Reported = "ok"
			}
		}
		out = append(out, v)
	}
	return out
}

// tideAttention is one line of Tide's attention list; a "sonar: " line is a label Tide couldn't use, like Sonar's own configuration warnings.
func tideAttention(line string) Attention {
	if w, ok := strings.CutPrefix(line, "sonar: "); ok {
		return Attention{Level: "info", Title: "Tide, project metadata from Sonar: " + w, Source: "Tide", Link: "#/sources"}
	}
	return Attention{Level: "warn", Title: "Tide: " + line, Source: "Tide", Link: "#/sources"}
}

// conditionAttention is one of Sonar's conditions on the attention list.
func conditionAttention(c source.Condition) Attention {
	since := c.Since
	level := "warn"
	if c.Level == "critical" {
		level = "down"
	}
	return Attention{Level: level, Title: c.Message, Source: "Sonar", At: &since, Link: "#/infrastructure"}
}

// monitoring names how Sonar judges a project: an outside check or its containers.
func monitoring(evidence string) string {
	if evidence == "checked" {
		return "outside check"
	}
	return "containers only"
}

// stateRank orders states worst first, for sorting.
func stateRank(h Health) int {
	switch h {
	case Down:
		return 0
	case Degraded:
		return 1
	case Unknown:
		return 2
	case Updating:
		return 3
	}
	return 4
}

// buildHost is the host's latest reading and history, with the range's deploys.
func buildHost(in Inputs) Host {
	h := Host{Range: in.Range, Points: []source.HostPoint{}, Network: []source.NetSeries{}}
	h.Deploys = pickDeploys(in.Deploys, in.DeploysKnown, in.History)
	if in.History == nil {
		return h
	}
	// Each range's answer is cached on its own, so the newest reading is taken: switching ranges doesn't show an older "now".
	n := in.History.Now
	if in.Day != nil && in.Day.Now != nil && (n == nil || in.Day.Now.ReadAt.After(n.ReadAt)) {
		n = in.Day.Now
	}
	if n != nil {
		h.Now = n
		if n.CPUPct != nil {
			h.CPU = &Reading{Pct: *n.CPUPct, At: n.ReadAt}
		}
		if n.MemoryTotal > 0 {
			h.Memory = &Reading{Pct: n.MemoryUsedPct, At: n.ReadAt}
		}
	}
	from, to := in.History.From, in.History.To
	h.From, h.To = &from, &to
	h.BucketSeconds = in.History.BucketSeconds
	if in.History.Points != nil {
		h.Points = in.History.Points
	}
	if in.History.Network != nil {
		h.Network = in.History.Network
	}
	return h
}

// addDetail attaches what Sonar and Blackbox report for one project.
func addDetail(row *Project, in Inputs) {
	name := row.Name
	if in.Disk != nil && in.Disk.Now != nil {
		for i := range in.Disk.Now.Projects {
			if in.Disk.Now.Projects[i].Project == name {
				row.Disk = &in.Disk.Now.Projects[i]
			}
		}
	}
	if in.Databases != nil && in.Databases.Now != nil {
		for _, d := range in.Databases.Now.Databases {
			if d.Project != nil && *d.Project == name {
				row.Databases = append(row.Databases, d)
			}
		}
	}
	if in.ErrorCounts != nil {
		row.Errors = &source.ErrorTotal{}
		for _, t := range in.ErrorCounts.Totals {
			if t.Project != nil && *t.Project == name {
				row.Errors = &t
			}
		}
	}
}

// buildContainers lists every container Sonar reports, by project and name.
func buildContainers(p *source.SonarProjects) []Container {
	if p == nil {
		return nil
	}
	out := []Container{}
	for _, proj := range p.Projects {
		for _, svc := range proj.Services {
			for _, c := range svc.Containers {
				out = append(out, Container{Project: proj.Project, Service: svc.Service, ContainerState: c})
			}
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Project != out[j].Project {
			return out[i].Project < out[j].Project
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// ErrorsFrom is Blackbox's counts for a range, without the repeated errors.
func ErrorsFrom(counts *source.ErrorCounts) *Errors { return buildErrors(counts, nil) }

// buildErrors is Blackbox's counts and repeated errors, nil without counts.
func buildErrors(counts *source.ErrorCounts, groups *source.ErrorGroups) *Errors {
	if counts == nil {
		return nil
	}
	e := &Errors{Bucket: counts.Bucket, Buckets: counts.Buckets, Totals: counts.Totals}
	if e.Buckets == nil {
		e.Buckets = []source.ErrorBucket{}
	}
	if e.Totals == nil {
		e.Totals = []source.ErrorTotal{}
	}
	if groups != nil {
		e.Groups, e.TotalGroups = groups.Groups, groups.TotalGroups
		if e.Groups == nil {
			e.Groups = []source.ErrorGroup{}
		}
	}
	return e
}

// buildInfra lists every infrastructure project with Sonar's state for it, or as not reported.
func buildInfra(projects []Project) []Infra {
	byName := map[string]Project{}
	for _, p := range projects {
		byName[p.Name] = p
	}
	names := append([]string{}, infrastructure...)
	for _, p := range projects {
		if p.Infrastructure && !slices.Contains(names, p.Name) {
			names = append(names, p.Name)
		}
	}
	out := make([]Infra, 0, len(names))
	for _, name := range names {
		i := Infra{Name: name, State: Unknown}
		if p, ok := byName[name]; ok {
			i.State, i.Version, i.Reported = p.State, p.Version, true
		}
		out = append(out, i)
	}
	return out
}

// sparkStates maps Sonar's word for Spark onto Vista's.
var sparkStates = map[string]Health{"ok": Healthy, "warning": Degraded, "critical": Down}

// buildSpark is Spark's state from Sonar's conditions, or unknown with why they can't be trusted.
func buildSpark(in Inputs) Spark {
	s := Spark{State: Unknown, Reasons: []string{}, Conditions: []source.Condition{}, Collectors: []source.Collector{}}
	c := in.Conditions
	if c != nil {
		if c.Conditions != nil {
			s.Conditions = c.Conditions
		}
		if c.Collectors != nil {
			s.Collectors = c.Collectors
		}
	}
	switch {
	case c == nil || !in.CondCurrent:
		s.Reasons = append(s.Reasons, "Sonar can't be read.")
	case !c.Fresh:
		s.Reasons = append(s.Reasons, "Sonar's measurements are out of date: its agent may be stopped.")
	default:
		if st, ok := sparkStates[c.State]; ok {
			s.State = st
		} else {
			s.Reasons = append(s.Reasons, "Sonar has no measurement of the server yet.")
		}
	}
	return s
}

// buildAttention lists what needs a look, most serious first.
func buildAttention(in Inputs, o Overview) []Attention {
	var out []Attention
	add := func(a Attention) { out = append(out, a) }

	for _, src := range o.Sources {
		switch src.State {
		case source.Unavailable:
			add(Attention{Level: "warn", Title: src.Name + " can't be read", Detail: src.Detail, Source: "Vista", Link: "#/sources"})
		case source.Stale:
			add(Attention{Level: "warn", Title: src.Name + " isn't answering; older data is shown", Detail: src.Detail, Source: "Vista", At: src.LastOK, Link: "#/sources"})
		}
	}
	for _, src := range o.Sources {
		out = append(out, src.Warnings...)
	}
	for _, p := range o.Projects {
		link := "#/projects/" + p.Name
		switch {
		case p.State == Down || p.State == Degraded:
			add(Attention{Level: string(p.State), Project: p.Name, Title: p.Name + " is " + string(p.State),
				Detail: "Sonar reports it " + string(p.State) + " (" + p.Monitoring + ").", Source: "Sonar", Link: link})
		case p.State == Unknown && p.LastKnown == "":
			add(Attention{Level: "unknown", Project: p.Name, Title: p.Name + "'s state is unknown",
				Detail: "Sonar has no current measurement for it.", Source: "Sonar", Link: link})
		}
	}
	failing := map[string]bool{}
	for _, r := range deployRuns(pickDeploys(in.DayDeploys, in.DayKnown, in.Day)) {
		if r.fixed != nil {
			continue // a later deploy worked: listed as recovered
		}
		last := r.failed[len(r.failed)-1]
		failing[last.Project] = true
		at := last.Started
		title := fmt.Sprintf("Deploy of %s %s", last.Project, last.Outcome)
		if n := len(r.failed); n > 1 {
			title += fmt.Sprintf(", the last of %d in a row", n)
		}
		add(Attention{Level: "warn", Project: last.Project, Title: title, Detail: deployDetail(last), Source: last.Source, At: &at,
			Link: failedDeploys(last.Project)})
	}
	if in.LHKnown {
		for _, p := range in.Lighthouse {
			if p.Kind == "publish" {
				continue
			}
			a := Attention{Project: p.Key(), Source: "Lighthouse", At: p.LastErrorAt, Link: "#/projects/" + p.Key()}
			if p.LastError != nil {
				a.Detail = clip(*p.LastError, 200)
			}
			switch p.State {
			case "broken":
				a.Level, a.Title = "warn", "Lighthouse reports "+p.Key()+" as broken"
			case "failing":
				if failing[p.Key()] {
					continue // its failed deploy is already listed
				}
				a.Level, a.Title = "warn", "Lighthouse reports "+p.Key()+"'s deploys failing"
			case "stopped":
				a.Level, a.Title, a.At = "info", p.Key()+" is stopped in Lighthouse", nil
			default:
				continue
			}
			add(a)
		}
	}
	if in.Conditions != nil && in.CondCurrent && in.Conditions.Fresh {
		for _, c := range in.Conditions.Conditions {
			if c.ID == "project" || c.ID == "collector" {
				continue // each project's own line says it; a collector is Sonar's own report
			}
			add(conditionAttention(c))
		}
	}
	if in.GapsKnown && len(in.Gaps24h) > 0 {
		add(Attention{Level: "info", Title: plural(len(in.Gaps24h), "possible log gap", "possible log gaps") + " in the last 24 hours",
			Detail: "Lines may be missing while these lasted.", Source: "Blackbox", Link: "#/activity?kind=log_gap"})
	}
	sort.SliceStable(out, func(i, j int) bool { return levelRank[out[i].Level] < levelRank[out[j].Level] })
	if out == nil {
		out = []Attention{}
	}
	return out
}

// failedDeploys is the Activity page with a project's failed deploys of the last 24 hours.
func failedDeploys(project string) string {
	return "#/activity?kind=deploy_failed&project=" + url.QueryEscape(project) + "&range=24h"
}

// deployRun is a project's failed deploys in a row, with the successful one that ended them.
type deployRun struct {
	failed []Deploy
	fixed  *Deploy // nil while no later deploy worked
}

// deployRuns groups failed deploys into runs, given deploys oldest first.
func deployRuns(deploys []Deploy) []deployRun {
	var out []deployRun
	open := map[string]int{}
	for _, d := range deploys {
		i, running := open[d.Project]
		switch {
		case d.Outcome != "ok" && running:
			out[i].failed = append(out[i].failed, d)
		case d.Outcome != "ok":
			open[d.Project] = len(out)
			out = append(out, deployRun{failed: []Deploy{d}})
		case running:
			out[i].fixed = &d
			delete(open, d.Project)
		}
	}
	return out
}

// buildRecovered lists the last 24 hours' failed deploys that a later one fixed and the incidents that ended, newest first.
func buildRecovered(in Inputs) []Attention {
	out := []Attention{}
	for _, r := range deployRuns(pickDeploys(in.DayDeploys, in.DayKnown, in.Day)) {
		if r.fixed == nil {
			continue
		}
		at := r.fixed.Started
		title := plural(len(r.failed), "failed deploy", "failed deploys") + " of " + r.fixed.Project + ", then deployed"
		if r.fixed.To != nil {
			title += " " + *r.fixed.To
		}
		out = append(out, Attention{Level: "info", Project: r.fixed.Project, Title: title, Detail: deployDetail(r.failed[len(r.failed)-1]),
			Source: r.fixed.Source, At: &at, Link: failedDeploys(r.fixed.Project)})
	}
	for _, i := range incidentsFrom(in.DayStates, in.Status, in.Now) {
		if i.Ongoing {
			continue
		}
		at := i.End
		out = append(out, Attention{Level: "info", Project: i.Project, Title: fmt.Sprintf("%s was %s for %s", i.Project, i.State, minutes(int(i.End.Sub(i.Start).Minutes()))),
			Detail: i.Detail, Source: "Sonar", At: &at, Link: "#/incidents?project=" + url.QueryEscape(i.Project)})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].At.After(*out[j].At) })
	return out
}

// mergeSources keeps each source's worst cache status, the most recently checked among equals.
func mergeSources(all []source.Status) []source.Status {
	rank := map[source.State]int{source.Unavailable: 0, source.Stale: 1, source.NotConnected: 2, source.OK: 3}
	byID := map[string]source.Status{}
	var order []string
	for _, s := range all {
		cur, seen := byID[s.ID]
		if !seen {
			order = append(order, s.ID)
			byID[s.ID] = s
			continue
		}
		if rank[s.State] < rank[cur.State] || rank[s.State] == rank[cur.State] && later(s.CheckedAt, cur.CheckedAt) {
			byID[s.ID] = s
		}
	}
	out := make([]source.Status, 0, len(order))
	for _, id := range order {
		out = append(out, byID[id])
	}
	return out
}

// later reports whether a is after b; a missing time is never later.
func later(a, b *time.Time) bool {
	return a != nil && (b == nil || a.After(*b))
}

// versionChange describes a deploy's change of version.
func versionChange(from, to *string) string {
	f, t := "an unknown version", "an unknown version"
	if from != nil {
		f = *from
	}
	if to != nil {
		t = *to
	}
	if from == nil && to != nil {
		return "First deploy, " + t + "."
	}
	return "From " + f + " to " + t + "."
}

// plural is n with the singular or plural noun.
func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}
