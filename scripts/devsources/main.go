// Command devsources stands in for Sonar, Blackbox, Lighthouse and Tide with made-up data, for local runs.
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

// project is one made-up project.
type project struct {
	name, state, version, evidence string
	response                       int
	downDays                       map[int]int // days ago → minutes down
}

var projects = []project{
	{"blackbox", "operational", "v0.0.1", "container", 0, nil},
	{"cove", "operational", "v1.4.0", "container", 0, nil},
	{"dibs", "down", "v0.3.0", "checked", 0, map[int]int{0: 14, 6: 32}},
	{"lighthouse", "operational", "v2.3.1", "container", 0, nil},
	{"lucassariol-web", "operational", "v1.0.2", "checked", 38, nil},
	{"lys", "degraded", "v0.5.1", "checked", 182, map[int]int{3: 4}},
	{"marquee", "operational", "v1.1.0", "checked", 64, nil},
	{"mobasity-web", "updating", "v1.8.0", "checked", 41, nil},
	{"plop", "operational", "v1.3.0", "checked", 51, map[int]int{20: 90}},
	{"rill-auth", "operational", "v0.2.0", "checked", 33, nil},
	{"rill-web", "operational", "v0.4.1", "checked", 47, map[int]int{2: 3}},
	{"sonar", "operational", "v0.2.5", "container", 0, nil},
	{"vista", "operational", "v0.0.0", "checked", 12, nil},
}

// main serves the made-up answers on :2599 and Tide's on :2598, or the addresses given.
func main() {
	addr, tideAddr := ":2599", ":2598"
	if len(os.Args) > 1 {
		addr = os.Args[1]
	}
	if len(os.Args) > 2 {
		tideAddr = os.Args[2]
	}
	go serveTide(tideAddr)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/status", status)
	mux.HandleFunc("GET /v1/monitor/status", status)
	mux.HandleFunc("GET /v1/projects", lhProjects)
	mux.HandleFunc("GET /v1/deployments", lhDeployments)
	mux.HandleFunc("GET /v1/deployments/{id}", lhDeployment)
	mux.HandleFunc("GET /v1/releases", lhReleases)
	mux.HandleFunc("GET /v1/monitor/host", host)
	mux.HandleFunc("GET /v1/monitor/projects", monitorProjects)
	mux.HandleFunc("GET /v1/monitor/conditions", conditions)
	mux.HandleFunc("GET /v1/monitor/states", states)
	mux.HandleFunc("GET /v1/monitor/usage", usage)
	mux.HandleFunc("GET /v1/monitor/databases", databases)
	mux.HandleFunc("GET /v1/monitor/disk", disk)
	mux.HandleFunc("GET /v1/stats/errors", errorCounts)
	mux.HandleFunc("GET /v1/stats/errors/groups", errorGroups)
	mux.HandleFunc("GET /v1/logs", logs)
	mux.HandleFunc("GET /v1/logs/{id}/context", logContext)
	mux.HandleFunc("GET /v1/sources", sources)
	mux.HandleFunc("GET /v1/gaps", gaps)
	log.Printf("devsources: listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}

// writeJSON answers v as JSON.
func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("devsources: answer not written: %v", err)
	}
}

// status is Sonar's /v1/status, or Blackbox's when called without days.
func status(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	if r.URL.Query().Get("days") == "" {
		oldest := now.Add(-29 * 24 * time.Hour)
		writeJSON(w, map[string]any{
			"generated_at": now, "version": "v0.0.1", "heartbeat_at": now, "last_saved_at": now,
			"streams_open": 14, "streams_refused": 0, "lag_seconds": 0.4,
			"stored_bytes": 412 << 20, "max_bytes": 1 << 30, "oldest": oldest, "gaps_24h": 1, "attention": []string{},
		})
		return
	}
	var out []map[string]any
	for _, p := range projects {
		var days []map[string]any
		for ago := 89; ago >= 0; ago-- {
			date := now.AddDate(0, 0, -ago).Format("2006-01-02")
			if ago > 75 {
				days = append(days, map[string]any{"date": date, "state": "no_data", "uptime_pct": nil, "coverage_pct": 0, "updates": 0,
					"observed_minutes": 0, "degraded_minutes": 0, "down_minutes": 0})
				continue
			}
			observed := 1440
			if ago == 0 {
				observed = now.Hour()*60 + now.Minute()
			}
			down := p.downDays[ago]
			degraded := 0
			if p.name == "lys" && ago == 0 {
				degraded = 25
			}
			state := "operational"
			switch {
			case down > 5:
				state = "down"
			case degraded > 5 || down > 0:
				state = "degraded"
			}
			up := float64(observed-down) / float64(max(observed, 1)) * 100
			days = append(days, map[string]any{"date": date, "state": state, "uptime_pct": up, "coverage_pct": float64(observed) / 14.4,
				"updates": map[bool]int{true: 1, false: 0}[ago%9 == 2], "observed_minutes": observed, "degraded_minutes": degraded, "down_minutes": down})
		}
		var resp any
		if p.evidence == "checked" && p.state != "down" {
			resp = p.response
		}
		out = append(out, map[string]any{
			"project": p.name, "state": p.state, "version": p.version, "evidence": p.evidence, "response_ms": resp,
			"uptime_30d": map[string]any{"pct": 99.2 + float64(len(p.name)%7)/10, "coverage_pct": 98.5},
			"uptime_90d": map[string]any{"pct": 99.6, "coverage_pct": 84.0},
			"days":       days,
		})
	}
	writeJSON(w, map[string]any{"generated_at": now, "fresh": true,
		"overall": map[string]any{"state": "degraded", "uptime_30d": map[string]any{"pct": 99.71, "coverage_pct": 98.4}}, "projects": out})
}

// record is one made-up log line.
type record struct {
	ID        int64           `json:"id"`
	TS        time.Time       `json:"ts"`
	Project   string          `json:"project"`
	Service   string          `json:"service"`
	Container string          `json:"container"`
	Version   string          `json:"version"`
	Stream    string          `json:"stream"`
	Level     string          `json:"level"`
	Message   string          `json:"message"`
	Attrs     json.RawMessage `json:"attrs"`
	Truncated bool            `json:"truncated"`
	Redacted  bool            `json:"redacted"`
}

var levelRank = map[string]int{"debug": 10, "info": 20, "warn": 30, "error": 40}

// fakeLogs makes the same lines on every call: one every 47 seconds over 30 days.
func fakeLogs() []record {
	msgs := []struct{ project, level, msg, attrs string }{
		{"lys", "info", "command completed", `{"command":"followage","duration_ms":83}`},
		{"dibs", "error", "health check failed", `{"err":"lobby store: connection refused"}`},
		{"lys", "warn", "Twitch: rate limited", `{"retry_after_s":2}`},
		{"marquee", "info", "request served", `{"path":"/","status":200,"duration_ms":12}`},
		{"lighthouse", "info", "check done", `{"projects":11,"changed":0}`},
		{"lys", "error", "Twitch: connection refused", `{"operation":"chat.send"}`},
		{"plop", "info", "upload stored", `{"bytes":48211}`},
		{"sonar", "debug", "snapshot written", `{"bytes":5123}`},
		{"dibs", "info", "<b>not bold</b> and <script>alert('escaped')</script>", `{"note":"Vista must show this as text"}`},
	}
	now := time.Now().UTC().Truncate(time.Second)
	var out []record
	for i := int64(0); i < 30*24*3600/47; i++ {
		m := msgs[i%int64(len(msgs))]
		out = append(out, record{ID: 100000 - i, TS: now.Add(-time.Duration(i*47) * time.Second), Project: m.project, Service: m.project,
			Container: m.project, Version: "v0.5.1", Stream: "stderr", Level: m.level, Message: m.msg, Attrs: json.RawMessage(m.attrs)})
	}
	return out
}

// logs answers Blackbox's log search.
func logs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from, _ := time.Parse(time.RFC3339, q.Get("from"))
	to, err := time.Parse(time.RFC3339, q.Get("to"))
	if err != nil {
		to = time.Now().UTC()
	}
	if from.IsZero() {
		from = to.Add(-time.Hour)
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 {
		limit = 100
	}
	cursor, _ := strconv.ParseInt(q.Get("cursor"), 10, 64)
	lines := fakeLogs()
	oldest := q.Get("order") == "oldest"
	if oldest {
		slices.Reverse(lines)
	}
	text := strings.ToLower(q.Get("q"))
	var out []record
	more := false
	for _, rec := range lines {
		if rec.TS.Before(from) || rec.TS.After(to) || cursor > 0 && (oldest && rec.ID <= cursor || !oldest && rec.ID >= cursor) {
			continue
		}
		if p := q["project"]; len(p) > 0 && !slices.Contains(p, rec.Project) {
			continue
		}
		if s := q["service"]; len(s) > 0 && !slices.Contains(s, rec.Service) {
			continue
		}
		if s := q.Get("stream"); s != "" && s != rec.Stream {
			continue
		}
		if !hasFields(rec, q["field"]) {
			continue
		}
		if lvl := q.Get("level"); lvl != "" && levelRank[rec.Level] < levelRank[lvl] {
			continue
		}
		if v := q.Get("version"); v != "" && v != rec.Version {
			continue
		}
		if text != "" && !strings.Contains(strings.ToLower(rec.Message+string(rec.Attrs)), text) {
			continue
		}
		if len(out) == limit {
			more = true
			break
		}
		out = append(out, rec)
	}
	var next any
	if more {
		next = strconv.FormatInt(out[len(out)-1].ID, 10)
	}
	if out == nil {
		out = []record{}
	}
	writeJSON(w, map[string]any{"records": out, "next_cursor": next, "unknown_left_out": 0})
}

// hasFields says whether a line has every key=value field asked for.
func hasFields(rec record, fields []string) bool {
	var attrs map[string]any
	if err := json.Unmarshal(rec.Attrs, &attrs); err != nil {
		return len(fields) == 0
	}
	for _, f := range fields {
		k, v, _ := strings.Cut(f, "=")
		if got, ok := attrs[k]; !ok || fmt.Sprint(got) != v {
			return false
		}
	}
	return true
}

// logContext answers Blackbox's lines around one line.
func logContext(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	all := fakeLogs()
	sort.Slice(all, func(i, j int) bool { return all[i].ID < all[j].ID })
	var out []record
	for _, rec := range all {
		if rec.ID >= id-20 && rec.ID <= id+20 && rec.Project == projectOf(all, id) {
			out = append(out, rec)
		}
	}
	if out == nil {
		http.Error(w, `{"error":"no such record"}`, http.StatusNotFound)
		return
	}
	writeJSON(w, map[string]any{"target": id, "records": out})
}

// projectOf is the project of log line id.
func projectOf(all []record, id int64) string {
	for _, r := range all {
		if r.ID == id {
			return r.Project
		}
	}
	return ""
}

// sources answers Blackbox's projects and services.
func sources(w http.ResponseWriter, r *http.Request) {
	var out []map[string]any
	for _, p := range projects {
		out = append(out, map[string]any{"project": p.name, "service": p.name, "versions": []string{p.version}, "newest": time.Now().UTC(), "lines": 1000, "open_streams": 1})
	}
	writeJSON(w, map[string]any{"sources": out})
}

// gaps answers Blackbox's log gaps.
func gaps(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	from, _ := time.Parse(time.RFC3339, r.URL.Query().Get("from"))
	out := []map[string]any{}
	for i := range 40 { // a container that is replaced often leaves the same gap again and again
		at := now.Add(-time.Duration(26+i*9) * time.Hour)
		if at.After(from) {
			out = append(out, map[string]any{"kind": "container_removed", "container": "mobasity-web", "from": at, "to": at.Add(9 * time.Second),
				"detail": "removed before its last lines were read", "noted_at": at})
		}
	}
	writeJSON(w, map[string]any{"gaps": append([]map[string]any{
		{"kind": "collector_down", "container": nil, "from": now.Add(-5 * time.Hour), "to": now.Add(-5*time.Hour + 40*time.Second), "detail": "Blackbox's collector restarted", "noted_at": now.Add(-5 * time.Hour)},
	}, out...)})
}

// lhProjects is Lighthouse's project list: lys keeps failing its tests.
func lhProjects(w http.ResponseWriter, r *http.Request) {
	out := []map[string]any{}
	for _, p := range projects {
		state, lastErr := "ok", any(nil)
		if p.name == "lys" {
			state, lastErr = "failing", "test: go test ./... failed: TestCommands (internal/commands)"
		}
		deployed := time.Now().UTC().Add(-time.Duration(len(p.name)) * time.Hour)
		out = append(out, map[string]any{"name": p.name, "compose_project": p.name, "kind": "deploy", "deploy_mode": "releases",
			"state": state, "deployed_version": p.version, "deployed_at": deployed, "failure_count": map[bool]int{true: 2}[state != "ok"],
			"last_error": lastErr, "last_error_at": map[bool]any{true: time.Now().UTC().Add(-25 * time.Minute)}[state != "ok"]})
	}
	writeJSON(w, map[string]any{"projects": out})
}

// lhDeploys are the made-up deploys, newest first, as offsets from now.
func lhDeploys() []map[string]any {
	now := time.Now().UTC()
	d := func(id int, project, version, status string, ago, took time.Duration, step, errText any) map[string]any {
		return map[string]any{"id": id, "project": project, "version": version, "sha": "4f2a9c1e7b", "trigger": "check", "status": status,
			"failure_kind": map[bool]any{true: "permanent"}[status != "succeeded"], "failed_step": step, "error": errText,
			"started_at": now.Add(-ago), "finished_at": now.Add(-ago + took)}
	}
	return []map[string]any{
		d(14, "mobasity-web", "v1.8.0", "succeeded", 2*time.Minute, 2*time.Minute, nil, nil),
		d(13, "lys", "v0.6.0", "failed", 25*time.Minute, 70*time.Second, "test", "test: go test ./... failed: TestCommands (internal/commands)"),
		d(19, "lys", "v0.6.0", "failed", 3*time.Hour, 64*time.Second, "test", "test: go test ./... failed: TestCommands (internal/commands)"),
		d(18, "rill-web", "v0.4.1", "succeeded", 5*time.Hour, 55*time.Second, nil, nil),
		d(17, "rill-web", "v0.4.1", "failed", 6*time.Hour, 30*time.Second, "build", "build: go build ./cmd/web failed: undefined: newRelease"),
		d(12, "dibs", "v0.3.0", "rolled_back", 15*time.Minute+30*time.Minute, 2*time.Minute, "health", "health: dibs didn't become healthy within 60 s; rolled back to v0.2.9"),
		d(11, "lys", "v0.5.1", "succeeded", 26*time.Hour, 41*time.Second, nil, nil),
		d(10, "plop", "v1.3.0", "succeeded", 30*time.Hour, 50*time.Second, nil, nil),
	}
}

// lhDeployments answers Lighthouse's deploys.
func lhDeployments(w http.ResponseWriter, r *http.Request) {
	from, _ := time.Parse(time.RFC3339, r.URL.Query().Get("from"))
	out := []map[string]any{}
	for _, d := range lhDeploys() {
		if d["started_at"].(time.Time).After(from) {
			out = append(out, d)
		}
	}
	writeJSON(w, map[string]any{"deployments": out, "next_cursor": nil})
}

// lhDeployment answers one Lighthouse deploy with its steps.
func lhDeployment(w http.ResponseWriter, r *http.Request) {
	for _, d := range lhDeploys() {
		if fmt.Sprint(d["id"]) != r.PathValue("id") {
			continue
		}
		start := d["started_at"].(time.Time)
		names := []string{"fetch", "inspect", "check", "test", "build", "backup", "swap", "health"}
		steps := []map[string]any{}
		failed := d["failed_step"]
		status := "succeeded"
		for i, n := range names {
			st := map[string]any{"step": n, "status": status, "started_at": start.Add(time.Duration(i) * 8 * time.Second),
				"finished_at": start.Add(time.Duration(i+1) * 8 * time.Second), "log": nil}
			if status == "skipped" {
				st["finished_at"] = st["started_at"]
			}
			if n == failed {
				st["status"] = "failed"
				st["log"] = "--- FAIL: TestCommands (0.02s)\n    commands_test.go:88: !uptime answered \"\", want a duration\nFAIL"
				status = "skipped"
			}
			steps = append(steps, st)
		}
		d["steps"] = steps
		writeJSON(w, d)
		return
	}
	http.Error(w, `{"error":"no such deployment"}`, http.StatusNotFound)
}

// lhReleases answers Lighthouse's releases.
func lhReleases(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	project := r.URL.Query().Get("project")
	out := []map[string]any{}
	if project == "lys" {
		out = append(out, map[string]any{"tag": "v0.6.0", "sha": "4f2a9c1e7b", "status": "waiting", "note": "its deploy failed at test", "created_at": now.Add(-30 * time.Minute)})
	}
	out = append(out,
		map[string]any{"tag": "v0.5.1", "sha": "9e1d22a0c4", "status": "published", "published_at": now.Add(-44 * time.Minute), "created_at": now.Add(-50 * time.Minute)},
		map[string]any{"tag": "v0.5.0", "sha": "77ab01f3d9", "status": "published", "published_at": now.Add(-6 * 24 * time.Hour), "created_at": now.Add(-6 * 24 * time.Hour)})
	writeJSON(w, map[string]any{"releases": out})
}
