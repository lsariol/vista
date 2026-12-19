package web

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/lsariol/vista/internal/source"
)

// Tide's bounds, checked here too so a bad request never reaches it.
const (
	tideMaxRange     = 366 * 24 * time.Hour
	tideMaxHourRange = 31 * 24 * time.Hour
	tideMaxLimit     = 500
)

var (
	tideLabel  = regexp.MustCompile(`^[A-Za-z0-9_.:\-]{1,128}$`)
	tideID     = regexp.MustCompile(`^[0-9a-f]{32}$`)
	tideCursor = regexp.MustCompile(`^[A-Za-z0-9._=-]{1,512}$`)
)

// Each endpoint's parameters, as Tide's own allow-lists have them.
var (
	tideRange  = []string{"from", "to"}
	tideCommon = []string{"from", "to", "project", "service", "host", "source", "event", "action"}
	tideClient = []string{"traffic", "agent", "category", "verification"}
	tidePage   = []string{"limit", "cursor"}
)

// join puts parameter lists together.
func join(groups ...[]string) []string {
	var out []string
	for _, g := range groups {
		out = append(out, g...)
	}
	return out
}

// tideRoute is one of Vista's analytics paths and the one Tide path it reads.
type tideRoute struct {
	path     string                                                                                 // Vista's path
	tidePath func(r *http.Request) (string, bool)                                                   // Tide's path; false for a malformed ID
	params   []string                                                                               // the parameters it takes
	fetch    func(ctx context.Context, s *source.Set, path string, q source.TideQuery) (any, error) // typed read
	notFound string                                                                                 // what a 404 means here
}

// fixed is a Tide path without an ID.
func fixed(p string) func(*http.Request) (string, bool) {
	return func(*http.Request) (string, bool) { return p, true }
}

// withID is a Tide path ending in the request's {id}, if it matches pattern.
func withID(prefix string, pattern *regexp.Regexp) func(*http.Request) (string, bool) {
	return func(r *http.Request) (string, bool) {
		id := r.PathValue("id")
		return prefix + id, pattern.MatchString(id)
	}
}

// read is a typed Tide read for the route table.
func read[T any]() func(context.Context, *source.Set, string, source.TideQuery) (any, error) {
	return func(ctx context.Context, s *source.Set, path string, q source.TideQuery) (any, error) {
		return source.TideGet[T](ctx, s, path, q)
	}
}

// tideRoutes is every analytics path Vista serves; nothing else reaches Tide.
var tideRoutes = []tideRoute{
	{path: "overview", tidePath: fixed("/v1/overview"), params: join(tideCommon, []string{"bucket"}), fetch: read[source.TideOverview]()},
	{path: "traffic", tidePath: fixed("/v1/traffic"), params: join(tideCommon, tideClient, []string{"bucket"}), fetch: read[source.TideTraffic]()},
	{path: "projects", tidePath: fixed("/v1/projects"), params: tideRange, fetch: read[[]source.TideProjectSummary]()},
	{path: "projects/{id}", tidePath: withID("/v1/projects/", tideLabel), params: join(tideRange, []string{"bucket"}),
		fetch: read[source.TideProjectDetail](), notFound: "Tide doesn't count this project: no project has that ID or alias."},
	{path: "visitors", tidePath: fixed("/v1/visitors"), params: join(tideCommon, tideClient, tidePage), fetch: read[source.TideList[source.TideVisitor]]()},
	{path: "visitors/{id}", tidePath: withID("/v1/visitors/", tideID), fetch: read[source.TideVisitorDetail](),
		notFound: "Tide has no visitor with that ID: its data was deleted, or the visitor key changed."},
	{path: "sessions", tidePath: fixed("/v1/sessions"), params: join(tideRange, []string{"project", "visitor", "traffic", "agent"}, tidePage),
		fetch: read[source.TideList[source.TideSession]]()},
	{path: "sessions/{id}", tidePath: withID("/v1/sessions/", tideID), fetch: read[source.TideSessionDetail](),
		notFound: "Tide has no session with that ID now: a late event may have changed or merged it."},
	{path: "events", tidePath: fixed("/v1/events"), params: join(tideCommon, tideClient, tidePage, []string{"order", "kind", "visitor", "session"}),
		fetch: read[source.TideList[source.TideEvent]]()},
	{path: "referrals", tidePath: fixed("/v1/referrals"), params: join(tideRange, []string{"project", "host"}), fetch: read[source.TideReferrals]()},
	{path: "transitions", tidePath: fixed("/v1/transitions"), params: join(tideRange, []string{"project"}), fetch: read[source.TideTransitions]()},
	{path: "security", tidePath: fixed("/v1/security"), params: join(tideRange, []string{"project", "host"}), fetch: read[source.TideSecurity]()},
	{path: "agents", tidePath: fixed("/v1/agents"), params: join(tideRange, []string{"project", "host", "category", "verification", "bucket"}),
		fetch: read[source.TideAgents]()},
	{path: "agents/{id}", tidePath: withID("/v1/agents/", tideLabel), params: join(tideRange, []string{"project", "host", "verification", "bucket"}),
		fetch: read[source.TideAgentDetail](), notFound: "Tide's catalog has no agent with that ID."},
	{path: "hosts", tidePath: fixed("/v1/hosts"), params: join(tideRange, []string{"project", "host", "bucket"}), fetch: read[source.TideHosts]()},
	{path: "catalog", tidePath: fixed("/v1/catalog"), fetch: read[source.TideCatalog]()},
	{path: "sources", tidePath: fixed("/v1/sources"), fetch: read[[]source.TideSourceStatus]()},
	{path: "storage", tidePath: fixed("/v1/storage"), fetch: read[source.TideStorage]()},
	{path: "status", tidePath: fixed("/v1/status"), fetch: read[source.TideStatus]()},
}

// routeAnalytics adds the analytics paths to mux.
func (s *Server) routeAnalytics(mux *http.ServeMux) {
	for _, rt := range tideRoutes {
		mux.HandleFunc("GET /api/v1/analytics/"+rt.path, s.analytics(rt))
	}
	mux.HandleFunc("GET /api/v1/analytics/health", s.analyticsHealth)
}

// analytics checks a request against its route and answers with Tide's typed envelope.
func (s *Server) analytics(rt tideRoute) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		path, ok := rt.tidePath(r)
		if !ok {
			s.writeError(w, r, http.StatusBadRequest, "That ID isn't one Tide gives.")
			return
		}
		q, err := parseTideQuery(r, rt.params)
		if err != nil {
			s.writeError(w, r, http.StatusBadRequest, err.Error())
			return
		}
		v, err := rt.fetch(r.Context(), s.src, path, q)
		if err != nil {
			s.tideError(w, r, rt, err)
			return
		}
		s.writeJSON(w, r, http.StatusOK, v)
	}
}

// analyticsHealth is Tide's liveness and readiness, with whether Vista is connected.
func (s *Server) analyticsHealth(w http.ResponseWriter, r *http.Request) {
	if !s.src.TideConnected() {
		s.writeJSON(w, r, http.StatusOK, map[string]any{"connected": false, "detail": source.ErrTideNotConnected.Error()})
		return
	}
	h, err := s.src.TideProbe(r.Context())
	if err != nil {
		s.writeJSON(w, r, http.StatusOK, map[string]any{"connected": true, "reachable": false, "detail": err.Error()})
		return
	}
	s.writeJSON(w, r, http.StatusOK, map[string]any{"connected": true, "reachable": true, "health": h})
}

// tideError answers a failed Tide read with a status, a code and a message safe to show.
func (s *Server) tideError(w http.ResponseWriter, r *http.Request, rt tideRoute, err error) {
	var te *source.TideError
	switch {
	case errors.Is(err, source.ErrTideNotConnected):
		s.writeCoded(w, r, http.StatusServiceUnavailable, "not_connected", err.Error())
	case errors.As(err, &te):
		switch {
		case te.Status == http.StatusNotFound && rt.notFound != "":
			s.writeCoded(w, r, http.StatusNotFound, te.Code, rt.notFound)
		case te.Status == http.StatusNotFound:
			s.writeCoded(w, r, http.StatusNotFound, te.Code, te.Message)
		case te.Status == http.StatusBadRequest:
			s.writeCoded(w, r, http.StatusBadRequest, te.Code, te.Message)
		case te.Status == http.StatusTooManyRequests || te.Status == http.StatusServiceUnavailable || te.Status == http.StatusGatewayTimeout:
			w.Header().Set("Retry-After", "5")
			s.writeCoded(w, r, http.StatusServiceUnavailable, te.Code, te.Message)
		default:
			s.log.Warn("source call failed", "component", "http", "call", "analytics/"+rt.path, "status", te.Status, "err", err)
			s.writeCoded(w, r, http.StatusBadGateway, te.Code, te.Message)
		}
	default:
		s.log.Warn("source call failed", "component", "http", "call", "analytics/"+rt.path, "err", err)
		s.writeCoded(w, r, http.StatusBadGateway, "unavailable", err.Error())
	}
}

// writeCoded answers an error with Tide's code beside the message.
func (s *Server) writeCoded(w http.ResponseWriter, r *http.Request, status int, code, msg string) {
	s.writeJSON(w, r, status, map[string]string{"error": msg, "code": code})
}

// parseTideQuery checks a request's parameters against an endpoint's allow-list and Tide's bounds.
func parseTideQuery(r *http.Request, allowed []string) (source.TideQuery, error) {
	var q source.TideQuery
	ok := map[string]bool{}
	for _, p := range allowed {
		ok[p] = true
	}
	v := r.URL.Query()
	for k, vals := range v {
		if !ok[k] {
			if len(allowed) == 0 {
				return q, fmt.Errorf("this path takes no parameters; %q isn't one", k)
			}
			return q, fmt.Errorf("%q isn't a parameter here; it takes %s", k, strings.Join(allowed, ", "))
		}
		if len(vals) > 1 {
			return q, fmt.Errorf("%s is given more than once", k)
		}
	}
	for key, dst := range map[string]*time.Time{"from": &q.From, "to": &q.To} {
		if raw := v.Get(key); raw != "" {
			t, err := time.Parse(time.RFC3339, raw)
			if err != nil {
				return q, fmt.Errorf("%s must be an RFC 3339 time, such as 2026-12-14T00:00:00Z", key)
			}
			*dst = t.UTC()
		}
	}
	if !q.From.IsZero() && !q.To.IsZero() {
		if !q.From.Before(q.To) {
			return q, errors.New("from must be before to: the range is [from, to)")
		}
		if q.To.Sub(q.From) > tideMaxRange {
			return q, errors.New("the range is at most 366 days")
		}
	}
	for key, dst := range map[string]*string{"project": &q.Project, "service": &q.Service, "host": &q.Host,
		"source": &q.Source, "event": &q.Event, "action": &q.Action, "agent": &q.Agent, "category": &q.Category} {
		if raw := v.Get(key); raw != "" {
			if !tideLabel.MatchString(raw) {
				return q, fmt.Errorf("%s must be up to 128 letters, digits, _, ., : or -", key)
			}
			*dst = raw
		}
	}
	q.Host = strings.ToLower(q.Host)
	for key, dst := range map[string]*string{"visitor": &q.Visitor, "session": &q.Session} {
		if raw := v.Get(key); raw != "" {
			if !tideID.MatchString(raw) {
				return q, fmt.Errorf("%s must be an ID as Tide gives it", key)
			}
			*dst = raw
		}
	}
	// Tide checks agent and category against its catalog; Vista checks only their shape.
	switch q.Traffic = v.Get("traffic"); q.Traffic {
	case "", "browser", "automated", "other", "unknown":
	default:
		return q, errors.New("traffic must be browser, automated, other or unknown")
	}
	switch q.Verification = v.Get("verification"); q.Verification {
	case "", "verified", "failed", "unverified":
	default:
		return q, errors.New("verification must be verified, failed or unverified")
	}
	switch q.Kind = v.Get("kind"); q.Kind {
	case "", "http", "auth", "security", "custom":
	default:
		return q, errors.New("kind must be http, auth, security or custom")
	}
	switch q.Order = v.Get("order"); q.Order {
	case "", "asc", "desc":
	default:
		return q, errors.New("order must be asc or desc")
	}
	switch q.Bucket = v.Get("bucket"); q.Bucket {
	case "", "day", "month":
	case "hour":
		if !q.From.IsZero() && !q.To.IsZero() && q.To.Sub(q.From) > tideMaxHourRange {
			return q, errors.New("bucket=hour allows a range of at most 31 days; use day or month")
		}
	default:
		return q, errors.New("bucket must be hour, day or month")
	}
	if raw := v.Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > tideMaxLimit {
			return q, fmt.Errorf("limit must be a number from 1 to %d", tideMaxLimit)
		}
		q.Limit = n
	}
	if raw := v.Get("cursor"); raw != "" {
		if !tideCursor.MatchString(raw) {
			return q, errors.New("cursor isn't one Tide gave; start again without it")
		}
		q.Cursor = raw
	}
	return q, nil
}
