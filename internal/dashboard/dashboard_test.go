package dashboard

import (
	"strings"
	"testing"
	"time"

	"github.com/lsariol/vista/internal/source"
)

var now = time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)

// str returns a pointer to s.
func str(s string) *string { return &s }

// status is a fresh Sonar answer with projects.
func status(projects ...source.SonarProject) *source.SonarStatus {
	return &source.SonarStatus{Fresh: true, Projects: projects}
}

// ok is a source that answered.
func ok(id string) source.Status { return source.Status{ID: id, Name: id, State: source.OK} }

// TestProjectsSortWorstFirstAndCount sorts projects worst first and counts each state.
func TestProjectsSortWorstFirstAndCount(t *testing.T) {
	o := BuildOverview(Inputs{Now: now, Range: "1h", StatusState: ok("sonar"),
		Status: status(
			source.SonarProject{Project: "lys", State: "operational", Evidence: "checked"},
			source.SonarProject{Project: "dibs", State: "down", Evidence: "container"},
			source.SonarProject{Project: "cove", State: "degraded"},
			source.SonarProject{Project: "plop", State: "updating"},
		)})
	var names []string
	for _, p := range o.Projects {
		names = append(names, p.Name)
	}
	if got := strings.Join(names, ","); got != "dibs,cove,plop,lys" {
		t.Errorf("order = %s", got)
	}
	if o.Totals != (Totals{Total: 4, Healthy: 1, Updating: 1, Degraded: 1, Down: 1}) {
		t.Errorf("totals = %+v", o.Totals)
	}
	if o.Projects[0].Monitoring != "containers only" || o.Projects[3].Monitoring != "outside check" {
		t.Errorf("monitoring: %q, %q", o.Projects[0].Monitoring, o.Projects[3].Monitoring)
	}
	if o.Spark.State != Unknown {
		t.Errorf("Vista doesn't judge Spark's state itself, got %s", o.Spark.State)
	}
	if len(o.Attention) < 2 || o.Attention[0].Level != "down" || o.Attention[0].Project != "dibs" {
		t.Errorf("attention = %+v", o.Attention)
	}
}

// TestStaleSonarMakesEveryStateUnknown shows every state as unknown, with the last known, while Sonar is stale.
func TestStaleSonarMakesEveryStateUnknown(t *testing.T) {
	stale := source.Status{ID: "sonar", Name: "Sonar", State: source.Stale, Detail: "Sonar can't be reached"}
	o := BuildOverview(Inputs{Now: now, StatusState: stale, SourceStates: []source.Status{stale},
		Status: status(source.SonarProject{Project: "lys", State: "operational"})})
	p := o.Projects[0]
	if p.State != Unknown || p.LastKnown != Healthy {
		t.Errorf("project = %s, last known %s", p.State, p.LastKnown)
	}
	if o.Spark.State != Unknown {
		t.Errorf("spark = %s", o.Spark.State)
	}
	if o.Totals.Healthy != 0 || o.Totals.Unknown != 1 {
		t.Errorf("totals = %+v", o.Totals)
	}
	found := false
	for _, a := range o.Attention {
		if strings.Contains(a.Title, "Sonar isn't answering") {
			found = true
		}
	}
	if !found {
		t.Errorf("no attention item for stale Sonar: %+v", o.Attention)
	}
}

// TestNoSonarIsUnknownNotHealthy shows Spark as unknown without Sonar.
func TestNoSonarIsUnknownNotHealthy(t *testing.T) {
	o := BuildOverview(Inputs{Now: now, StatusState: source.Status{ID: "sonar", State: source.NotConnected}})
	if o.Spark.State != Unknown {
		t.Errorf("spark = %s", o.Spark.State)
	}
	if len(o.Projects) != 0 || o.Host.CPU != nil {
		t.Errorf("projects %v, cpu %v", o.Projects, o.Host.CPU)
	}
}

// TestFreshFalseIsUnknown shows states as unknown when Sonar's measurements are out of date.
func TestFreshFalseIsUnknown(t *testing.T) {
	st := status()
	st.Fresh = false
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: st})
	if o.Spark.State != Unknown {
		t.Errorf("spark = %s", o.Spark.State)
	}
}

// TestInfrastructureNotReportedIsUnknown lists infrastructure Sonar leaves out as unknown.
func TestInfrastructureNotReportedIsUnknown(t *testing.T) {
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"),
		Status: status(source.SonarProject{Project: "cove", State: "down", Version: str("v1.4.0")})})
	by := map[string]Infra{}
	for _, i := range o.Infrastructure {
		by[i.Name] = i
	}
	if len(o.Infrastructure) != len(infrastructure) {
		t.Fatalf("infrastructure = %+v", o.Infrastructure)
	}
	if c := by["cove"]; !c.Reported || c.State != Down || *c.Version != "v1.4.0" {
		t.Errorf("cove = %+v", c)
	}
	if s := by["sparkdb"]; s.Reported || s.State != Unknown {
		t.Errorf("sparkdb = %+v", s)
	}
}

// TestHostNowIsSonarsReading shows the host's latest reading as Sonar gave it.
func TestHostNowIsSonarsReading(t *testing.T) {
	cpu := 12.0
	read := now.Add(-30 * time.Second)
	host := &source.SonarHost{Now: &source.HostNow{ReadAt: read, CPUPct: &cpu, MemoryTotal: 100, MemoryUsedPct: 40, Load1: 0.7},
		Points: []source.HostPoint{{T: now.Add(-time.Minute)}}}
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), History: host})
	if o.Host.CPU == nil || o.Host.CPU.Pct != 12 || !o.Host.CPU.At.Equal(read) || o.Host.Memory.Pct != 40 {
		t.Errorf("cpu = %+v, memory = %+v", o.Host.CPU, o.Host.Memory)
	}
	if o.Host.Now == nil || o.Host.Now.Load1 != 0.7 || o.Host.Network == nil {
		t.Errorf("now = %+v, network = %v", o.Host.Now, o.Host.Network)
	}
	// The day's answer, cached apart, may hold a newer reading: the newest is "now", whatever the range.
	newer := 30.0
	day := &source.SonarHost{Now: &source.HostNow{ReadAt: now.Add(-5 * time.Second), CPUPct: &newer, MemoryTotal: 100}}
	o = BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), History: host, Day: day})
	if o.Host.CPU == nil || o.Host.CPU.Pct != 30 || len(o.Host.Points) != 1 {
		t.Errorf("with a newer reading for the day: cpu %+v, points %d", o.Host.CPU, len(o.Host.Points))
	}
	o = BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), History: day, Day: host})
	if o.Host.CPU == nil || o.Host.CPU.Pct != 30 {
		t.Errorf("an older day's reading replaced a newer one: %+v", o.Host.CPU)
	}
	o = BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status()})
	if o.Host.CPU != nil || o.Host.Now != nil {
		t.Errorf("without Sonar's host: %+v", o.Host)
	}
}

// TestSparkStateIsSonarsConditions takes Spark's state from Sonar's conditions.
func TestSparkStateIsSonarsConditions(t *testing.T) {
	cond := func(state string, fresh bool) *source.SonarConditions {
		return &source.SonarConditions{State: state, Fresh: fresh, Conditions: []source.Condition{
			{ID: "disk", Level: "critical", Message: "The disk is 97% full", Since: now.Add(-time.Hour)},
			{ID: "project", Subject: str("cove"), Level: "warning", Message: "cove is degraded", Since: now},
		}}
	}
	for _, c := range []struct {
		state   string
		fresh   bool
		current bool
		want    Health
	}{
		{"ok", true, true, Healthy}, {"warning", true, true, Degraded}, {"critical", true, true, Down},
		{"unknown", true, true, Unknown}, {"ok", false, true, Unknown}, {"ok", true, false, Unknown},
	} {
		o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), Conditions: cond(c.state, c.fresh), CondCurrent: c.current})
		if o.Spark.State != c.want {
			t.Errorf("%s fresh=%v current=%v: spark = %s, want %s", c.state, c.fresh, c.current, o.Spark.State, c.want)
		}
		if c.want == Unknown && len(o.Spark.Reasons) == 0 {
			t.Errorf("%s: unknown without a reason", c.state)
		}
		if c.want == Down {
			if len(o.Attention) != 1 || o.Attention[0].Level != "down" || o.Attention[0].Title != "The disk is 97% full" {
				t.Errorf("attention = %+v", o.Attention)
			}
		}
	}
}

// TestDetailAttachesToEachProject attaches Sonar's and Blackbox's detail to the right project.
func TestDetailAttachesToEachProject(t *testing.T) {
	infra, app := "infrastructure", "app"
	data := int64(42)
	in := Inputs{Now: now, Range: "1h", StatusState: ok("sonar"),
		Status: status(source.SonarProject{Project: "lys", State: "operational"}, source.SonarProject{Project: "vault", State: "operational"},
			source.SonarProject{Project: "sonar", State: "operational"}),
		Projects: &source.SonarProjects{Fresh: true, Projects: []source.MonitorProject{
			{Project: "vault", Group: &infra, Services: []source.MonitorService{{Service: "vault", Containers: []source.ContainerState{{Name: "vault", State: "running"}}}}},
			{Project: "sonar", Group: &app},
			{Project: "lys", StateSince: &now, Services: []source.MonitorService{{Service: "lys", Containers: []source.ContainerState{{Name: "lys", State: "running", RestartCount: 3}}}}},
		}},
		Disk:      &source.SonarDisk{Now: &source.DiskUseNow{Projects: []source.ProjectDiskUse{{Project: "lys", DataBytes: &data}}}},
		Databases: &source.SonarDatabases{Now: &source.DatabaseServer{Databases: []source.DatabaseNow{{Name: "lys_db", Project: str("lys")}, {Name: "AdminDB"}}}},
		Traffic: &source.TideEnvelope[source.TideHosts]{Data: source.TideHosts{
			Buckets:  []source.TideHostBucket{{Hours: 1, EdgeHours: 1}},
			Hosts:    []source.TideHostTraffic{{Host: "lys.mobasity.com", Project: str("lys"), Edge: &source.TideHostEdge{Requests: 9}, Trend: []source.TideHostPoint{{EdgeRequests: ptr(int64(9))}}}},
			Projects: []source.TideHostProject{{ID: "lys", Name: "Lys", Hosts: []string{"lys.mobasity.com"}}}}},
		ErrorCounts: &source.ErrorCounts{Totals: []source.ErrorTotal{{Project: str("lys"), Errors: 4}}},
	}
	o := BuildOverview(in)
	by := map[string]Project{}
	for _, p := range o.Projects {
		by[p.Name] = p
	}
	lys := by["lys"]
	if lys.Disk == nil || *lys.Disk.DataBytes != 42 || len(lys.Databases) != 1 || len(lys.Traffic) != 1 || lys.Traffic[0].EdgeTrend != nil ||
		lys.Errors == nil || lys.Errors.Errors != 4 || lys.StateSince == nil {
		t.Errorf("lys = %+v", lys)
	}
	if e := by["vault"].Errors; e == nil || e.Errors != 0 {
		t.Errorf("a project without errors should count zero once Blackbox answers: %+v", e)
	}
	if o.Traffic == nil || o.Traffic.Range != "24h" || len(o.Traffic.Hosts) != 1 || len(o.Traffic.Hosts[0].EdgeTrend) != 1 {
		t.Errorf("the Overview keeps each host's trend: %+v", o.Traffic)
	}
	if !by["vault"].Infrastructure || by["sonar"].Infrastructure {
		t.Errorf("Sonar's group decides: vault %v, sonar %v", by["vault"].Infrastructure, by["sonar"].Infrastructure)
	}
	if len(o.Containers) != 2 || o.Containers[0].Project != "lys" || o.Containers[0].RestartCount != 3 {
		t.Errorf("containers = %+v", o.Containers)
	}
	var infraNames []string
	for _, i := range o.Infrastructure {
		infraNames = append(infraNames, i.Name)
	}
	if got := strings.Join(infraNames, ","); got != "sparkdb,cove,lighthouse,cloudflared,sonar,blackbox,vault" {
		t.Errorf("infrastructure = %s", got)
	}
	if o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status()}); o.Containers != nil || o.Errors != nil {
		t.Errorf("without Sonar's detail or Blackbox: containers %v, errors %v", o.Containers, o.Errors)
	}
}

// TestStateChangesOnTheTimelineAndIncidents puts down and degraded spans on Activity and Incidents.
func TestStateChangesOnTheTimelineAndIncidents(t *testing.T) {
	spans := &source.SonarStates{Projects: []source.ProjectStates{{Project: "lys", Spans: []source.StateSpan{
		{State: "operational", Start: now.Add(-3 * time.Hour), End: now.Add(-2 * time.Hour)},
		{State: "down", Start: now.Add(-2 * time.Hour), End: now.Add(-90 * time.Minute),
			Services: []source.SpanCause{{Service: "lys", State: "down", Minutes: 30}},
			Checks: []source.CheckCause{{URL: "https://lys.mobasity.com", Failures: 6, Slow: 2, LastError: str("timeout"),
				Slowest: &source.SlowestCheck{Ms: 2600, DNSMs: 20, ConnectMs: 2400, TLSMs: 90, WaitMs: 80, ReadMs: 10}}}},
		{State: "operational", Start: now.Add(-90 * time.Minute), End: now},
	}}}}
	a := BuildActivity(ActivityInputs{Now: now, Range: "24h", States: spans,
		ErrorCounts: &source.ErrorCounts{Bucket: "hour", Buckets: []source.ErrorBucket{{Start: now, Project: str("lys"), Errors: 2}}}})
	if len(a.Events) != 1 || a.Events[0].Kind != "state" || a.Events[0].Title != "lys down" {
		t.Fatalf("events = %+v", a.Events)
	}
	for _, want := range []string{"30 minutes", "Service lys down", "6 failed", "slowest 2.6 s (2.4 s connecting)", "timeout"} {
		if !strings.Contains(a.Events[0].Detail, want) {
			t.Errorf("detail %q lacks %q", a.Events[0].Detail, want)
		}
	}
	if a.Errors == nil || len(a.Errors.Buckets) != 1 {
		t.Errorf("errors = %+v", a.Errors)
	}
	inc := BuildIncidents(now, nil, spans, nil)
	if len(inc.Incidents) != 1 || inc.Incidents[0].State != Down || !inc.Incidents[0].End.Equal(now.Add(-90*time.Minute)) {
		t.Errorf("incidents = %+v", inc.Incidents)
	}
}

// TestFailedDeployNeedsAttention lists a project's failed deploys as one item until a later one works, then as recovered.
func TestFailedDeployNeedsAttention(t *testing.T) {
	up := func(ago time.Duration, to, outcome string) source.SonarUpdate {
		return source.SonarUpdate{Project: "lys", Started: now.Add(-ago), To: str(to), Outcome: outcome}
	}
	build := func(updates ...source.SonarUpdate) Overview {
		return BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(source.SonarProject{Project: "lys", State: "operational"}),
			Day: &source.SonarHost{Updates: updates}})
	}
	o := build(up(3*time.Hour, "v1.0.0", "ok"), up(2*time.Hour, "v1.1.0", "failed"), up(time.Hour, "v1.1.1", "failed"))
	if len(o.Attention) != 1 || o.Attention[0].Title != "Deploy of lys failed, the last of 2 in a row" || len(o.Recovered) != 0 {
		t.Errorf("still failing: attention %+v, recovered %+v", o.Attention, o.Recovered)
	}
	if l := o.Attention[0].Link; l != "#/activity?kind=deploy_failed&project=lys&range=24h" {
		t.Errorf("link = %s", l)
	}
	o = build(up(2*time.Hour, "v1.1.0", "failed"), up(30*time.Minute, "v1.1.1", "ok"))
	if len(o.Attention) != 0 || len(o.Recovered) != 1 || o.Recovered[0].Title != "1 failed deploy of lys, then deployed v1.1.1" {
		t.Errorf("fixed: attention %+v, recovered %+v", o.Attention, o.Recovered)
	}
}

// TestIncidentsOngoingAndTogether marks what's still going on and groups incidents of different projects that began together.
func TestIncidentsOngoingAndTogether(t *testing.T) {
	span := func(state string, from, to time.Duration) source.StateSpan {
		return source.StateSpan{State: state, Start: now.Add(-from), End: now.Add(-to)}
	}
	spans := &source.SonarStates{Projects: []source.ProjectStates{
		{Project: "dibs", Spans: []source.StateSpan{span("down", 5*time.Hour, 4*time.Hour), span("operational", 4*time.Hour, 20*time.Minute), span("down", 20*time.Minute, time.Minute)}},
		{Project: "lys", Spans: []source.StateSpan{span("down", 5*time.Hour+time.Minute, 4*time.Hour)}},
		{Project: "plop", Spans: []source.StateSpan{span("degraded", time.Hour, 2*time.Minute)}},
	}}
	st := status(source.SonarProject{Project: "dibs", State: "down"}, source.SonarProject{Project: "lys", State: "operational"}, source.SonarProject{Project: "plop", State: "operational"})
	inc := BuildIncidents(now, st, spans, nil).Incidents
	if len(inc) != 4 || !inc[0].Ongoing || inc[1].Ongoing || inc[2].Ongoing || inc[3].Ongoing {
		t.Fatalf("incidents = %+v", inc)
	}
	if inc[0].Over || !inc[1].Over || !inc[2].Over || !inc[3].Over {
		t.Errorf("over = %v %v %v %v", inc[0].Over, inc[1].Over, inc[2].Over, inc[3].Over)
	}
	if inc[0].Group == 0 || inc[2].Group != inc[3].Group || inc[0].Group == inc[1].Group || inc[1].Group == inc[2].Group {
		t.Errorf("groups = %d %d %d %d", inc[0].Group, inc[1].Group, inc[2].Group, inc[3].Group)
	}
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: st, DayStates: spans})
	if len(o.Recovered) != 3 || o.Recovered[0].Title != "plop was degraded for 58 minutes" {
		t.Errorf("recovered = %+v", o.Recovered)
	}
}

// TestOnlyOperationalIsRecovered lists trouble as recovered only once Sonar reported the project operational again.
func TestOnlyOperationalIsRecovered(t *testing.T) {
	span := func(state string, from, to time.Duration) source.StateSpan {
		return source.StateSpan{State: state, Start: now.Add(-from), End: now.Add(-to)}
	}
	worse := []source.StateSpan{span("degraded", 40*time.Minute, 20*time.Minute), span("down", 20*time.Minute, time.Minute)}
	for name, c := range map[string]struct {
		spans       []source.StateSpan
		now         string
		stale       bool
		ongoing     string // the states still going on, newest first
		over, total int
	}{
		"degraded, then down":            {spans: worse, now: "down", ongoing: "down", total: 2},
		"an outage of Sonar follows":     {spans: append(worse[:2:2], span("unknown", time.Minute, 0)), now: "unknown", total: 2},
		"Sonar's status is old":          {spans: worse, now: "operational", stale: true, total: 2},
		"operational now":                {spans: worse, now: "operational", over: 2, total: 2},
		"a deploy isn't a recovery":      {spans: append(worse[:2:2], span("updating", time.Minute, 0)), now: "updating", total: 2},
		"down again after a short break": {spans: []source.StateSpan{span("down", 20*time.Minute, 8*time.Minute), span("operational", 8*time.Minute, 5*time.Minute), span("down", 5*time.Minute, 0)}, now: "down", ongoing: "down", over: 1, total: 2},
	} {
		st, state := status(source.SonarProject{Project: "lys", State: c.now}), ok("sonar")
		if c.stale {
			state.State = source.Stale
		}
		spans := &source.SonarStates{Projects: []source.ProjectStates{{Project: "lys", Spans: c.spans}}}
		inc := BuildIncidents(now, st, spans, []source.Status{state}).Incidents
		over, ongoing := 0, []string{}
		for _, i := range inc {
			if i.Over {
				over++
			}
			if i.Ongoing {
				ongoing = append(ongoing, string(i.State))
			}
		}
		if len(inc) != c.total || over != c.over || strings.Join(ongoing, " ") != c.ongoing {
			t.Errorf("%s: %d incidents, %d over, ongoing %v", name, len(inc), over, ongoing)
		}
		if o := BuildOverview(Inputs{Now: now, StatusState: state, Status: st, DayStates: spans}); len(o.Recovered) != c.over {
			t.Errorf("%s: recovered = %+v", name, o.Recovered)
		}
	}
}

// TestServicesCarryTheirLabels gives each project its services' hostnames and policies, with states unknown while Sonar is stale.
func TestServicesCarryTheirLabels(t *testing.T) {
	in := Inputs{Now: now, StatusState: ok("sonar"), Status: status(source.SonarProject{Project: "vista", State: "operational"}),
		Projects: &source.SonarProjects{Projects: []source.MonitorProject{{Project: "vista", Services: []source.MonitorService{
			{Service: "vista", State: "operational", Counted: true, PublicURL: str("https://vista.test"), Analytics: str("operational-only")}}}}}}
	s := BuildOverview(in).Projects[0].Services
	if len(s) != 1 || s[0].State != Healthy || len(s[0].Hosts) != 1 || s[0].Hosts[0] != "vista.test" || *s[0].Analytics != "operational-only" {
		t.Errorf("services = %+v", s)
	}
	in.StatusState.State = source.Stale
	if s := BuildOverview(in).Projects[0].Services; s[0].State != Unknown {
		t.Errorf("a stale Sonar's service state is still shown: %+v", s)
	}
}

// TestDeploysPreferLighthouse uses Lighthouse's deploys over Sonar's swaps when it answers.
func TestDeploysPreferLighthouse(t *testing.T) {
	sonarDay := &source.SonarHost{Updates: []source.SonarUpdate{{Project: "lys", Started: now.Add(-time.Hour), Outcome: "ok"}}}
	lh := []source.LighthouseDeployment{
		{ID: 2, Project: "lys", Version: str("v1.1.0"), Status: "rolled_back", FailedStep: str("health"), StartedAt: now.Add(-20 * time.Minute), FinishedAt: now.Add(-18 * time.Minute)},
		{ID: 1, Project: "lys", SHA: str("abcdef0123"), Status: "succeeded", StartedAt: now.Add(-2 * time.Hour), FinishedAt: now.Add(-2 * time.Hour).Add(time.Minute)},
	}
	got := pickDeploys(lh, true, sonarDay)
	if len(got) != 2 || got[0].ID != 1 || *got[0].To != "abcdef0" || got[1].Outcome != "rolled back" || got[1].Source != "Lighthouse" {
		t.Errorf("with Lighthouse: %+v", got)
	}
	if d := deployDetail(got[1]); d != "Version v1.1.0. Failed at health." {
		t.Errorf("detail = %q", d)
	}
	if got := pickDeploys(nil, true, sonarDay); len(got) != 0 {
		t.Errorf("Lighthouse answered with none, so none: %+v", got)
	}
	if got := pickDeploys(nil, false, sonarDay); len(got) != 1 || got[0].Source != "Sonar" {
		t.Errorf("without Lighthouse: %+v", got)
	}
}

// TestLighthouseStatesNeedAttention lists broken, failing and stopped projects.
func TestLighthouseStatesNeedAttention(t *testing.T) {
	lys := "lys"
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(source.SonarProject{Project: "lys", State: "operational"}),
		LHKnown: true, Lighthouse: []source.LighthouseProject{
			{Name: "Lys", ComposeProject: &lys, State: "failing", LastError: str("build: no space left"), DeployedVersion: str("v1.0.0")},
			{Name: "plop", State: "ok"},
			{Name: "blackboxlog", Kind: "publish", State: "broken"},
		}})
	if len(o.Attention) != 1 || o.Attention[0].Title != "Lighthouse reports lys's deploys failing" || o.Attention[0].Detail != "build: no space left" {
		t.Errorf("attention = %+v", o.Attention)
	}
	if l := o.Projects[0].Lighthouse; l == nil || l.State != "failing" || *l.Version != "v1.0.0" {
		t.Errorf("lys's Lighthouse state = %+v", l)
	}
}

// TestMergeSourcesKeepsTheWorst keeps each source's worst status.
func TestMergeSourcesKeepsTheWorst(t *testing.T) {
	got := mergeSources([]source.Status{
		{ID: "sonar", State: source.OK},
		{ID: "blackbox", State: source.OK},
		{ID: "sonar", State: source.Stale},
		{ID: "sonar", State: source.OK},
	})
	if len(got) != 2 || got[0].State != source.Stale || got[1].ID != "blackbox" {
		t.Errorf("%+v", got)
	}
}

// TestActivityNewestFirst orders the timeline newest first.
func TestActivityNewestFirst(t *testing.T) {
	base := now.Truncate(time.Hour)
	a := BuildActivity(ActivityInputs{Now: now, Range: "24h",
		History:  &source.SonarHost{Updates: []source.SonarUpdate{{Project: "dibs", Started: base.Add(20 * time.Minute), Ended: base.Add(21 * time.Minute), To: str("v2.0.0"), Outcome: "ok"}}},
		Gaps:     []source.LogGap{{Kind: "collector_down", Container: str("lys-web-1"), From: base.Add(30 * time.Minute), To: base.Add(35 * time.Minute)}},
		Projects: &source.SonarProjects{Projects: []source.MonitorProject{{Project: "lys", Services: []source.MonitorService{{Containers: []source.ContainerState{{Name: "lys-web-1"}}}}}}}})
	if len(a.Events) != 2 {
		t.Fatalf("events = %+v", a.Events)
	}
	if a.Events[0].Kind != "log_gap" || a.Events[1].Kind != "deploy" || a.Events[1].Title != "dibs deployed v2.0.0" {
		t.Errorf("events = %+v", a.Events)
	}
	if g := a.Events[0]; g.Container != "lys-web-1" || g.Project != "lys" {
		t.Errorf("a gap names its container, and its project from Sonar: %+v", g)
	}
	if strings.Join(a.Projects, ",") != "dibs,lys" {
		t.Errorf("projects = %v", a.Projects)
	}
}

// TestIncidentsListTroubledDaysNewestFirst lists days with trouble, newest first.
func TestIncidentsListTroubledDaysNewestFirst(t *testing.T) {
	st := status(
		source.SonarProject{Project: "lys", Days: []source.SonarDay{
			{Date: "2026-11-01", DownMinutes: 5, ObservedMinutes: 1440},
			{Date: "2026-11-02", ObservedMinutes: 1440},
			{Date: "2026-11-03", DegradedMinutes: 30, ObservedMinutes: 1440},
		}},
	)
	inc := BuildIncidents(now, st, nil, nil)
	if len(inc.Days) != 2 || inc.Days[0].Date != "2026-11-03" || inc.Days[0].State != Degraded || inc.Days[1].State != Down {
		t.Errorf("days = %+v", inc.Days)
	}
	if empty := BuildIncidents(now, nil, nil, nil); empty.Overall != nil || len(empty.Days) != 0 {
		t.Errorf("without Sonar: %+v", empty)
	}
}

// TestMergedSourceIsTheFreshestOfItsEqualCaches keeps the most recently checked of equal statuses.
func TestMergedSourceIsTheFreshestOfItsEqualCaches(t *testing.T) {
	old, fresh := now.Add(-3*time.Minute), now.Add(-5*time.Second)
	got := mergeSources([]source.Status{
		{ID: "sonar", Name: "Sonar", State: source.OK, CheckedAt: &old},
		{ID: "sonar", Name: "Sonar", State: source.OK, CheckedAt: &fresh},
		{ID: "blackbox", Name: "Blackbox", State: source.OK, CheckedAt: &fresh},
		{ID: "blackbox", Name: "Blackbox", State: source.Stale, CheckedAt: &old, Detail: "Blackbox can't be reached"},
	})
	if len(got) != 2 || !got[0].CheckedAt.Equal(fresh) {
		t.Errorf("sonar = %+v", got[0])
	}
	if got[1].State != source.Stale {
		t.Errorf("a stale cache must still win over a fresh one: %+v", got[1])
	}
}

// TestLogsLinkIsUTCAndEscaped gives a Logs link's times in UTC, escaped.
func TestLogsLinkIsUTCAndEscaped(t *testing.T) {
	plus2 := time.FixedZone("", 2*60*60)
	got := logsLink("lys", time.Date(2026, 11, 18, 13, 0, 0, 0, plus2), time.Date(2026, 11, 18, 14, 0, 0, 0, plus2))
	want := "#/logs?from=2026-11-18T11%3A00%3A00Z&project=lys&to=2026-11-18T12%3A00%3A00Z"
	if got != want {
		t.Errorf("logsLink = %q; want %q", got, want)
	}
}

// TestSourcesReportTheirOwnHealth keeps what a source says about itself apart from whether it answers, and lists each report once.
func TestSourcesReportTheirOwnHealth(t *testing.T) {
	stale := source.Status{ID: "blackbox", Name: "Blackbox", State: source.Stale}
	cond := &source.SonarConditions{Fresh: true, State: "warning", Conditions: []source.Condition{
		{ID: "collector", Level: "warning", Message: "Sonar can't read docker: permission denied", Since: now}}}
	o := BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), Conditions: cond, CondCurrent: true,
		Blackbox: &source.BlackboxStatus{Attention: []string{"the collector is behind"}},
		TideStatus: &source.TideStatus{Version: "v0.1.4", Attention: []string{"blackbox/feed is degraded",
			"sonar: typo-web/site: label com.mobasity.analytics is invalid"}}, TideCurrent: true,
		SourceStates: []source.Status{ok("sonar"), stale, ok("lighthouse"), ok("tide")}})
	got := map[string]SourceView{}
	for _, s := range o.Sources {
		got[s.ID] = s
	}
	if s := got["sonar"]; s.State != source.OK || s.Reported != "problems" || len(s.Warnings) != 1 || s.Warnings[0].Title != "Sonar can't read docker: permission denied" {
		t.Errorf("sonar = %+v", s)
	}
	if s := got["blackbox"]; s.State != source.Stale || s.Reported != "unknown" || len(s.Warnings) != 0 {
		t.Errorf("a stale Blackbox's old report counts as current: %+v", s)
	}
	if s := got["lighthouse"]; s.Reported != "none" {
		t.Errorf("lighthouse = %+v", s)
	}
	if s := got["tide"]; s.Reported != "problems" || len(s.Warnings) != 2 || s.Warnings[0].Title != "Tide: blackbox/feed is degraded" {
		t.Errorf("tide = %+v", s)
	}
	if w := got["tide"].Warnings[1]; w.Level != "info" || w.Title != "Tide, project metadata from Sonar: typo-web/site: label com.mobasity.analytics is invalid" {
		t.Errorf("Sonar's labels in Tide = %+v", w)
	}
	n := map[string]int{}
	for _, a := range o.Attention {
		n[a.Title]++
	}
	if n["Sonar can't read docker: permission denied"] != 1 || n["Tide: blackbox/feed is degraded"] != 1 || n["Log collection: the collector is behind"] != 0 {
		t.Errorf("attention = %+v", o.Attention)
	}

	o = BuildOverview(Inputs{Now: now, StatusState: ok("sonar"), Status: status(), Conditions: &source.SonarConditions{Fresh: true, State: "ok"}, CondCurrent: true,
		Blackbox: &source.BlackboxStatus{}, BlackboxCurrent: true, SourceStates: []source.Status{ok("sonar"), ok("blackbox"), ok("tide")}})
	for _, s := range o.Sources {
		want := map[string]string{"sonar": "ok", "blackbox": "ok", "tide": "unknown"}[s.ID]
		if s.Reported != want || s.Warnings == nil {
			t.Errorf("%s reported %q, want %q (warnings %v)", s.ID, s.Reported, want, s.Warnings)
		}
	}
}

// TestNoteStaleKeepsTheOldestAnswer marks a field only for a stale cache, with the oldest of its answers.
func TestNoteStaleKeepsTheOldestAnswer(t *testing.T) {
	older, newer := now.Add(-time.Hour), now.Add(-time.Minute)
	m := map[string]StaleAnswer{}
	NoteStale(m, "errors", source.Status{Name: "Blackbox", State: source.OK, LastOK: &newer})
	NoteStale(m, "", source.Status{Name: "Blackbox", State: source.Stale, LastOK: &older})
	NoteStale(m, "logs", source.Status{Name: "Blackbox", State: source.Unavailable})
	if len(m) != 0 {
		t.Fatalf("marked = %v", m)
	}
	NoteStale(m, "errors", source.Status{Name: "Blackbox", State: source.Stale, LastOK: &newer})
	NoteStale(m, "errors", source.Status{Name: "Blackbox", State: source.Stale, LastOK: &older})
	NoteStale(m, "errors", source.Status{Name: "Blackbox", State: source.Stale, LastOK: &newer})
	if m["errors"] != (StaleAnswer{Source: "Blackbox", Since: older}) {
		t.Errorf("errors = %+v", m["errors"])
	}
	o := BuildOverview(Inputs{Now: now, Stale: m})
	if o.Stale["errors"].Since != older {
		t.Errorf("overview stale = %+v", o.Stale)
	}
	if o := BuildOverview(Inputs{Now: now}); o.Stale == nil {
		t.Error("stale is null instead of empty")
	}
}
