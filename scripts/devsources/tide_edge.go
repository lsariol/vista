package main

import (
	"hash/fnv"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// The stand-in's agent catalog, address lists, edge estimates and operational traffic per host.

// tAgent is a catalog agent, as Tide's catalog fixture has it.
type tAgent struct {
	id, name, operator, category, purpose string
	ai, verifiable                        bool
}

var tCatalog = []tAgent{
	{"gptbot", "GPTBot", "OpenAI", "ai_crawler", "Collects content to train OpenAI's models", true, true},
	{"chatgpt-user", "ChatGPT-User", "OpenAI", "ai_assistant", "Fetches pages a ChatGPT user asked about", true, true},
	{"claudebot", "ClaudeBot", "Anthropic", "ai_crawler", "Collects content to train Anthropic's models", true, true},
	{"perplexitybot", "PerplexityBot", "Perplexity", "ai_search", "Indexes pages for Perplexity's answers", true, true},
	{"googlebot", "Googlebot", "Google", "search_engine", "Indexes pages for Google Search", false, true},
	{"bingbot", "bingbot", "Microsoft", "search_engine", "Indexes pages for Bing and Copilot", false, true},
	{"ahrefsbot", "AhrefsBot", "Ahrefs", "seo", "Builds Ahrefs' link index", false, false},
	{"facebookexternalhit", "facebookexternalhit", "Meta", "social_preview", "Builds link previews on Facebook, Instagram and WhatsApp", false, false},
	{"uptimerobot", "UptimeRobot", "UptimeRobot", "monitoring", "Checks that a site is up", false, false},
	{"headless-chrome", "HeadlessChrome", "", "headless_browser", "Chrome driven by a program, such as Puppeteer or Playwright", false, false},
	{"curl", "curl", "", "http_client", "A command-line HTTP client", false, false},
	{"python-requests", "python-requests", "", "http_client", "A Python HTTP library", false, false},
}

var tCategories = []struct {
	id, description string
	ai              bool
}{
	{"ai_crawler", "Collects content to train AI models", true}, {"ai_search", "Indexes content for AI search answers", true},
	{"ai_assistant", "Fetches a page because a person asked an AI assistant", true}, {"search_engine", "A search engine's crawler", false},
	{"seo", "SEO and marketing crawlers", false}, {"social_preview", "Builds link previews for chat and social apps", false},
	{"monitoring", "Uptime and performance monitors", false}, {"archiver", "Web archives", false},
	{"security_scanner", "Internet-wide security scanners", false}, {"feed_reader", "RSS and Atom feed readers", false},
	{"http_client", "Command-line tools and programming libraries", false}, {"headless_browser", "A browser driven by a program", false},
	{"other_bot", "Declares itself a bot, crawler or spider but isn't in the catalog", false},
}

var tAIServices = []struct {
	id, name, operator string
	hosts              []string
}{
	{"chatgpt", "ChatGPT", "OpenAI", []string{"chatgpt.com", "chat.openai.com"}}, {"perplexity", "Perplexity", "Perplexity", []string{"perplexity.ai"}},
	{"claude", "Claude", "Anthropic", []string{"claude.ai"}}, {"gemini", "Gemini", "Google", []string{"gemini.google.com", "bard.google.com"}},
}

// tLists are the address lists verification checks against; Anthropic's isn't loaded, so ClaudeBot stays unverified.
var tLists = []struct {
	id, operator, url string
	agents            []string
	prefixes          int64
	loaded            bool
}{
	{"openai-gptbot", "OpenAI", "https://openai.com/gptbot.json", []string{"gptbot"}, 21, true},
	{"openai-chatgpt-user", "OpenAI", "https://openai.com/chatgpt-user.json", []string{"chatgpt-user"}, 34, true},
	{"anthropic", "Anthropic", "https://claude.com/crawling/bots.json", []string{"claudebot", "claude-searchbot", "claude-user"}, 0, false},
	{"perplexity-bot", "Perplexity", "https://www.perplexity.ai/perplexitybot.json", []string{"perplexitybot"}, 9, true},
	{"google-common", "Google", "https://developers.google.com/static/search/apis/ipranges/googlebot.json", []string{"googlebot"}, 288, true},
	{"bing", "Microsoft", "https://www.bing.com/toolbox/bingbot.json", []string{"bingbot"}, 28, true},
}

// catalogAgent is the catalog entry with that ID, or nil.
func catalogAgent(id string) *tAgent {
	for i := range tCatalog {
		if tCatalog[i].id == id {
			return &tCatalog[i]
		}
	}
	return nil
}

// agentJSON is an agent as the catalog lists it.
func agentJSON(a tAgent) map[string]any {
	return map[string]any{"id": a.id, "name": a.name, "operator": nullable(a.operator), "category": a.category, "purpose": a.purpose, "ai": a.ai, "verifiable": a.verifiable}
}

// aiServiceOf is the AI product a referrer belongs to, or "".
func aiServiceOf(ref string) string {
	h := strings.TrimPrefix(hostOf(ref), "www.")
	for _, s := range tAIServices {
		for _, x := range s.hosts {
			if h == x {
				return s.id
			}
		}
	}
	return ""
}

// aiReferrals counts browser sessions that arrived from an AI product's link.
func aiReferrals(f tFilter) []map[string]any {
	counts := map[string]int64{}
	for _, s := range browserSessions(f) {
		if id := aiServiceOf(s.referrer); id != "" {
			counts[id]++
		}
	}
	out := []map[string]any{}
	for _, s := range tAIServices {
		if n := counts[s.id]; n > 0 {
			out = append(out, map[string]any{"service": s.id, "name": s.name, "operator": s.operator, "sessions": n})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i]["sessions"].(int64) > out[j]["sessions"].(int64) })
	return out
}

// tCatalogAnswer answers /v1/catalog.
func tCatalogAnswer(r *http.Request, f tFilter) (any, error) {
	now := time.Now().UTC()
	var agents, services, cats, lists []map[string]any
	for _, a := range tCatalog {
		agents = append(agents, agentJSON(a))
	}
	for _, s := range tAIServices {
		services = append(services, map[string]any{"id": s.id, "name": s.name, "operator": s.operator, "hosts": s.hosts})
	}
	for _, c := range tCategories {
		cats = append(cats, map[string]any{"id": c.id, "ai": c.ai, "description": c.description})
	}
	for _, l := range tLists {
		m := map[string]any{"id": l.id, "operator": l.operator, "url": l.url, "agents": l.agents, "prefixes": l.prefixes,
			"last_success_at": now.Add(-3 * time.Hour), "last_error": nil}
		if !l.loaded {
			m["last_success_at"], m["last_error"] = nil, "the list's address answered 404"
		}
		lists = append(lists, m)
	}
	return map[string]any{"agents": agents, "ai_services": services, "categories": cats, "verification_lists": lists,
		"notes": []string{"agents are recognized by the name their User-Agent declares; anyone can copy it, so verification checks the address against the operator's published list",
			"an agent without a published list can't be verified: its requests stay unverified"}}, nil
}

// agentStats is one agent's requests in a filter, its catalog entry given.
func agentStats(a tAgent, f tFilter) map[string]any {
	var req, pages, e4, e5 int64
	ver := map[string]int64{"verified": 0, "failed": 0, "unverified": 0, "unidentified": 0}
	visitors, projects := map[int]bool{}, map[string]bool{}
	first, last := f.from, f.from
	for _, e := range tData.events {
		if e.kind != "http" || e.visitor < 0 || tData.visitors[e.visitor].agent != a.id || !f.in(e) {
			continue
		}
		if req == 0 {
			first = e.t
		}
		last = e.t
		req++
		if e.pageView {
			pages++
		}
		if e.status >= 500 {
			e5++
		} else if e.status >= 400 {
			e4++
		}
		visitors[e.visitor] = true
		projects[e.project] = true
		ver[tData.visitors[e.visitor].verification]++
	}
	var pl []string
	for p := range projects {
		pl = append(pl, p)
	}
	sort.Strings(pl)
	var bytes, edge any
	if req > 0 {
		bytes = req * 2048
	}
	if edgeOn() {
		edge = req*7/5 + 1
	}
	return map[string]any{"agent": agentJSON(a), "requests": req, "html_pages": pages, "responses_4xx": e4, "responses_5xx": e5, "response_bytes": bytes,
		"visitors": len(visitors), "projects": orStrings(pl), "first_seen": first, "last_seen": last, "verification": ver, "edge_estimated_requests": edge}
}

// agentRest is the paths, statuses, projects and trend of automated requests in a filter.
func agentRest(f tFilter) (paths, statuses, projects []map[string]any, trend []map[string]any) {
	routes := map[string]map[string]any{}
	st, pr := map[string]int64{}, map[string]int64{}
	for _, e := range tData.events {
		if e.kind != "http" || classOf(e) != "automated" || !f.in(e) {
			continue
		}
		k := e.host + e.path
		if routes[k] == nil {
			routes[k] = map[string]any{"project": e.project, "host": e.host, "path": e.path, "requests": int64(0), "page_views": int64(0)}
		}
		routes[k]["requests"] = routes[k]["requests"].(int64) + 1
		st[statusClass(e.status)]++
		pr[e.project]++
	}
	for _, v := range routes {
		paths = append(paths, v)
	}
	sort.Slice(paths, func(i, j int) bool { return paths[i]["requests"].(int64) > paths[j]["requests"].(int64) })
	if len(paths) > 20 {
		paths = paths[:20]
	}
	step := bucketStep(f.bucket)
	for t := f.from.Truncate(step); t.Before(f.to) && len(trend) < 800; t = t.Add(step) {
		end := t.Add(step)
		if end.Before(tData.start) {
			trend = append(trend, map[string]any{"start": t, "requests": nil, "ai_requests": nil, "failed_verification": nil})
			continue
		}
		g := f
		g.from, g.to, g.traffic = t, end, "automated"
		c, _, _ := tCount(g)
		trend = append(trend, map[string]any{"start": t, "requests": c.classes["automated"], "ai_requests": c.ai, "failed_verification": c.failed})
	}
	return orEmpty(paths), named(st), named(pr), trend
}

// statusClass is a status code's class, such as 4xx.
func statusClass(s int) string {
	if s < 100 || s > 599 {
		return "unknown"
	}
	return string(rune('0'+s/100)) + "xx"
}

// tAgentList answers /v1/agents.
func tAgentList(r *http.Request, f tFilter) (any, error) {
	g := f
	g.traffic = "automated"
	c, _, _ := tCount(g)
	var agents []map[string]any
	ops := map[string]int64{}
	catAgents := map[string]int64{}
	for _, a := range tCatalog {
		s := agentStats(a, g)
		if s["requests"].(int64) == 0 {
			continue
		}
		agents = append(agents, s)
		if a.operator != "" {
			ops[a.operator] += s["requests"].(int64)
		}
		catAgents[a.category]++
	}
	sort.Slice(agents, func(i, j int) bool { return agents[i]["requests"].(int64) > agents[j]["requests"].(int64) })
	var cats []map[string]any
	for _, nc := range named(c.categories) {
		id := nc["name"].(string)
		ai := false
		for _, x := range tCategories {
			if x.id == id {
				ai = x.ai
			}
		}
		n := catAgents[id]
		if id == "other_bot" {
			n = 0
		}
		cats = append(cats, map[string]any{"category": id, "ai": ai, "requests": nc["count"], "agents": n})
	}
	unident := map[string]int64{}
	for _, e := range tData.events {
		if e.kind == "http" && classOf(e) == "automated" && g.in(e) && tData.visitors[e.visitor].agent == "" {
			unident[tData.visitors[e.visitor].token]++
		}
	}
	paths, statuses, projects, trend := agentRest(g)
	auto := c.classes["automated"]
	var bytes any
	if auto > 0 {
		bytes = auto * 2048
	}
	return map[string]any{"requests": auto, "ai_requests": c.ai,
		"verification": map[string]any{"verified": c.verified, "failed": c.failed, "unverified": auto - c.verified - c.failed - c.unidentified, "unidentified": c.unidentified},
		"categories":   orEmpty(cats), "operators": named(ops), "agents": orEmpty(agents), "unidentified": named(unident), "status_classes": statuses,
		"projects": projects, "top_paths": paths, "response_bytes": map[string]any{"origin_observed": bytes, "origin_samples": auto}, "trend": trend, "edge": edgeFull(g)}, nil
}

// tAgentDetail answers /v1/agents/{id}.
func tAgentDetail(r *http.Request, f tFilter) (any, error) {
	a := catalogAgent(r.PathValue("id"))
	if a == nil {
		return nil, &tErr{404, "not_found", "no agent in the catalog has that ID"}
	}
	g := f
	g.traffic, g.agent = "automated", a.id
	paths, statuses, projects, trend := agentRest(g)
	var recent []map[string]any
	for i := len(tData.events) - 1; i >= 0 && len(recent) < 20; i-- {
		if e := tData.events[i]; e.kind == "http" && g.in(e) {
			recent = append(recent, eventJSON(e))
		}
	}
	return map[string]any{"stats": agentStats(*a, g), "top_paths": paths, "status_classes": statuses, "projects": projects, "trend": trend,
		"edge": edgeFull(g), "recent": orEmpty(recent)}, nil
}

// ---------- Edge estimates and operational traffic ----------

// tHost is a hostname at the edge; origin false is a host Tide never read a request line for.
type tHost struct {
	host, project string
	origin        bool
	base          float64 // edge requests in an average hour
}

var tEdgeHosts = []tHost{
	{"www.mobasity.test", "mobasity", true, 60}, {"lucassariol.test", "lucassariol", true, 25}, {"lys.test", "lys", true, 20},
	{"rill.test", "rill", true, 35}, {"vista.mobasity.test", "", false, 8}, {"old.mobasity.test", "", false, 3},
	{"plop.test", "plop", false, 5},
}

// The edge's history: Tide's own estimates from edgeDetailedFrom; hours before it imported from Sonar, with a gap Sonar didn't record.
func edgeDetailedFrom(now time.Time) time.Time {
	return now.Add(-10 * 24 * time.Hour).Truncate(time.Hour)
}

// edgeHistoricalFrom is where the imported edge history begins.
func edgeHistoricalFrom(now time.Time) time.Time {
	return now.Add(-60 * 24 * time.Hour).Truncate(time.Hour)
}

// sonarGap is a six-hour hole in the imported history.
func sonarGap(now time.Time) (time.Time, time.Time) {
	g := now.Add(-30 * 24 * time.Hour).Truncate(time.Hour)
	return g, g.Add(6 * time.Hour)
}

// edgeVals are one host's edge figures over some hours.
type edgeVals struct {
	included, excluded, historical, cached, bytes int64
	s3, s4, s5, h5                                int64 // h5: the 5xx in imported hours
	exclUA, exclPath, exclHost                    int64
	hours, histHours                              int
}

// add adds o's counts.
func (v *edgeVals) add(o edgeVals) {
	v.included += o.included
	v.excluded += o.excluded
	v.historical += o.historical
	v.cached += o.cached
	v.bytes += o.bytes
	v.s3, v.s4, v.s5, v.h5 = v.s3+o.s3, v.s4+o.s4, v.s5+o.s5, v.h5+o.h5
	v.exclUA, v.exclPath, v.exclHost = v.exclUA+o.exclUA, v.exclPath+o.exclPath, v.exclHost+o.exclHost
	v.hours += o.hours
	v.histHours += o.histHours
}

// requests is every edge request, imported ones included.
func (v edgeVals) requests() int64 { return v.included + v.excluded + v.historical }

// edgeCovered says whether an hour has edge figures, and whether they're imported.
func edgeCovered(hour, now time.Time) (covered, imported bool) {
	if hour.Before(edgeHistoricalFrom(now)) || !hour.Before(now.Truncate(time.Hour)) || !edgeOn() {
		return false, false
	}
	if hour.Before(edgeDetailedFrom(now)) {
		g0, g1 := sonarGap(now)
		return hour.Before(g0) || !hour.Before(g1), true
	}
	return true, false
}

// edgeHour is one host's made-up edge figures for one hour, the same every run.
func edgeHour(h tHost, hour, now time.Time) edgeVals {
	covered, imported := edgeCovered(hour, now)
	if !covered {
		return edgeVals{}
	}
	hs := fnv.New32a()
	hs.Write([]byte(h.host + hour.Format(time.RFC3339)))
	noise := float64(hs.Sum32()%400)/1000 + 0.8
	day := 0.65 + 0.35*math.Sin(2*math.Pi*float64(hour.Hour()-9)/24)
	n := int64(math.Round(h.base * day * noise))
	v := edgeVals{hours: 1}
	s5 := int64(0)
	if hs.Sum32()%23 == 0 {
		s5 = 1 + n/20
	}
	if imported {
		v.histHours = 1
		v.historical, v.s5, v.h5, v.bytes = n, s5, s5, n*9000
		return v
	}
	if h.host == "old.mobasity.test" {
		return v // retired before Tide's own estimates began
	}
	if h.project == "" {
		v.excluded, v.exclHost = n, n // a private host the settings exclude
	} else {
		v.included = n
		v.exclUA, v.exclPath = 4, 1 // monitors and health checks
		v.excluded = 5
		v.cached = n * 3 / 10
	}
	v.s3, v.s4, v.s5 = n/20, n/30, s5
	v.bytes = (v.included + v.excluded) * 12000
	return v
}

// hostMatches reports whether a host is in a filter's project and host.
func hostMatches(h tHost, f tFilter) bool {
	return (f.project == "" || h.project == f.project) && (f.host == "" || h.host == f.host)
}

// edgeTotals sums Tide's own estimates (not imported hours) over a filter's range, or nil with none.
func edgeTotals(f tFilter, _ string) *edgeVals {
	now := time.Now().UTC()
	var t edgeVals
	own := 0
	for hour := f.from.Truncate(time.Hour); hour.Before(f.to); hour = hour.Add(time.Hour) {
		if covered, imported := edgeCovered(hour, now); !covered || imported {
			continue
		}
		own++
		for _, h := range tEdgeHosts {
			if hostMatches(h, f) {
				t.add(edgeHour(h, hour, now))
			}
		}
	}
	if own == 0 {
		return nil
	}
	return &t
}

// edgeFull is /v1/traffic's edge: Tide's own estimates in full, scaled to a client filter, or nil with none.
func edgeFull(f tFilter) any {
	t := edgeTotals(f, "")
	if t == nil {
		return nil
	}
	share := map[string]float64{"browser": 0.7, "automated": 0.24, "other": 0.04, "unknown": 0.02}
	scale := 1.0
	if f.traffic != "" {
		scale = share[f.traffic]
	}
	if f.agent != "" || f.category != "" || f.verification != "" {
		scale = 0.08
	}
	sc := func(n int64) int64 { return int64(math.Round(float64(n) * scale)) }
	inc := sc(t.included)
	classes := map[string]int64{}
	rest := inc
	for _, c := range []string{"automated", "other", "unknown"} {
		classes[c] = int64(float64(inc) * share[c] / scale * min(scale, 1))
		if f.traffic != "" {
			classes[c] = 0
		}
		rest -= classes[c]
	}
	classes["browser"] = rest
	if f.traffic != "" && f.traffic != "browser" {
		classes["browser"], classes[f.traffic] = 0, inc
	}
	now := time.Now().UTC()
	step := bucketStep(f.bucket)
	var trend []map[string]any
	for b := f.from.Truncate(step); b.Before(f.to) && len(trend) < 800; b = b.Add(step) {
		if b.Add(step).Before(edgeDetailedFrom(now)) {
			trend = append(trend, map[string]any{"start": b, "estimated_requests": nil, "automated_requests": nil, "served_from_cache": nil})
			continue
		}
		g := f
		g.from, g.to = maxTime(b, f.from), minTime(b.Add(step), f.to)
		var n, cached int64
		if bt := edgeTotals(g, ""); bt != nil {
			n, cached = sc(bt.included), sc(bt.cached)
		}
		trend = append(trend, map[string]any{"start": b, "estimated_requests": n, "automated_requests": n / 4, "served_from_cache": cached})
	}
	hosts, projects := map[string]int64{}, map[string]int64{}
	for _, h := range tEdgeHosts {
		if !hostMatches(h, f) || h.project == "" {
			continue
		}
		g := f
		g.host = h.host
		if ht := edgeTotals(g, ""); ht != nil && ht.included > 0 {
			hosts[h.host] += sc(ht.included)
			projects[h.project] += sc(ht.included)
		}
	}
	excl := []map[string]any{}
	for _, x := range []struct {
		name string
		n    int64
	}{{"host", t.exclHost}, {"user_agent", t.exclUA}, {"path", t.exclPath}} {
		if x.n > 0 {
			excl = append(excl, map[string]any{"name": x.name, "count": x.n})
		}
	}
	auto := classes["automated"]
	return map[string]any{"estimated_requests": inc, "estimated_bytes": inc * 12000, "served_from_cache": sc(t.cached), "excluded_requests": t.excluded,
		"exclusions": excl, "traffic_classes": classes, "ai_requests": auto * 2 / 5, "mean_sample_interval": 1.3,
		"cache_statuses":   named(map[string]int64{"hit": sc(t.cached), "miss": inc / 2, "dynamic": inc - sc(t.cached) - inc/2}),
		"status_classes":   named(map[string]int64{"2xx": inc - sc(t.s3+t.s4+t.s5), "3xx": sc(t.s3), "4xx": sc(t.s4), "5xx": sc(t.s5)}),
		"agents":           named(map[string]int64{"gptbot": auto / 3, "googlebot": auto / 4, "bingbot": auto / 6}),
		"agent_categories": named(map[string]int64{"ai_crawler": auto / 3, "search_engine": auto/4 + auto/6}),
		"hosts":            named(hosts), "projects": named(projects),
		"top_paths": named(map[string]int64{"/": inc / 3, "/static/site.css": inc / 4, "/robots.txt": inc / 20}),
		"trend":     trend}
}

// maxTime is the later of a and b.
func maxTime(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

// minTime is the earlier of a and b.
func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

// monitorExcluded is the origin's monitor checks in a filter: 12 an hour per site Tide reads, left out of the audience figures.
func monitorExcluded(f tFilter) int64 {
	if f.traffic != "" || f.agent != "" || f.category != "" || f.verification != "" || f.visitor != "" || f.session != "" {
		return 0
	}
	from, to := maxTime(f.from, tData.start), minTime(f.to, time.Now().UTC())
	if !from.Before(to) {
		return 0
	}
	hours := int64(to.Sub(from).Hours())
	var n int64
	for _, h := range tEdgeHosts {
		if h.origin && hostMatches(h, f) {
			n += hours * 12
		}
	}
	return n
}

// tHostsCoverage is /v1/hosts' coverage: the Blackbox feed and the edge only.
func tHostsCoverage(from, to time.Time) map[string]any {
	c := tCoverage(from, to, false)
	var src []map[string]any
	for _, s := range c["sources"].([]map[string]any) {
		if s["source"] == "blackbox" || s["source"] == "cloudflare_edge" {
			src = append(src, s)
		}
	}
	c["sources"] = src
	return c
}

// bucketsOf splits [from, to) into hour, day or calendar-month buckets.
func bucketsOf(from, to time.Time, bucket string) []time.Time {
	var out []time.Time
	t := from.Truncate(time.Hour)
	switch bucket {
	case "day":
		t = time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
	case "month":
		t = time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
	}
	for ; t.Before(to) && len(out) < 2000; t = nextBucket(t, bucket) {
		out = append(out, t)
	}
	return out
}

// nextBucket is the start of the bucket after t's.
func nextBucket(t time.Time, bucket string) time.Time {
	switch bucket {
	case "day":
		return t.AddDate(0, 0, 1)
	case "month":
		return t.AddDate(0, 1, 0)
	}
	return t.Add(time.Hour)
}

// originAcc is one host's request lines over some hours.
type originAcc struct {
	included, excluded, s2, s3, s4, s5 int64
}

// json is the origin's figures as Tide lists them.
func (o originAcc) json() map[string]any {
	var bytes any
	if o.included > 0 {
		bytes = o.included * 2048
	}
	excl := []map[string]any{}
	if o.excluded > 0 {
		excl = append(excl, map[string]any{"name": "monitor", "count": o.excluded})
	}
	return map[string]any{"requests": o.included + o.excluded, "included_requests": o.included, "excluded_requests": o.excluded, "exclusions": excl,
		"status_classes": map[string]any{"1xx": 0, "2xx": o.s2 + o.excluded, "3xx": o.s3, "4xx": o.s4, "5xx": o.s5, "unknown": 0},
		"bytes_observed": bytes, "bytes_samples": o.included}
}

// json is the edge's figures as Tide lists them.
func (v edgeVals) json() map[string]any {
	excl := []map[string]any{}
	for _, x := range []struct {
		name string
		n    int64
	}{{"host", v.exclHost}, {"user_agent", v.exclUA}, {"path", v.exclPath}} {
		if x.n > 0 {
			excl = append(excl, map[string]any{"name": x.name, "count": x.n})
		}
	}
	own := v.included + v.excluded
	var interval any
	if own > 0 {
		interval = 1.3
	}
	return map[string]any{"requests": v.requests(), "included_requests": v.included, "excluded_requests": v.excluded, "exclusions": excl,
		"historical_requests": v.historical, "status_classes": map[string]any{"1xx": 0, "2xx": own - v.s3 - v.s4 - (v.s5 - v.h5), "3xx": v.s3, "4xx": v.s4,
			"5xx": v.s5, "unknown": v.historical - v.h5}, "bytes": v.bytes, "served_from_cache": v.cached, "mean_sample_interval": interval}
}

// tHostsAnswer is /v1/hosts: every host's operational traffic in one answer.
func tHostsAnswer(r *http.Request, f tFilter) (any, error) {
	now := time.Now().UTC()
	starts := bucketsOf(f.from, f.to, f.bucket)
	type acc struct {
		edge   edgeVals
		origin originAcc
		points []map[string]any
	}
	var hosts []tHost
	for _, h := range tEdgeHosts {
		if f.project != "" && h.project != f.project {
			continue
		}
		if len(f.hosts) > 0 && !contains(f.hosts, h.host) {
			continue
		}
		hosts = append(hosts, h)
	}
	for _, name := range f.hosts { // a named host with no traffic is answered with zeros
		found := false
		for _, h := range hosts {
			found = found || h.host == name
		}
		if !found {
			hosts = append(hosts, tHost{host: name})
		}
	}
	accs := make([]acc, len(hosts))
	var buckets []map[string]any
	edgeAny := false
	for _, b := range starts {
		end := minTime(nextBucket(b, f.bucket), f.to)
		bh := 0
		var be, bi int
		for hour := maxTime(b, f.from); hour.Before(end); hour = hour.Add(time.Hour) {
			bh++
			if c, imp := edgeCovered(hour, now); c {
				be++
				if imp {
					bi++
				}
			}
		}
		observed := end.After(tData.start)
		edgeAny = edgeAny || be > 0
		buckets = append(buckets, map[string]any{"start": b, "hours": bh, "edge_hours": be, "historical_hours": bi, "origin_observed": observed})
		for i, h := range hosts {
			var ev edgeVals
			for hour := maxTime(b, f.from); hour.Before(end); hour = hour.Add(time.Hour) {
				ev.add(edgeHour(h, hour, now))
			}
			var o originAcc
			if h.origin && observed {
				for _, e := range tData.events {
					if e.kind != "http" || e.host != h.host || e.t.Before(maxTime(b, f.from)) || !e.t.Before(end) {
						continue
					}
					o.included++
					switch statusClass(e.status) {
					case "2xx":
						o.s2++
					case "3xx":
						o.s3++
					case "4xx":
						o.s4++
					case "5xx":
						o.s5++
					}
				}
				o.excluded = monitorExcluded(tFilter{from: maxTime(b, f.from), to: end, host: h.host})
			}
			accs[i].edge.add(ev)
			accs[i].origin.included += o.included
			accs[i].origin.excluded += o.excluded
			accs[i].origin.s2, accs[i].origin.s3, accs[i].origin.s4, accs[i].origin.s5 = accs[i].origin.s2+o.s2, accs[i].origin.s3+o.s3, accs[i].origin.s4+o.s4, accs[i].origin.s5+o.s5
			if ev.requests() == 0 && o.included+o.excluded == 0 {
				continue // trends list only buckets with traffic
			}
			p := map[string]any{"start": b, "edge_requests": nil, "edge_included_requests": nil, "edge_responses_5xx": nil, "edge_bytes": nil,
				"origin_requests": nil, "origin_responses_5xx": nil}
			if be > 0 {
				p["edge_requests"], p["edge_responses_5xx"], p["edge_bytes"] = ev.requests(), ev.s5, ev.bytes
				if be > bi {
					p["edge_included_requests"] = ev.included
				}
			}
			if h.origin && observed {
				p["origin_requests"], p["origin_responses_5xx"] = o.included+o.excluded, o.s5
			}
			accs[i].points = append(accs[i].points, p)
		}
	}
	edgeOrNil := func(v edgeVals) any {
		if !edgeAny {
			return nil
		}
		return v.json()
	}
	var out []map[string]any
	var total edgeVals
	var totalO originAcc
	anyOrigin := false
	for i, h := range hosts {
		a := accs[i]
		var origin any
		if h.origin {
			origin = a.origin.json()
			anyOrigin = true
			totalO.included, totalO.excluded = totalO.included+a.origin.included, totalO.excluded+a.origin.excluded
			totalO.s2, totalO.s3, totalO.s4, totalO.s5 = totalO.s2+a.origin.s2, totalO.s3+a.origin.s3, totalO.s4+a.origin.s4, totalO.s5+a.origin.s5
		}
		total.add(a.edge)
		var points []map[string]any = a.points
		out = append(out, map[string]any{"host": h.host, "project": nullable(h.project), "edge": edgeOrNil(a.edge), "origin": origin, "trend": orEmpty(points),
			"_edge": a.edge.requests(), "_origin": a.origin.included + a.origin.excluded})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i]["_edge"].(int64) != out[j]["_edge"].(int64) {
			return out[i]["_edge"].(int64) > out[j]["_edge"].(int64)
		}
		if out[i]["_origin"].(int64) != out[j]["_origin"].(int64) {
			return out[i]["_origin"].(int64) > out[j]["_origin"].(int64)
		}
		return out[i]["host"].(string) < out[j]["host"].(string)
	})
	withTraffic := 0
	for _, h := range out {
		if h["_edge"].(int64)+h["_origin"].(int64) > 0 {
			withTraffic++
		}
		delete(h, "_edge")
		delete(h, "_origin")
	}
	var projects []map[string]any
	for _, p := range tProjects {
		var pe edgeVals
		var po originAcc
		var ph []string
		logged := false
		for i, h := range hosts {
			if h.project != p.id {
				continue
			}
			ph = append(ph, h.host)
			logged = logged || h.origin
			pe.add(accs[i].edge)
			po.included, po.excluded = po.included+accs[i].origin.included, po.excluded+accs[i].origin.excluded
			po.s2, po.s3, po.s4, po.s5 = po.s2+accs[i].origin.s2, po.s3+accs[i].origin.s3, po.s4+accs[i].origin.s4, po.s5+accs[i].origin.s5
		}
		if ph == nil {
			continue
		}
		var pts [][]map[string]any
		for i, h := range hosts {
			if h.project == p.id {
				pts = append(pts, accs[i].points)
			}
		}
		var origin any // null: Tide has never read a request line for any of the project's hosts
		if logged {
			origin = po.json()
		}
		projects = append(projects, map[string]any{"id": p.id, "name": p.name, "aliases": orStrings(p.aliases), "hosts": ph,
			"edge": edgeOrNil(pe), "origin": origin, "trend": sumPoints(pts)})
	}
	var all [][]map[string]any
	for _, a := range accs {
		all = append(all, a.points)
	}
	var totalOrigin any
	if anyOrigin {
		totalOrigin = totalO.json()
	}
	detailedFrom, historicalFrom := edgeDetailedFrom(now), edgeHistoricalFrom(now)
	cov := map[string]any{"detailed_from": detailedFrom, "detailed_to": now.Truncate(time.Hour), "historical_from": historicalFrom,
		"historical_to": detailedFrom, "historical_sources": []string{"sonar"}}
	if !edgeOn() {
		cov = map[string]any{"detailed_from": nil, "detailed_to": nil, "historical_from": nil, "historical_to": nil, "historical_sources": []string{}}
	}
	return map[string]any{"edge_coverage": cov,
		"totals": map[string]any{"hosts": withTraffic, "edge": edgeOrNil(total), "origin": totalOrigin, "trend": sumPoints(all)},
		"hosts":  orEmpty(out), "projects": orEmpty(projects), "buckets": orEmpty(buckets)}, nil
}

// sumPoints adds hosts' trends bucket by bucket; a field stays null where every host's is.
func sumPoints(lists [][]map[string]any) []map[string]any {
	byStart := map[time.Time]map[string]any{}
	var starts []time.Time
	for _, list := range lists {
		for _, p := range list {
			t := p["start"].(time.Time)
			sum := byStart[t]
			if sum == nil {
				sum = map[string]any{"start": t}
				byStart[t] = sum
				starts = append(starts, t)
			}
			for k, v := range p {
				if k == "start" {
					continue
				}
				if _, ok := sum[k]; !ok {
					sum[k] = nil
				}
				if n, ok := v.(int64); ok {
					prev, _ := sum[k].(int64)
					sum[k] = prev + n
				}
			}
		}
	}
	sort.Slice(starts, func(i, j int) bool { return starts[i].Before(starts[j]) })
	out := []map[string]any{}
	for _, t := range starts {
		out = append(out, byStart[t])
	}
	return out
}

// contains says whether list holds v.
func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}
