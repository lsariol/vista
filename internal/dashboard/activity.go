package dashboard

import (
	"fmt"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// Event is one entry on the Activity timeline.
type Event struct {
	At        time.Time  `json:"at"`
	End       *time.Time `json:"end,omitempty"`
	Kind      string     `json:"kind"` // deploy, deploy_failed, state, log_gap
	Project   string     `json:"project,omitempty"`
	Container string     `json:"container,omitempty"` // a log gap's container, whose project may not be known
	Title     string     `json:"title"`
	Detail    string     `json:"detail,omitempty"`
	Source    string     `json:"source"`
	Version   *string    `json:"version,omitempty"`
	DeployID  int64      `json:"deploy_id,omitempty"` // Lighthouse's id, for its steps
	Link      string     `json:"link,omitempty"`
}

// Activity is the timeline page.
type Activity struct {
	GeneratedAt time.Time       `json:"generated_at"`
	Range       string          `json:"range"`
	Events      []Event         `json:"events"`
	Projects    []string        `json:"projects"` // every project with an event, for the filter
	Errors      *Errors         `json:"errors"`   // nil when Blackbox can't be read
	Notes       []string        `json:"notes"`
	Sources     []source.Status `json:"sources"`
}

// ActivityInputs are the answers the timeline is built from.
type ActivityInputs struct {
	Now          time.Time
	Range        string
	History      *source.SonarHost
	Deploys      []source.LighthouseDeployment
	DeploysKnown bool
	Gaps         []source.LogGap
	States       *source.SonarStates
	ErrorCounts  *source.ErrorCounts
	Projects     *source.SonarProjects // which project each container belongs to
	SourceStates []source.Status
}

// BuildActivity assembles the timeline, newest first.
func BuildActivity(in ActivityInputs) Activity {
	a := Activity{GeneratedAt: in.Now.UTC(), Range: in.Range, Events: []Event{}, Sources: mergeSources(in.SourceStates),
		Notes: []string{
			"Health changes are Sonar's: each stretch a project was down or degraded, with what wasn't up.",
			"Error counts are Blackbox's warn and error lines. Container restarts are counted on each container, on its project's page.",
			"Events close together are leads to investigate, not proof that one caused the other.",
		}}

	if in.DeploysKnown {
		a.Notes = append([]string{"Deploys are Lighthouse's records."}, a.Notes...)
	} else {
		a.Notes = append([]string{"Deploys are the container swaps Sonar saw: Lighthouse can't be read. Its deploy lines are in the Logs page."}, a.Notes...)
	}
	for _, d := range pickDeploys(in.Deploys, in.DeploysKnown, in.History) {
		e := Event{At: d.Started, Project: d.Project, Source: d.Source, Version: d.To, DeployID: d.ID,
			Link: logsLink(d.Project, d.Started.Add(-5*time.Minute), d.Ended.Add(10*time.Minute))}
		end := d.Ended
		e.End = &end
		if d.Outcome == "ok" {
			e.Kind = "deploy"
			e.Title = d.Project + " deployed"
			if d.To != nil {
				e.Title += " " + *d.To
			}
		} else {
			e.Kind = "deploy_failed"
			e.Title = d.Project + " deploy " + d.Outcome
		}
		e.Detail = strings.TrimSpace(deployDetail(d) + fmt.Sprintf(" Took %d s.", d.Seconds))
		a.Events = append(a.Events, e)
	}

	a.Errors = buildErrors(in.ErrorCounts, nil)
	if in.States != nil {
		for _, p := range in.States.Projects {
			for _, sp := range p.Spans {
				if sp.State != "down" && sp.State != "degraded" {
					continue
				}
				end := sp.End
				a.Events = append(a.Events, Event{At: sp.Start, End: &end, Kind: "state", Project: p.Project,
					Title: p.Project + " " + sp.State, Detail: spanDetail(sp), Source: "Sonar",
					Link: logsLink(p.Project, sp.Start.Add(-5*time.Minute), sp.End.Add(5*time.Minute))})
			}
		}
	}

	owner := map[string]string{}
	for _, c := range buildContainers(in.Projects) {
		owner[c.Name] = c.Project
	}
	for _, g := range in.Gaps {
		e := Event{At: g.From, Kind: "log_gap", Title: "Possible log gap: " + gapKind(g.Kind), Detail: g.Detail, Source: "Blackbox"}
		if g.Container != nil {
			e.Container, e.Project = *g.Container, owner[*g.Container]
			e.Title += " (" + *g.Container + ")"
		}
		to := g.To
		e.End = &to
		a.Events = append(a.Events, e)
	}

	sort.SliceStable(a.Events, func(i, j int) bool { return a.Events[i].At.After(a.Events[j].At) })
	seen := map[string]bool{}
	a.Projects = []string{}
	for _, e := range a.Events {
		if e.Project != "" && !seen[e.Project] {
			seen[e.Project] = true
			a.Projects = append(a.Projects, e.Project)
		}
	}
	sort.Strings(a.Projects)
	return a
}

// logsLink is the Logs page for a project between two times, in UTC and escaped.
func logsLink(project string, from, to time.Time) string {
	q := url.Values{"project": {project}, "from": {from.UTC().Format(time.RFC3339)}, "to": {to.UTC().Format(time.RFC3339)}}
	return "#/logs?" + q.Encode()
}

// spanDetail says how long a span lasted and what wasn't up during it.
func spanDetail(sp source.StateSpan) string {
	parts := []string{"For " + minutes(int(sp.End.Sub(sp.Start).Minutes())) + "."}
	for _, c := range sp.Services {
		parts = append(parts, fmt.Sprintf("Service %s %s for %s.", c.Service, c.State, minutes(c.Minutes)))
	}
	for _, c := range sp.Checks {
		t := fmt.Sprintf("Check of %s: %d failed, %d slow", c.URL, c.Failures, c.Slow)
		if sl := c.Slowest; sl != nil {
			phase, ms := sl.Mostly()
			t += fmt.Sprintf(", slowest %s (%s %s)", millis(sl.Ms), millis(ms), phase)
		}
		if c.LastError != nil && *c.LastError != "" {
			t += ", last error: " + clip(*c.LastError, 160)
		}
		parts = append(parts, strings.TrimSuffix(t, ".")+".")
	}
	return strings.Join(parts, " ")
}

// millis is a duration given in milliseconds, in words.
func millis(ms int) string {
	if ms < 1000 {
		return fmt.Sprintf("%d ms", ms)
	}
	return fmt.Sprintf("%.1f s", float64(ms)/1000)
}

// minutes is a number of minutes in words.
func minutes(m int) string {
	switch {
	case m < 1:
		return "under a minute"
	case m < 90:
		return plural(m, "minute", "minutes")
	case m < 48*60:
		return fmt.Sprintf("%.1f hours", float64(m)/60)
	}
	return fmt.Sprintf("%.1f days", float64(m)/1440)
}

// gapKind describes a kind of Blackbox gap in words.
func gapKind(k string) string {
	switch k {
	case "container_removed":
		return "container removed before it was read"
	case "collector_down":
		return "collector wasn't running"
	case "log_damaged":
		return "Docker's log file was damaged"
	}
	return strings.ReplaceAll(k, "_", " ")
}

// IncidentDay is one day a project was down or degraded.
type IncidentDay struct {
	Project         string   `json:"project"`
	Date            string   `json:"date"`
	State           Health   `json:"state"`
	DownMinutes     int      `json:"down_minutes"`
	DegradedMinutes int      `json:"degraded_minutes"`
	CoveragePct     float64  `json:"coverage_pct"`
	UptimePct       *float64 `json:"uptime_pct"`
}

// Incident is one stretch a project was down or degraded, from Sonar's spans.
type Incident struct {
	Project string    `json:"project"`
	State   Health    `json:"state"`
	Start   time.Time `json:"start"`
	End     time.Time `json:"end"`
	Detail  string    `json:"detail"`
	Ongoing bool      `json:"ongoing"` // Sonar reports the project in this state now
	Over    bool      `json:"over"`    // Sonar reported it operational again; neither when it isn't known
	Group   int       `json:"group"`   // from 1: incidents of different projects that began within two minutes of each other share it
}

// Availability is one project's uptime.
type Availability struct {
	Project    string        `json:"project"`
	Monitoring string        `json:"monitoring"`
	Uptime30d  source.Uptime `json:"uptime_30d"`
	Uptime90d  source.Uptime `json:"uptime_90d"`
}

// Incidents is the Incidents page.
type Incidents struct {
	GeneratedAt  time.Time       `json:"generated_at"`
	Incidents    []Incident      `json:"incidents"` // nil when Sonar's spans can't be read
	Days         []IncidentDay   `json:"days"`
	Availability []Availability  `json:"availability"`
	Overall      *source.Uptime  `json:"overall_30d"`
	Notes        []string        `json:"notes"`
	Sources      []source.Status `json:"sources"`
}

// ongoingWithin is how recently a span must end to still be going on: Sonar writes its minutes a little late.
const ongoingWithin = 10 * time.Minute

// groupWithin is how close together incidents must begin to be shown as one group.
const groupWithin = 2 * time.Minute

// incidentsFrom is every down or degraded span, newest first, marked ongoing or over as far as Sonar's answers show.
// st is Sonar's current status, or nil when there is none.
func incidentsFrom(spans *source.SonarStates, st *source.SonarStatus, now time.Time) []Incident {
	out := []Incident{}
	if spans == nil {
		return out
	}
	state := map[string]Health{}
	if st != nil && st.Fresh {
		for _, p := range st.Projects {
			state[p.Project] = fromSonar(p.State)
		}
	}
	for _, p := range spans.Projects {
		// Spans are oldest first. A worse or unknown stretch, or a deploy, isn't a recovery.
		over, latest := state[p.Project] == Healthy, true
		for i := len(p.Spans) - 1; i >= 0; i-- {
			sp := p.Spans[i]
			if sp.State == "operational" {
				over = true
			}
			if sp.State != "down" && sp.State != "degraded" {
				continue
			}
			h := fromSonar(sp.State)
			out = append(out, Incident{Project: p.Project, State: h, Start: sp.Start, End: sp.End, Detail: spanDetail(sp), Over: over,
				Ongoing: latest && !over && state[p.Project] == h && now.Sub(sp.End) < ongoingWithin})
			latest = false
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Start.After(out[j].Start) })
	for i := range out {
		out[i].Group = i + 1
		if i > 0 && out[i].Project != out[i-1].Project && out[i-1].Start.Sub(out[i].Start) <= groupWithin {
			out[i].Group = out[i-1].Group
		}
	}
	return out
}

// BuildIncidents lists the days with downtime or degradation, newest first.
func BuildIncidents(now time.Time, st *source.SonarStatus, spans *source.SonarStates, states []source.Status) Incidents {
	inc := Incidents{GeneratedAt: now.UTC(), Days: []IncidentDay{}, Availability: []Availability{}, Sources: mergeSources(states),
		Notes: []string{
			"Incidents are Sonar's state changes over 30 days, with when each began and ended; days with trouble go back 90 days.",
			"Degraded and deploy minutes count as available. Unobserved time is left out of uptime and shown as coverage instead.",
			"Incidents that began together are shown together: a shared cause is likely, such as Sonar's own connection, but not proven.",
		}}
	if spans != nil {
		var current *source.SonarStatus
		if len(states) == 0 || states[0].State == source.OK {
			current = st
		}
		inc.Incidents = incidentsFrom(spans, current, now)
	}
	if st == nil {
		return inc
	}
	overall := st.Overall.Uptime30d
	inc.Overall = &overall
	for _, p := range st.Projects {
		inc.Availability = append(inc.Availability, Availability{Project: p.Project, Monitoring: monitoring(p.Evidence), Uptime30d: p.Uptime30d, Uptime90d: p.Uptime90d})
		for _, d := range p.Days {
			if d.DownMinutes == 0 && d.DegradedMinutes == 0 {
				continue
			}
			state := Degraded
			if d.DownMinutes > 0 {
				state = Down
			}
			inc.Days = append(inc.Days, IncidentDay{Project: p.Project, Date: d.Date, State: state, DownMinutes: d.DownMinutes,
				DegradedMinutes: d.DegradedMinutes, CoveragePct: d.CoveragePct, UptimePct: d.UptimePct})
		}
	}
	sort.SliceStable(inc.Days, func(i, j int) bool {
		if inc.Days[i].Date != inc.Days[j].Date {
			return inc.Days[i].Date > inc.Days[j].Date
		}
		return inc.Days[i].Project < inc.Days[j].Project
	})
	return inc
}
