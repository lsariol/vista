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
	"time"
)

// TideTokenKey is the Cove key for Vista's Tide token, named in error messages.
const TideTokenKey = "SHARED_TIDE_VISTA_TOKEN"

// TideSchemaVersion is the version of Tide's response schema Vista reads.
const TideSchemaVersion = 1

// ErrTideNotConnected means Vista has no Tide address or token.
var ErrTideNotConnected = errors.New("Tide isn't connected: set VISTA_TIDE_URL and VISTA_TIDE_TOKEN (Cove key " + TideTokenKey + ")")

// TideError is an answer from Tide other than 200, with its error code.
type TideError struct {
	Status  int    // Tide's HTTP status
	Code    string // Tide's error code, such as not_found or on_hold
	Message string // safe to show
}

func (e *TideError) Error() string { return e.Message }

// tideSlots bounds Vista's calls to Tide at once, below Tide's own limit of 8.
const tideSlots = 4

// tideTimeout bounds one call; Tide stops a query at 10 seconds itself.
const tideTimeout = 12 * time.Second

// TideQuery is a validated set of Tide's filters; only the fields an endpoint takes are sent.
type TideQuery struct {
	From, To                              time.Time
	Project, Service, Host, Source        string
	Event, Action, Visitor, Session, Kind string
	Order, Bucket, Cursor                 string
	Limit                                 int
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
		"order": q.Order, "bucket": q.Bucket, "cursor": q.Cursor} {
		if val != "" {
			v.Set(k, val)
		}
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
		msg = "Tide: " + orDefault(msg, http.StatusText(status))
	}
	if code == "" {
		code = "http_" + strconv.Itoa(status)
	}
	return &TideError{Status: status, Code: code, Message: msg}
}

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

// hideAddresses blanks anything shaped like an IP address in events' free-form attributes.
// Tide keeps addresses out of them; this keeps a mistake there out of Vista's lists.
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

// ---------- Tide's response schema, version 1 (its internal/analytics/types.go and status.go) ----------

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
	Capability    string     `json:"capability"` // full_within_scope, observed, sampled or disabled
	State         string     `json:"state"`      // ok, degraded, stale, unknown or disabled
	LastSuccessAt *time.Time `json:"last_success_at"`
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

// TideOverview is the ecosystem summary.
type TideOverview struct {
	Requests      TideChange         `json:"requests"`
	PageViews     TideChange         `json:"page_views"`
	Visitors      TideVisitorCount   `json:"visitors"`
	Sessions      TideChange         `json:"sessions_started"`
	Unassociated  int64              `json:"requests_without_visitor"`
	Excluded      int64              `json:"requests_excluded"`
	ServerErrors  int64              `json:"responses_5xx"`
	ClientErrors  int64              `json:"responses_4xx"`
	AuthDecisions int64              `json:"auth_decisions"`
	SecurityEvts  int64              `json:"security_events_sampled"`
	TopProjects   []TideProjectStats `json:"top_projects"`
	TopReferrers  []TideNamedCount   `json:"top_referrers"`
	Trend         []TideBucket       `json:"trend"`
}

// TideBucket is one time bucket; values are null before Tide had any observation.
type TideBucket struct {
	Start     time.Time `json:"start"`
	Requests  *int64    `json:"requests"`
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

// TideTraffic is requests over time and their breakdowns.
type TideTraffic struct {
	Buckets  []TideBucket     `json:"buckets"`
	Methods  []TideNamedCount `json:"methods"`
	Statuses []TideNamedCount `json:"status_classes"`
	BySource TideSourceSplit  `json:"by_source"`
	Latency  TideLatency      `json:"origin_latency_ms"`
	Bytes    TideBytes        `json:"response_bytes"`
	Audience TideAudience     `json:"audience"`
	Routes   []TideRoute      `json:"top_routes"`
}

// TideSourceSplit counts requests by which sides observed them.
type TideSourceSplit struct {
	OriginOnly int64 `json:"origin_only"`
	EdgeOnly   int64 `json:"edge_only"`
	Merged     int64 `json:"edge_and_origin"`
	Ambiguous  int64 `json:"ambiguous_unmerged"`
	Legacy     int64 `json:"legacy_lines"`
}

// TideLatency is origin time percentiles, null without samples.
type TideLatency struct {
	Samples int64    `json:"samples"`
	P50     *float64 `json:"p50"`
	P95     *float64 `json:"p95"`
	P99     *float64 `json:"p99"`
}

// TideBytes are body bytes as each side measured them; never added together.
type TideBytes struct {
	Origin        *int64 `json:"origin_observed"`
	OriginSamples int64  `json:"origin_samples"`
	Edge          *int64 `json:"edge_observed"`
	EdgeSamples   int64  `json:"edge_samples"`
}

// TideAudience is coarse client categories.
type TideAudience struct {
	Classes   []TideNamedCount `json:"client_classes"`
	Browsers  []TideNamedCount `json:"browsers"`
	Systems   []TideNamedCount `json:"operating_systems"`
	Countries []TideNamedCount `json:"countries"`
}

// TideRoute is one path or route template.
type TideRoute struct {
	Project   *string `json:"project"`
	Host      *string `json:"host"`
	Path      string  `json:"path"`
	Requests  int64   `json:"requests"`
	PageViews int64   `json:"page_views"`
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
}

// TideProjectStats is a project's counts in the range.
type TideProjectStats struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Requests  int64  `json:"requests"`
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
	Client    TideClient `json:"client"`
}

// TideClient is a visitor's coarse client, when observed.
type TideClient struct {
	Class   *string `json:"class"`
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
	Projects     []string  `json:"projects"`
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
	ID            string    `json:"id"`
	Time          time.Time `json:"time"`
	Kind          string    `json:"kind"`
	Event         *string   `json:"event"`
	Action        *string   `json:"action"`
	Project       *string   `json:"project"`
	Service       *string   `json:"service"`
	Host          *string   `json:"host"`
	Method        *string   `json:"method"`
	Path          *string   `json:"path"`
	Route         *string   `json:"route"`
	Status        *int      `json:"status"`
	OriginStatus  *int      `json:"origin_status"`
	EdgeStatus    *int      `json:"edge_status"`
	DurationMS    *int64    `json:"origin_duration_ms"`
	ContentType   *string   `json:"content_type"`
	PageView      bool      `json:"page_view"`
	PageViewBasis *string   `json:"page_view_basis"`
	Meaningful    bool      `json:"meaningful"`
	Background    bool      `json:"background"`
	Static        bool      `json:"static"`
	Excluded      *string   `json:"excluded"`
	Referrer      *string   `json:"referrer"`
	Evidence      *string   `json:"referrer_evidence"`
	Sampled       bool      `json:"sampled"`
	SampleRate    *int      `json:"sample_interval"`
	SecAction     *string   `json:"security_action"`
	AuthAllowed   *bool     `json:"auth_allowed"`
	Merge         string    `json:"merge_state"`
	Trust         string    `json:"ip_trust"`
	TrustConflict bool      `json:"ip_conflict"`
	VisitorID     *string   `json:"visitor_id"`
	VisitorLabel  *string   `json:"visitor_label"`
	SessionID     *string   `json:"session_id"`
	RelatedID     *string   `json:"related_event_id"`
	Attrs         any       `json:"attributes"`
	Sources       []string  `json:"sources"`
	Refs          []TideRef `json:"refs"`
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

// TideReferrals are where sessions came from.
type TideReferrals struct {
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

// TideTransitions are directed moves between projects or hosts within sessions.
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

// TideSourceStatus is one source partition: durable progress and the running process's view.
type TideSourceStatus struct {
	Source              string              `json:"source"`
	Partition           string              `json:"partition"`
	Capability          string              `json:"capability"`
	State               string              `json:"state"` // ok, degraded, stale, unknown or disabled
	Note                string              `json:"note,omitempty"`
	Epoch               *string             `json:"epoch"`
	Coverage            string              `json:"coverage"`
	WindowEnd           *time.Time          `json:"window_end"`
	LastSuccessAt       *time.Time          `json:"last_success_at"`
	LastAttemptAt       *time.Time          `json:"last_attempt_at"`
	LastErrorAt         *time.Time          `json:"last_error_at"`
	LastError           string              `json:"last_error"`
	ConsecutiveFailures int                 `json:"consecutive_failures"`
	LastBatchMS         *int                `json:"last_batch_ms"`
	NewestEventAt       *time.Time          `json:"newest_event_at"`
	LagSeconds          *float64            `json:"lag_seconds"`
	Durable             TideDurableCounters `json:"durable"`
	Runtime             *TideRuntime        `json:"runtime"`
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
