package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"math/rand"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

// The Tide stand-in serves made-up data as Tide v0.1.4 does; DEVSOURCES_TIDE: ok, partial, cloudflare, noedge, down or hold.

// tProject is one project the stand-in counts.
type tProject struct {
	id, name string
	aliases  []string // compose project names
	hosts    []string
	paths    []string
	origin   string // config, or sonar for one Tide made from Sonar's labels
}

var tProjects = []tProject{
	{"mobasity", "Mobasity", []string{"mobasity-web"}, []string{"www.mobasity.test"}, []string{"/", "/projects", "/about", "/status", "/privacy"}, "config"},
	{"lucassariol", "Personal site", []string{"lucassariol-web"}, []string{"lucassariol.test"}, []string{"/", "/writing", "/writing/one-server", "/now"}, "config"},
	{"lys", "Lys", nil, []string{"lys.test"}, []string{"/", "/commands", "/invite"}, "config"},
	{"rill", "Rill", []string{"rill-auth", "rill-web"}, []string{"rill.test", "auth.rill.test", "admin.rill.test"}, []string{"/", "/download", "/changelog"}, "config"},
	{"plop", "Plop", nil, []string{"plop.test"}, []string{"/"}, "config"},
	// From Sonar's labels: ID and name the Compose name, its hostname operational-only.
	{"vista", "vista", []string{"vista"}, []string{"vista.mobasity.test"}, nil, "sonar"},
	// Mixed: an operational site with traffic, and an audience site with none, which /v1/hosts leaves out.
	{"status", "status", []string{"status"}, []string{"status.mobasity.test", "old-status.mobasity.test"}, nil, "sonar"},
}

// tOperational is the hostnames whose project's labels keep them out of the audience figures.
var tOperational = map[string]bool{"vista.mobasity.test": true, "admin.rill.test": true, "status.mobasity.test": true}

// tLogged is the projects Tide reads request lines for: those with a host the origin logs.
var tLogged = func() []tProject {
	var out []tProject
	for _, p := range tProjects {
		for _, h := range tEdgeHosts {
			if h.project == p.id && h.origin {
				out = append(out, p)
				break
			}
		}
	}
	return out
}()

// tVisitor is one made-up visitor.
type tVisitor struct {
	id, label, ip        string
	browser, os, country string
	class                string // browser, automated, other or unknown
	agent                string // a catalog agent's ID; empty for none
	token                string // the name the User-Agent declares, for automated clients
	verification         string // verified, failed or unverified; empty without an agent
	first, last          time.Time
}

// tEvent is one made-up request or event.
type tEvent struct {
	id                                string
	t                                 time.Time
	kind, project, host, method, path string
	status                            int
	pageView, static, background      bool
	ctype, referrer, evidence         string
	visitor                           int // -1: no visitor
	session                           string
	bbID                              int64
	durMS                             int64
	event, action                     string
	attrs                             map[string]any
	excluded                          string // why it's left out of the audience figures; empty when it isn't
}

// tSession is one made-up session.
type tSession struct {
	id         string
	visitor    int
	start, end time.Time
	events     []int // indexes into tData.events
	referrer   string
	returning  bool
}

var tData struct {
	start    time.Time // Tide's first observation
	visitors []tVisitor
	events   []tEvent
	sessions []tSession
}

const tWindowSeconds = 7776000

// tideMode is how the stand-in behaves.
func tideMode() string {
	if m := os.Getenv("DEVSOURCES_TIDE"); m != "" {
		return m
	}
	return "ok"
}

// hexID is a stable opaque ID made from parts.
func hexID(parts ...any) string {
	sum := sha256.Sum256([]byte(fmt.Sprint(parts...)))
	return hex.EncodeToString(sum[:16])
}

// labelOf is a visitor's label from its ID.
func labelOf(id string) string { return "Visitor #" + strings.ToUpper(id[:4]) + "…" }

// tBots are the automated and unclassified clients, each one address.
var tBots = []struct{ class, agent, token, verification string }{
	{"automated", "gptbot", "GPTBot", "verified"}, {"automated", "gptbot", "GPTBot", "verified"},
	{"automated", "chatgpt-user", "ChatGPT-User", "verified"}, {"automated", "claudebot", "ClaudeBot", "unverified"},
	{"automated", "perplexitybot", "PerplexityBot", "verified"}, {"automated", "googlebot", "Googlebot", "verified"},
	{"automated", "bingbot", "bingbot", "failed"}, {"automated", "ahrefsbot", "AhrefsBot", "unverified"},
	{"automated", "facebookexternalhit", "facebookexternalhit", "unverified"}, {"automated", "curl", "curl", "unverified"},
	{"automated", "python-requests", "python-requests", "unverified"}, {"automated", "headless-chrome", "HeadlessChrome", "unverified"},
	{"automated", "", "ExampleBot", ""}, {"other", "", "", ""}, {"unknown", "", "", ""},
}

// buildTide makes 45 days of journeys across the projects, with crawlers and tools beside the browsers, the same every run.
func buildTide(now time.Time) {
	rng := rand.New(rand.NewSource(7))
	tData.start = now.Add(-45 * 24 * time.Hour).Truncate(time.Hour)
	tData.visitors, tData.events, tData.sessions = nil, nil, nil
	browsers := []string{"firefox", "chrome", "safari", "edge"}
	systems := []string{"linux", "windows", "macos", "android", "ios"}
	countries := []string{"NL", "DE", "US", "FR", "", "GB"}
	for i := 0; i < 60+len(tBots); i++ {
		id := hexID("visitor", i)
		ip := fmt.Sprintf("198.51.100.%d", 10+i)
		if i%3 == 0 {
			ip = fmt.Sprintf("203.0.113.%d", 10+i)
		}
		if i%7 == 0 {
			ip = fmt.Sprintf("2001:db8::%x", 100+i)
		}
		v := tVisitor{id: id, label: labelOf(id), ip: ip, class: "browser",
			browser: browsers[rng.Intn(len(browsers))], os: systems[rng.Intn(len(systems))], country: countries[rng.Intn(len(countries))]}
		if i >= 60 {
			b := tBots[i-60]
			v.class, v.agent, v.token, v.verification, v.browser, v.os = b.class, b.agent, b.token, b.verification, "", ""
		}
		tData.visitors = append(tData.visitors, v)
	}
	bb := int64(1000)
	referrers := []string{"https://search.example.net/results", "https://news.example.org/item", "https://chatgpt.com/", "https://www.perplexity.ai/search", "", "", "", ""}
	for vi := range tData.visitors {
		v := &tData.visitors[vi]
		visits := 1 + rng.Intn(4)
		if v.class != "browser" {
			visits = 4 + rng.Intn(8)
		}
		for k := 0; k < visits; k++ {
			start := now.Add(-time.Duration(rng.Int63n(int64(44 * 24 * time.Hour)))).Truncate(time.Second)
			if vi < 6 && k == 0 {
				start = now.Add(-time.Duration(5+vi*9) * time.Minute) // a few live journeys
			}
			p := tLogged[rng.Intn(len(tLogged))]
			sess := tSession{visitor: vi, start: start}
			if v.class == "browser" {
				sess.referrer = referrers[rng.Intn(len(referrers))]
			}
			t := start
			page := p.paths[0]
			if rng.Intn(3) == 0 {
				page = p.paths[rng.Intn(len(p.paths))]
			}
			steps := 1 + rng.Intn(6)
			if v.class != "browser" {
				steps = 2 + rng.Intn(10)
			}
			var first string
			prevHost, prevPath := "", ""
			for s := 0; s < steps; s++ {
				ref, ev := "", "none"
				if s == 0 && sess.referrer != "" {
					ref, ev = sess.referrer, "observed_referrer"
				} else if s > 0 && v.class == "browser" {
					if rng.Intn(2) == 0 {
						ref, ev = "https://"+prevHost+prevPath, "observed_referrer"
					} else {
						ev = "inferred_chronology"
					}
				}
				status := 200
				if rng.Intn(25) == 0 {
					status = 404
				}
				if rng.Intn(60) == 0 {
					status = 500
				}
				e := tEvent{t: t, kind: "http", project: p.id, host: p.hosts[0], method: "GET", path: page, status: status, pageView: status < 400,
					ctype: "text/html", referrer: ref, evidence: ev, visitor: vi, bbID: bb, durMS: int64(3 + rng.Intn(80)), event: "http", action: "request"}
				bb++
				tData.events = append(tData.events, e)
				if first == "" {
					first = fmt.Sprint(len(tData.events) - 1)
				}
				sess.events = append(sess.events, len(tData.events)-1)
				if v.class == "browser" {
					// Assets and a heartbeat that repeat, as a real page's would.
					for a := 0; a < 1+rng.Intn(3); a++ {
						tData.events = append(tData.events, tEvent{t: t.Add(time.Duration(a+1) * time.Second), kind: "http", project: p.id, host: p.hosts[0], method: "GET",
							path: "/static/site.css", status: 200, static: true, ctype: "text/css", visitor: vi, bbID: bb, durMS: 2, event: "http", action: "request"})
						bb++
						sess.events = append(sess.events, len(tData.events)-1)
					}
					if rng.Intn(4) == 0 {
						for hb := 0; hb < 3; hb++ {
							tData.events = append(tData.events, tEvent{t: t.Add(time.Duration(20+hb*20) * time.Second), kind: "http", project: p.id, host: p.hosts[0], method: "GET",
								path: "/api/heartbeat", status: 200, background: true, ctype: "application/json", visitor: vi, bbID: bb, durMS: 1, event: "http", action: "request"})
							bb++
							sess.events = append(sess.events, len(tData.events)-1)
						}
					}
					if rng.Intn(8) == 0 {
						tData.events = append(tData.events, tEvent{t: t.Add(30 * time.Second), kind: "custom", project: p.id, visitor: vi, bbID: bb,
							event: "signup", action: "completed", attrs: map[string]any{"plan": "free"}})
						bb++
						sess.events = append(sess.events, len(tData.events)-1)
					}
				}
				prevHost, prevPath = p.hosts[0], page
				gap := time.Duration(30+rng.Intn(240)) * time.Second
				if v.class != "browser" {
					gap = time.Duration(2+rng.Intn(20)) * time.Second
				}
				t = t.Add(gap)
				// Move to another project now and then: what the cross-project views show.
				if rng.Intn(3) == 0 {
					p = tLogged[rng.Intn(len(tLogged))]
					page = p.paths[0]
				} else {
					page = p.paths[rng.Intn(len(p.paths))]
				}
			}
			sess.end = tData.events[sess.events[len(sess.events)-1]].t
			sess.id = hexID("session", v.id, first)
			for _, ei := range sess.events {
				tData.events[ei].session = sess.id
			}
			tData.sessions = append(tData.sessions, sess)
		}
	}
	// Requests no visitor can be given: a hand-written line without a trusted address or a client.
	for i := 0; i < 40; i++ {
		tData.events = append(tData.events, tEvent{t: now.Add(-time.Duration(rng.Int63n(int64(40 * 24 * time.Hour)))), kind: "http", project: "rill", host: "rill.test",
			method: "GET", path: "/download", status: 200, pageView: true, ctype: "text/html", visitor: -1, bbID: bb, durMS: 9, event: "http", action: "request"})
		bb++
	}
	sort.SliceStable(tData.events, func(i, j int) bool { return tData.events[i].t.Before(tData.events[j].t) })
	// Re-link sessions after sorting, and mark returning ones.
	idx := map[string][]int{}
	for i, e := range tData.events {
		e.id = hexID("event", e.bbID)
		tData.events[i].id = e.id
		if e.session != "" {
			idx[e.session] = append(idx[e.session], i)
		}
	}
	sort.Slice(tData.sessions, func(i, j int) bool { return tData.sessions[i].start.After(tData.sessions[j].start) })
	seen := map[int]time.Time{}
	for i := len(tData.sessions) - 1; i >= 0; i-- {
		s := &tData.sessions[i]
		s.events = idx[s.id]
		if _, ok := seen[s.visitor]; ok {
			s.returning = true
		}
		seen[s.visitor] = s.start
		v := &tData.visitors[s.visitor]
		if v.first.IsZero() || s.start.Before(v.first) {
			v.first = s.start
		}
		if s.end.After(v.last) {
			v.last = s.end
		}
	}
}

// serveTide answers like Tide on addr.
func serveTide(addr string) {
	buildTide(time.Now().UTC())
	log.Printf("devsources: Tide stand-in listening on %s (DEVSOURCES_TIDE=%s)", addr, tideMode())
	log.Fatal(http.ListenAndServe(addr, tideMux()))
}

// tideMux is the stand-in's routes, over the data buildTide made.
func tideMux() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, map[string]any{"status": "ok", "version": "v0.1.3-dev"})
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		switch tideMode() {
		case "down":
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(503)
			fmt.Fprint(w, `{"status":"not_ready","reason":"the database isn't reachable or its schema is behind"}`)
		case "hold":
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(503)
			fmt.Fprint(w, `{"status":"not_ready","reason":"on_hold"}`)
		default:
			writeJSON(w, map[string]any{"status": "ready"})
		}
	})
	for path, fn := range map[string]func(*http.Request, tFilter) (any, error){
		"/v1/overview": tOverview, "/v1/traffic": tTraffic, "/v1/projects": tProjectList, "/v1/projects/{id}": tProjectDetail,
		"/v1/visitors": tVisitorList, "/v1/visitors/{id}": tVisitorDetail, "/v1/sessions": tSessionList, "/v1/sessions/{id}": tSessionDetail,
		"/v1/events": tEventList, "/v1/referrals": tReferrals, "/v1/transitions": tTransitions, "/v1/security": tSecurity,
		"/v1/status": tStatus, "/v1/sources": tSources, "/v1/storage": tStorage,
		"/v1/agents": tAgentList, "/v1/agents/{id}": tAgentDetail, "/v1/catalog": tCatalogAnswer, "/v1/hosts": tHostsAnswer,
	} {
		mux.HandleFunc("GET "+path, tWrap(path, fn))
	}
	return mux
}

// tFilter is a request's range and filters.
type tFilter struct {
	from, to                               time.Time
	project, visitor                       string
	session, kind                          string
	host                                   string
	hosts                                  []string // /v1/hosts only
	traffic, agent, category, verification string
	order, bucket                          string
	limit, offset                          int
	ranged                                 bool
}

// tErr is an error answer in Tide's shape.
type tErr struct {
	status        int
	code, message string
}

// Error is the answer's message.
func (e *tErr) Error() string { return e.message }

// tWrap checks the token and range, and writes Tide's envelope.
func tWrap(path string, fn func(*http.Request, tFilter) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		fail := func(e *tErr) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(e.status)
			writeJSONBody(w, map[string]any{"error": map[string]string{"code": e.code, "message": e.message}})
		}
		if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
			fail(&tErr{401, "unauthorized", "send Authorization: Bearer <token> with this consumer's token"})
			return
		}
		switch tideMode() {
		case "down":
			w.Header().Set("Retry-After", "5")
			fail(&tErr{503, "unavailable", "the database couldn't answer; try again shortly"})
			return
		case "hold":
			w.Header().Set("Retry-After", "60")
			fail(&tErr{503, "on_hold", "Tide is on hold for maintenance: it serves no data until hold is off in its settings"})
			return
		}
		q := r.URL.Query()
		now := time.Now().UTC()
		f := tFilter{to: now, limit: 100, order: "desc", project: q.Get("project"), visitor: q.Get("visitor"), session: q.Get("session"),
			kind: q.Get("kind"), host: q.Get("host"), bucket: q.Get("bucket"), traffic: q.Get("traffic"), agent: q.Get("agent"),
			category: q.Get("category"), verification: q.Get("verification")}
		if path == "/v1/hosts" && f.host != "" {
			f.hosts, f.host = strings.Split(f.host, ","), ""
		}
		days := 7
		if path == "/v1/events" {
			days = 1
		}
		f.from = now.Add(-time.Duration(days) * 24 * time.Hour)
		if v := q.Get("to"); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				fail(&tErr{400, "invalid_range", "to must be an RFC 3339 time"})
				return
			}
			f.to = t
			f.from = t.Add(-time.Duration(days) * 24 * time.Hour)
		}
		if v := q.Get("from"); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				fail(&tErr{400, "invalid_range", "from must be an RFC 3339 time"})
				return
			}
			f.from = t
		}
		if o := q.Get("order"); o != "" {
			f.order = o
		}
		if l, err := strconv.Atoi(q.Get("limit")); err == nil {
			f.limit = l
		}
		if c := q.Get("cursor"); c != "" {
			raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(c, "c1."))
			n, err2 := strconv.Atoi(string(raw))
			if err != nil || err2 != nil {
				fail(&tErr{400, "invalid_cursor", "cursor isn't one this API gave out for this list; start again without it"})
				return
			}
			f.offset = n
		}
		if f.project != "" {
			p := resolveProject(f.project)
			if p == nil {
				fail(&tErr{404, "not_found", "no project has that ID or alias"})
				return
			}
			f.project = p.id
		}
		if f.traffic != "" && f.traffic != "browser" && f.traffic != "automated" && f.traffic != "other" && f.traffic != "unknown" {
			fail(&tErr{400, "invalid_parameter", "traffic must be browser, automated, other, unknown"})
			return
		}
		if f.agent != "" && catalogAgent(f.agent) == nil {
			fail(&tErr{400, "invalid_parameter", "agent must be an agent ID from GET /v1/catalog"})
			return
		}
		if f.bucket == "" {
			f.bucket = "hour"
			if f.to.Sub(f.from) > 48*time.Hour {
				f.bucket = "day"
			}
		}
		f.ranged = !strings.Contains(path, "{id}") && path != "/v1/status" && path != "/v1/sources" && path != "/v1/storage" && path != "/v1/catalog"
		if path == "/v1/agents/{id}" {
			f.ranged = true
		}
		data, err := fn(r, f)
		if err != nil {
			if te, ok := err.(*tErr); ok {
				fail(te)
				return
			}
			fail(&tErr{503, "unavailable", err.Error()})
			return
		}
		var rng any
		covFrom, covTo := f.from, f.to
		if f.ranged {
			m := map[string]any{"from": f.from, "to": f.to}
			switch path {
			case "/v1/overview", "/v1/traffic", "/v1/projects/{id}", "/v1/agents", "/v1/agents/{id}", "/v1/hosts":
				m["bucket"] = f.bucket
			}
			rng = m
		} else {
			covFrom = now.Add(-time.Hour)
		}
		cov := tCoverage(covFrom, covTo, path == "/v1/security")
		if path == "/v1/hosts" {
			cov = tHostsCoverage(covFrom, covTo)
		}
		writeJSON(w, map[string]any{"schema_version": 2, "data": data, "range": rng, "coverage": cov, "generated_at": now})
	}
}

// writeJSONBody writes v as JSON, logging a failure.
func writeJSONBody(w http.ResponseWriter, v any) {
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("devsources: answer not written: %v", err)
	}
}

// resolveProject finds a project by its ID or an alias.
func resolveProject(v string) *tProject {
	for i, p := range tProjects {
		if p.id == v {
			return &tProjects[i]
		}
		for _, a := range p.aliases {
			if a == v {
				return &tProjects[i]
			}
		}
	}
	return nil
}

// edgeOn reports whether the stand-in's edge source is on.
func edgeOn() bool { return tideMode() != "noedge" }

// tSourcesCoverage is each source partition that decides coverage, as the mode has it.
func tSourcesCoverage() []map[string]any {
	now := time.Now().UTC()
	ok := now.Add(-20 * time.Second)
	bbState, bbNote := "ok", "origin requests and events the services log, within Blackbox's retention"
	if tideMode() == "partial" {
		bbState = "degraded"
	}
	out := []map[string]any{{"source": "blackbox", "partition": "feed", "capability": "full_within_scope", "state": bbState,
		"last_success_at": ok, "caught_up_at": ok, "newest_event_at": now.Add(-time.Minute), "note": bbNote}}
	if tideMode() == "cloudflare" {
		out = append(out,
			map[string]any{"source": "cloudflare_access", "partition": "account", "capability": "observed", "state": "ok", "last_success_at": ok, "caught_up_at": ok,
				"newest_event_at": now.Add(-time.Hour), "note": "Access sign-in decisions; Cloudflare doesn't state this log's retention"},
			map[string]any{"source": "cloudflare_security", "partition": "zone-test", "label": "mobasity.test", "capability": "sampled", "state": "ok", "last_success_at": ok, "caught_up_at": ok,
				"newest_event_at": now.Add(-2 * time.Hour), "note": "sampled security actions: each stands for sample_interval events"})
	} else {
		out = append(out,
			map[string]any{"source": "cloudflare_access", "partition": "account", "capability": "disabled", "state": "disabled", "last_success_at": nil, "caught_up_at": nil,
				"newest_event_at": nil, "note": "Cloudflare Access logs are off in the settings"},
			map[string]any{"source": "cloudflare_security", "partition": "zones", "capability": "disabled", "state": "disabled", "last_success_at": nil, "caught_up_at": nil,
				"newest_event_at": nil, "note": "Cloudflare security events are off in the settings"})
	}
	if edgeOn() {
		return append(out, map[string]any{"source": "cloudflare_edge", "partition": "zone-test", "label": "mobasity.test", "capability": "estimated", "state": "ok", "last_success_at": ok,
			"caught_up_at": now.Truncate(time.Hour), "newest_event_at": now.Truncate(time.Hour).Add(-time.Hour),
			"note": "every request Cloudflare served, estimated from samples; kept apart from origin counts"})
	}
	return append(out, map[string]any{"source": "cloudflare_edge", "partition": "zones", "capability": "disabled", "state": "disabled", "last_success_at": nil,
		"caught_up_at": nil, "newest_event_at": nil, "note": "Cloudflare's edge estimates are off in the settings"})
}

// tCoverage is an answer's coverage over [from, to).
func tCoverage(from, to time.Time, security bool) map[string]any {
	sources := tSourcesCoverage()
	gaps := []map[string]any{}
	notes := []string{}
	state := "complete_within_observed_scope"
	if security {
		sources = sources[1:3]
		state = "disabled"
		if tideMode() == "cloudflare" {
			state = "sampled"
		}
	}
	if from.Before(tData.start) {
		notes = append(notes, fmt.Sprintf("the range starts before Tide's first observation, %s: earlier time is unknown, not zero", tData.start.Format(time.RFC3339)))
		if state == "complete_within_observed_scope" {
			state = "partial"
		}
	}
	if tideMode() == "partial" {
		gs := time.Now().UTC().Add(-26 * time.Hour).Truncate(time.Hour)
		if gs.After(from) && gs.Before(to) {
			gaps = append(gaps, map[string]any{"source": "blackbox", "kind": "dropped", "container": "mobasity-web", "from": gs, "to": gs.Add(40 * time.Minute),
				"detail": "Docker's log buffer was full; lines in this stretch may be missing"})
		}
		for i := range 45 { // the same small gap, again and again over a long range
			at := time.Now().UTC().Add(-time.Duration(30+i*31) * time.Hour)
			if at.After(from) && at.Before(to) {
				gaps = append(gaps, map[string]any{"source": "blackbox", "kind": "container_removed", "container": "lucassariol-web", "from": at, "to": at.Add(9 * time.Second),
					"detail": "removed before its last lines were read, 2026-12-01T10:00:00Z"})
			}
		}
		state = "partial"
	}
	return map[string]any{"state": state, "sources": sources, "gaps": gaps, "notes": notes}
}

// classOf is an event's traffic class: its visitor's, or unknown without one.
func classOf(e tEvent) string {
	if e.visitor < 0 {
		return "unknown"
	}
	return tData.visitors[e.visitor].class
}

// in reports whether an event falls in the filter's range and filters.
func (f tFilter) in(e tEvent) bool {
	if e.t.Before(f.from) || !e.t.Before(f.to) {
		return false
	}
	if !((f.project == "" || e.project == f.project) && (f.host == "" || e.host == f.host) &&
		(f.visitor == "" || (e.visitor >= 0 && tData.visitors[e.visitor].id == f.visitor)) && (f.session == "" || e.session == f.session) &&
		(f.kind == "" || e.kind == f.kind) && (f.traffic == "" || classOf(e) == f.traffic)) {
		return false
	}
	if f.agent == "" && f.category == "" && f.verification == "" {
		return true
	}
	if e.visitor < 0 {
		return false
	}
	v := tData.visitors[e.visitor]
	a := catalogAgent(v.agent)
	cat := ""
	if a != nil {
		cat = a.category
	} else if v.class == "automated" {
		cat = "other_bot"
	}
	return (f.agent == "" || v.agent == f.agent) && (f.verification == "" || v.verification == f.verification) &&
		(f.category == "" || cat == f.category || (f.category == "ai" && a != nil && a.ai))
}

// ptr is a pointer to v.
func ptr[T any](v T) *T { return &v }

// nullable is s, or null when it's empty.
func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// tCounts are a filter's requests, split as Tide splits them.
type tCounts struct {
	requests, pageViews, unclassifiedPV, e4, e5    int64
	classes                                        map[string]int64
	ai, verified, failed, unverified, unidentified int64
	agents, categories                             map[string]int64
}

// tCount counts events in a filter: requests from every client, engagement from browsers only.
func tCount(f tFilter) (c tCounts, visitors map[int]bool, sessions int64) {
	visitors = map[int]bool{}
	c.classes = map[string]int64{"browser": 0, "automated": 0, "other": 0, "unknown": 0}
	c.agents, c.categories = map[string]int64{}, map[string]int64{}
	for _, e := range tData.events {
		if e.kind != "http" || !f.in(e) {
			continue
		}
		c.requests++
		class := classOf(e)
		c.classes[class]++
		if e.pageView {
			if class == "browser" {
				c.pageViews++
			} else if class != "automated" {
				c.unclassifiedPV++
			}
		}
		if e.status >= 500 {
			c.e5++
		} else if e.status >= 400 {
			c.e4++
		}
		if class == "browser" {
			visitors[e.visitor] = true
		}
		if class == "automated" {
			v := tData.visitors[e.visitor]
			a := catalogAgent(v.agent)
			switch {
			case a == nil:
				c.unidentified++
				c.categories["other_bot"]++
			default:
				c.agents[a.id]++
				c.categories[a.category]++
				if a.ai {
					c.ai++
				}
				// The four add up to the automated requests: unidentified agents can't be verified.
				switch v.verification {
				case "verified":
					c.verified++
				case "failed":
					c.failed++
				default:
					c.unverified++
				}
			}
		}
	}
	for _, s := range tData.sessions {
		if tData.visitors[s.visitor].class == "browser" && !s.start.Before(f.from) && s.start.Before(f.to) && (f.project == "" || tData.events[s.events[0]].project == f.project) {
			sessions++
		}
	}
	return
}

// change is a value with the previous period's and the ratio between them.
func change(cur int64, prev *int64) map[string]any {
	m := map[string]any{"current": cur, "previous": nil, "change_ratio": nil}
	if prev != nil {
		m["previous"] = *prev
		if *prev != 0 {
			m["change_ratio"] = float64(cur-*prev) / float64(*prev)
		}
	}
	return m
}

// bucketStep is a bucket's length.
func bucketStep(b string) time.Duration {
	switch b {
	case "hour":
		return time.Hour
	case "month":
		return 30 * 24 * time.Hour
	}
	return 24 * time.Hour
}

// tBuckets is the trend over the range, null before the first observation.
func tBuckets(f tFilter) []map[string]any {
	step := bucketStep(f.bucket)
	start := f.from.Truncate(step)
	out := []map[string]any{}
	for t := start; t.Before(f.to) && len(out) < 800; t = t.Add(step) {
		end := t.Add(step)
		if end.Before(tData.start) || t.Equal(end) {
			out = append(out, map[string]any{"start": t, "requests": nil, "automated_requests": nil, "page_views": nil, "visitors": nil, "sessions_started": nil,
				"responses_4xx": nil, "responses_5xx": nil})
			continue
		}
		g := f
		g.from, g.to = t, end
		c, v, s := tCount(g)
		out = append(out, map[string]any{"start": t, "requests": c.requests, "automated_requests": c.classes["automated"], "page_views": c.pageViews,
			"visitors": len(v), "sessions_started": s, "responses_4xx": c.e4, "responses_5xx": c.e5})
	}
	return out
}

// tProjectStats is one project's figures over the filter's range.
func tProjectStats(p tProject, f tFilter) map[string]any {
	g := f
	g.project = p.id
	c, v, s := tCount(g)
	return map[string]any{"id": p.id, "name": p.name, "requests": c.requests, "automated_requests": c.classes["automated"], "page_views": c.pageViews,
		"visitors": len(v), "sessions_started": s, "responses_5xx": c.e5}
}

// sessionMetrics are browser sessions' pages per session, single-page share and median duration in a filter.
func sessionMetrics(f tFilter) (pps, single, median any) {
	var pages, singles int64
	var durs []int64
	for _, s := range tData.sessions {
		if tData.visitors[s.visitor].class != "browser" || s.start.Before(f.from) || !s.start.Before(f.to) ||
			(f.project != "" && tData.events[s.events[0]].project != f.project) {
			continue
		}
		var pv int64
		for _, i := range s.events {
			if tData.events[i].pageView {
				pv++
			}
		}
		pages += pv
		if pv <= 1 {
			singles++
		}
		durs = append(durs, int64(s.end.Sub(s.start).Seconds()))
	}
	if len(durs) == 0 {
		return nil, nil, nil
	}
	sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
	n := float64(len(durs))
	return float64(pages) / n, float64(singles) / n, float64(durs[len(durs)/2])
}

// tOverview answers /v1/overview.
func tOverview(r *http.Request, f tFilter) (any, error) {
	c, v, s := tCount(f)
	var prevReq, prevPV, prevS, prevAuto *int64
	if p := (tFilter{from: f.from.Add(-f.to.Sub(f.from)), to: f.from, project: f.project}); !p.from.Before(tData.start) {
		pc, _, ps := tCount(p)
		prevReq, prevPV, prevS, prevAuto = ptr(pc.requests), ptr(pc.pageViews), ptr(ps), ptr(pc.classes["automated"])
	}
	var top []map[string]any
	for _, p := range tProjects {
		if f.project == "" || f.project == p.id {
			top = append(top, tProjectStats(p, f))
		}
	}
	sort.Slice(top, func(i, j int) bool { return top[i]["requests"].(int64) > top[j]["requests"].(int64) })
	refs := map[string]int64{}
	unassoc := int64(0)
	for _, e := range tData.events {
		if !f.in(e) || e.kind != "http" {
			continue
		}
		if e.visitor < 0 {
			unassoc++
		}
		if e.referrer != "" && e.evidence == "observed_referrer" {
			if h := hostOf(e.referrer); !isOwnHost(h) {
				refs[h]++
			}
		}
	}
	auth, sec := int64(0), int64(0)
	if tideMode() == "cloudflare" {
		auth, sec = 3, 2
	}
	win := f.to.Unix() / tWindowSeconds
	auto := c.classes["automated"]
	var share any
	if c.requests > 0 {
		share = float64(auto) / float64(c.requests)
	}
	var topAgents []map[string]any
	for id, n := range c.agents {
		a := catalogAgent(id)
		topAgents = append(topAgents, map[string]any{"id": id, "name": a.name, "operator": nullable(a.operator), "category": a.category, "requests": n})
	}
	sort.Slice(topAgents, func(i, j int) bool {
		if topAgents[i]["requests"].(int64) != topAgents[j]["requests"].(int64) {
			return topAgents[i]["requests"].(int64) > topAgents[j]["requests"].(int64)
		}
		return topAgents[i]["id"].(string) < topAgents[j]["id"].(string)
	})
	pps, single, median := sessionMetrics(f)
	var edge any
	if e := edgeTotals(f, ""); e != nil {
		edge = map[string]any{"estimated_requests": e.included, "served_from_cache": e.cached, "automated_requests": e.included / 4,
			"ai_requests": e.included / 10, "estimated_bytes": e.bytes, "excluded_requests": e.excluded}
	}
	return map[string]any{
		"requests": change(c.requests, prevReq), "traffic_classes": c.classes,
		"engagement": map[string]any{"page_views": change(c.pageViews, prevPV), "sessions_started": change(s, prevS),
			"visitors": map[string]any{"value": len(v), "unit": "visitors", "windows": []map[string]any{{"window": win,
				"window_start": time.Unix(win*tWindowSeconds, 0).UTC(), "window_end": time.Unix((win+1)*tWindowSeconds, 0).UTC(), "visitors": len(v)}}},
			"page_views_per_session": pps, "single_page_session_ratio": single, "median_session_duration_s": median,
			"unclassified_page_views": c.unclassifiedPV},
		"automated": map[string]any{"requests": change(auto, prevAuto), "share_of_requests": share, "ai_requests": c.ai, "agents": len(c.agents),
			"verified_requests": c.verified, "failed_verification_requests": c.failed, "unverified_requests": c.unverified,
			"unidentified_requests": c.unidentified,
			"top_agents":            orEmpty(topAgents), "categories": named(c.categories)},
		"ai_referrals": aiReferrals(f), "edge": edge,
		"requests_without_visitor": unassoc, "requests_excluded": monitorExcluded(f), "responses_5xx": c.e5, "responses_4xx": c.e4,
		"auth_decisions": auth, "security_events_sampled": sec, "top_projects": top, "top_referrers": named(refs), "trend": tBuckets(f),
	}, nil
}

// hostOf is a URL's host.
func hostOf(u string) string {
	u = strings.TrimPrefix(strings.TrimPrefix(u, "https://"), "http://")
	h, _, _ := strings.Cut(u, "/")
	return h
}

// isOwnHost says whether a host belongs to a counted project.
func isOwnHost(h string) bool {
	for _, p := range tProjects {
		for _, x := range p.hosts {
			if x == h {
				return true
			}
		}
	}
	return false
}

// named is counts as a list of names and counts.
func named(m map[string]int64) []map[string]any {
	out := []map[string]any{}
	for k, v := range m {
		out = append(out, map[string]any{"name": k, "count": v})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i]["count"].(int64) != out[j]["count"].(int64) {
			return out[i]["count"].(int64) > out[j]["count"].(int64)
		}
		return out[i]["name"].(string) < out[j]["name"].(string)
	})
	return out
}

// tTraffic answers /v1/traffic.
func tTraffic(r *http.Request, f tFilter) (any, error) {
	methods, statuses, browsers, systems, countries := map[string]int64{}, map[string]int64{}, map[string]int64{}, map[string]int64{}, map[string]int64{}
	basis := map[string]int64{"user_agent": 0, "historical": 0, "not_logged": 0, "none": 0}
	var bytes, samples int64
	var durs []int64
	c, _, _ := tCount(f)
	for _, e := range tData.events {
		if e.kind != "http" || !f.in(e) {
			continue
		}
		methods[e.method]++
		statuses[fmt.Sprintf("%dxx", e.status/100)]++
		basis[basisOf(e)]++
		if classOf(e) == "browser" {
			v := tData.visitors[e.visitor]
			browsers[v.browser]++
			systems[v.os]++
			countries[orUnknown(v.country)]++
		}
		bytes += 2048
		samples++
		durs = append(durs, e.durMS)
	}
	sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
	pct := func(p int) any {
		if len(durs) == 0 {
			return nil
		}
		return float64(durs[min(len(durs)-1, len(durs)*p/100)])
	}
	top, failing := routeStats(f, func(tEvent) bool { return true })
	var origin any
	if samples > 0 {
		origin = bytes
	}
	exclusions := []map[string]any{}
	if n := monitorExcluded(f); n > 0 && f.traffic == "" && f.agent == "" && f.category == "" && f.verification == "" {
		exclusions = append(exclusions, map[string]any{"name": "monitor", "count": n})
	}
	return map[string]any{
		"buckets": tBuckets(f), "methods": named(methods), "status_classes": named(statuses),
		"traffic_classes": c.classes, "classification_basis": basis, "exclusions": exclusions,
		"origin_latency_ms":  map[string]any{"samples": samples, "p50": pct(50), "p95": pct(95), "p99": pct(99)},
		"response_bytes":     map[string]any{"origin_observed": origin, "origin_samples": samples},
		"audience":           map[string]any{"browsers": named(browsers), "operating_systems": named(systems), "countries": named(countries)},
		"top_routes":         top,
		"top_failing_routes": failing,
		"edge":               edgeFull(f),
	}, nil
}

// routeStats groups the filter's requests by host and path, as Tide's RouteStats: the 20 busiest, and the 20 with most 5xx, then 4xx.
func routeStats(f tFilter, keep func(tEvent) bool) (top, failing []map[string]any) {
	routes := map[string]map[string]any{}
	add := func(r map[string]any, k string) { r[k] = r[k].(int64) + 1 }
	for _, e := range tData.events {
		if e.kind != "http" || !f.in(e) || !keep(e) {
			continue
		}
		key := e.host + e.path
		r := routes[key]
		if r == nil {
			r = map[string]any{"project": e.project, "host": e.host, "path": e.path, "route": nil,
				"requests": int64(0), "page_views": int64(0), "responses_4xx": int64(0), "responses_5xx": int64(0)}
			routes[key] = r
		}
		add(r, "requests")
		if e.pageView && classOf(e) == "browser" {
			add(r, "page_views")
		}
		switch {
		case e.status >= 500:
			add(r, "responses_5xx")
		case e.status >= 400:
			add(r, "responses_4xx")
		}
	}
	n := func(r map[string]any, k string) int64 { return r[k].(int64) }
	for _, r := range routes {
		top = append(top, r)
		if n(r, "responses_4xx")+n(r, "responses_5xx") > 0 {
			failing = append(failing, r)
		}
	}
	sort.Slice(top, func(i, j int) bool {
		if n(top[i], "requests") != n(top[j], "requests") {
			return n(top[i], "requests") > n(top[j], "requests")
		}
		return top[i]["host"].(string)+top[i]["path"].(string) < top[j]["host"].(string)+top[j]["path"].(string)
	})
	sort.Slice(failing, func(i, j int) bool {
		a, b := failing[i], failing[j]
		if n(a, "responses_5xx") != n(b, "responses_5xx") {
			return n(a, "responses_5xx") > n(b, "responses_5xx")
		}
		if n(a, "responses_4xx") != n(b, "responses_4xx") {
			return n(a, "responses_4xx") > n(b, "responses_4xx")
		}
		return a["host"].(string)+a["path"].(string) < b["host"].(string)+b["path"].(string)
	})
	return orEmpty(top[:min(len(top), 20)]), orEmpty(failing[:min(len(failing), 20)])
}

// basisOf is how an event's client was classified.
func basisOf(e tEvent) string {
	switch {
	case e.visitor < 0:
		return "not_logged"
	case tData.visitors[e.visitor].class == "unknown":
		return "none"
	case e.t.Before(tData.start.Add(3 * 24 * time.Hour)):
		return "historical" // classified by the older, coarser rules
	}
	return "user_agent"
}

// orUnknown is s, or "unknown" when it's empty.
func orUnknown(s string) string {
	if s == "" {
		return "unknown"
	}
	return s
}

// orEmpty is v, or an empty list instead of null.
func orEmpty(v []map[string]any) []map[string]any {
	if v == nil {
		return []map[string]any{}
	}
	return v
}

// projectJSON is a project as Tide lists it.
func projectJSON(p tProject) map[string]any {
	return map[string]any{"id": p.id, "name": p.name, "origin": p.origin, "aliases": orStrings(p.aliases), "hosts": p.hosts,
		"services": []string{"site"}, "created_at": tData.start, "instrumentation": instrumentation(p)}
}

// instrumentation is canonical for a project with a host the origin logs, none for one without.
func instrumentation(p tProject) map[string]any {
	for _, l := range tLogged {
		if l.id == p.id {
			return map[string]any{"state": "canonical", "requests_from": tData.start, "classified_from": tData.start}
		}
	}
	return map[string]any{"state": "none", "requests_from": nil, "classified_from": nil}
}

// orStrings is v, or an empty list instead of null.
func orStrings(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

// tProjectList answers /v1/projects.
func tProjectList(r *http.Request, f tFilter) (any, error) {
	out := []map[string]any{}
	for _, p := range tProjects {
		out = append(out, map[string]any{"project": projectJSON(p), "stats": tProjectStats(p, f)})
	}
	return out, nil
}

// tProjectDetail answers /v1/projects/{id}.
func tProjectDetail(r *http.Request, f tFilter) (any, error) {
	p := resolveProject(r.PathValue("id"))
	if p == nil {
		return nil, &tErr{404, "not_found", "nothing has that ID"}
	}
	f.project = p.id
	f.ranged = true
	tr, _ := tTraffic(r, f)
	events := map[string]int64{}
	for _, e := range tData.events {
		if e.kind == "custom" && f.in(e) {
			events[e.event]++
		}
	}
	return map[string]any{"project": projectJSON(*p), "stats": tProjectStats(*p, f), "traffic": tr, "custom_events": named(events)}, nil
}

// visitorJSON is a visitor as Tide lists it, with counts over the filter's range.
func visitorJSON(vi int, f *tFilter) map[string]any {
	v := tData.visitors[vi]
	var events, pv, sessions int64
	projects := map[string]bool{}
	for _, e := range tData.events {
		if e.visitor == vi && (f == nil || (!e.t.Before(f.from) && e.t.Before(f.to))) {
			events++
			if e.pageView && v.class == "browser" {
				pv++
			}
			projects[e.project] = true
		}
	}
	for _, s := range tData.sessions {
		if s.visitor == vi {
			sessions++
		}
	}
	var pl []string
	for p := range projects {
		pl = append(pl, p)
	}
	sort.Strings(pl)
	agents := []string{}
	if v.agent != "" {
		agents = append(agents, v.agent)
	}
	win := v.last.Unix() / tWindowSeconds
	return map[string]any{"id": v.id, "label": v.label, "window": win, "window_end": time.Unix((win+1)*tWindowSeconds, 0).UTC(),
		"first_seen": v.first, "last_seen": v.last, "events": events, "page_views": pv, "sessions": sessions, "projects": orStrings(pl),
		"traffic_classes": []string{v.class}, "agents": agents,
		"client": map[string]any{"traffic_class": v.class, "browser": nullable(v.browser), "os": nullable(v.os), "country": nullable(v.country)}}
}

// page cuts a list for limit and offset, with Tide's cursor shape.
func page[T any](all []T, f tFilter) map[string]any {
	end := min(len(all), f.offset+f.limit)
	items := all[min(f.offset, len(all)):end]
	var next any
	if end < len(all) {
		next = "c1." + base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(end)))
	}
	if items == nil {
		items = []T{}
	}
	return map[string]any{"items": items, "next_cursor": next}
}

// tVisitorList answers /v1/visitors.
func tVisitorList(r *http.Request, f tFilter) (any, error) {
	active := map[int]time.Time{}
	for _, e := range tData.events {
		if e.visitor >= 0 && f.in(e) && e.t.After(active[e.visitor]) {
			active[e.visitor] = e.t
		}
	}
	var ids []int
	for vi := range active {
		ids = append(ids, vi)
	}
	sort.Slice(ids, func(i, j int) bool { return active[ids[i]].After(active[ids[j]]) })
	var out []map[string]any
	for _, vi := range ids {
		out = append(out, visitorJSON(vi, &f))
	}
	return page(out, f), nil
}

// sessionJSON is a session as Tide lists it.
func sessionJSON(s tSession) map[string]any {
	v := tData.visitors[s.visitor]
	var events, pv int64
	projects := map[string]bool{}
	var entry, exit *tEvent
	for _, i := range s.events {
		e := tData.events[i]
		events++
		if e.pageView {
			pv++
			if entry == nil {
				entry = &tData.events[i]
			}
			exit = &tData.events[i]
		}
		if e.project != "" {
			projects[e.project] = true
		}
	}
	if entry == nil {
		entry, exit = &tData.events[s.events[0]], &tData.events[s.events[len(s.events)-1]]
	}
	var pl []string
	for p := range projects {
		pl = append(pl, p)
	}
	sort.Strings(pl)
	pg := func(e *tEvent) map[string]any {
		return map[string]any{"project": nullable(e.project), "host": nullable(e.host), "path": nullable(e.path)}
	}
	return map[string]any{"id": s.id, "visitor_id": v.id, "visitor_label": v.label, "started_at": s.start, "ended_at": s.end,
		"observed_duration_s": int64(s.end.Sub(s.start).Seconds()), "events": events, "page_views": pv, "returning": s.returning,
		"entry": pg(entry), "exit": pg(exit), "referrer": nullable(s.referrer), "referrer_ai_service": nullable(aiServiceOf(s.referrer)),
		"projects": pl, "traffic_class": v.class, "agent": nullable(v.agent), "automation": nil}
}

// tVisitorDetail answers /v1/visitors/{id}.
func tVisitorDetail(r *http.Request, f tFilter) (any, error) {
	id := r.PathValue("id")
	for vi, v := range tData.visitors {
		if v.id != id {
			continue
		}
		out := visitorJSON(vi, nil)
		out["addresses"] = []map[string]any{{"ip": v.ip, "first_seen": v.first, "last_seen": v.last}}
		var recent []map[string]any
		for _, s := range tData.sessions {
			if s.visitor == vi && len(recent) < 20 {
				recent = append(recent, sessionJSON(s))
			}
		}
		out["recent_sessions"] = orEmpty(recent)
		out["note"] = "A visitor is one client address within one 90-day window: not a verified person. Shared addresses, VPNs and NAT join people; changing addresses split them."
		return out, nil
	}
	return nil, &tErr{404, "not_found", "nothing has that ID"}
}

// tSessionList answers /v1/sessions.
func tSessionList(r *http.Request, f tFilter) (any, error) {
	var out []map[string]any
	for _, s := range tData.sessions {
		if s.start.Before(f.from) || !s.start.Before(f.to) {
			continue
		}
		v := tData.visitors[s.visitor]
		if (f.visitor != "" && v.id != f.visitor) || (f.traffic != "" && v.class != f.traffic) || (f.agent != "" && v.agent != f.agent) {
			continue
		}
		if f.project != "" {
			found := false
			for _, i := range s.events {
				found = found || tData.events[i].project == f.project
			}
			if !found {
				continue
			}
		}
		out = append(out, sessionJSON(s))
	}
	return page(out, f), nil
}

// eventJSON is an event as Tide lists it.
func eventJSON(e tEvent) map[string]any {
	var vid, vlabel any
	client := map[string]any{"traffic_class": "unknown", "basis": basisOf(e), "browser": nil, "os": nil, "agent": nil, "agent_category": nil,
		"agent_token": nil, "verification": nil, "automation": nil}
	if e.visitor >= 0 {
		v := tData.visitors[e.visitor]
		vid, vlabel = v.id, v.label
		client["traffic_class"] = v.class
		if client["basis"] == "user_agent" {
			client["browser"], client["os"] = nullable(v.browser), nullable(v.os)
		}
		if v.class == "automated" {
			client["agent_token"], client["agent_category"], client["verification"] = v.token, "other_bot", nullable(v.verification)
			if a := catalogAgent(v.agent); a != nil {
				client["agent"], client["agent_category"] = a.id, a.category
			}
		}
	}
	var status, method, path, route, ctype, dur, basis, evidence any
	if e.kind == "http" {
		status, method, path, route, ctype, dur = e.status, e.method, e.path, e.path, e.ctype, e.durMS
		if e.pageView {
			basis = "content_type"
		}
		if e.pageView || e.evidence != "" {
			evidence = nullable(e.evidence)
		}
	}
	retained := time.Since(e.t) < 29*24*time.Hour
	trust := "origin_verified"
	if e.visitor < 0 {
		trust = "unverified"
	}
	var attrs any
	if e.attrs != nil {
		attrs = e.attrs
	}
	return map[string]any{"id": e.id, "time": e.t, "kind": e.kind, "event": nullable(e.event), "action": nullable(e.action), "project": nullable(e.project),
		"service": "site", "host": nullable(e.host), "method": method, "path": path, "route": route, "status": status,
		"origin_duration_ms": dur, "content_type": ctype, "page_view": e.pageView, "page_view_basis": basis, "meaningful": !e.static && !e.background,
		"background": e.background, "static": e.static, "excluded": nullable(e.excluded), "referrer": nullable(e.referrer), "referrer_ai_service": nullable(aiServiceOf(e.referrer)),
		"referrer_evidence": evidence, "sampled": false, "sample_interval": nil, "security_action": nil, "auth_allowed": nil, "client": client, "ip_trust": trust,
		"visitor_id": vid, "visitor_label": vlabel, "session_id": nullable(e.session), "related_event_id": nil, "attributes": attrs, "sources": []string{"blackbox"},
		"refs": []map[string]any{{"source": "blackbox", "blackbox_id": e.bbID, "blackbox_epoch": "00000000-0000-4000-8000-000000000001", "likely_retained": retained}}}
}

// tSessionDetail answers /v1/sessions/{id}.
func tSessionDetail(r *http.Request, f tFilter) (any, error) {
	id := r.PathValue("id")
	for _, s := range tData.sessions {
		if s.id != id {
			continue
		}
		var timeline, steps []map[string]any
		var prev *tEvent
		for _, i := range s.events {
			e := tData.events[i]
			timeline = append(timeline, eventJSON(e))
			if !e.pageView {
				continue
			}
			if prev != nil {
				ev := e.evidence
				if ev != "observed_referrer" {
					ev = "inferred_chronology"
				}
				steps = append(steps, map[string]any{"from": map[string]any{"project": prev.project, "host": prev.host, "path": prev.path},
					"to": map[string]any{"project": e.project, "host": e.host, "path": e.path}, "evidence": ev})
			}
			prev = &tData.events[i]
		}
		return map[string]any{"session": sessionJSON(s), "timeline": timeline, "transitions": orEmpty(steps)}, nil
	}
	return nil, &tErr{404, "not_found", "nothing has that ID"}
}

// tEventList answers /v1/events.
func tEventList(r *http.Request, f tFilter) (any, error) {
	events := append(monitorChecks(f), tData.events...)
	sort.SliceStable(events, func(i, j int) bool {
		if f.order == "asc" {
			return events[i].t.Before(events[j].t)
		}
		return events[i].t.After(events[j].t)
	})
	var out []map[string]any
	for _, e := range events {
		if f.in(e) {
			out = append(out, eventJSON(e))
		}
	}
	return page(out, f), nil
}

// monitorChecks are the outside checks of the last two days: Tide lists them with the reason it leaves them out of its figures.
func monitorChecks(f tFilter) []tEvent {
	var out []tEvent
	now := time.Now().UTC()
	for t := now.Add(-48 * time.Hour).Truncate(5 * time.Minute); t.Before(now); t = t.Add(5 * time.Minute) {
		for i, h := range tEdgeHosts {
			if h.origin && hostMatches(h, f) {
				out = append(out, tEvent{id: hexID("monitor", h.host, t.Unix()), t: t.Add(time.Duration(i) * time.Second), kind: "http", project: h.project, host: h.host, method: "GET",
					path: "/healthz", status: 200, ctype: "text/plain", visitor: -1, bbID: 1 + t.Unix()/300*20 + int64(i), durMS: 1, event: "http", action: "request", excluded: "monitor"})
			}
		}
	}
	return out
}

// browserSessions are the browser sessions that started in a filter's range and project.
func browserSessions(f tFilter) []tSession {
	var out []tSession
	for _, s := range tData.sessions {
		if tData.visitors[s.visitor].class != "browser" || s.start.Before(f.from) || !s.start.Before(f.to) {
			continue
		}
		if f.project != "" && tData.events[s.events[0]].project != f.project {
			continue
		}
		out = append(out, s)
	}
	return out
}

// tReferrals answers /v1/referrals.
func tReferrals(r *http.Request, f tFilter) (any, error) {
	ext, internal, landing := map[string]int64{}, map[string]int64{}, map[string]map[string]any{}
	direct := int64(0)
	for _, s := range browserSessions(f) {
		e := tData.events[s.events[0]]
		switch h := hostOf(s.referrer); {
		case s.referrer == "":
			direct++
		case isOwnHost(h):
			internal[h]++
		default:
			ext[h]++
		}
		k := e.host + e.path
		if landing[k] == nil {
			landing[k] = map[string]any{"page": map[string]any{"project": e.project, "host": e.host, "path": e.path}, "sessions": int64(0)}
		}
		landing[k]["sessions"] = landing[k]["sessions"].(int64) + 1
	}
	var ll []map[string]any
	for _, v := range landing {
		ll = append(ll, v)
	}
	sort.Slice(ll, func(i, j int) bool { return ll[i]["sessions"].(int64) > ll[j]["sessions"].(int64) })
	return map[string]any{"ai_referrals": aiReferrals(f), "external_referrers": named(ext), "internal_referrers": named(internal),
		"direct_or_unknown_sessions": direct, "landing_pages": orEmpty(ll)}, nil
}

// tTransitions answers /v1/transitions.
func tTransitions(r *http.Request, f tFilter) (any, error) {
	flows := map[string]map[string]any{}
	both := map[[2]string]map[int]bool{}
	g := f
	g.project = ""
	for _, s := range browserSessions(g) {
		var prev *tEvent
		for _, i := range s.events {
			e := tData.events[i]
			if !e.pageView {
				continue
			}
			if prev != nil && prev.project != e.project && (f.project == "" || f.project == prev.project || f.project == e.project) {
				k := prev.project + ">" + e.project
				if flows[k] == nil {
					flows[k] = map[string]any{"from_project": prev.project, "from_host": prev.host, "to_project": e.project, "to_host": e.host,
						"total": int64(0), "observed_referrer": int64(0), "inferred_chronology": int64(0)}
				}
				flows[k]["total"] = flows[k]["total"].(int64) + 1
				if e.evidence == "observed_referrer" {
					flows[k]["observed_referrer"] = flows[k]["observed_referrer"].(int64) + 1
				} else {
					flows[k]["inferred_chronology"] = flows[k]["inferred_chronology"].(int64) + 1
				}
				pair := [2]string{min(prev.project, e.project), max(prev.project, e.project)}
				if both[pair] == nil {
					both[pair] = map[int]bool{}
				}
				both[pair][s.visitor] = true
			}
			prev = &tData.events[i]
		}
	}
	var fl, ov []map[string]any
	for _, v := range flows {
		fl = append(fl, v)
	}
	sort.Slice(fl, func(i, j int) bool { return fl[i]["total"].(int64) > fl[j]["total"].(int64) })
	for k, v := range both {
		ov = append(ov, map[string]any{"project_a": k[0], "project_b": k[1], "visitors": int64(len(v))})
	}
	sort.Slice(ov, func(i, j int) bool { return ov[i]["visitors"].(int64) > ov[j]["visitors"].(int64) })
	return map[string]any{"flows": orEmpty(fl), "visitor_overlap": orEmpty(ov)}, nil
}

// tSecurity answers /v1/security.
func tSecurity(r *http.Request, f tFilter) (any, error) {
	if tideMode() != "cloudflare" {
		return map[string]any{"auth_decisions": []any{}, "security_actions": []any{}, "events_with_visitor": 0, "events_without_visitor": 0, "recent": []any{}}, nil
	}
	return map[string]any{
		"auth_decisions":      []map[string]any{{"app": "app-0001", "host": "admin.mobasity.test", "allowed": 2, "denied": 1}},
		"security_actions":    []map[string]any{{"action": "managed_challenge", "source": "firewallcustom", "sampled_events": 2, "estimated_events": 20}},
		"events_with_visitor": 3, "events_without_visitor": 2, "recent": []any{},
	}, nil
}

// tSourceStatus is every source partition, the auxiliary history pass and address lists included.
func tSourceStatus() []map[string]any {
	now := time.Now().UTC()
	var out []map[string]any
	zero := map[string]any{"since": tData.start, "received": 0, "accepted": 0, "ignored": 0, "deduplicated": 0, "malformed": 0, "suppressed": 0,
		"attrs_lost": 0, "batches": 0, "failures": 0}
	for _, c := range tSourcesCoverage() {
		st := map[string]any{"source": c["source"], "partition": c["partition"], "capability": c["capability"], "state": c["state"], "note": c["note"],
			"epoch": nil, "coverage": "unknown", "window_end": nil, "position_at": nil, "caught_up_at": c["caught_up_at"], "delay_seconds": nil, "backfill": nil,
			"last_success_at": c["last_success_at"], "last_attempt_at": nil, "last_error_at": nil, "last_error": "", "consecutive_failures": 0,
			"last_batch_ms": nil, "newest_event_at": c["newest_event_at"], "seconds_since_newest_event": nil, "durable": zero, "runtime": nil}
		if c["label"] != nil {
			st["label"] = c["label"]
		}
		if c["state"] != "disabled" {
			n := int64(len(tData.events))
			st["coverage"], st["last_attempt_at"], st["last_batch_ms"], st["position_at"] = c["capability"], now.Add(-20*time.Second), 4, c["caught_up_at"]
			st["delay_seconds"], st["seconds_since_newest_event"] = 5.0, now.Sub(c["newest_event_at"].(time.Time)).Seconds()
			st["durable"] = map[string]any{"since": tData.start, "received": n + 812, "accepted": n, "ignored": 790, "deduplicated": 14, "malformed": 8, "suppressed": 0,
				"attrs_lost": 0, "batches": 6480, "failures": 3}
			if c["source"] == "blackbox" {
				st["epoch"], st["coverage"] = "00000000-0000-4000-8000-000000000001", "complete_within_retention"
			}
			if c["source"] == "cloudflare_edge" {
				from, to := edgeDetailedFrom(now), now.Truncate(time.Hour)
				st["backfill"] = map[string]any{"state": "complete", "from": from, "to": from.Add(time.Hour), "position": to, "progress": 1.0, "completed_at": from.Add(time.Hour)}
			}
			if c["state"] == "degraded" {
				st["last_error"], st["last_error_at"], st["consecutive_failures"] = "Blackbox answered 503: its database is unavailable", now.Add(-40*time.Second), 4
				st["delay_seconds"] = 340.0
			}
		}
		out = append(out, st)
	}
	// The history pass and the address lists: auxiliary, never an answer's coverage.
	hist := map[string]any{"source": "blackbox", "partition": "history", "capability": "backfill", "state": "ok", "note": "a one-time pass reclassifying stored requests",
		"epoch": nil, "coverage": "complete", "window_end": nil, "position_at": tData.start.Add(3 * 24 * time.Hour), "caught_up_at": tData.start.Add(3 * 24 * time.Hour),
		"delay_seconds": nil, "backfill": map[string]any{"state": "complete", "from": tData.start, "to": tData.start.Add(3 * 24 * time.Hour),
			"position": tData.start.Add(3 * 24 * time.Hour), "progress": 1.0, "completed_at": tData.start.Add(4 * 24 * time.Hour)},
		"last_success_at": tData.start.Add(4 * 24 * time.Hour), "last_attempt_at": tData.start.Add(4 * 24 * time.Hour), "last_error_at": nil, "last_error": "",
		"consecutive_failures": 0, "last_batch_ms": 40, "newest_event_at": nil, "seconds_since_newest_event": nil, "durable": zero, "runtime": nil}
	out = append(out, hist)
	// Sonar's project list: hostnames and policies from labels; a label it couldn't use is a warning while Tide is partial.
	meta := map[string]any{"source": "sonar", "partition": "projects", "capability": "reference", "state": "ok",
		"note": "project hostnames and analytics policies, from each service's labels", "epoch": nil, "coverage": "loaded",
		"window_end": now.Add(-2 * time.Minute), "position_at": now.Add(-2 * time.Minute), "caught_up_at": now.Add(-2 * time.Minute), "delay_seconds": 0.0,
		"backfill": nil, "last_success_at": now.Add(-90 * time.Second), "last_attempt_at": now.Add(-90 * time.Second), "last_error_at": nil, "last_error": "",
		"consecutive_failures": 0, "last_batch_ms": 3, "newest_event_at": nil, "seconds_since_newest_event": nil, "durable": zero, "runtime": nil}
	switch tideMode() {
	case "partial":
		meta["runtime"] = map[string]any{"name": "sonar", "enabled": true, "state": "running", "last_error_at": nil, "consecutive_failures": 0,
			"last_success_at": now.Add(-90 * time.Second), "backlog": false, "last_batch_ms": 3, "received": 6, "accepted": 6, "ignored": 0, "deduplicated": 0,
			"malformed": 0, "suppressed": 0, "failed": 0, "warnings": []string{sonarWarning}}
	case "cloudflare":
		meta["state"], meta["consecutive_failures"], meta["last_error_at"] = "degraded", 3, now.Add(-4*time.Minute)
		meta["last_error"] = "Sonar: its snapshot is stale (fresh: false); keeping the last good mapping"
	}
	out = append(out, meta)
	for _, l := range tLists {
		st := map[string]any{"source": "verification", "partition": l.id, "capability": "reference", "state": "ok", "note": "published addresses of " + l.operator,
			"epoch": nil, "coverage": "loaded", "window_end": now.Add(-3 * time.Hour), "position_at": now.Add(-3 * time.Hour), "caught_up_at": now.Add(-3 * time.Hour),
			"delay_seconds": 0.0, "backfill": nil, "last_success_at": now.Add(-3 * time.Hour), "last_attempt_at": now.Add(-3 * time.Hour), "last_error_at": nil,
			"last_error": "", "consecutive_failures": 0, "last_batch_ms": 120, "newest_event_at": nil, "seconds_since_newest_event": nil, "durable": zero, "runtime": nil}
		if !l.loaded {
			st["state"], st["coverage"], st["window_end"], st["position_at"], st["caught_up_at"], st["last_success_at"], st["delay_seconds"] = "unknown", "unknown", nil, nil, nil, nil, nil
			st["last_error"], st["last_error_at"], st["consecutive_failures"] = "the list's address answered 404", now.Add(-3*time.Hour), 2
		}
		out = append(out, st)
	}
	return out
}

// sonarWarning is a label Tide couldn't use, as its Sonar source reports it.
const sonarWarning = "typo-web/site: label com.mobasity.analytics is \"operational\", not audience or operational-only, so its hostnames keep their last known policy"

// tStatus answers /v1/status.
func tStatus(r *http.Request, f tFilter) (any, error) {
	attention := []string{}
	if tideMode() == "partial" {
		attention = append(attention, "blackbox/feed is degraded: Blackbox answered 503: its database is unavailable", "sonar: "+sonarWarning)
	}
	return map[string]any{"version": "v0.1.4-dev", "started_at": tData.start.Add(44 * 24 * time.Hour), "ingesting": true, "sources": tSourceStatus(),
		"gaps_noted_24h": map[bool]int{true: 1, false: 0}[tideMode() == "partial"], "storage": map[string]any{"database_bytes": 312 << 20, "warning_level": "none"},
		"api":       map[string]any{"requests": 1840, "errors_5xx": 0, "throttled_429": 2, "p50_ms": 3.1, "p95_ms": 18.4, "sampled_requests": 1840},
		"attention": attention, "counter_semantics": map[string]any{"durable": "since each source's first read; they survive restarts", "runtime": "since started_at; reset on restart"},
	}, nil
}

// tSources answers /v1/sources.
func tSources(r *http.Request, f tFilter) (any, error) { return tSourceStatus(), nil }

// tStorage answers /v1/storage.
func tStorage(r *http.Request, f tFilter) (any, error) {
	var samples []map[string]any
	day := time.Now().UTC().Truncate(24 * time.Hour)
	for i := 30; i >= 0; i-- {
		samples = append(samples, map[string]any{"day": day.AddDate(0, 0, -i), "database_bytes": int64(200<<20) + int64(30-i)*int64(3700<<10)})
	}
	return map[string]any{"database_bytes": 312 << 20, "categories_sampled_at": time.Now().UTC().Add(-20 * time.Minute),
		"category_bytes": map[string]int64{"events": 140 << 20, "observations": 98 << 20, "observation_ips": 21 << 20, "sessions": 18 << 20, "visitors": 6 << 20,
			"visitor_ips": 2 << 20, "edge": 9 << 20, "edge_history": 1 << 20, "gaps": 1 << 20, "access_audit": 1 << 19, "storage_samples": 1 << 18, "other": 25 << 20},
		"estimated_rows": map[string]int64{"events": int64(len(tData.events)), "sessions": int64(len(tData.sessions)), "visitors": int64(len(tData.visitors))},
		"warn_gb":        4, "urgent_gb": 5, "warning_level": "none", "last_warned_at": nil, "growth_bytes_per_day": 3.7 * (1 << 20), "growth_bytes_per_30_days": 111.0 * (1 << 20),
		"projected_days_to_warn": 1022.0, "projected_days_to_urgent": 1298.0, "growth_basis": "samples", "oldest_event": tData.start, "oldest_observation": tData.start, "daily_samples": samples,
		"notes": []string{"sizes include indexes; nothing is deleted automatically when a threshold is passed"}}, nil
}
