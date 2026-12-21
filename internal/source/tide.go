package source

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// TideTokenKey is the Cove key for Vista's Tide token, named in error messages.
const TideTokenKey = "SHARED_TIDE_VISTA_TOKEN"

// TideSchemaVersion is the version of Tide's response schema Vista reads.
const TideSchemaVersion = 2

// ErrTideNotConnected means Vista has no Tide address or token.
var ErrTideNotConnected = errors.New("Tide isn't connected: set VISTA_TIDE_URL and VISTA_TIDE_TOKEN (Cove key " + TideTokenKey + ")")

// TideError is an answer from Tide other than 200, with its error code.
type TideError struct {
	Status  int    // Tide's HTTP status
	Code    string // Tide's error code, such as not_found or on_hold
	Message string // safe to show
}

// Error is Tide's message.
func (e *TideError) Error() string { return e.Message }

// tideSlots bounds Vista's calls to Tide at once, below Tide's own limit of 8.
const tideSlots = 4

// tideTimeout bounds one call; Tide stops a query at 10 seconds itself.
const tideTimeout = 12 * time.Second

// TideQuery is a validated set of Tide's filters; only the fields an endpoint takes are sent.
type TideQuery struct {
	From, To                               time.Time
	Project, Service, Host, Source         string
	Event, Action, Visitor, Session, Kind  string
	Traffic, Agent, Category, Verification string
	Order, Bucket, Cursor                  string
	Hosts                                  []string // /v1/hosts only: several host names, sent comma-separated
	Limit                                  int
}

// values turns the query into Tide's parameters, rebuilt from checked fields, never copied from a request.
func (q TideQuery) values() url.Values {
	v := url.Values{}
	if !q.From.IsZero() {
		v.Set("from", q.From.UTC().Format(time.RFC3339))
	}
	if !q.To.IsZero() {
		v.Set("to", q.To.UTC().Format(time.RFC3339))
	}
	for k, val := range map[string]string{"project": q.Project, "service": q.Service, "host": q.Host, "source": q.Source,
		"event": q.Event, "action": q.Action, "visitor": q.Visitor, "session": q.Session, "kind": q.Kind,
		"traffic": q.Traffic, "agent": q.Agent, "category": q.Category, "verification": q.Verification,
		"order": q.Order, "bucket": q.Bucket, "cursor": q.Cursor} {
		if val != "" {
			v.Set(k, val)
		}
	}
	if len(q.Hosts) > 0 {
		v.Set("host", strings.Join(q.Hosts, ","))
	}
	if q.Limit > 0 {
		v.Set("limit", strconv.Itoa(q.Limit))
	}
	return v
}

// TideGet reads one of Tide's analytical answers into its typed envelope, uncached.
func TideGet[T any](ctx context.Context, s *Set, path string, q TideQuery) (TideEnvelope[T], error) {
	var env TideEnvelope[T]
	if s.tide == nil {
		return env, ErrTideNotConnected
	}
	if err := s.tideCall(ctx, path, q.values(), &env); err != nil {
		return env, err
	}
	if env.Schema != TideSchemaVersion {
		return env, fmt.Errorf("Tide answered schema version %d for %s; this Vista reads version %d: update Vista", env.Schema, path, TideSchemaVersion)
	}
	hideAddresses(&env.Data)
	return env, nil
}

// tideCall makes one bounded GET to Tide and decodes a 200 into out.
func (s *Set) tideCall(ctx context.Context, path string, query url.Values, out any) error {
	select {
	case s.tideSem <- struct{}{}:
		defer func() { <-s.tideSem }()
	case <-ctx.Done():
		return fmt.Errorf("Tide: the request was cancelled while waiting for a free slot")
	}
	ctx, cancel := context.WithTimeout(ctx, tideTimeout)
	defer cancel()
	c := s.tide
	u := c.base + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return fmt.Errorf("Tide: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.token)
	resp, err := c.http.Do(req)
	if err != nil {
		var netErr net.Error
		if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
			return &TideError{Status: http.StatusGatewayTimeout, Code: "timeout", Message: "Tide didn't answer in time; try a shorter range"}
		}
		if errors.Is(err, context.Canceled) {
			return fmt.Errorf("Tide: the request was cancelled")
		}
		return fmt.Errorf("Tide can't be reached at %s: is it running and on the spark network?", c.base)
	}
	defer resp.Body.Close()
	body := io.LimitReader(resp.Body, maxBody)
	if resp.StatusCode == http.StatusOK {
		if err := json.NewDecoder(body).Decode(out); err != nil {
			return fmt.Errorf("Tide: unreadable answer from %s: %v", path, err)
		}
		return nil
	}
	return tideError(resp.StatusCode, body)
}

// tideError reads Tide's error body, keeping its code and a message Vista can show.
func tideError(status int, body io.Reader) *TideError {
	var e struct {
		Error struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	raw, _ := io.ReadAll(io.LimitReader(body, 4096))
	_ = json.Unmarshal(raw, &e) // an unreadable body keeps the status's own message below
	code, msg := e.Error.Code, e.Error.Message
	if len(msg) > 200 {
		msg = msg[:200] + "…"
	}
	switch status {
	case http.StatusUnauthorized:
		msg = "Tide refused Vista's token: check that " + TideTokenKey + " in Cove is the one Tide's vista consumer uses, then redeploy both"
	case http.StatusForbidden:
		msg = "Tide: Vista's token lacks a scope this needs (" + orDefault(msg, "forbidden") + "); Tide's vista consumer should have analytics:read, visitor:detail and status:read"
	case http.StatusTooManyRequests:
		msg = "Tide is busy with other queries; Vista tries again at its next refresh"
	default:
		msg = orDefault(msg, http.StatusText(status))
		if !strings.HasPrefix(msg, "Tide ") { // on_hold's message already names Tide
			msg = "Tide: " + msg
		}
	}
	if code == "" {
		code = "http_" + strconv.Itoa(status)
	}
	return &TideError{Status: status, Code: code, Message: msg}
}

// orDefault is v, or def when v is empty.
func orDefault(v, def string) string {
	if v == "" {
		return def
	}
	return v
}

// TideHealth is Tide's liveness and readiness, which need no token.
type TideHealth struct {
	Live    bool   `json:"live"`
	Version string `json:"version"`
	Ready   bool   `json:"ready"`
	Reason  string `json:"reason,omitempty"`
}

// TideProbe asks Tide's /healthz and /readyz.
func (s *Set) TideProbe(ctx context.Context) (TideHealth, error) {
	var h TideHealth
	if s.tide == nil {
		return h, ErrTideNotConnected
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	get := func(path string, out any) (int, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.tide.base+path, nil)
		if err != nil {
			return 0, fmt.Errorf("Tide: %w", err)
		}
		resp, err := s.tide.http.Do(req)
		if err != nil {
			return 0, fmt.Errorf("Tide can't be reached at %s: is it running and on the spark network?", s.tide.base)
		}
		defer resp.Body.Close()
		if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(out); err != nil {
			return resp.StatusCode, fmt.Errorf("Tide: unreadable answer from %s: %v", path, err)
		}
		return resp.StatusCode, nil
	}
	var live struct {
		Status  string `json:"status"`
		Version string `json:"version"`
	}
	code, err := get("/healthz", &live)
	if err != nil {
		return h, err
	}
	h.Live, h.Version = code == http.StatusOK && live.Status == "ok", live.Version
	var ready struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if _, err := get("/readyz", &ready); err != nil {
		return h, err
	}
	h.Ready, h.Reason = ready.Status == "ready", ready.Reason
	return h, nil
}

// hidden replaces an address found in a custom event's attributes.
const hidden = "[address hidden]"

// hideAddresses blanks anything shaped like an IP address in events' free-form attributes, in case Tide slips.
func hideAddresses(data any) {
	switch d := data.(type) {
	case *TideList[TideEvent]:
		for i := range d.Items {
			d.Items[i].Attrs = scrub(d.Items[i].Attrs)
		}
	case *TideSessionDetail:
		for i := range d.Timeline {
			d.Timeline[i].Attrs = scrub(d.Timeline[i].Attrs)
		}
	case *TideSecurity:
		for i := range d.Recent {
			d.Recent[i].Attrs = scrub(d.Recent[i].Attrs)
		}
	case *TideAgentDetail:
		for i := range d.Recent {
			d.Recent[i].Attrs = scrub(d.Recent[i].Attrs)
		}
	}
}

// scrub walks decoded JSON and replaces address-shaped strings.
func scrub(v any) any {
	switch x := v.(type) {
	case string:
		if _, err := netip.ParseAddr(x); err == nil {
			return hidden
		}
		if _, err := netip.ParseAddrPort(x); err == nil {
			return hidden
		}
		return x
	case map[string]any:
		for k, val := range x {
			x[k] = scrub(val)
		}
		return x
	case []any:
		for i, val := range x {
			x[i] = scrub(val)
		}
		return x
	default:
		return v
	}
}

// ---------- Tide's response schema, version 2 (its internal/analytics types, and openapi.json) ----------

// TideEnvelope wraps every analytical answer.
type TideEnvelope[T any] struct {
	Schema      int          `json:"schema_version"`
	Data        T            `json:"data"`
	Range       *TideRange   `json:"range"`
	Coverage    TideCoverage `json:"coverage"`
	GeneratedAt time.Time    `json:"generated_at"`
}

// TideRange is the half-open UTC interval [from, to).
type TideRange struct {
	From   time.Time `json:"from"`
	To     time.Time `json:"to"`
	Bucket string    `json:"bucket,omitempty"`
}

// TideCoverage says how complete an answer is.
type TideCoverage struct {
	State   string               `json:"state"` // complete_within_observed_scope, partial, sampled, unknown, disabled or stale
	Sources []TideSourceCoverage `json:"sources"`
	Gaps    []TideGap            `json:"gaps"`
	Notes   []string             `json:"notes"`
}

// TideSourceCoverage is one source partition as it bears on an answer.
type TideSourceCoverage struct {
	Source        string     `json:"source"`
	Partition     string     `json:"partition"`
	Capability    string     `json:"capability"` // full_within_scope, observed, sampled, estimated or disabled
	State         string     `json:"state"`      // ok, behind, degraded, stale, unknown or disabled
	Label         string     `json:"label,omitempty"`
	LastSuccessAt *time.Time `json:"last_success_at"`
	CaughtUpAt    *time.Time `json:"caught_up_at"`
	NewestEventAt *time.Time `json:"newest_event_at"`
	Note          string     `json:"note,omitempty"`
}

// TideGap is a known or possible loss overlapping the range.
type TideGap struct {
	Source    string     `json:"source"`
	Kind      string     `json:"kind"`
	Container *string    `json:"container"`
	From      *time.Time `json:"from"`
	To        *time.Time `json:"to"`
	Detail    string     `json:"detail"`
}

// TideChange compares a value with the same-length period before.
type TideChange struct {
	Current  int64    `json:"current"`
	Previous *int64   `json:"previous"`
	Ratio    *float64 `json:"change_ratio"`
}

// TideVisitorCount is distinct visitors in one 90-day window, or visitor-windows across several.
type TideVisitorCount struct {
	Value   int64              `json:"value"`
	Unit    string             `json:"unit"` // visitors or visitor_windows
	Windows []TideWindowVisits `json:"windows"`
}

// TideWindowVisits is one 90-day window's distinct visitors within the range.
type TideWindowVisits struct {
	Window   int64     `json:"window"`
	Start    time.Time `json:"window_start"`
	End      time.Time `json:"window_end"`
	Visitors int64     `json:"visitors"`
}

// TideOverview is the ecosystem summary: requests from every client, engagement from browsers only.
type TideOverview struct {
	Requests       TideChange         `json:"requests"`
	TrafficClasses TideClassCounts    `json:"traffic_classes"`
	Engagement     TideEngagement     `json:"engagement"`
	Automated      TideAutomatedBrief `json:"automated"`
	AIReferrals    []TideAIReferral   `json:"ai_referrals"`
	Edge           *TideEdgeBrief     `json:"edge"` // null while the edge source is off
	Unassociated   int64              `json:"requests_without_visitor"`
	Excluded       int64              `json:"requests_excluded"`
	ServerErrors   int64              `json:"responses_5xx"`
	ClientErrors   int64              `json:"responses_4xx"`
	AuthDecisions  int64              `json:"auth_decisions"`
	SecurityEvts   int64              `json:"security_events_sampled"`
	TopProjects    []TideProjectStats `json:"top_projects"`
	TopReferrers   []TideNamedCount   `json:"top_referrers"`
	Trend          []TideBucket       `json:"trend"`
}

// TideClassCounts splits requests by their client: the four add up to the requests.
type TideClassCounts struct {
	Browser   int64 `json:"browser"`
	Automated int64 `json:"automated"`
	Other     int64 `json:"other"`
	Unknown   int64 `json:"unknown"`
}

// TideEngagement is browser traffic only; page views from other and unknown clients are counted apart.
type TideEngagement struct {
	PageViews             TideChange       `json:"page_views"`
	Visitors              TideVisitorCount `json:"visitors"`
	Sessions              TideChange       `json:"sessions_started"`
	PagesPerSession       *float64         `json:"page_views_per_session"`
	SinglePageRatio       *float64         `json:"single_page_session_ratio"`
	MedianDurationS       *float64         `json:"median_session_duration_s"`
	UnclassifiedPageViews int64            `json:"unclassified_page_views"`
}

// TideAutomatedBrief summarizes declared automated traffic; verification covers named agents only.
type TideAutomatedBrief struct {
	Requests     TideChange       `json:"requests"`
	Share        *float64         `json:"share_of_requests"`
	AIRequests   int64            `json:"ai_requests"`
	Agents       int64            `json:"agents"`
	Verified     int64            `json:"verified_requests"`
	Failed       int64            `json:"failed_verification_requests"`
	Unverified   *int64           `json:"unverified_requests"` // absent before Tide v0.1.3: unknown, not zero
	Unidentified int64            `json:"unidentified_requests"`
	TopAgents    []TideAgentCount `json:"top_agents"`
	Categories   []TideNamedCount `json:"categories"`
}

// TideAgentCount is a named agent and its requests.
type TideAgentCount struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Operator *string `json:"operator"`
	Category string  `json:"category"`
	Requests int64   `json:"requests"`
}

// TideAIReferral is sessions that arrived from an AI product's link.
type TideAIReferral struct {
	Service  string `json:"service"`
	Name     string `json:"name"`
	Operator string `json:"operator"`
	Sessions int64  `json:"sessions"`
}

// TideEdgeBrief is Cloudflare's estimate for the same hosts; never added to origin counts.
type TideEdgeBrief struct {
	Requests        int64 `json:"estimated_requests"`
	ServedFromCache int64 `json:"served_from_cache"`
	Automated       int64 `json:"automated_requests"`
	AIRequests      int64 `json:"ai_requests"`
	Bytes           int64 `json:"estimated_bytes"`
	Excluded        int64 `json:"excluded_requests"`
}

// TideBucket is one time bucket; values are null before Tide had any observation.
type TideBucket struct {
	Start     time.Time `json:"start"`
	Requests  *int64    `json:"requests"`
	Automated *int64    `json:"automated_requests"`
	PageViews *int64    `json:"page_views"`
	Visitors  *int64    `json:"visitors"`
	Sessions  *int64    `json:"sessions_started"`
	Errors4xx *int64    `json:"responses_4xx"`
	Errors5xx *int64    `json:"responses_5xx"`
}

// TideNamedCount is a label and how many.
type TideNamedCount struct {
	Name  string `json:"name"`
	Count int64  `json:"count"`
}

// TideTraffic is requests at the origin over time and their breakdowns, with the edge's separate estimate.
type TideTraffic struct {
	Buckets    []TideBucket     `json:"buckets"`
	Methods    []TideNamedCount `json:"methods"`
	Statuses   []TideNamedCount `json:"status_classes"`
	Classes    TideClassCounts  `json:"traffic_classes"`
	Basis      TideBasisCounts  `json:"classification_basis"`
	Exclusions []TideNamedCount `json:"exclusions"`
	Latency    TideLatency      `json:"origin_latency_ms"`
	Bytes      TideBytes        `json:"response_bytes"`
	Audience   TideAudience     `json:"audience"`
	Routes     []TideRoute      `json:"top_routes"`
	Failing    []TideRoute      `json:"top_failing_routes"` // most 5xx, then most 4xx; null before Tide v0.1.4
	Edge       *TideEdge        `json:"edge"`               // null while the edge source is off
}

// TideBasisCounts says how requests were classified: by User-Agent, by older coarser rules, or not at all.
type TideBasisCounts struct {
	UserAgent  int64 `json:"user_agent"`
	Historical int64 `json:"historical"`
	NotLogged  int64 `json:"not_logged"`
	None       int64 `json:"none"`
}

// TideLatency is origin time percentiles, null without samples.
type TideLatency struct {
	Samples int64    `json:"samples"`
	P50     *float64 `json:"p50"`
	P95     *float64 `json:"p95"`
	P99     *float64 `json:"p99"`
}

// TideBytes are response body bytes the origin reported.
type TideBytes struct {
	Origin        *int64 `json:"origin_observed"`
	OriginSamples int64  `json:"origin_samples"`
}

// TideAudience is browsers' coarse client categories.
type TideAudience struct {
	Browsers  []TideNamedCount `json:"browsers"`
	Systems   []TideNamedCount `json:"operating_systems"`
	Countries []TideNamedCount `json:"countries"`
}

// TideRoute is one path or route template.
type TideRoute struct {
	Project   *string `json:"project"`
	Host      *string `json:"host"`
	Path      string  `json:"path"`
	Route     *string `json:"route"` // a hint at the route pattern; the path is what was asked for
	Requests  int64   `json:"requests"`
	PageViews int64   `json:"page_views"`
	Errors4xx *int64  `json:"responses_4xx"` // requests whose client got a 4xx; absent before Tide v0.1.4: unknown, not zero
	Errors5xx *int64  `json:"responses_5xx"` // requests whose client got a 5xx; absent before Tide v0.1.4: unknown, not zero
}

// TideEdge is Cloudflare's estimate in full: sampled, cached requests included, never added to the origin's.
type TideEdge struct {
	Requests        int64            `json:"estimated_requests"`
	Bytes           int64            `json:"estimated_bytes"`
	ServedFromCache int64            `json:"served_from_cache"`
	Excluded        int64            `json:"excluded_requests"`
	Exclusions      []TideNamedCount `json:"exclusions"`
	Classes         TideClassCounts  `json:"traffic_classes"`
	AIRequests      int64            `json:"ai_requests"`
	SampleInterval  *float64         `json:"mean_sample_interval"`
	CacheStatuses   []TideNamedCount `json:"cache_statuses"`
	Statuses        []TideNamedCount `json:"status_classes"`
	Agents          []TideNamedCount `json:"agents"`
	Categories      []TideNamedCount `json:"agent_categories"`
	Hosts           []TideNamedCount `json:"hosts"`
	Projects        []TideNamedCount `json:"projects"`
	Paths           []TideNamedCount `json:"top_paths"`
	Trend           []TideEdgeBucket `json:"trend"`
}

// TideEdgeBucket is one bucket of the edge's estimate; null before its first stored hour.
type TideEdgeBucket struct {
	Start     time.Time `json:"start"`
	Requests  *int64    `json:"estimated_requests"`
	Automated *int64    `json:"automated_requests"`
	Cached    *int64    `json:"served_from_cache"`
}

// TideProject is a stable project with its names, hosts and services.
type TideProject struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Origin   string    `json:"origin"`
	Aliases  []string  `json:"aliases"`
	Hosts    []string  `json:"hosts"`
	Services []string  `json:"services"`
	Created  time.Time `json:"created_at"`
	// Instrumentation is how the project's request lines can be counted; absent before Tide v0.1.3.
	Instrumentation *TideInstrumentation `json:"instrumentation,omitempty"`
}

// TideInstrumentation is canonical (full client information), legacy (requests only) or none, with when each began.
type TideInstrumentation struct {
	State          string     `json:"state"`
	RequestsFrom   *time.Time `json:"requests_from"`
	ClassifiedFrom *time.Time `json:"classified_from"`
}

// TideProjectStats is a project's counts in the range; page views, visitors and sessions are browsers'.
type TideProjectStats struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Requests  int64  `json:"requests"`
	Automated int64  `json:"automated_requests"`
	PageViews int64  `json:"page_views"`
	Visitors  int64  `json:"visitors"`
	Sessions  int64  `json:"sessions_started"`
	Errors5xx int64  `json:"responses_5xx"`
}

// TideProjectSummary is one project in the list.
type TideProjectSummary struct {
	Project TideProject      `json:"project"`
	Stats   TideProjectStats `json:"stats"`
}

// TideProjectDetail is one project with its statistics.
type TideProjectDetail struct {
	Project TideProject      `json:"project"`
	Stats   TideProjectStats `json:"stats"`
	Metrics TideTraffic      `json:"traffic"`
	Events  []TideNamedCount `json:"custom_events"`
}

// TideVisitor is a visitor's summary under its opaque label; it has no address.
type TideVisitor struct {
	ID        string     `json:"id"`
	Label     string     `json:"label"`
	Window    int64      `json:"window"`
	WindowEnd time.Time  `json:"window_end"`
	FirstSeen time.Time  `json:"first_seen"`
	LastSeen  time.Time  `json:"last_seen"`
	Events    int64      `json:"events"`
	PageViews int64      `json:"page_views"`
	Sessions  int64      `json:"sessions"`
	Projects  []string   `json:"projects"`
	Classes   []string   `json:"traffic_classes"`
	Agents    []string   `json:"agents"`
	Client    TideClient `json:"client"`
}

// TideClient is a visitor's last coarse client, when observed.
type TideClient struct {
	Class   *string `json:"traffic_class"`
	Browser *string `json:"browser"`
	OS      *string `json:"os"`
	Country *string `json:"country"`
}

// TideVisitorDetail is the one answer with addresses: only for visitor:detail, and every read is audited.
type TideVisitorDetail struct {
	TideVisitor
	Addresses []TideAddress `json:"addresses"`
	Sessions  []TideSession `json:"recent_sessions"`
	Note      string        `json:"note"`
}

// TideAddress is an observed client address of a visitor.
type TideAddress struct {
	IP        string    `json:"ip"`
	FirstSeen time.Time `json:"first_seen"`
	LastSeen  time.Time `json:"last_seen"`
}

// TideSession is an inferred session's summary; its ID can change when late events arrive.
type TideSession struct {
	ID           string    `json:"id"`
	VisitorID    string    `json:"visitor_id"`
	VisitorLabel string    `json:"visitor_label"`
	Start        time.Time `json:"started_at"`
	End          time.Time `json:"ended_at"`
	DurationS    int64     `json:"observed_duration_s"`
	Events       int64     `json:"events"`
	PageViews    int64     `json:"page_views"`
	Returning    bool      `json:"returning"`
	Entry        TidePage  `json:"entry"`
	Exit         TidePage  `json:"exit"`
	Referrer     *string   `json:"referrer"`
	AIService    *string   `json:"referrer_ai_service"`
	Projects     []string  `json:"projects"`
	Class        string    `json:"traffic_class"` // browser, automated, other or unknown
	Agent        *string   `json:"agent"`
	Automation   *string   `json:"automation"` // probe or rapid: undeclared automation and the rule that caught it
}

// TidePage is a host and path in a project.
type TidePage struct {
	Project *string `json:"project"`
	Host    *string `json:"host"`
	Path    *string `json:"path"`
}

// TideSessionDetail is a session's ordered timeline and its transitions.
type TideSessionDetail struct {
	Session     TideSession `json:"session"`
	Timeline    []TideEvent `json:"timeline"`
	Transitions []TideStep  `json:"transitions"`
}

// TideStep is a move between pages, observed_referrer or inferred_chronology.
type TideStep struct {
	From     TidePage `json:"from"`
	To       TidePage `json:"to"`
	Evidence string   `json:"evidence"`
}

// TideEvent is a normalized event; it has no address.
type TideEvent struct {
	ID            string          `json:"id"`
	Time          time.Time       `json:"time"`
	Kind          string          `json:"kind"`
	Event         *string         `json:"event"`
	Action        *string         `json:"action"`
	Project       *string         `json:"project"`
	Service       *string         `json:"service"`
	Host          *string         `json:"host"`
	Method        *string         `json:"method"`
	Path          *string         `json:"path"`
	Route         *string         `json:"route"`
	Status        *int            `json:"status"`
	DurationMS    *int64          `json:"origin_duration_ms"`
	ContentType   *string         `json:"content_type"`
	PageView      bool            `json:"page_view"`
	PageViewBasis *string         `json:"page_view_basis"`
	Meaningful    bool            `json:"meaningful"`
	Background    bool            `json:"background"`
	Static        bool            `json:"static"`
	Excluded      *string         `json:"excluded"`
	Referrer      *string         `json:"referrer"`
	AIService     *string         `json:"referrer_ai_service"`
	Evidence      *string         `json:"referrer_evidence"`
	Sampled       bool            `json:"sampled"`
	SampleRate    *int            `json:"sample_interval"`
	SecAction     *string         `json:"security_action"`
	AuthAllowed   *bool           `json:"auth_allowed"`
	Client        TideEventClient `json:"client"`
	Trust         string          `json:"ip_trust"`
	VisitorID     *string         `json:"visitor_id"`
	VisitorLabel  *string         `json:"visitor_label"`
	SessionID     *string         `json:"session_id"`
	RelatedID     *string         `json:"related_event_id"`
	Attrs         any             `json:"attributes"`
	Sources       []string        `json:"sources"`
	Refs          []TideRef       `json:"refs"`
}

// TideEventClient is what an event's User-Agent declared, reduced to categories, and whether its agent was verified.
type TideEventClient struct {
	Class        string  `json:"traffic_class"` // browser, automated, other or unknown
	Basis        string  `json:"basis"`         // user_agent, historical, not_logged or none
	Browser      *string `json:"browser"`
	OS           *string `json:"os"`
	Agent        *string `json:"agent"`
	Category     *string `json:"agent_category"`
	Token        *string `json:"agent_token"`
	Verification *string `json:"verification"` // verified, failed or unverified
	Automation   *string `json:"automation"`   // probe or rapid: undeclared automation and the rule that caught it
}

// TideRef links an event to its source record; Blackbox keeps lines 30 days.
type TideRef struct {
	Source        string  `json:"source"`
	BlackboxID    *int64  `json:"blackbox_id"`
	BlackboxEpoch *string `json:"blackbox_epoch"`
	Retained      *bool   `json:"likely_retained"`
}

// TideList is one page with an opaque cursor for the next, null on the last.
type TideList[T any] struct {
	Items      []T     `json:"items"`
	NextCursor *string `json:"next_cursor"`
}

// TideReferrals are where browser sessions came from.
type TideReferrals struct {
	AI            []TideAIReferral `json:"ai_referrals"`
	External      []TideNamedCount `json:"external_referrers"`
	Internal      []TideNamedCount `json:"internal_referrers"`
	DirectUnknown int64            `json:"direct_or_unknown_sessions"`
	Landing       []TideLanding    `json:"landing_pages"`
}

// TideLanding is an entry page.
type TideLanding struct {
	Page     TidePage `json:"page"`
	Sessions int64    `json:"sessions"`
}

// TideTransitions are directed moves between projects or hosts within browser sessions.
type TideTransitions struct {
	Flows   []TideFlow    `json:"flows"`
	Overlap []TideOverlap `json:"visitor_overlap"`
}

// TideFlow is one directed move, split by its evidence.
type TideFlow struct {
	FromProject *string `json:"from_project"`
	FromHost    *string `json:"from_host"`
	ToProject   *string `json:"to_project"`
	ToHost      *string `json:"to_host"`
	Total       int64   `json:"total"`
	Observed    int64   `json:"observed_referrer"`
	Inferred    int64   `json:"inferred_chronology"`
}

// TideOverlap is visitors seen on both projects within the same 90-day window.
type TideOverlap struct {
	A        string `json:"project_a"`
	B        string `json:"project_b"`
	Visitors int64  `json:"visitors"`
}

// TideSecurity is observed sign-in decisions and sampled security actions.
type TideSecurity struct {
	Auth       []TideAuthStats     `json:"auth_decisions"`
	Actions    []TideSecurityStats `json:"security_actions"`
	Associated int64               `json:"events_with_visitor"`
	Without    int64               `json:"events_without_visitor"`
	Recent     []TideEvent         `json:"recent"`
}

// TideAuthStats counts Access decisions for an application.
type TideAuthStats struct {
	App     *string `json:"app"`
	Host    *string `json:"host"`
	Allowed int64   `json:"allowed"`
	Denied  int64   `json:"denied"`
}

// TideSecurityStats counts sampled security actions and Tide's estimate from the sample interval.
type TideSecurityStats struct {
	Action   string  `json:"action"`
	Source   *string `json:"source"`
	Sampled  int64   `json:"sampled_events"`
	Estimate int64   `json:"estimated_events"`
}

// TideAgents is automated traffic by category, operator and agent.
type TideAgents struct {
	Requests     int64                  `json:"requests"`
	AIRequests   int64                  `json:"ai_requests"`
	Verification TideVerificationCounts `json:"verification"`
	Categories   []TideCategoryStats    `json:"categories"`
	Operators    []TideNamedCount       `json:"operators"`
	Agents       []TideAgentStats       `json:"agents"`
	Unidentified []TideNamedCount       `json:"unidentified"`
	Statuses     []TideNamedCount       `json:"status_classes"`
	Projects     []TideNamedCount       `json:"projects"`
	Paths        []TideRoute            `json:"top_paths"`
	Bytes        TideBytes              `json:"response_bytes"`
	Trend        []TideAgentBucket      `json:"trend"`
	Edge         *TideEdge              `json:"edge"`
}

// TideVerificationCounts split automated requests by whether their declared agent was checked against its operator's list.
type TideVerificationCounts struct {
	Verified     int64 `json:"verified"`
	Failed       int64 `json:"failed"`
	Unverified   int64 `json:"unverified"`
	Unidentified int64 `json:"unidentified"`
}

// TideCategoryStats is one agent category's requests.
type TideCategoryStats struct {
	Category string `json:"category"`
	AI       bool   `json:"ai"`
	Requests int64  `json:"requests"`
	Agents   int64  `json:"agents"`
}

// TideCatalogAgent is an agent Tide recognizes by the name its User-Agent declares.
type TideCatalogAgent struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Operator   *string `json:"operator"`
	Category   string  `json:"category"`
	Purpose    string  `json:"purpose"`
	AI         bool    `json:"ai"`
	Verifiable bool    `json:"verifiable"`
}

// TideAgentStats is one named agent's requests in the range.
type TideAgentStats struct {
	Agent      TideCatalogAgent       `json:"agent"`
	Requests   int64                  `json:"requests"`
	PageViews  int64                  `json:"html_pages"`
	Errors4xx  int64                  `json:"responses_4xx"`
	Errors5xx  int64                  `json:"responses_5xx"`
	Bytes      *int64                 `json:"response_bytes"`
	Addresses  int64                  `json:"visitors"`
	Projects   []string               `json:"projects"`
	FirstSeen  time.Time              `json:"first_seen"`
	LastSeen   time.Time              `json:"last_seen"`
	Verified   TideVerificationCounts `json:"verification"`
	EdgeRecent *int64                 `json:"edge_estimated_requests"`
}

// TideAgentBucket is one bucket of automated traffic; null before Tide had any observation.
type TideAgentBucket struct {
	Start      time.Time `json:"start"`
	Requests   *int64    `json:"requests"`
	AIRequests *int64    `json:"ai_requests"`
	Failed     *int64    `json:"failed_verification"`
}

// TideAgentDetail is one catalog agent's requests.
type TideAgentDetail struct {
	Stats    TideAgentStats    `json:"stats"`
	Paths    []TideRoute       `json:"top_paths"`
	Statuses []TideNamedCount  `json:"status_classes"`
	Projects []TideNamedCount  `json:"projects"`
	Trend    []TideAgentBucket `json:"trend"`
	Edge     *TideEdge         `json:"edge"`
	Recent   []TideEvent       `json:"recent"`
}

// TideCatalog is what Tide recognizes: agents, categories, AI services and the address lists it verifies against.
type TideCatalog struct {
	Agents     []TideCatalogAgent    `json:"agents"`
	AIServices []TideAIService       `json:"ai_services"`
	Categories []TideCategory        `json:"categories"`
	Lists      []TideVerificationSet `json:"verification_lists"`
	Notes      []string              `json:"notes"`
}

// TideAIService is an AI product whose links Tide counts as AI referrals.
type TideAIService struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Operator string   `json:"operator"`
	Hosts    []string `json:"hosts"`
}

// TideCategory is an agent category.
type TideCategory struct {
	ID          string `json:"id"`
	AI          bool   `json:"ai"`
	Description string `json:"description"`
}

// TideVerificationSet is an operator's published address list and its last load.
type TideVerificationSet struct {
	ID            string     `json:"id"`
	Operator      string     `json:"operator"`
	URL           string     `json:"url"`
	Agents        []string   `json:"agents"`
	Prefixes      int64      `json:"prefixes"`
	LastSuccessAt *time.Time `json:"last_success_at"`
	LastError     *string    `json:"last_error"`
}

// TideStatus is Tide's own health: sources, lease, gaps, storage and what needs attention.
type TideStatus struct {
	Version   string               `json:"version"`
	StartedAt time.Time            `json:"started_at"`
	Ingesting bool                 `json:"ingesting"`
	LeaseNote string               `json:"lease_note,omitempty"`
	Sources   []TideSourceStatus   `json:"sources"`
	Gaps24h   int64                `json:"gaps_noted_24h"`
	Storage   TideStorageBrief     `json:"storage"`
	API       TideAPIStats         `json:"api"`
	Attention []string             `json:"attention"`
	Counters  TideCounterSemantics `json:"counter_semantics"`
}

// TideCounterSemantics says when each kind of counter starts.
type TideCounterSemantics struct {
	Durable string `json:"durable"`
	Runtime string `json:"runtime"`
}

// TideStorageBrief is the size and warning level.
type TideStorageBrief struct {
	DatabaseBytes int64  `json:"database_bytes"`
	Level         string `json:"warning_level"` // none, warning or urgent
}

// TideAPIStats is Tide's API since its start, as its OpenAPI document names the fields.
type TideAPIStats struct {
	Requests  int64    `json:"requests"`
	Errors    int64    `json:"errors_5xx"`
	Throttled int64    `json:"throttled_429"`
	P50MS     *float64 `json:"p50_ms"`
	P95MS     *float64 `json:"p95_ms"`
	Window    int      `json:"sampled_requests"`
}

// TideSourceStatus is one source partition: progress, delay, durable counters and the running process's view.
type TideSourceStatus struct {
	Source              string              `json:"source"`
	Partition           string              `json:"partition"`
	Capability          string              `json:"capability"` // full_within_scope, observed, sampled, estimated, backfill, reference or disabled
	State               string              `json:"state"`      // ok, behind, degraded, stale, unknown or disabled
	Label               string              `json:"label,omitempty"`
	Note                string              `json:"note,omitempty"`
	Epoch               *string             `json:"epoch"`
	Coverage            string              `json:"coverage"`
	WindowEnd           *time.Time          `json:"window_end"`
	PositionAt          *time.Time          `json:"position_at"`
	CaughtUpAt          *time.Time          `json:"caught_up_at"`
	DelaySeconds        *float64            `json:"delay_seconds"` // how late it is; null for a finished history pass
	Backfill            *TideBackfill       `json:"backfill"`
	LastSuccessAt       *time.Time          `json:"last_success_at"`
	LastAttemptAt       *time.Time          `json:"last_attempt_at"`
	LastErrorAt         *time.Time          `json:"last_error_at"`
	LastError           string              `json:"last_error"`
	ConsecutiveFailures int                 `json:"consecutive_failures"`
	LastBatchMS         *int                `json:"last_batch_ms"`
	NewestEventAt       *time.Time          `json:"newest_event_at"`
	QuietSeconds        *float64            `json:"seconds_since_newest_event"` // quietness, not a fault
	Durable             TideDurableCounters `json:"durable"`
	Runtime             *TideRuntime        `json:"runtime"`
}

// TideBackfill is a one-time pass over a source's history.
type TideBackfill struct {
	State    string     `json:"state"` // running or complete
	From     *time.Time `json:"from"`
	To       *time.Time `json:"to"`
	Position *time.Time `json:"position"`
	Progress *float64   `json:"progress"` // 0 to 1
	DoneAt   *time.Time `json:"completed_at"`
}

// TideDurableCounters survive restarts; they count from Since.
type TideDurableCounters struct {
	Since        time.Time `json:"since"`
	Received     int64     `json:"received"`
	Accepted     int64     `json:"accepted"`
	Ignored      int64     `json:"ignored"`
	Deduplicated int64     `json:"deduplicated"`
	Malformed    int64     `json:"malformed"`
	Suppressed   int64     `json:"suppressed"`
	AttrsLost    int64     `json:"attrs_lost"`
	Batches      int64     `json:"batches"`
	Failures     int64     `json:"failures"`
}

// TideRuntime is a source worker's state in the running process.
type TideRuntime struct {
	Name           string     `json:"name"`
	Enabled        bool       `json:"enabled"`
	DisabledReason string     `json:"disabled_reason,omitempty"`
	State          string     `json:"state"` // starting, running, catching_up, degraded, disabled, misconfigured or stopped
	Note           string     `json:"note,omitempty"`
	LastError      string     `json:"last_error,omitempty"`
	LastErrorAt    *time.Time `json:"last_error_at"`
	Retries        int        `json:"consecutive_failures"`
	LastSuccessAt  *time.Time `json:"last_success_at"`
	Backlog        bool       `json:"backlog"`
	LastBatchMS    int64      `json:"last_batch_ms"`
	Received       int64      `json:"received"`
	Accepted       int64      `json:"accepted"`
	Ignored        int64      `json:"ignored"`
	Deduplicated   int64      `json:"deduplicated"`
	Malformed      int64      `json:"malformed"`
	Suppressed     int64      `json:"suppressed"`
	Failed         int64      `json:"failed"`
	Warnings       []string   `json:"warnings,omitempty"` // problems in what it read, such as a label Tide couldn't use
}

// TideStorage is the database's size, categories, growth, projections and oldest data.
type TideStorage struct {
	DatabaseBytes     int64               `json:"database_bytes"`
	SampledAt         *time.Time          `json:"categories_sampled_at"`
	Categories        map[string]int64    `json:"category_bytes"`
	EstimatedRows     map[string]int64    `json:"estimated_rows"`
	WarnGB            float64             `json:"warn_gb"`
	UrgentGB          float64             `json:"urgent_gb"`
	Level             string              `json:"warning_level"`
	LastWarnedAt      *time.Time          `json:"last_warned_at"`
	GrowthPerDay      *float64            `json:"growth_bytes_per_day"`
	GrowthPerMonth    *float64            `json:"growth_bytes_per_30_days"`
	DaysToWarn        *float64            `json:"projected_days_to_warn"`
	DaysToUrgent      *float64            `json:"projected_days_to_urgent"`
	GrowthBasis       string              `json:"growth_basis,omitempty"` // samples, stored_data or none; absent before Tide v0.1.3
	OldestEvent       *time.Time          `json:"oldest_event"`
	OldestObservation *time.Time          `json:"oldest_observation"`
	Samples           []TideStorageSample `json:"daily_samples"`
	Notes             []string            `json:"notes"`
}

// TideStorageSample is the size at the last sample of a day.
type TideStorageSample struct {
	Day   time.Time `json:"day"`
	Bytes int64     `json:"database_bytes"`
}

// TideHosts is GET /v1/hosts: operational traffic for every hostname and project, excluded requests included.
type TideHosts struct {
	EdgeCoverage TideEdgeCoverage  `json:"edge_coverage"`
	Totals       TideHostTotals    `json:"totals"`
	Hosts        []TideHostTraffic `json:"hosts"`
	Projects     []TideHostProject `json:"projects"`
	Buckets      []TideHostBucket  `json:"buckets"`
}

// TideEdgeCoverage is where Tide's own edge estimates start and where imported hours lie, whatever the range.
type TideEdgeCoverage struct {
	DetailedFrom      *time.Time `json:"detailed_from"`
	DetailedTo        *time.Time `json:"detailed_to"`
	HistoricalFrom    *time.Time `json:"historical_from"`
	HistoricalTo      *time.Time `json:"historical_to"`
	HistoricalSources []string   `json:"historical_sources"`
}

// TideHostTotals is every host together.
type TideHostTotals struct {
	Hosts  int             `json:"hosts"`
	Edge   *TideHostEdge   `json:"edge"`
	Origin *TideHostOrigin `json:"origin"`
	Trend  []TideHostPoint `json:"trend"`
}

// TideHostTraffic is one hostname's operational traffic; Project is its owner at the end of the range, null when none.
type TideHostTraffic struct {
	Host      string          `json:"host"`
	Project   *string         `json:"project"`
	Analytics *string         `json:"analytics"` // audience or operational-only; null when no project owns it
	Edge      *TideHostEdge   `json:"edge"`      // null: no edge figures cover the range
	Origin    *TideHostOrigin `json:"origin"`    // null: Tide never logged a request line for the host
	Trend     []TideHostPoint `json:"trend"`     // only buckets with traffic
}

// TideHostProject is one project's hosts together; Aliases are its compose project names.
type TideHostProject struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Aliases []string        `json:"aliases"`
	Hosts   []string        `json:"hosts"`
	Edge    *TideHostEdge   `json:"edge"`
	Origin  *TideHostOrigin `json:"origin"`
	Trend   []TideHostPoint `json:"trend"`
}

// TideHostEdge is Cloudflare's estimate: Requests is Included + Excluded + Historical.
type TideHostEdge struct {
	Requests        int64             `json:"requests"`
	Included        int64             `json:"included_requests"`
	Excluded        int64             `json:"excluded_requests"`
	Exclusions      []TideNamedCount  `json:"exclusions"`
	Historical      int64             `json:"historical_requests"`
	Statuses        TideStatusClasses `json:"status_classes"`
	Bytes           int64             `json:"bytes"`
	ServedFromCache int64             `json:"served_from_cache"`
	SampleInterval  *float64          `json:"mean_sample_interval"`
}

// TideHostOrigin is every request line Tide read for the host: Requests is Included + Excluded.
type TideHostOrigin struct {
	Requests      int64             `json:"requests"`
	Included      int64             `json:"included_requests"`
	Excluded      int64             `json:"excluded_requests"`
	Exclusions    []TideNamedCount  `json:"exclusions"`
	Statuses      TideStatusClasses `json:"status_classes"`
	BytesObserved *int64            `json:"bytes_observed"`
	BytesSamples  int64             `json:"bytes_samples"`
}

// TideStatusClasses counts answers by status class; imported hours give only their 5xx, the rest unknown.
type TideStatusClasses struct {
	S1xx    int64 `json:"1xx"`
	S2xx    int64 `json:"2xx"`
	S3xx    int64 `json:"3xx"`
	S4xx    int64 `json:"4xx"`
	S5xx    int64 `json:"5xx"`
	Unknown int64 `json:"unknown"`
}

// TideHostBucket says what covers one bucket of the range.
type TideHostBucket struct {
	Start           time.Time `json:"start"`
	Hours           int       `json:"hours"`
	EdgeHours       int       `json:"edge_hours"`       // hours with edge figures, Tide's own or imported
	HistoricalHours int       `json:"historical_hours"` // of those, imported
	OriginObserved  bool      `json:"origin_observed"`
}

// TideHostPoint is one bucket with traffic; a field is null where the bucket isn't covered.
type TideHostPoint struct {
	Start          time.Time `json:"start"`
	EdgeRequests   *int64    `json:"edge_requests"`
	EdgeIncluded   *int64    `json:"edge_included_requests"`
	Edge5xx        *int64    `json:"edge_responses_5xx"`
	EdgeBytes      *int64    `json:"edge_bytes"`
	OriginRequests *int64    `json:"origin_requests"`
	Origin5xx      *int64    `json:"origin_responses_5xx"`
}
