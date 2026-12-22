// Package web serves Vista's pages and the JSON API they read.
package web

import (
	"bytes"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/lsariol/vista/internal/dashboard"
	"github.com/lsariol/vista/internal/source"
)

//go:embed static
var static embed.FS

// Server answers Vista's HTTP requests.
type Server struct {
	src     *source.Set
	log     *slog.Logger
	version string
	now     func() time.Time
}

// New returns Vista's handler. Sign-in is checked in front of it (access).
func New(src *source.Set, log *slog.Logger, version string) http.Handler {
	s := &Server{src: src, log: log, version: version, now: time.Now}
	files, err := fs.Sub(static, "static")
	if err != nil {
		panic(err) // the embedded folder is part of the build
	}
	page, err := loadAssets(files)
	if err != nil {
		panic(err) // the embedded folder is part of the build
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.healthz)
	mux.HandleFunc("GET /api/v1/overview", s.overview)
	mux.HandleFunc("GET /api/v1/activity", s.activity)
	mux.HandleFunc("GET /api/v1/incidents", s.incidents)
	mux.HandleFunc("GET /api/v1/logs", s.logs)
	mux.HandleFunc("GET /api/v1/logs/{id}/context", s.logContext)
	mux.HandleFunc("GET /api/v1/log-sources", s.logSources)
	mux.HandleFunc("GET /api/v1/error-counts", s.errorCounts)
	mux.HandleFunc("GET /api/v1/deployments/{id}", s.deployment)
	mux.HandleFunc("GET /api/v1/projects/{name}/releases", s.releases)
	mux.HandleFunc("GET /api/v1/projects/{name}/usage", s.usage)
	s.routeAnalytics(mux)
	mux.HandleFunc("GET /api/", func(w http.ResponseWriter, r *http.Request) {
		s.writeError(w, r, http.StatusNotFound, "No such API path.")
	})
	page.route(mux)
	return securityHeaders(page.build, mux)
}

// assets is the page and its files, served under their build, a hash that gives each deploy new addresses.
type assets struct {
	build string
	index []byte // index.html with the build filled in
	files fs.FS
}

// loadAssets reads the embedded files and works out their build.
func loadAssets(files fs.FS) (*assets, error) {
	sum := sha256.New()
	err := fs.WalkDir(files, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := fs.ReadFile(files, path)
		if err != nil {
			return err
		}
		fmt.Fprintf(sum, "%s\x00%d\x00", path, len(b))
		sum.Write(b)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("static files: %w", err)
	}
	raw, err := fs.ReadFile(files, "index.html")
	if err != nil {
		return nil, fmt.Errorf("static files: %w", err)
	}
	build := hex.EncodeToString(sum.Sum(nil))[:16]
	return &assets{build: build, index: bytes.ReplaceAll(raw, []byte("{{build}}"), []byte(build)), files: files}, nil
}

// route serves the page, its versioned files, and the files' plain names for pages loaded before a deploy.
func (a *assets) route(mux *http.ServeMux) {
	index := func(w http.ResponseWriter, r *http.Request) {
		// Never kept: the page names the files of the build it came with.
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if _, err := w.Write(a.index); err != nil {
			return // the browser went away
		}
	}
	mux.HandleFunc("GET /{$}", index)
	mux.HandleFunc("GET /index.html", index)
	files := http.FileServerFS(a.files)
	mux.HandleFunc("GET /assets/{build}/{file}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("build") != a.build || r.PathValue("file") == "index.html" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "Not found: Vista has been updated since this page loaded. Reload it.", http.StatusNotFound)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/" + r.PathValue("file")
		files.ServeHTTP(w, r2)
	})
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
}

// csp allows only Vista's own files, since source values are put on the page as text.
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
	"base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

// securityHeaders sets the safety headers and the build, which tells an open page Vista was updated.
func securityHeaders(build string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Vista-Build", build)
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}

// healthz answers the health check, which needs no sign-in.
func (s *Server) healthz(w http.ResponseWriter, r *http.Request) {
	s.writeJSON(w, r, http.StatusOK, map[string]string{"status": "ok", "version": s.version})
}

// rangeParam reads ?range=, defaulting to def.
func rangeParam(r *http.Request, def string) (string, bool) {
	v := r.URL.Query().Get("range")
	if v == "" {
		return def, true
	}
	_, ok := source.RangeDuration(v)
	return v, ok
}

const badRange = "range must be 1h, 24h, 7d or 30d."

// overview is the Overview's data, which Projects, Spark and Sources share.
func (s *Server) overview(w http.ResponseWriter, r *http.Request) {
	rng, ok := rangeParam(r, "1h")
	if !ok {
		s.writeError(w, r, http.StatusBadRequest, badRange)
		return
	}
	ctx := r.Context()
	in := dashboard.Inputs{Now: s.now(), Range: rng}
	var mu sync.Mutex
	var states []source.Status
	stale := map[string]dashboard.StaleAnswer{}
	// note keeps a cache's status, and marks the field it fills when that's an older answer.
	note := func(field string, st source.Status) {
		mu.Lock()
		defer mu.Unlock()
		states = append(states, st)
		dashboard.NoteStale(stale, field, st)
	}
	parallel(
		func() {
			v, have, st := s.src.SonarStatus.Get(ctx)
			if have {
				in.Status = &v
			}
			in.StatusState = st
			note("projects", st)
		},
		func() {
			v, have, st := s.src.SonarHost[rng].Get(ctx)
			if have {
				in.History = &v
			}
			note("host", st)
		},
		func() {
			v, have, st := s.src.SonarHost["24h"].Get(ctx)
			if have {
				in.Day = &v
			}
			note("", st)
		},
		func() {
			v, have, st := s.src.Gaps["24h"].Get(ctx)
			in.Gaps24h, in.GapsKnown = v, have && st.State == source.OK
			note("logs", st)
		},
		func() {
			v, have, st := s.src.BlackboxStatus.Get(ctx)
			if have {
				in.Blackbox, in.BlackboxCurrent = &v, st.State == source.OK
			}
			note("logs", st)
		},
		func() {
			v, have, st := s.src.LighthouseProjects.Get(ctx)
			in.Lighthouse, in.LHKnown = v, have
			note("deploys", st)
		},
		func() {
			v, have, st := s.src.Deployments[rng].Get(ctx)
			in.Deploys, in.DeploysKnown = v, have
			note("deploys", st)
		},
		func() {
			v, have, st := s.src.Deployments["24h"].Get(ctx)
			in.DayDeploys, in.DayKnown = v, have
			note("deploys", st)
		},
		func() {
			v, have, st := s.src.States["24h"].Get(ctx)
			if have {
				in.DayStates = &v
			}
			note("recovered", st)
		},
		func() {
			v, have, st := s.src.SonarProjects.Get(ctx)
			if have {
				in.Projects = &v
			}
			note("containers", st)
		},
		func() {
			v, have, st := s.src.Conditions.Get(ctx)
			if have {
				in.Conditions, in.CondCurrent = &v, st.State == source.OK
			}
			note("spark", st)
		},
		func() {
			v, have, st := s.src.Databases.Get(ctx)
			if have {
				in.Databases = &v
			}
			note("databases", st)
		},
		func() {
			v, have, st := s.src.Disk.Get(ctx)
			if have {
				in.Disk = &v
			}
			note("disk", st)
		},
		func() {
			v, have, st := s.src.Hosts[source.HostsRange(rng)].Get(ctx)
			if have {
				in.Traffic = &v
			}
			note("traffic", st)
		},
		func() {
			v, have, st := s.src.ErrorCounts[rng].Get(ctx)
			if have {
				in.ErrorCounts = &v
			}
			note("errors", st)
		},
		func() {
			v, have, st := s.src.ErrorGroups[rng].Get(ctx)
			if have {
				in.ErrorGroups = &v
			}
			note("errors", st)
		},
		func() {
			v, have, st := s.src.TideStatus.Get(ctx)
			if have {
				in.TideStatus, in.TideCurrent = &v.Data, st.State == source.OK
			}
			note("", st)
		},
	)
	in.SourceStates = orderSources(states)
	in.Stale = stale
	s.writeJSON(w, r, http.StatusOK, dashboard.BuildOverview(in))
}

// sourceOrder is the order sources are listed in.
var sourceOrder = map[string]int{"sonar": 0, "blackbox": 1, "lighthouse": 2, "tide": 3}

// orderSources puts the sources in sourceOrder.
func orderSources(states []source.Status) []source.Status {
	out := make([]source.Status, len(states))
	copy(out, states)
	for i := 1; i < len(out); i++ { // tiny list: insertion sort, stable
		for j := i; j > 0 && sourceOrder[out[j].ID] < sourceOrder[out[j-1].ID]; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}

// activity is the Activity timeline's data.
func (s *Server) activity(w http.ResponseWriter, r *http.Request) {
	rng, ok := rangeParam(r, "24h")
	if !ok {
		s.writeError(w, r, http.StatusBadRequest, badRange)
		return
	}
	ctx := r.Context()
	in := dashboard.ActivityInputs{Now: s.now(), Range: rng}
	var states [6]source.Status
	parallel(
		func() {
			v, have, st := s.src.SonarHost[rng].Get(ctx)
			if have {
				in.History = &v
			}
			states[0] = st
		},
		func() {
			v, _, st := s.src.Gaps[rng].Get(ctx)
			in.Gaps = v
			states[1] = st
		},
		func() {
			v, have, st := s.src.Deployments[rng].Get(ctx)
			in.Deploys, in.DeploysKnown = v, have
			states[2] = st
		},
		func() {
			v, have, st := s.src.States[rng].Get(ctx)
			if have {
				in.States = &v
			}
			states[3] = st
		},
		func() {
			v, have, st := s.src.ErrorCounts[rng].Get(ctx)
			if have {
				in.ErrorCounts = &v
			}
			states[4] = st
		},
		func() {
			v, have, st := s.src.SonarProjects.Get(ctx)
			if have {
				in.Projects = &v
			}
			states[5] = st
		},
	)
	in.SourceStates = states[:]
	s.writeJSON(w, r, http.StatusOK, dashboard.BuildActivity(in))
}

// incidents is the Incidents page's data.
func (s *Server) incidents(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var status *source.SonarStatus
	var spans *source.SonarStates
	var states [2]source.Status
	parallel(
		func() {
			v, have, st := s.src.SonarStatus.Get(ctx)
			if have {
				status = &v
			}
			states[0] = st
		},
		func() {
			v, have, st := s.src.States["30d"].Get(ctx)
			if have {
				spans = &v
			}
			states[1] = st
		},
	)
	s.writeJSON(w, r, http.StatusOK, dashboard.BuildIncidents(s.now(), status, spans, states[:]))
}

// errorCounts is Blackbox's warn and error lines per bucket over a range.
func (s *Server) errorCounts(w http.ResponseWriter, r *http.Request) {
	rng, ok := rangeParam(r, "24h")
	if !ok {
		s.writeError(w, r, http.StatusBadRequest, badRange)
		return
	}
	v, have, st := s.src.ErrorCounts[rng].Get(r.Context())
	var errs *dashboard.Errors
	if have {
		errs = dashboard.ErrorsFrom(&v)
	}
	s.writeJSON(w, r, http.StatusOK, map[string]any{"range": rng, "errors": errs, "source": st})
}

// logSources lists the projects and services Blackbox holds lines for.
func (s *Server) logSources(w http.ResponseWriter, r *http.Request) {
	v, _, st := s.src.LogSources.Get(r.Context())
	if v == nil {
		v = []source.LogSource{}
	}
	s.writeJSON(w, r, http.StatusOK, map[string]any{"sources": v, "source": st})
}

var (
	cursorPattern = regexp.MustCompile(`^[A-Za-z0-9_=-]{1,200}$`)
	namePattern   = regexp.MustCompile(`^[A-Za-z0-9._-]{1,100}$`)
)

// parseLogQuery checks a log search's parameters before they reach Blackbox.
func parseLogQuery(r *http.Request, now time.Time) (source.LogQuery, error) {
	v := r.URL.Query()
	q := source.LogQuery{Order: "newest", Limit: 100}

	if rng := v.Get("range"); rng != "" {
		d, ok := source.RangeDuration(rng)
		if !ok {
			return q, errors.New(badRange)
		}
		q.To = now.UTC()
		q.From = q.To.Add(-d)
	}
	for key, dst := range map[string]*time.Time{"from": &q.From, "to": &q.To} {
		if raw := v.Get(key); raw != "" {
			t, err := time.Parse(time.RFC3339, raw)
			if err != nil {
				return q, errors.New(key + " must be an RFC 3339 time, such as 2026-11-18T12:00:00Z.")
			}
			*dst = t
		}
	}
	if !q.From.IsZero() && !q.To.IsZero() && !q.From.Before(q.To) {
		return q, errors.New("from must be before to.")
	}
	for key, dst := range map[string]*[]string{"project": &q.Projects, "service": &q.Services} {
		vals := v[key]
		if len(vals) > 10 {
			return q, errors.New("at most 10 " + key + " values.")
		}
		for _, val := range vals {
			if val == "" {
				continue
			}
			if !namePattern.MatchString(val) {
				return q, errors.New(key + " must be a plain name.")
			}
			*dst = append(*dst, val)
		}
	}
	if fields := v["field"]; len(fields) > 5 {
		return q, errors.New("at most 5 field filters.")
	} else {
		for _, f := range fields {
			if f == "" {
				continue
			}
			if !strings.Contains(f, "=") || len(f) > 200 {
				return q, errors.New("field must be key=value, such as request_id=abc.")
			}
			q.Fields = append(q.Fields, f)
		}
	}
	q.Version = v.Get("version")
	if q.Version != "" && !namePattern.MatchString(q.Version) {
		return q, errors.New("version must be a plain version, such as v1.3.0.")
	}
	switch q.Level = v.Get("level"); q.Level {
	case "", "debug", "info", "warn", "error":
	default:
		return q, errors.New("level must be debug, info, warn or error.")
	}
	switch q.Stream = v.Get("stream"); q.Stream {
	case "", "stdout", "stderr":
	default:
		return q, errors.New("stream must be stdout or stderr.")
	}
	if q.Q = strings.TrimSpace(v.Get("q")); len(q.Q) > 200 {
		return q, errors.New("the search text is limited to 200 characters.")
	}
	if o := v.Get("order"); o != "" {
		if o != "newest" && o != "oldest" {
			return q, errors.New("order must be newest or oldest.")
		}
		q.Order = o
	}
	if l := v.Get("limit"); l != "" {
		n, err := strconv.Atoi(l)
		if err != nil || n < 1 || n > 500 {
			return q, errors.New("limit must be between 1 and 500.")
		}
		q.Limit = n
	}
	if c := v.Get("cursor"); c != "" {
		if !cursorPattern.MatchString(c) {
			return q, errors.New("cursor isn't one Blackbox gave.")
		}
		q.Cursor = c
	}
	return q, nil
}

// logs runs a checked log search on Blackbox.
func (s *Server) logs(w http.ResponseWriter, r *http.Request) {
	q, err := parseLogQuery(r, s.now())
	if err != nil {
		s.writeError(w, r, http.StatusBadRequest, err.Error())
		return
	}
	page, err := s.src.SearchLogs(r.Context(), q)
	if err != nil {
		s.sourceError(w, r, "log search", err)
		return
	}
	if page.Records == nil {
		page.Records = []source.LogRecord{}
	}
	s.writeJSON(w, r, http.StatusOK, page)
}

// logContext returns the lines around one log line.
func (s *Server) logContext(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		s.writeError(w, r, http.StatusBadRequest, "The log line's id must be a positive number.")
		return
	}
	side := func(key string) (int, bool) {
		raw := r.URL.Query().Get(key)
		if raw == "" {
			return 20, true
		}
		n, err := strconv.Atoi(raw)
		return n, err == nil && n >= 0 && n <= 200
	}
	before, ok1 := side("before")
	after, ok2 := side("after")
	if !ok1 || !ok2 {
		s.writeError(w, r, http.StatusBadRequest, "before and after must be between 0 and 200.")
		return
	}
	c, err := s.src.LogContext(r.Context(), id, before, after)
	if err != nil {
		s.sourceError(w, r, "log context", err)
		return
	}
	if c.Records == nil {
		c.Records = []source.LogRecord{}
	}
	s.writeJSON(w, r, http.StatusOK, c)
}

// deployment returns one Lighthouse deploy with its steps.
func (s *Server) deployment(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		s.writeError(w, r, http.StatusBadRequest, "The deploy's id must be a positive number.")
		return
	}
	d, err := s.src.Deployment(r.Context(), id)
	if err != nil {
		s.sourceError(w, r, "deployment", err)
		return
	}
	if d.Steps == nil {
		d.Steps = []source.LighthouseStep{}
	}
	s.writeJSON(w, r, http.StatusOK, d)
}

// releases returns a project's version tags from Lighthouse.
func (s *Server) releases(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !namePattern.MatchString(name) {
		s.writeError(w, r, http.StatusBadRequest, "The project must be a plain name.")
		return
	}
	rel, err := s.src.Releases(r.Context(), name)
	if err != nil {
		s.sourceError(w, r, "releases", err)
		return
	}
	if rel == nil {
		rel = []source.LighthouseRelease{}
	}
	s.writeJSON(w, r, http.StatusOK, map[string]any{"releases": rel})
}

// usage returns one project's resource use over a range.
func (s *Server) usage(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !namePattern.MatchString(name) {
		s.writeError(w, r, http.StatusBadRequest, "The project must be a plain name.")
		return
	}
	rng, ok := rangeParam(r, "24h")
	if !ok {
		s.writeError(w, r, http.StatusBadRequest, badRange)
		return
	}
	u, err := s.src.Usage(r.Context(), name, rng)
	if err != nil {
		s.sourceError(w, r, "usage", err)
		return
	}
	if u.Services == nil {
		u.Services = []source.ServiceUsage{}
	}
	s.writeJSON(w, r, http.StatusOK, u)
}

// notFound says what a 404 from each call means.
var notFound = map[string]string{
	"log context": "Blackbox no longer has that log line: it may be past retention.",
	"deployment":  "Lighthouse has no deploy with that id: its project may have been removed.",
	"releases":    "Lighthouse doesn't know that project.",
}

// sourceError answers a failed call to a source.
func (s *Server) sourceError(w http.ResponseWriter, r *http.Request, what string, err error) {
	switch {
	case errors.Is(err, source.ErrLogsNotConnected), errors.Is(err, source.ErrLighthouseNotConnected), errors.Is(err, source.ErrSonarNotConnected):
		s.writeError(w, r, http.StatusServiceUnavailable, err.Error())
	case errors.Is(err, source.ErrNotFound):
		msg := notFound[what]
		if msg == "" {
			msg = "Not found."
		}
		s.writeError(w, r, http.StatusNotFound, msg)
	default:
		s.logFailed(r, what, err)
		s.writeError(w, r, http.StatusBadGateway, err.Error())
	}
}

// logFailed notes a failed source call; one the browser gave up on, by leaving the page, isn't a failure.
func (s *Server) logFailed(r *http.Request, what string, err error, fields ...any) {
	level := slog.LevelWarn
	if r.Context().Err() != nil {
		level = slog.LevelDebug
	}
	s.log.Log(r.Context(), level, "source call failed", append([]any{"component", "http", "call", what, "err", err}, fields...)...)
}

// parallel runs fns at once and waits for all of them.
func parallel(fns ...func()) {
	var wg sync.WaitGroup
	for _, f := range fns {
		wg.Add(1)
		go func() {
			defer wg.Done()
			f()
		}()
	}
	wg.Wait()
}

// writeJSON answers v as JSON, or 500 if v can't be encoded.
func (s *Server) writeJSON(w http.ResponseWriter, r *http.Request, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		s.log.Error("response not encoded", "component", "http", "path", r.URL.Path, "err", fmt.Errorf("json: %w", err))
		status, body = http.StatusInternalServerError, []byte(`{"error":"Vista couldn't encode its answer; see its logs."}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if _, err := w.Write(append(body, '\n')); err != nil {
		s.log.Debug("response not written", "component", "http", "path", r.URL.Path, "err", fmt.Errorf("http: %w", err))
	}
}

// writeError answers an error message as JSON.
func (s *Server) writeError(w http.ResponseWriter, r *http.Request, status int, msg string) {
	s.writeJSON(w, r, status, map[string]string{"error": msg})
}
