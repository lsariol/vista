'use strict';
// Vista's analytics, from Tide: its own pages, and the parts the project and data-quality pages show. An address appears only on its visitor's page.
(() => {
  const V = window.Vista;
  const { h, put, mark, status, isNum, date, plural, fmtCount, fmtPct, fmtMs, fmtBytes, fmtSpan, fmtTime, fmtFull, fmtDay, ago, agoText, at, cap, share, dim, unknown, list, state, DAY, HOUR, rangeLabel, iso, go, a, projectHref,
    api, soft, cached, query, section, part, cols, figure, figures, facts, empty, hint, notice, failed, tag, more, choice, select, ranking, meter, table, tickTimes, SERIES, ERR, WARN, chart, spark } = V;

  // href keeps the project a view is filtered by on links to other views, as V.href keeps the range, unless they name their own.
  const href = (path, params = {}) => {
    const { segs, params: now } = V.here(), kept = segs[0] === 'analytics' && path.startsWith('analytics') && !('project' in params) && now.get('project');
    return V.href(path, kept ? { ...params, project: kept } : params);
  };

  // Each measure has one color everywhere; the sets drawn together were checked for color-blind separation.
  const C = { requests: SERIES[0], automated: SERIES[2], pages: SERIES[3], visitors: SERIES[4], errors: ERR, client: WARN };
  const RANGES = ['24h', '7d', '30d', '90d', '12m'];
  const CLASS = { browser: 'Browsers', automated: 'Automated', other: 'Other clients', unknown: 'Unknown clients' };
  const VERIFY = { verified: 'Verified', failed: 'Failed verification', unverified: 'Unverified', unidentified: 'Unidentified' };
  const VERIFY_MARK = { verified: 'healthy', failed: 'warn', unverified: 'unknown', unidentified: 'unknown' };
  const BASIS = { user_agent: 'by User-Agent', historical: 'by older, coarser rules', not_logged: 'no User-Agent logged', none: 'not classified' };
  const EXCLUDED = { monitor: 'Monitor checks', internal_address: 'The server\'s own address', address: 'Private addresses', user_agent: 'Configured agents', path: 'Configured paths', host: 'Operational-only sites', unknown: 'Stored before reasons were kept' };
  const SOURCE = { blackbox: 'Request logs, from Blackbox', cloudflare_access: 'Cloudflare Access', cloudflare_security: 'Cloudflare security events', cloudflare_edge: 'Cloudflare edge estimates', verification: 'Address lists', sonar: 'Project metadata, from Sonar' };
  const sourceName = (x) => SOURCE[x] || cap(x);
  const SOURCE_STATE = { ok: ['healthy', 'Answering'], behind: ['updating', 'Catching up'], degraded: ['degraded', 'Failing'], stale: ['stale', 'Stale'], unknown: ['unknown', 'Never answered'], disabled: ['off', 'Off'] };
  const LEGACY = 'Its request lines carry no client information, so browsers and bots can\'t be told apart: visitors are unknown, not zero';
  const NOT_LOGGED = 'Its sites write no request lines Tide can count, so this is unknown, not zero';
  const OPERATIONAL = 'Operational only: its label keeps its requests out of the audience figures';

  // ---------- Reading Tide ----------
  // reader reads Tide through Vista for one render, over the page's range unless told otherwise.
  const reader = (signal, range) => (path, extra = {}, { noRange } = {}) => api(query(`/api/v1/analytics/${path}`, { ...(range && !noRange ? { from: iso(range.from), to: iso(range.to) } : {}), ...extra }), { signal });

  let projects = [], catalog = null;
  // loadNames keeps Tide's projects and its catalog of agents for labels and filters.
  async function loadNames() {
    const [p, c] = await Promise.all([soft(cached('/api/v1/analytics/projects', 300)), soft(cached('/api/v1/analytics/catalog', 300))]);
    if (p.err && p.err.code === 'not_connected') throw p.err;
    if (p.value) projects = p.value.data.map((x) => x.project);
    if (c.value) catalog = c.value.data;
  }
  // tideId is Tide's ID for a project's ID or alias, so a filter carried from another page is recognized.
  const tideId = (name) => { const p = projects.find((x) => x.id === name) || projects.find((x) => x.aliases.includes(name)); return p ? p.id : name; };
  const projectName = (id) => { const p = projects.find((x) => x.id === id); return p ? p.name : id; };
  // projectLink opens a Tide project's page in Vista: the project's own, or one that covers the several it counts as one.
  function projectLink(id, params) {
    if (!id) return dim('no project');
    const mine = state.overview ? state.overview.projects.filter((p) => p.tide && p.tide.id === id) : [];
    return a(projectHref(mine.length === 1 ? mine[0].name : id, params), projectName(id));
  }
  const agentOf = (id) => (catalog && id ? catalog.agents.find((x) => x.id === id) : null);
  const agentName = (id) => (agentOf(id) || {}).name || id;
  const agentLink = (id, name) => (id ? a(href(`analytics/agents/${encodeURIComponent(id)}`), name || agentName(id)) : dim('unidentified'));
  const aiName = (id) => ((catalog && catalog.ai_services.find((x) => x.id === id)) || {}).name || id;
  const visitorLink = (id, label) => (id ? a(href(`analytics/visitor/${encodeURIComponent(id)}`), label || `Visitor ${id.slice(0, 4).toUpperCase()}`) : dim('no visitor', 'It had no trusted address, so it belongs to no visitor'));
  // sessionLink carries what's needed to find a session again if a late event changes its ID.
  const sessionLink = (x, ...text) => a(href(`analytics/journeys/${encodeURIComponent(x.id)}`, { visitor: x.visitor_id, at: x.started_at }), ...text);
  const pageText = (p) => (p && (p.host || p.path) ? `${p.host || ''}${p.path || ''}` : 'unknown page');
  const hostOf = (u) => { try { return new URL(u).host || u; } catch { return u; } };
  // collected is whether Tide collects a source at all: a count from one that's off is unknown, never zero.
  const collected = (env, src) => { const l = env.coverage.sources.filter((x) => x.source === src); return l.length > 0 && !l.every((x) => x.state === 'disabled'); };

  // AUTOMATION is why Tide counts a client as automated though it doesn't say so itself.
  const AUTOMATION = { probe: ['probing', 'Undeclared automation: it asked for files sites expose by mistake, as scanners do'], rapid: ['too fast', 'Undeclared automation: its requests came faster than a person browses'] };
  const automationTag = (x) => (x ? tag(...(AUTOMATION[x] || [cap(x), 'Undeclared automation, inferred by Tide']), 'warn') : null);
  // clientTag marks a client that isn't a browser.
  const clientTag = (cls, agent) => (!cls || cls === 'browser' ? null : cls === 'automated' ? tag(agent ? agentName(agent) : 'automated', 'Its User-Agent declares it automated') : tag(CLASS[cls] || cls, cls === 'other' ? 'Neither a browser nor a known bot' : 'No User-Agent to tell'));

  // change compares a count with the period before of the same length.
  function change(c) {
    if (!c || c.previous == null) return dim('no full earlier period', 'Tide didn\'t observe the whole period before, so there is nothing fair to compare with');
    if (c.change_ratio == null) return dim(`${fmtCount(c.previous)} the period before`);
    const pct = c.change_ratio * 100;
    return h('span', { tip: `${fmtCount(c.previous)} the period before` }, `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${fmtPct(Math.abs(pct))} on the period before`);
  }

  // ---------- Coverage ----------
  // coverage is one line on what limits these figures, with the detail behind it; a complete answer needs none.
  function coverage(env) {
    const c = env && env.coverage;
    if (!c) return null;
    const gaps = c.gaps || [], trouble = c.sources.filter((x) => !['ok', 'disabled'].includes(x.state) && x.capability !== 'reference' && x.capability !== 'backfill');
    if (c.state === 'complete_within_observed_scope' && !gaps.length && !trouble.length) return null;
    // The same gap can repeat many times over a long range: one line for each place, with how often and how long.
    const places = new Map();
    for (const g of gaps) { const key = [g.source, g.kind, g.container || ''].join('|'); places.set(key, [...(places.get(key) || []), g]); }
    const lost = (l) => l.reduce((n, g) => n + (g.from && g.to ? (Date.parse(g.to) - Date.parse(g.from)) / 1000 : 0), 0);
    const said = [gaps.length ? `${plural(gaps.length, 'gap')} in what Tide read` : '', ...trouble.filter((x, i) => trouble.findIndex((y) => y.source === x.source) === i).map((x) => `${sourceName(x.source)}: ${(SOURCE_STATE[x.state] || [0, 'unknown'])[1].toLowerCase()}`)].filter(Boolean).map((x) => `${x}.`).join(' ');
    const title = { partial: 'These figures are partial.', sampled: 'These figures are sampled.', stale: 'These figures are stale.', disabled: 'This isn\'t collected.', unknown: 'How complete these figures are is unknown.' }[c.state] || 'Some data may be missing.';
    const el = notice(c.state === 'sampled' || c.state === 'disabled' ? 'info' : 'warn', title, said || c.notes[0] || '', ' ', more('coverage', 'What\'s missing', () => [
      places.size ? h('ul', null, [...places.values()].map((l) => { const g = l[0], newest = l.reduce((x, y) => (Date.parse(y.to || y.from) > Date.parse(x.to || x.from) ? y : x));
        return h('li', null, h('b', null, g.container || sourceName(g.source)), `: ${l.length === 1 ? 'one gap' : `${l.length} gaps`} (${cap(g.kind).toLowerCase()}), ${fmtSpan(lost(l))} in all, the last `, at(newest.from || newest.to), g.detail && l.length === 1 ? `. ${g.detail}` : ''); })) : null,
      c.notes.length ? h('ul', null, c.notes.map((n) => h('li', null, n))) : null, h('p', null, a(href('sources', { section: 'tide' }), 'Tide\'s sources, in Data quality'))]));
    el.dataset.key = 'coverage';
    return el;
  }

  // ---------- Pieces ----------
  // trend draws counts per bucket; time Tide didn't observe and known gaps are shaded, and dragging opens that window.
  function trend(id, env, buckets, range, lines, { previous, height = 200, stay } = {}) {
    if (!buckets || !buckets.length) return empty('Nothing recorded in this range.');
    const unit = range.bucket === 'hour' ? 'time' : range.bucket, size = range.bucket === 'hour' ? HOUR : range.bucket === 'day' ? DAY : 31 * DAY;
    const series = lines.map(([key, name, color]) => ({ name, color, points: buckets.map((b) => ({ t: Date.parse(b.start), v: b[key] ?? null })) }));
    if (previous && previous.length) series.push({ name: `${lines[0][1]}, period before`, color: lines[0][2], dash: true, points: previous.slice(0, buckets.length).map((b, i) => ({ t: Date.parse(buckets[i].start), v: b[lines[0][0]] ?? null })) });
    const shades = [];
    series[0].points.forEach((p, i, l) => { if (p.v == null) shades.push({ from: p.t, to: l[i + 1] ? l[i + 1].t : range.to, kind: 'unknown', name: 'Not observed', label: 'Not observed: unknown, not zero' }); });
    for (const g of env.coverage.gaps || []) if (g.from && g.to) shades.push({ from: Date.parse(g.from), to: Date.parse(g.to), kind: 'gap', name: 'Known gap', label: `Gap in ${g.container || sourceName(g.source)}: requests may be missing` });
    return chart(id, { series, shades, unit, bucket: size, height, from: Math.min(range.from, series[0].points[0].t), to: range.to, label: `${lines.map((l) => l[1]).join(', ')} over time`, pickText: 'Drag to look closer',
      pick: stay || range.bucket === 'hour' && range.span <= 2 * HOUR ? null : (from, to) => go({ range: '', from: iso(from), to: iso(to), cursor: '' }) });
  }
  const named = (items) => (items || []).map((x) => ({ name: cap(x.name), value: x.count }));
  // country is a country's name in the reader's language.
  const places = new Intl.DisplayNames([], { type: 'region', fallback: 'code' });
  const country = (code) => { try { return /^[A-Z]{2}$/.test(code) ? places.of(code) : cap(code); } catch { return code; } };
  // clientsOf splits requests by the kind of client that sent them.
  const clientsOf = (id, c, keep) => { const all = Object.keys(CLASS).reduce((n, k) => n + c[k], 0); return ranking(id, Object.keys(CLASS).map((k) => ({ name: CLASS[k], value: c[k], to: href('analytics/events', { ...keep, kind: 'http', traffic: k }) })), { fmt: (n) => `${fmtCount(n)}, ${share(n, all)}` }); };
  // answers is requests by status class; client errors are ordinary, server errors are colored.
  const answers = (id, items) => ranking(id, (items || []).map((x) => ({ name: { '1xx': '1xx informational', '2xx': '2xx success', '3xx': '3xx redirect', '4xx': '4xx client error', '5xx': '5xx server error' }[x.name] || cap(x.name), value: x.count, tone: x.name === '5xx' ? 'bad' : x.name === '4xx' ? 'warn' : '' })));
  // routeCell is a path, opening the requests to exactly it, from the clients keep names.
  const routeCell = (keep) => (r) => h('a', { class: 'mono wrap-any', href: href('analytics/events', { ...keep, kind: 'http', host: r.host, path: r.path, exact: '1' }), 'data-fk': `rt-${r.host}${r.path}`, tip: r.route && r.route !== r.path ? `Route ${r.route}` : '' }, `${r.host || ''}${r.path}`);
  // logsOf is the log lines that mention a path.
  const logsOf = (r) => a(href('logs', { q: r.path, project: ownerOf(r.host) }), 'Logs');
  // ownerOf is the project whose label lists a site, when one certainly does.
  const ownerOf = (host) => { const t = state.overview && state.overview.traffic, x = t && t.hosts.find((y) => y.host === host); return x && x.project ? x.project : ''; };
  // failing is the paths answered with errors, server errors first.
  function failing(id, routes, limit, keep) {
    if (!routes) return empty('This version of Tide doesn\'t report failing paths.');
    return table(id, [{ key: 'path', label: 'Path', sort: (r) => r.path, cell: routeCell({ ...keep, answer: 'failed' }) }, { key: 'e5', label: 'Server errors', num: true, tip: '5xx answers', sort: (r) => r.responses_5xx, cell: (r) => h('span', { class: r.responses_5xx ? 'bad-text' : '' }, fmtCount(r.responses_5xx)) },
      { key: 'e4', label: 'Client errors', num: true, tip: '4xx answers, such as a page that doesn\'t exist. Ordinary on the internet, and not a security event by themselves', sort: (r) => r.responses_4xx, cell: (r) => fmtCount(r.responses_4xx) }, { key: 'all', label: 'Requests', num: true, sort: (r) => r.requests, cell: (r) => fmtCount(r.requests) }, { key: 'logs', label: '', cell: logsOf }],
    routes, { limit, none: 'No request was answered with an error in this range.' });
  }
  // busiest is the paths asked for most.
  const busiest = (id, routes, limit, keep) => table(id, [{ key: 'path', label: 'Path', sort: (r) => r.path, cell: routeCell(keep) }, { key: 'all', label: 'Requests', num: true, sort: (r) => r.requests, cell: (r) => fmtCount(r.requests) }, { key: 'pv', label: 'Page views', num: true, tip: 'Pages browsers opened', sort: (r) => r.page_views, cell: (r) => fmtCount(r.page_views) },
    { key: 'err', label: '4xx / 5xx', num: true, hide: 's', sort: (r) => r.responses_5xx ?? null, cell: (r) => (isNum(r.responses_5xx) ? `${fmtCount(r.responses_4xx)} / ${fmtCount(r.responses_5xx)}` : unknown('This version of Tide doesn\'t count errors per path')) }], routes, { limit });
  // latency is the time the services took, in its usual percentiles.
  const latency = (l) => (isNum(l.p50) ? facts(['Half answered within', fmtMs(l.p50)], ['95% within', fmtMs(l.p95)], ['99% within', fmtMs(l.p99)], ['Timed requests', fmtCount(l.samples)]) : empty('No timed requests in this range.'));
  // edgeSection is Cloudflare's estimate, kept apart from what the services logged.
  function edgeSection(id, env, e, range, who, stay) {
    const why = 'Cloudflare\'s estimate from samples, with the answers its cache gave. It counts something else than the origin, so the two are never added.';
    if (!e) return section('At the edge', { key: id }, empty(collected(env, 'cloudflare_edge') ? 'No estimate covers this range.' : 'Tide\'s edge source is off, so this is unknown, not zero.'));
    const est = (n) => `≈ ${fmtCount(n)}`;
    return section('At the edge', { key: id, sub: `estimated by Cloudflare${who ? `, ${who}` : ''}` }, figures(figure('Requests', est(e.estimated_requests)), figure('From cache', est(e.served_from_cache), share(e.served_from_cache, e.estimated_requests)), who ? null : figure('Automated', est(e.traffic_classes.automated), `${est(e.ai_requests)} from AI agents`),
      figure('Sent', `≈ ${fmtBytes(e.estimated_bytes)}`, isNum(e.mean_sample_interval) ? `1 in ${e.mean_sample_interval.toFixed(1)} sampled` : ''), figure('Left out', est(e.excluded_requests), e.exclusions.map((x) => EXCLUDED[x.name] || cap(x.name)).join(', ').toLowerCase() || 'nothing')),
    trend(`${id}-trend`, env, e.trend, range, [['estimated_requests', 'Requests', C.requests], ...(who ? [] : [['automated_requests', 'Automated', C.automated]]), ['served_from_cache', 'From cache', C.pages]], { height: 140, stay }),
    more(`${id}-more`, 'Answers, cache, sites, agents and paths', () => h('div', { class: 'cols three inner' }, part('Answers', answers(`${id}-st`, e.status_classes)), part('Cache', ranking(`${id}-ca`, named(e.cache_statuses), { fmt: est })), part('Sites', ranking(`${id}-ho`, e.hosts.map((x) => ({ name: x.name, value: x.count })), { fmt: est })),
      part('Agents', ranking(`${id}-ag`, e.agents.map((x) => ({ name: agentName(x.name), value: x.count, href: href(`analytics/agents/${encodeURIComponent(x.name)}`) })), { fmt: est })), part('Paths', ranking(`${id}-pa`, e.top_paths.map((x) => ({ name: x.name, value: x.count })), { fmt: est })))), hint(why));
  }
  // exclusions is what was left out of the audience figures, and why.
  const exclusions = (items) => (items && items.length ? facts(items.map((x) => [EXCLUDED[x.name] || cap(x.name), fmtCount(x.count)])) : empty('Nothing was left out.'));
  // countries explains why most are unknown rather than leaving the reader to wonder.
  const COUNTRY = 'Known only when Cloudflare names one; the others are unknown.';

  // sites compares every site's requests at the edge and at the origin, side by side and never added.
  function sites(id, t, { inProject } = {}) {
    const est = (n) => `≈ ${fmtCount(n)}`, bad = (n, of) => h('span', { class: n ? 'bad-text' : '', tip: n && of ? share(n, of) : '' }, fmtCount(n));
    return table(id, [{ key: 'host', label: 'Site', sort: (x) => x.host, cell: (x) => [h('span', { class: 'mono' }, x.host), x.analytics === 'operational-only' ? h('div', { class: 'under', tip: OPERATIONAL }, 'operational only') : null] },
      inProject ? null : { key: 'project', label: 'Project', sort: (x) => x.project || x.tide_project_name || '', cell: (x) => (x.project ? V.project(x.project) : x.projects ? h('span', { tip: 'Tide counts them together, and no label says which one owns this site' }, list(x.projects.map((p) => V.project(p)))) : x.tide_project ? projectLink(x.tide_project) : dim('none', 'No project lists this site')) },
      { key: 'trend', label: 'Over time', hide: 's', tip: `At the edge, per ${t.bucket}; a break is time without figures`, cell: (x) => spark(x.edge_trend || x.origin_trend || [], { label: `Requests to ${x.host}` }) },
      { key: 'edge', label: 'At the edge', num: true, tip: 'Cloudflare\'s estimate of every request, those its cache answered included', sort: (x) => (x.edge ? x.edge.requests : null), cell: (x) => (x.edge ? [est(x.edge.requests), x.edge.excluded_requests ? h('div', { class: 'under' }, `${fmtCount(x.edge.excluded_requests)} not audience`) : null] : unknown('No edge figures cover this range')) },
      { key: 'cache', label: 'From cache', num: true, hide: 'm', sort: (x) => (x.edge ? x.edge.served_from_cache : null), cell: (x) => (x.edge && x.edge.requests > x.edge.historical_requests ? est(x.edge.served_from_cache) : unknown('Not reported')) },
      { key: 'bytes', label: 'Sent', num: true, hide: 'm', sort: (x) => (x.edge ? x.edge.bytes : null), cell: (x) => (x.edge ? `≈ ${fmtBytes(x.edge.bytes)}` : unknown('No edge figures cover this range')) },
      { key: 'e5', label: 'Edge 5xx', num: true, tip: 'Server errors Cloudflare answered with, estimated', sort: (x) => (x.edge ? x.edge.status_classes['5xx'] : null), cell: (x) => (x.edge ? bad(x.edge.status_classes['5xx'], x.edge.requests) : unknown('No edge figures cover this range')) },
      { key: 'origin', label: 'At the origin', num: true, tip: 'Requests the services logged, monitors included', sort: (x) => (x.origin ? x.origin.requests : null), cell: (x) => (x.origin ? h('a', { href: href('analytics/events', { kind: 'http', host: x.host }), 'data-fk': `or-${x.host}` }, fmtCount(x.origin.requests)) : unknown('Tide never read a request line of it: unknown, not zero', 'not logged')) },
      { key: 'o5', label: 'Origin 5xx', num: true, tip: 'Server errors the services logged', sort: (x) => (x.origin ? x.origin.status_classes['5xx'] : null), cell: (x) => (x.origin ? bad(x.origin.status_classes['5xx'], x.origin.requests) : unknown('Not logged')) }],
    t.hosts.slice().sort((x, y) => (y.edge ? y.edge.requests : -1) - (x.edge ? x.edge.requests : -1)), { none: 'No site had traffic in this range.', limit: 25 });
  }

  // ---------- Page frame ----------
  // page registers an analytics view: its project filter, its range, and one line on what limits its figures.
  function page(path, def, draw) {
    V.page(path, { every: 60, ranges: RANGES, custom: 'day', ...def, async render(ctx) {
      try { await loadNames(); } catch (err) {
        return { title: def.title, body: [notice('info', 'Tide isn\'t connected.', 'Analytics reads Tide, and this Vista has no address or token for it. Every other page works without it.')] };
      }
      const id = tideId(ctx.params.get('project') || ''), get = reader(ctx.signal, ctx.range);
      if (!state.overview) { const o = V.overview(); if (id && def.needs) await soft(o); else o.catch(() => {}); }
      const limit = id && def.needs && !(def.free && def.free(ctx.params)) ? limitOf(id) : null, blocked = limit && (limit.why !== 'legacy' || def.needs === 'clients');
      let r;
      try { r = blocked ? { body: [] } : await draw({ ...ctx, id, get, project: id, legacy: !!limit && limit.why === 'legacy' }); } catch (err) {
        // A project Tide doesn't count is an answer, not a failure.
        if (!(id && err.status === 404 && !projects.some((p) => p.id === id))) throw err;
        r = { body: [notice('info', `Tide doesn't count ${id}.`, 'Its visitors and requests are unknown here, not zero. ', V.project(id, 'Its page'), ' has what other sources know.')] };
      }
      const filter = def.filter ? select('Project', [['', 'Every project'], ...projects.slice().sort((x, y) => x.name.localeCompare(y.name)).map((p) => [p.id, p.name])], id, (v) => go({ project: v, cursor: '' })) : null;
      return { title: def.title, sub: def.sub, at: r.env && r.env.generated_at, ...r, tools: [filter, r.tools], body: [limit ? limit.note : null, coverage(r.env), ...r.body] };
    } });
  }
  // onlyOperational is whether every site of a Tide project is kept out of the audience figures: by the labels Tide read, or Sonar's for a site it lists none for.
  function onlyOperational(p, listed) {
    const marks = new Map(), members = state.overview ? state.overview.projects.filter((x) => x.tide && x.tide.id === p.id) : [];
    for (const s of members.flatMap((x) => x.services || [])) for (const host of s.hosts) marks.set(host, s.analytics);
    for (const x of listed) if (x.analytics) marks.set(x.host, x.analytics);
    return p.hosts.length > 0 && p.hosts.every((x) => marks.get(x) === 'operational-only');
  }
  // limitOf is why a chosen project's audience figures can't be shown, so its view gives the reason instead of zeros.
  function limitOf(id) {
    const o = state.overview, p = projects.find((x) => x.id === id), kind = p && p.instrumentation ? p.instrumentation.state : '';
    const seen = o && o.traffic ? o.traffic.hosts.filter((x) => x.tide_project === id) : [];
    const all = a(href('analytics/traffic', { view: 'operational', project: id, traffic: '', agent: '', verification: '', category: '' }), 'Every request it got');
    if (p && onlyOperational(p, seen)) return { why: 'operational', note: notice('info', `${projectName(id)} is operational only.`, 'Its labels keep its requests out of the audience figures, so there are none here by design. ', all) };
    if (kind === 'none' || (seen.length && seen.every((x) => !x.origin))) return { why: 'unlogged', note: notice('info', `${projectName(id)} isn't measured at the origin.`, `${NOT_LOGGED}. `, all) };
    if (kind === 'legacy') return { why: 'legacy', note: notice('info', `${projectName(id)}'s visitors are unknown.`, `${LEGACY}. `, a(href('analytics/traffic', { project: id }), 'Its requests and errors')) };
    return null;
  }
  // clientFilters are menus for the kind of client, its agent and its verification.
  function clientFilters(params, keys) {
    const agents = catalog ? catalog.agents.slice().sort((x, y) => x.name.localeCompare(y.name)).map((x) => [x.id, x.name]) : [];
    const menus = { traffic: ['Client', [['', 'Every client'], ...Object.entries(CLASS)]], agent: ['Agent', [['', 'Every agent'], ...agents]], verification: ['Verification', [['', 'Any verification'], ['verified', 'Verified'], ['failed', 'Failed verification'], ['unverified', 'Unverified']]],
      category: ['Category', [['', 'Every category'], ['ai', 'AI agents'], ...(catalog ? catalog.categories.map((c) => [c.id, cap(c.id)]) : [])]] };
    return h('div', { class: 'filters', 'data-key': 'client-filters' }, keys.map((k) => select(menus[k][0], menus[k][1], params.get(k) || '', (v) => go({ [k]: v, cursor: '' }), { show: true })));
  }
  const clientQuery = (params) => ({ traffic: params.get('traffic'), agent: params.get('agent'), verification: params.get('verification') });
  const ofBrowsers = 'browsers only';

  // pager is a list read page by page; once more is loaded, a refresh leaves it alone.
  function pager(first, read, draw, noun) {
    const seen = new Set(), rows = [], box = h('div'), foot = h('div', { class: 'table-foot' });
    const take = (p) => {
      for (const x of p.items) if (!seen.has(x.id)) { seen.add(x.id); rows.push(x); } // pages are read live, so an item can move between them
      put(box, draw(rows));
      put(foot, p.next_cursor ? h('button', { type: 'button', class: 'btn', 'data-fk': `more-${noun}`, onclick: async (e) => {
        e.target.disabled = true;
        box.setAttribute('data-hold', '');
        try { take(await read(p.next_cursor)); tickTimes(box); } catch (err) { put(foot, failed(err)); }
      } }, `Load more ${noun}`) : null);
    };
    take(first);
    return [box, foot];
  }

  // ---------- Overview ----------
  page('analytics', { title: 'Analytics', sub: 'What visitors and automated clients did across the projects', filter: true, needs: 'clients' }, async ({ params, range, get, project }) => {
    const before = params.get('compare') === '1';
    const [env, tr, prev] = await Promise.all([get('overview', { project, bucket: range.bucket }), soft(get('transitions', { project })), before ? soft(get('overview', { project, bucket: range.bucket, from: iso(range.from - range.span), to: iso(range.from) })) : null]);
    const d = env.data, en = d.engagement, au = d.automated;
    // A project whose lines don't say who asked has unknown visitors, not none.
    const legacy = (p) => { const x = projects.find((y) => y.id === p.id); return !!(x && x.instrumentation && x.instrumentation.state === 'legacy'); };
    const people = (k, cell) => ({ sort: (p) => (legacy(p) ? null : p[k]), cell: (p) => (legacy(p) ? unknown(LEGACY) : cell(p)) });
    return { env, body: [
      figures(figure('Visitors', fmtCount(en.visitors.value), en.visitors.unit === 'visitor_windows' ? h('span', { tip: 'The range spans several 90-day windows, and one person is a new visitor in each' }, `over ${en.visitors.windows.length} windows`) : ofBrowsers, href('analytics/audience')), figure('Sessions', fmtCount(en.sessions_started.current), change(en.sessions_started), href('analytics/journeys')),
        figure('Page views', fmtCount(en.page_views.current), change(en.page_views)), figure('Requests', fmtCount(d.requests.current), change(d.requests), href('analytics/traffic')), figure('Automated', isNum(au.share_of_requests) ? share(au.share_of_requests, 1) : fmtCount(au.requests.current), plural(au.requests.current, 'request'), href('analytics/agents')),
        figure('Server errors', h('span', { class: d.responses_5xx ? 'bad-text' : '' }, fmtCount(d.responses_5xx)), 'answered by the services', href('analytics/traffic', { section: 'failing' }))),
      section('Requests', { key: 'trend', sub: `per ${range.bucket}, at the origin`, end: h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: before, 'data-fk': 'compare', onchange: (e) => go({ compare: e.target.checked ? '1' : '' }) }), 'Compare with the period before') },
        trend('an-requests', env, d.trend, range, [['requests', 'Requests', C.requests], ['automated_requests', 'Automated', C.automated], ['page_views', 'Page views', C.pages]], { previous: prev && prev.value ? prev.value.data.trend : null }), prev && prev.err ? failed(prev.err) : null),
      cols('two', section('Visitors', { key: 'visitors', sub: ofBrowsers, end: a(href('analytics/audience'), 'Audience') }, trend('an-visitors', env, d.trend, range, [['visitors', 'Visitors', C.visitors]], { height: 130 })),
        section('Errors answered', { key: 'errors', end: a(href('analytics/traffic', { section: 'failing' }), 'Failing endpoints') }, trend('an-errors', env, d.trend, range, [['responses_5xx', 'Server errors', C.errors], ['responses_4xx', 'Client errors', C.client]], { height: 130 }))),
      cols('two-wide', section('Projects', { key: 'projects', end: a(href('analytics/projects', { project: '' }), 'Compare projects') }, table('an-top', [{ key: 'name', label: 'Project', sort: (p) => p.name, cell: (p) => projectLink(p.id, { section: 'traffic' }) }, { key: 'visitors', label: 'Visitors', num: true, ...people('visitors', (p) => fmtCount(p.visitors)) },
        { key: 'sessions', label: 'Sessions', num: true, ...people('sessions_started', (p) => a(href('analytics/journeys', { project: p.id }), fmtCount(p.sessions_started))) }, { key: 'pv', label: 'Page views', num: true, ...people('page_views', (p) => fmtCount(p.page_views)) }, { key: 'req', label: 'Requests', num: true, sort: (p) => p.requests, cell: (p) => fmtCount(p.requests) },
        { key: 'e5', label: '5xx', num: true, tip: 'Server errors', sort: (p) => p.responses_5xx, cell: (p) => h('span', { class: p.responses_5xx ? 'bad-text' : '' }, fmtCount(p.responses_5xx)) }], d.top_projects.filter((p) => p.requests), { limit: 10, none: 'No project had requests in this range.' }),
      hint('Projects without audience requests in this range aren\'t listed: they had none, or none are counted. Compare projects says which.')), section('Clients', { key: 'clients', sub: 'by the User-Agent they declare' }, clientsOf('an-clients', d.traffic_classes), hint(`${fmtCount(d.requests_excluded)} more requests were left out: monitors, private networks and operational-only sites.`))),
      cols('three', section('Where sessions came from', { key: 'sources', end: a(href('analytics/acquisition'), 'Acquisition') }, ranking('an-ref', d.top_referrers.map((x) => ({ name: x.name, value: x.count })), { limit: 5 }), d.ai_referrals.length ? part('AI products', ranking('an-ai', d.ai_referrals.map((x) => ({ name: x.name, value: x.sessions })), { limit: 4 })) : null),
        section('Busiest agents', { key: 'agents', end: a(href('analytics/agents'), 'Automated') }, ranking('an-agents', au.top_agents.map((x) => ({ name: x.name, value: x.requests, href: href(`analytics/agents/${encodeURIComponent(x.id)}`) })), { limit: 6 })), section('Between projects', { key: 'flows', sub: ofBrowsers }, tr.err ? failed(tr.err) : flows(tr.value.data.flows, 5))),
      d.edge ? hint(`At the edge, Cloudflare estimates ≈ ${fmtCount(d.edge.estimated_requests)} requests, those its cache answered included. `, a(href('analytics/traffic', { section: 'edge' }), 'Edge traffic')) : null,
    ] };
  });

  // flows is the moves between projects, split by how each is known.
  function flows(items, limit = 20) {
    if (!items.length) return empty('No session moved between projects in this range.');
    const top = Math.max(...items.map((f) => f.total));
    return [h('ol', { class: 'rank flows' }, items.slice(0, limit).map((f) => h('li', null, h('span', { class: 'rank-name' }, projectLink(f.from_project), dim(' to '), projectLink(f.to_project)), h('span', { class: 'rank-bar', tip: `${fmtCount(f.observed_referrer)} named the page before as their referrer, ${fmtCount(f.inferred_chronology)} only came next in time` },
      h('i', { style: { width: `${f.observed_referrer / top * 100}%` } }), h('i', { class: 'faint', style: { width: `${f.inferred_chronology / top * 100}%` } })), h('span', { class: 'rank-val' }, fmtCount(f.total))))),
    h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: SERIES[0] } }), 'Observed'), h('span', null, h('i', { class: 'faint' }), 'Inferred from timing'))];
  }

  // ---------- Traffic ----------
  page('analytics/traffic', { title: 'Traffic', sub: 'What was asked for, how it was answered, and what failed', filter: true, needs: 'requests', free: (params) => params.get('view') === 'operational' }, async ({ params, range, get, project, legacy }) => {
    const every = params.get('view') === 'operational';
    const view = h('div', { class: 'filters', 'data-key': 'view' }, choice('Requests counted', [['', 'Audience requests'], ['operational', 'Every request, per site']], every ? 'operational' : '', (v) => go({ view: v })));
    if (every) {
      const near = ['24h', '7d', '30d'].reduce((x, y) => (Math.abs(V.RANGES[y][1] - range.span) < Math.abs(V.RANGES[x][1] - range.span) ? y : x));
      const o = await V.overview(near), t = o.traffic;
      if (!t) throw new Error('Tide can\'t be read, so traffic per site is unknown.');
      const hosts = t.hosts.filter((x) => !project || x.tide_project === project), ec = t.edge_coverage, hours = t.buckets.reduce((n, b) => n + b.hours, 0), known = t.buckets.reduce((n, b) => n + b.edge_hours, 0), old = t.buckets.reduce((n, b) => n + b.historical_hours, 0);
      const tide = o.sources.find((x) => x.id === 'tide');
      return { env: { coverage: t.coverage, generated_at: t.generated_at }, body: [view, tide && tide.state !== 'ok' ? notice('warn', 'Tide isn\'t answering.', 'These figures are from its last answer, ', ago(t.generated_at), '.') : null, near !== range.key ? notice('info', `Shown for the ${rangeLabel(near).toLowerCase()}.`, 'Traffic per site is read for 24 hours, 7 days or 30 days.') : null,
        section('Traffic per site', { key: 'sites', sub: `${rangeLabel(t.range)}, monitors and excluded requests included` }, sites('sites', { ...t, hosts }), hint('The edge is Cloudflare\'s estimate, with what its cache answered; the origin is what the services logged. They count different things and are never added.'),
          known < hours ? hint(`Without edge figures for ${plural(hours - known, 'hour')} of this range: unknown, not zero.`) : null, old ? hint(`An earlier collector covered ${plural(old, 'hour')}, and kept only requests, server errors and bytes.`) : null, !ec.detailed_from ? hint('Tide\'s edge source is off or hasn\'t read yet.') : null)] };
    }
    const cq = clientQuery(params), env = await get('traffic', { project, bucket: range.bucket, ...cq }), t = env.data, chosen = Object.values(cq).some(Boolean), to = (extra) => href('analytics/events', { ...cq, kind: 'http', ...extra });
    const // Totals come from the answer's own counts: its first bucket can start before the range.
      answered = (k) => { const x = (t.status_classes || []).find((y) => y.name === k); return x ? x.count : 0; }, total = Object.values(t.traffic_classes).reduce((n, x) => n + x, 0), e4 = answered('4xx'), e5 = answered('5xx');
    return { env, body: [view, clientFilters(params, ['traffic', 'agent', 'verification']),
      figures(figure('Requests', fmtCount(total), chosen ? 'from the chosen clients' : 'audience, at the origin'), figure('Server errors', h('span', { class: e5 ? 'bad-text' : '' }, fmtCount(e5)), `${share(e5, total)} of requests`, to({ answer: 'server' })), figure('Client errors', fmtCount(e4), `${share(e4, total)} of requests`, to({ answer: 'client' })),
        figure('Response time, 95%', isNum(t.origin_latency_ms.p95) ? fmtMs(t.origin_latency_ms.p95) : '—', isNum(t.origin_latency_ms.p50) ? `half within ${fmtMs(t.origin_latency_ms.p50)}` : 'none timed'), figure('Sent', fmtBytes(t.response_bytes.origin_observed), isNum(t.response_bytes.origin_observed) ? `over ${plural(t.response_bytes.origin_samples, 'request')}` : 'not measured')),
      V.jumps([['requests', 'Requests'], ['failing', 'Failing endpoints'], ['routes', 'Busiest paths'], ['breakdown', 'Breakdown'], ['edge', 'At the edge']]),
      section('Requests', { key: 'requests', sub: `per ${range.bucket}, at the origin` }, trend('tr-requests', env, t.buckets, range, legacy ? [['requests', 'Requests', C.requests], ['responses_5xx', 'Server errors', C.errors]] : [['requests', 'Requests', C.requests], ['automated_requests', 'Automated', C.automated], ['page_views', 'Page views', C.pages], ['responses_5xx', 'Server errors', C.errors]])),
      section('Failing endpoints', { key: 'failing', sub: 'most server errors first' }, failing('tr-failing', t.top_failing_routes, 12, cq)), section('Busiest paths', { key: 'routes' }, busiest('tr-routes', t.top_routes, 12, cq)),
      section('Breakdown', { key: 'breakdown' }, h('div', { class: 'cols three inner' }, part('Answers', answers('tr-status', t.status_classes)), part('Clients', clientsOf('tr-clients', t.traffic_classes, cq)), part('Response time at the origin', latency(t.origin_latency_ms)), part('Methods', ranking('tr-methods', t.methods.map((x) => ({ name: x.name, value: x.count })))),
        part('How clients were told apart', facts(Object.entries(t.classification_basis).filter(([, n]) => n).map(([k, n]) => [cap(BASIS[k] || k), fmtCount(n)]))), part('Left out of these figures', exclusions(t.exclusions)))),
      edgeSection('edge', env, t.edge, range, chosen ? 'the chosen clients' : '')] };
  });

  // ---------- Audience ----------
  page('analytics/audience', { title: 'Audience', sub: 'Who visited, how engaged they were, and with what', filter: true, needs: 'clients' }, async ({ params, range, get, project }) => {
    const who = params.get('traffic') || 'browser', traffic = who === 'all' ? '' : who;
    const [ov, tr, env] = await Promise.all([get('overview', { project, bucket: range.bucket }), soft(get('traffic', { project, traffic: 'browser' })), get('visitors', { project, traffic, limit: 50 })]);
    const en = ov.data.engagement, vc = en.visitors, windows = vc.unit === 'visitor_windows';
    const none = dim('no sessions');
    const draw = (rows) => table('visitors', [{ key: 'v', label: 'Visitor', cell: (v) => [visitorLink(v.id, v.label), v.sessions > 1 ? tag('returning', 'More than one session in this 90-day window') : null] }, { key: 'last', label: 'Last seen', num: true, sort: (v) => Date.parse(v.last_seen), cell: (v) => ago(v.last_seen) },
      { key: 's', label: 'Sessions', num: true, sort: (v) => v.sessions, cell: (v) => a(href('analytics/journeys', { visitor: v.id, traffic: 'all' }), fmtCount(v.sessions)) }, { key: 'pv', label: 'Page views', num: true, sort: (v) => v.page_views, cell: (v) => fmtCount(v.page_views) }, { key: 'ev', label: 'Requests', num: true, hide: 's', sort: (v) => v.events, cell: (v) => fmtCount(v.events) },
      { key: 'p', label: 'Projects', cell: (v) => list(v.projects.map((p) => projectLink(p, { section: 'audience' }))) }, { key: 'c', label: 'Client', cell: (v) => [clientText(v.client), v.agents.map((id) => tag(agentName(id), 'Declared by its User-Agent'))] }, { key: 'first', label: 'First seen', num: true, hide: 'm', sort: (v) => Date.parse(v.first_seen), cell: (v) => at(v.first_seen) }], rows, { limit: 1000 });
    return { env, body: [
      figures(figure('Visitors', fmtCount(vc.value), windows ? `over ${vc.windows.length} 90-day windows` : ofBrowsers), figure('Sessions', fmtCount(en.sessions_started.current), change(en.sessions_started), href('analytics/journeys')), figure('Page views', fmtCount(en.page_views.current), change(en.page_views)), figure('Pages a session', isNum(en.page_views_per_session) ? en.page_views_per_session.toFixed(1) : none),
        figure('Single-page sessions', isNum(en.single_page_session_ratio) ? fmtPct(en.single_page_session_ratio * 100, 0) : none), figure('Median session', isNum(en.median_session_duration_s) ? fmtSpan(en.median_session_duration_s) : none, 'first to last request')),
      section('Visitors and page views', { key: 'trend', sub: `per ${range.bucket}, ${ofBrowsers}` }, trend('au-trend', ov, ov.data.trend, range, [['visitors', 'Visitors', C.visitors], ['page_views', 'Page views', C.pages]], { height: 170 }), more('visitor', 'What counts as a visitor', () => [
        h('p', null, 'A visitor is one client address within a fixed 90-day window, not a verified person. People behind one address are one visitor, and one person on two networks is two. IDs never link across windows.'), h('p', null, 'A scanner that presents itself as a browser counts as one until Tide recognizes it.'),
        h('p', null, `${plural(en.unclassified_page_views, 'page view')} came from clients that are neither browsers nor known bots, and ${plural(ov.data.requests_without_visitor, 'request')} had no trusted address; neither is counted here.`), vc.windows.length ? h('p', null, vc.windows.map((w) => `Window ${w.window} ends ${fmtDay(w.window_end)}: ${plural(w.visitors, 'visitor')}. `)) : null])),
      tr.err ? section('Clients', { key: 'clients' }, failed(tr.err)) : cols('three', section('Browsers', { key: 'browsers' }, ranking('au-br', named(tr.value.data.audience.browsers), { limit: 6 })), section('Systems', { key: 'systems' }, ranking('au-os', named(tr.value.data.audience.operating_systems), { limit: 6 })), section('Countries', { key: 'countries' }, ranking('au-co', tr.value.data.audience.countries.map((x) => ({ name: country(x.name), value: x.count })), { limit: 6 }), hint(COUNTRY))),
      section('Visitors', { key: 'list', sub: 'active in the range, most recent first' }, h('div', { class: 'filters' }, select('Clients', [['', 'Browsers'], ['all', 'Every client'], ['automated', 'Automated'], ['other', 'Other clients'], ['unknown', 'Unknown clients']], who === 'browser' ? '' : who, (v) => go({ traffic: v }), { show: true })),
        env.data.items.length ? pager(env.data, (cursor) => get('visitors', { project, traffic, limit: 50, cursor }).then((e) => e.data), draw, 'visitors') : empty('No visitor was active in this range.'), hint('A visitor without a page view is listed too, so the list can be longer than the count above.')),
    ] };
  });
  // clientText is a visitor's coarse client.
  const clientText = (c) => [c.traffic_class && c.traffic_class !== 'browser' ? CLASS[c.traffic_class] || cap(c.traffic_class) : '', c.browser ? cap(c.browser) : '', c.os ? cap(c.os) : '', c.country].filter(Boolean).join(', ') || dim('not observed');

  // sessionsTable is sessions with where they went.
  const sessionsTable = (id, rows, { short, none } = {}) => table(id, [{ key: 'at', label: 'Started', sort: (x) => Date.parse(x.started_at), cell: (x) => sessionLink(x, at(x.started_at)) }, short === 'visitor' ? null : { key: 'v', label: 'Visitor', cell: (x) => [visitorLink(x.visitor_id, x.visitor_label), x.returning ? tag('returning', 'It had an earlier session in the same 90-day window') : null, clientTag(x.traffic_class, x.agent), automationTag(x.automation)] },
    { key: 'path', label: 'Entered, then left from', cell: (x) => [h('span', { class: 'mono wrap-any' }, pageText(x.entry)), x.exit && pageText(x.exit) !== pageText(x.entry) ? [h('div', { class: 'under mono wrap-any' }, pageText(x.exit))] : null] }, { key: 'pv', label: 'Pages', num: true, sort: (x) => x.page_views, cell: (x) => fmtCount(x.page_views) }, { key: 'dur', label: 'Lasted', num: true, sort: (x) => x.observed_duration_s, cell: (x) => fmtSpan(x.observed_duration_s) },
    short ? null : { key: 'ref', label: 'Came from', hide: 's', cell: (x) => (x.referrer ? h('span', { tip: x.referrer }, hostOf(x.referrer), x.referrer_ai_service ? tag('AI', aiName(x.referrer_ai_service)) : null) : dim('direct or unknown')) }, short === 'project' ? null : { key: 'p', label: 'Projects', hide: 's', cell: (x) => list(x.projects.map((p) => projectLink(p, { section: 'audience' }))) }], rows, { limit: 1000, none });

  // ---------- Journeys ----------
  page('analytics/journeys', { title: 'Journeys', sub: 'Sessions, and the pages they went through', filter: true, needs: 'clients' }, async ({ params, get, project }) => {
    const who = params.get('traffic') || 'browser', visitor = params.get('visitor') || '', agent = params.get('agent') || '', q = { project, visitor, traffic: who === 'all' || agent ? '' : who, agent, limit: 50 };
    const env = await get('sessions', q);
    return { env, body: [h('div', { class: 'filters', 'data-key': 'filters' }, select('Clients', [['', 'Browsers'], ['all', 'Every client'], ['automated', 'Automated'], ['other', 'Other clients'], ['unknown', 'Unknown clients']], who === 'browser' ? '' : who, (v) => go({ traffic: v, agent: '' }), { show: true }),
      select('Agent', [['', 'Any'], ...(catalog ? catalog.agents.map((x) => [x.id, x.name]).sort((x, y) => x[1].localeCompare(y[1])) : [])], agent, (v) => go({ agent: v, traffic: v ? 'automated' : '' }), { show: true }), visitor ? h('span', { class: 'chips' }, h('a', { class: 'chip', href: V.changed({ visitor: '' }), 'aria-label': 'Show every visitor' }, 'One visitor', V.icon('close', 11)), visitorLink(visitor, 'Their page')) : null),
    section('Sessions', { key: 'sessions', sub: 'started in the range, newest first' }, env.data.items.length ? pager(env.data, (cursor) => get('sessions', { ...q, cursor }).then((e) => e.data), (rows) => sessionsTable('sessions', rows), 'sessions') : empty('No session started in this range.'),
      hint('A session goes on while requests come within 15 minutes, or up to 60 with evidence that it\'s the same visit.'))] };
  });

  // relocate finds a session again by its visitor and time, after a late event changed its ID.
  async function relocate(params, get, err) {
    const visitor = params.get('visitor'), t = Date.parse(params.get('at') || '');
    if (err.status !== 404 || !visitor || !isNum(t)) throw err;
    const near = await get('sessions', { visitor, from: iso(t - HOUR), to: iso(t + HOUR), limit: 50 }, { noRange: true });
    return near.data.items.find((x) => Date.parse(x.started_at) <= t && t <= Date.parse(x.ended_at)) || near.data.items.find((x) => Math.abs(Date.parse(x.started_at) - t) < 60e3) || null;
  }
  page('analytics/journeys/:id', { title: 'Session', ranges: null, custom: null }, async ({ args, params, get }) => {
    const crumbs = [['Analytics', href('analytics')], ['Journeys', href('analytics/journeys')]];
    let env, moved = false;
    try { env = await get(`sessions/${encodeURIComponent(args.id)}`); } catch (err) {
      const x = await relocate(params, get, err);
      if (!x) return { crumbs, title: 'This session is gone', body: [empty('Tide no longer has it: a late event merged it into another, or it was deleted. ', a(href('analytics/journeys', { visitor: params.get('visitor'), traffic: 'all', range: '90d', project: '' }), 'This visitor\'s sessions'))] };
      moved = true;
      history.replaceState(history.state, '', href(`analytics/journeys/${encodeURIComponent(x.id)}`, { visitor: x.visitor_id, at: x.started_at }));
      env = await get(`sessions/${encodeURIComponent(x.id)}`);
    }
    const d = env.data, x = d.session, span = { range: '', from: iso(Date.parse(x.started_at) - 60e3), to: iso(Date.parse(x.ended_at) + 60e3) };
    const steps = d.transitions.length ? [{ page: d.transitions[0].from }, ...d.transitions.map((t) => ({ page: t.to, how: t.evidence }))] : x.entry ? [{ page: x.entry }] : [];
    return { env, crumbs, title: `Session, ${fmtTime(x.started_at)}`, body: [moved ? notice('info', 'This session\'s address changed.', 'A late event gave it a new ID; this is the one that covers the same time.') : null,
      figures(figure('Lasted', fmtSpan(x.observed_duration_s), 'first to last request'), figure('Page views', fmtCount(x.page_views)), figure('Requests and events', fmtCount(x.events), null, href('analytics/events', { session: x.id, project: '', ...span }))),
      section('Who', { key: 'who' }, facts(['Visitor', [visitorLink(x.visitor_id, x.visitor_label), x.returning ? tag('returning') : null]], ['Client', [x.traffic_class === 'automated' ? ['Automated, ', agentLink(x.agent)] : CLASS[x.traffic_class] || cap(x.traffic_class), automationTag(x.automation)]], ['Came from', x.referrer ? [h('span', { class: 'mono wrap-any' }, x.referrer), x.referrer_ai_service ? tag(aiName(x.referrer_ai_service), 'An AI product') : null] : 'Direct or unknown'],
        ['Projects', list(x.projects.map((p) => projectLink(p)))], ['Started', fmtFull(x.started_at)], ['Ended', fmtFull(x.ended_at)])),
      section('Path', { key: 'path', sub: `${plural(steps.length, 'page')} in order` }, steps.length ? h('ol', { class: 'path' }, steps.map((s) => h('li', { class: s.how === 'observed_referrer' ? 'seen' : s.how ? 'guessed' : '', tip: s.how ? (s.how === 'observed_referrer' ? 'Observed: it named the page before as its referrer' : 'Inferred: it came next in time, without a referrer') : '' }, h('span', { class: 'mono wrap-any' }, pageText(s.page)), s.page.project ? h('small', null, projectName(s.page.project)) : null))) : empty('It opened no page.'),
        steps.length > 1 ? hint('A solid arrow is a move the browser reported; a dashed one is inferred from timing.') : null),
      section('Everything it did', { key: 'events', sub: 'oldest first' }, timeline(d.timeline), hint('The same request several times in a row is one line.'))] };
  });

  // ---------- Events ----------
  const KIND = { http: 'Request', auth: 'Sign-in', security: 'Security', custom: 'Event' };
  const wordsOf = (x) => cap(x).toLowerCase();
  // whatOf says what an event was.
  function whatOf(e) {
    const where = `${e.host || ''}${e.path || ''}`;
    if (e.kind === 'http') return [dim(`${e.method || ''} `), h('span', { class: 'mono wrap-any' }, where), e.excluded ? tag('left out', `Left out of the audience figures: ${EXCLUDED[e.excluded] || cap(e.excluded)}`) : null, e.page_view ? tag(e.client.traffic_class === 'browser' ? 'page view' : 'page', 'An HTML page') : null, clientTag(e.client.traffic_class, e.client.agent || e.client.agent_token), automationTag(e.client.automation)];
    if (e.kind === 'auth') return [`Sign-in ${e.auth_allowed == null ? 'attempt' : e.auth_allowed ? 'allowed' : 'denied'}`, where ? dim(` at ${where}`) : null];
    if (e.kind === 'security') return [cap(e.security_action || 'security action'), where ? dim(` at ${where}`) : null, e.sampled ? tag(e.sample_interval ? `1 in ${e.sample_interval}` : 'sampled', 'Sampled: this event stands for several') : null];
    return h('span', { class: 'mono' }, [e.event, e.action].filter(Boolean).join(', ') || 'custom event');
  }
  // eventLine is one event, or the same one several times, opening to its detail.
  function eventLine(group, { inSession } = {}) {
    const e = group[0], open = h('div', { class: 'log-open', hidden: true });
    const toggle = () => { open.hidden = !open.hidden; btn.setAttribute('aria-expanded', String(!open.hidden)); if (!open.hidden && !open.childNodes.length) V.add(open, group.length > 1 ? group.map((x) => eventLine([x], { inSession })) : eventDetail(e, inSession)); };
    const btn = h('button', { type: 'button', class: 'log-at', 'aria-expanded': 'false', 'aria-label': `Details of the event at ${fmtFull(e.time)}`, 'data-fk': `e-${group.length}-${e.id}`, onclick: toggle }, at(e.time, true));
    return h('div', { class: 'log' }, h('div', { class: 'log-line events-line' }, btn, h('span', { class: 'log-level' }, KIND[e.kind] || cap(e.kind)), h('span', { class: `answer ${e.status >= 500 ? 'bad-text' : e.status >= 400 ? 'warn-text' : 'dim'}` }, e.status ?? ''),
      h('button', { type: 'button', class: 'log-msg', tabindex: -1, onclick: () => { if (!String(getSelection())) toggle(); } }, group.length > 1 ? h('b', null, `${group.length} times `) : null, whatOf(e)), inSession ? null : h('span', { class: 'log-from' }, visitorLink(e.visitor_id, e.visitor_label))), open);
  }
  // timeline folds the same event several times in a row.
  function timeline(events) {
    const same = (e) => [e.kind, e.method, e.host, e.path, e.status, e.event, e.action].join('|'), groups = [];
    for (const e of events) { const last = groups[groups.length - 1]; if (last && same(last[0]) === same(e)) last.push(e); else groups.push([e]); }
    return h('div', { class: 'logs' }, groups.map((g) => eventLine(g, { inSession: true })));
  }
  // eventDetail is an event's fields and what it leads to.
  function eventDetail(e, inSession) {
    const c = e.client || {};
    const lines = (e.refs || []).filter((r) => r.source === 'blackbox' && r.blackbox_id != null);
    return [facts(['Time', `${fmtFull(e.time)} (${e.time})`], inSession ? null : ['Visitor', visitorLink(e.visitor_id, e.visitor_label)], ['Project', [projectLink(e.project), e.service ? dim(`, ${e.service}`) : null]],
      e.kind === 'http' ? ['Answer', [e.status ?? '—', isNum(e.origin_duration_ms) ? ` in ${fmtMs(e.origin_duration_ms)}` : '', e.content_type ? `, ${e.content_type}` : '']] : null,
      e.kind === 'http' ? ['Client', [c.traffic_class === 'automated' ? ['Automated, ', c.agent ? agentLink(c.agent) : c.agent_token || 'unnamed'] : CLASS[c.traffic_class] || cap(c.traffic_class), [c.browser, c.os].filter(Boolean).map((x) => `, ${cap(x)}`), dim(` (${BASIS[c.basis] || c.basis})`), c.verification ? [' ', status(VERIFY_MARK[c.verification], VERIFY[c.verification])] : null]] : null,
      e.referrer ? ['Referrer', [h('span', { class: 'mono wrap-any' }, e.referrer), e.referrer_evidence ? dim(` (${wordsOf(e.referrer_evidence)})`) : null, e.referrer_ai_service ? tag(aiName(e.referrer_ai_service)) : null]] : null, ['Seen by', (e.sources || []).map(sourceName).join(' and ') || 'unknown'], e.ip_trust ? ['Address trust', cap(e.ip_trust)] : null, e.excluded ? ['Left out', EXCLUDED[e.excluded] || cap(e.excluded)] : null),
    e.attributes != null ? h('pre', null, JSON.stringify(e.attributes, null, 2)) : null,
    h('div', { class: 'links' }, !inSession && e.session_id ? sessionLink({ id: e.session_id, visitor_id: e.visitor_id, started_at: e.time }, 'Its session') : null, lines.map((r) => (r.likely_retained === false ? dim('Its log line is older than Blackbox keeps') : a(href('logs', { around: r.blackbox_id }), 'Its log line, in context'))))];
  }

  const EVENT_TEXT = [['host', 'Site'], ['path', 'Path contains'], ['service', 'Service'], ['event', 'Event name'], ['action', 'Action']];
  page('analytics/events', { title: 'Events', sub: 'Every request, sign-in, security action and custom event Tide kept', filter: true }, async ({ params, get, project }) => {
    const f = Object.fromEntries(['kind', 'order', 'visitor', 'session', 'host', 'path', 'service', 'event', 'action', 'answer', 'exact'].map((k) => [k, params.get(k) || ''])), cq = clientQuery(params);
    const local = f.path || f.answer, kind = f.kind || (local ? 'http' : '');
    const q = { project, kind, order: f.order, visitor: f.visitor, session: f.session, host: f.host, service: f.service, event: f.event, action: f.action, ...cq, limit: local ? 500 : 100 };
    // Tide has no filter for a path or an answer: Vista reads its longest page and keeps what matches, saying how far it looked.
    const ANSWERS = { failed: [400, 600], client: [400, 500], server: [500, 600] }, [low, high] = ANSWERS[f.answer] || [0, 1e3];
    const fits = (e) => (!f.path || (f.exact ? e.path === f.path : (e.path || '').includes(f.path))) && (!f.answer || (e.status >= low && e.status < high));
    let looked = 0, reached = null, rest = false;
    const read = async (cursor) => {
      const env = await get('events', { ...q, cursor }), page = env.data;
      looked += page.items.length; rest = !!page.next_cursor;
      if (page.items.length) reached = page.items[page.items.length - 1].time;
      return { env, items: page.items.filter(fits), next_cursor: page.next_cursor };
    };
    const first = await read(''), said = h('span');
    const end = f.order === 'asc' ? 'oldest' : 'newest', beyond = f.order === 'asc' ? 'later' : 'earlier';
    const draw = (rows) => {
      put(said, !local ? `${plural(rows.length, 'event')}${rest ? ' so far' : ''}, ${end} first` : !rest ? `${plural(rows.length, 'match', 'matches')} among all ${fmtCount(looked)} in the range, ${end} first` : [`${plural(rows.length, 'match', 'matches')} among the ${end} ${fmtCount(looked)}, ${f.order === 'asc' ? 'up' : 'back'} to `, at(reached), `; ${beyond} ones aren't searched yet`]);
      return rows.length ? h('div', { class: 'logs' }, rows.map((e) => eventLine([e]))) : empty(rest ? `None among the ${end} ${fmtCount(looked)}. There may be ${beyond} ones.` : 'No event matches.');
    };
    const form = h('form', { class: 'filters', oninput: (e) => { if (e.target.matches('input')) form.classList.add('dirty'); }, onsubmit: (e) => { e.preventDefault(); form.classList.remove('dirty'); const said = Object.fromEntries(EVENT_TEXT.map(([k]) => [k, e.target.elements[k].value.trim()])); go({ ...said, exact: said.path === f.path ? f.exact : '' }); } },
      select('Kind', [['', 'Every kind'], ['http', 'Requests'], ['auth', 'Sign-ins'], ['security', 'Security actions'], ['custom', 'Custom events']], kind, (v) => go({ kind: v }), { show: true }), select('Answer', [['', 'Any answer'], ['failed', 'Errors, 4xx and 5xx'], ['client', 'Client errors, 4xx'], ['server', 'Server errors, 5xx']], f.answer, (v) => go({ answer: v }), { show: true }),
      EVENT_TEXT.map(([k, label]) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', class: 'short', name: k, value: f[k], maxlength: 128, pattern: k === 'path' ? null : '[A-Za-z0-9_.:\\-]+', 'data-fk': `ev-${k}` }))), select('Order', [['', 'Newest first'], ['asc', 'Oldest first']], f.order === 'asc' ? 'asc' : '', (v) => go({ order: v }), { show: true }), h('button', { type: 'submit', class: 'btn' }, 'Filter'));
    const chip = (k, text) => (f[k] ? h('a', { class: 'chip', href: V.changed({ [k]: '' }), 'aria-label': `Remove ${text}` }, text, V.icon('close', 11)) : null);
    return { env: first.env, body: [h('div', { class: 'workspace', 'data-key': 'filters' }, form, clientFilters(params, ['traffic', 'agent', 'verification']), f.visitor || f.session || (f.exact && f.path) ? h('div', { class: 'chips' }, chip('visitor', 'one visitor'), chip('session', 'one session'), f.path ? chip('exact', 'exactly this path') : null) : null),
      section('Events', { key: 'events', sub: said }, first.items.length || first.next_cursor ? pager(first, read, draw, 'events') : empty('No event matches.'),
      local ? hint('Tide can\'t search by path or answer, so Vista reads its events and keeps those that match.') : null, hint('Requests left out of the audience figures, such as monitor checks, are listed too and marked.'))] };
  });

  // ---------- Acquisition ----------
  page('analytics/acquisition', { title: 'Acquisition', sub: 'Where browser sessions came from, and how visitors move between projects', filter: true, needs: 'clients' }, async ({ get, project }) => {
    const [env, tr] = await Promise.all([get('referrals', { project }), get('transitions', { project })]), r = env.data, t = tr.data, sum = (l, k = 'count') => l.reduce((n, x) => n + x[k], 0);
    const outside = sum(r.external_referrers), own = sum(r.internal_referrers), direct = r.direct_or_unknown_sessions, ai = sum(r.ai_referrals, 'sessions'), all = outside + own + direct;
    return { env, body: [figures(figure('Sessions', fmtCount(all), ofBrowsers, href('analytics/journeys')), figure('From other sites', share(outside, all), plural(outside, 'session')), figure('From AI products', share(ai, all), `${plural(ai, 'session')}, part of other sites`), figure('From our own sites', share(own, all), h('span', { tip: 'The referrer was one of the projects\' own sites, the same one included' }, plural(own, 'session'))), figure('Direct or unknown', share(direct, all), plural(direct, 'session'))),
      cols('three', section('Other sites', { key: 'other' }, ranking('ac-out', r.external_referrers.map((x) => ({ name: x.name, value: x.count })), { limit: 10 })), section('AI products', { key: 'ai' }, ranking('ac-ai', r.ai_referrals.map((x) => ({ name: x.name, value: x.sessions })), { limit: 10 })), section('Our own sites', { key: 'own' }, ranking('ac-own', r.internal_referrers.map((x) => ({ name: x.name, value: x.count })), { limit: 10 }))),
      section('Landing pages', { key: 'landing', sub: 'the first page of each session' }, table('landing', [{ key: 'page', label: 'Page', cell: (l) => h('span', { class: 'mono wrap-any' }, pageText(l.page)) }, { key: 'project', label: 'Project', cell: (l) => projectLink(l.page.project, { section: 'audience' }) }, { key: 'n', label: 'Sessions', num: true, sort: (l) => l.sessions, cell: (l) => fmtCount(l.sessions) }], r.landing_pages, { limit: 12 })),
      cols('two', section('Moves between projects', { key: 'moves', sub: plural(sum(t.flows, 'total'), 'move') }, flows(t.flows)), section('Visitors in common', { key: 'overlap' }, ranking('overlap', t.visitor_overlap.map((x) => ({ name: `${projectName(x.project_a)} and ${projectName(x.project_b)}`, value: x.visitors })), { none: 'No visitor was seen on two projects in this range.' }), hint('Within one 90-day window: visitors never link across windows.')))] };
  });

  // ---------- Automated ----------
  // verification is automated requests by whether their claimed identity was checked.
  const verification = (id, v) => ranking(id, Object.keys(VERIFY).map((k) => ({ name: VERIFY[k], value: v[k], tone: k === 'failed' ? 'warn' : '', href: k === 'unidentified' ? null : V.changed({ verification: k }), tip: { verified: 'It came from an address its operator publishes', failed: 'It claimed the name from another address', unverified: 'Its operator publishes no list, or it isn\'t loaded', unidentified: 'A declared bot Tide\'s catalog doesn\'t have' }[k] })));
  page('analytics/agents', { title: 'Automated', sub: 'Bots, crawlers and AI agents, by the name they declare and whether it was verified', filter: true, needs: 'clients' }, async ({ params, range, get, project }) => {
    const env = await get('agents', { project, category: params.get('category'), verification: params.get('verification'), bucket: range.bucket }), d = env.data, v = d.verification;
    return { env, body: [clientFilters(params, ['category', 'verification']),
      figures(figure('Automated requests', fmtCount(d.requests), 'at the origin'), figure('From AI agents', fmtCount(d.ai_requests), share(d.ai_requests, d.requests), V.changed({ category: 'ai' })), figure('Failed verification', h('span', { class: v.failed ? 'warn-text' : '' }, fmtCount(v.failed)), 'claimed a name from elsewhere', V.changed({ verification: 'failed' })), figure('Unidentified', fmtCount(v.unidentified), 'not in the catalog')),
      section('Requests', { key: 'trend', sub: `per ${range.bucket}` }, trend('ag-trend', env, d.trend, range, [['requests', 'Automated', C.requests], ['ai_requests', 'AI agents', C.pages], ['failed_verification', 'Failed verification', C.errors]])),
      section('Agents', { key: 'agents', sub: fmtCount(d.agents.length) }, table('agents', [{ key: 'name', label: 'Agent', sort: (x) => x.agent.name, cell: (x) => [agentLink(x.agent.id, x.agent.name), h('div', { class: 'under' }, [x.agent.operator, cap(x.agent.category)].filter(Boolean).join(', '))] }, { key: 'req', label: 'Requests', num: true, sort: (x) => x.requests, cell: (x) => fmtCount(x.requests) }, { key: 'pages', label: 'Pages', num: true, hide: 's', sort: (x) => x.html_pages, cell: (x) => fmtCount(x.html_pages) },
        { key: 'ver', label: 'Verified', num: true, sort: (x) => (x.agent.verifiable ? x.verification.verified : null), cell: (x) => (x.agent.verifiable ? fmtCount(x.verification.verified) : dim('can\'t be', 'Its operator publishes no address list')) }, { key: 'fail', label: 'Failed', num: true, sort: (x) => x.verification.failed, cell: (x) => h('span', { class: x.verification.failed ? 'warn-text' : '' }, fmtCount(x.verification.failed)) },
        { key: 'err', label: '4xx / 5xx', num: true, hide: 's', sort: (x) => x.responses_5xx, cell: (x) => `${fmtCount(x.responses_4xx)} / ${fmtCount(x.responses_5xx)}` }, { key: 'edge', label: 'At the edge', num: true, hide: 'm', tip: 'Estimated by Cloudflare; never added to the origin', sort: (x) => x.edge_estimated_requests ?? null, cell: (x) => (isNum(x.edge_estimated_requests) ? `≈ ${fmtCount(x.edge_estimated_requests)}` : unknown('No estimate')) }, { key: 'last', label: 'Last seen', num: true, sort: (x) => (date(x.last_seen) ? Date.parse(x.last_seen) : null), cell: (x) => ago(x.last_seen) }], d.agents, { limit: 20, none: 'No named agent in this range.' })),
      cols('three', section('Verification', { key: 'verification' }, verification('ag-ver', v), hint('Anyone can copy a name. Verified means the address is on the operator\'s published list.')), section('Categories', { key: 'categories' }, ranking('ag-cat', d.categories.map((c) => ({ name: cap(c.category), value: c.requests, href: V.changed({ category: c.category }), tip: ((catalog && catalog.categories.find((x) => x.id === c.category)) || {}).description })))), section('Operators', { key: 'operators' }, ranking('ag-op', d.operators.map((x) => ({ name: x.name, value: x.count }))))),
      cols('two', section('Paths they asked for', { key: 'paths' }, busiest('ag-paths', d.top_paths, 8, { traffic: 'automated', verification: params.get('verification') })), section('Unidentified bots', { key: 'unidentified', sub: 'by the name they declare' }, ranking('ag-un', d.unidentified.map((x) => ({ name: x.name, value: x.count })), { limit: 8 }), part('Projects asked', ranking('ag-pr', d.projects.map((x) => ({ name: projectName(x.name), value: x.count, href: projectHref(x.name, { section: 'traffic' }) })), { limit: 6 })))),
      edgeSection('edge', env, d.edge, range, 'automated clients'), catalog ? section('What Tide recognizes', { key: 'catalog', sub: plural(catalog.agents.length, 'agent') }, more('catalog', 'The catalog', () => [catalog.categories.map((c) => { const l = catalog.agents.filter((x) => x.category === c.id); return l.length ? h('p', null, h('b', null, `${cap(c.id)}: `), list(l.map((x) => agentLink(x.id, x.name)))) : null; }), h('p', null, h('b', null, 'AI products recognized as referrers: '), catalog.ai_services.map((x) => x.name).join(', ')), catalog.notes.map((n) => h('p', null, n))])) : null] };
  });
  page('analytics/agents/:id', { title: 'Agent', filter: true }, async ({ args, params, range, get, project }) => {
    const crumbs = [['Analytics', href('analytics')], ['Automated', href('analytics/agents')]];
    let env;
    try { env = await get(`agents/${encodeURIComponent(args.id)}`, { project, verification: params.get('verification'), bucket: range.bucket }); } catch (err) { if (err.status !== 404) throw err; return { crumbs, title: 'No such agent', body: [empty(err.message)] }; }
    const d = env.data, st = d.stats, x = st.agent, seen = date(st.last_seen);
    return { env, crumbs, title: x.name, sub: [x.operator || 'No operator: a tool or library', cap(x.category), x.purpose].filter(Boolean).join('. '), body: [
      figures(figure('Requests', fmtCount(st.requests), plural(st.html_pages, 'page'), href('analytics/events', { kind: 'http', agent: x.id, verification: params.get('verification') })), x.verifiable ? figure('Verified', fmtCount(st.verification.verified), 'from its operator\'s addresses') : figure('Verified', 'Can\'t be', 'its operator publishes no list'), figure('Failed verification', h('span', { class: st.verification.failed ? 'warn-text' : '' }, fmtCount(st.verification.failed)), 'claimed its name from elsewhere', st.verification.failed ? href('analytics/events', { kind: 'http', agent: x.id, verification: 'failed' }) : null),
        figure('At the edge', isNum(st.edge_estimated_requests) ? `≈ ${fmtCount(st.edge_estimated_requests)}` : '—', 'estimated, never added'), figure('Last seen', seen ? agoText(st.last_seen) : 'Never', seen ? ['first ', at(st.first_seen)] : 'in what Tide keeps')),
      section('Requests', { key: 'trend', sub: `per ${range.bucket}`, end: a(href('analytics/journeys', { agent: x.id, traffic: 'automated' }), 'Its sessions') }, trend('agent-trend', env, d.trend, range, [['requests', 'Requests', C.requests], ['failed_verification', 'Failed verification', C.errors]], { height: 160 })),
      cols('two', section('Paths it asked for', { key: 'paths' }, busiest('agent-paths', d.top_paths, 10, { agent: x.id, verification: params.get('verification') })), section('Answers', { key: 'answers' }, answers('agent-st', d.status_classes), part('Projects', ranking('agent-pr', d.projects.map((p) => ({ name: projectName(p.name), value: p.count, href: projectHref(p.name, { section: 'traffic' }) })))))),
      section('Recent requests', { key: 'recent' }, d.recent.length ? h('div', { class: 'logs' }, d.recent.map((e) => eventLine([e]))) : empty('None in this range.')), edgeSection('edge', env, d.edge, range, 'this agent')] };
  });

  // ---------- Security and access ----------
  page('analytics/security', { title: 'Security & access', sub: 'Who signed in or was refused, and what Cloudflare stopped', filter: true }, async ({ range, get, project }) => {
    const [env, auth, acts, bots] = await Promise.all([get('security', { project }), soft(get('events', { project, kind: 'auth', limit: 25 })), soft(get('events', { project, kind: 'security', limit: 25 })), soft(get('agents', { project, bucket: range.bucket }))]);
    const d = env.data, access = collected(env, 'cloudflare_access'), firewall = collected(env, 'cloudflare_security'), sum = (l, k) => l.reduce((n, x) => n + x[k], 0), off = (what) => empty(`Tide doesn't collect ${what}: that source is off in its settings, so this is unknown, not zero.`);
    const denied = sum(d.auth_decisions, 'denied'), fakes = bots.value ? bots.value.data.verification.failed : null, lines = (x) => (x.err ? failed(x.err) : x.value.data.items.length ? h('div', { class: 'logs' }, x.value.data.items.map((e) => eventLine([e]))) : empty('None in this range.'));
    return { env, body: [figures(figure('Sign-ins allowed', access ? fmtCount(sum(d.auth_decisions, 'allowed')) : unknown('Cloudflare Access isn\'t collected', 'Not collected')), figure('Sign-ins refused', access ? h('span', { class: denied ? 'warn-text' : '' }, fmtCount(denied)) : unknown('Cloudflare Access isn\'t collected', 'Not collected')), figure('Security actions', firewall ? `≈ ${fmtCount(sum(d.security_actions, 'estimated_events'))}` : unknown('Cloudflare security events aren\'t collected', 'Not collected'), firewall ? `estimated from ${fmtCount(sum(d.security_actions, 'sampled_events'))} sampled` : ''),
      figure('Impostor bots', isNum(fakes) ? h('span', { class: fakes ? 'warn-text' : '' }, fmtCount(fakes)) : '—', 'requests that failed verification', href('analytics/agents', { verification: 'failed' }))),
    cols('two', section('Sign-ins by application', { key: 'access' }, access ? table('access', [{ key: 'app', label: 'Application', sort: (x) => x.host || x.app || '', cell: (x) => h('span', { class: 'mono' }, x.host || x.app || 'unknown') }, { key: 'ok', label: 'Allowed', num: true, sort: (x) => x.allowed, cell: (x) => fmtCount(x.allowed) }, { key: 'no', label: 'Refused', num: true, sort: (x) => x.denied, cell: (x) => h('span', { class: x.denied ? 'warn-text' : '' }, fmtCount(x.denied)) }], d.auth_decisions) : off('Cloudflare Access sign-ins')),
      section('Security actions', { key: 'actions', sub: 'sampled, so estimated' }, firewall ? table('actions', [{ key: 'a', label: 'Action', cell: (x) => [cap(x.action), x.source ? dim(`, ${cap(x.source).toLowerCase()}`) : null] }, { key: 's', label: 'Sampled', num: true, sort: (x) => x.sampled_events, cell: (x) => fmtCount(x.sampled_events) }, { key: 'e', label: 'Estimated', num: true, sort: (x) => x.estimated_events, cell: (x) => `≈ ${fmtCount(x.estimated_events)}` }], d.security_actions) : off('Cloudflare security events'))),
    access ? section('Latest sign-ins', { key: 'signins', end: a(href('analytics/events', { kind: 'auth' }), 'All sign-ins') }, lines(auth)) : null, firewall ? section('Latest security actions', { key: 'latest', end: a(href('analytics/events', { kind: 'security' }), 'All security actions') }, lines(acts)) : null,
    hint('A 4xx answer, such as a missing page, isn\'t counted as a security event. Those are under ', a(href('analytics/traffic', { section: 'failing' }), 'failing endpoints'), '.')] };
  });

  // ---------- Comparing projects ----------
  page('analytics/projects', { title: 'Compare projects', sub: 'Usage and traffic side by side' }, async ({ range, get }) => {
    const [env, hosts] = await Promise.all([get('projects'), soft(get('hosts', { bucket: range.bucket }))]);
    const per = new Map(hosts.value ? hosts.value.data.projects.map((p) => [p.id, p]) : []), listed = hosts.value ? hosts.value.data.hosts : [], total = env.data.reduce((n, x) => n + x.stats.requests, 0);
    // why is the reason a project's figures aren't known; browsers only when its lines don't say who asked.
    const why = (x, browsers) => { const p = x.project, i = p.instrumentation ? p.instrumentation.state : ''; return i === 'none' || (per.has(p.id) && per.get(p.id).origin === null) ? NOT_LOGGED : onlyOperational(p, listed) ? OPERATIONAL : browsers && i === 'legacy' ? LEGACY : ''; };
    const label = (x) => ({ [NOT_LOGGED]: 'not logged at the origin', [OPERATIONAL]: 'operational only' }[why(x)] || (why(x, true) ? 'no client information' : ''));
    const col = (key, text, k, { browsers = true, tone, tip, hide } = {}) => ({ key, label: text, num: true, tip, hide, sort: (x) => (why(x, browsers) ? null : x.stats[k]), cell: (x) => (why(x, browsers) ? unknown(why(x, browsers)) : h('span', { class: tone && x.stats[k] ? tone : '' }, fmtCount(x.stats[k]))) });
    return { env, body: [section('Projects', { key: 'projects', sub: fmtCount(env.data.length) }, table('compare', [{ key: 'name', label: 'Project', sort: (x) => x.project.name, cell: (x) => [projectLink(x.project.id, { section: 'traffic' }), label(x) ? h('div', { class: 'under', tip: why(x, true) }, label(x)) : null] },
      { ...col('requests', 'Requests', 'requests', { browsers: false, tip: 'At the origin, from every client' }), cell: (x) => (why(x) ? unknown(why(x)) : [fmtCount(x.stats.requests), h('div', { class: 'under' }, share(x.stats.requests, total))]) }, col('auto', 'Automated', 'automated_requests'), col('visitors', 'Visitors', 'visitors', { tip: 'Browsers only' }), col('sessions', 'Sessions', 'sessions_started', { tip: 'Browsers only' }), col('pv', 'Page views', 'page_views', { tip: 'Browsers only' }), col('e5', 'Server errors', 'responses_5xx', { browsers: false, tone: 'bad-text' }),
      { key: 'edge', label: 'At the edge', num: true, hide: 's', tip: 'Every request, estimated by Cloudflare; never added to the origin', sort: (x) => { const p = per.get(x.project.id); return p && p.edge ? p.edge.requests : null; }, cell: (x) => { const p = per.get(x.project.id); return p && p.edge ? `≈ ${fmtCount(p.edge.requests)}` : unknown('No edge figures cover this range'); } }],
    env.data.slice().sort((x, y) => y.stats.requests - x.stats.requests), { none: 'Tide counts no project yet.' }), hint('A dash is unknown or left out by design, never zero: point at it for the reason. A project missing here is one Tide knows nothing about.'), hosts.err ? failed(hosts.err) : null)] };
  });

  // ---------- A visitor ----------
  page('analytics/visitor/:id', { title: 'Visitor', ranges: null, custom: null }, async ({ args, get }) => {
    const crumbs = [['Analytics', href('analytics')], ['Audience', href('analytics/audience')]];
    let env;
    try { env = await get(`visitors/${encodeURIComponent(args.id)}`); } catch (err) { if (err.status !== 404) throw err; return { crumbs, title: 'No such visitor', body: [empty(err.message)] }; }
    const v = env.data, c = v.client, no = dim('not observed'), theirs = { visitor: v.id, range: '90d', project: '' };
    return { env, crumbs, title: v.label, sub: `Known in window ${v.window}, until ${fmtDay(v.window_end)}. One client address in one 90-day window, not a verified person.`, body: [
      figures(figure('Sessions', fmtCount(v.sessions), null, href('analytics/journeys', { ...theirs, traffic: 'all' })), figure('Page views', fmtCount(v.page_views)), figure('Requests and events', fmtCount(v.events), a(href('analytics/events', { ...theirs, kind: 'http', answer: 'failed' }), 'only the failed ones'), href('analytics/events', theirs)), figure('Last seen', agoText(v.last_seen), ['first ', at(v.first_seen)])),
      cols('two', section('Addresses', { key: 'addresses' }, table('addresses', [{ key: 'ip', label: 'Address', cell: (x) => h('span', { class: 'mono' }, x.ip) }, { key: 'first', label: 'First seen', num: true, cell: (x) => at(x.first_seen) }, { key: 'last', label: 'Last seen', num: true, cell: (x) => at(x.last_seen) }], v.addresses, { none: 'Tide holds no address for it.' }), hint('Shown only here. Tide records every read of this page, and Vista keeps no copy.')),
        section('Client', { key: 'client', sub: 'the last one seen, in coarse families' }, facts(['Type', c.traffic_class ? CLASS[c.traffic_class] || cap(c.traffic_class) : no], v.traffic_classes.length > 1 ? ['Seen as', v.traffic_classes.map((x) => CLASS[x] || cap(x)).join(', ')] : null, v.agents.length ? ['Agents', list(v.agents.map((id) => agentLink(id)))] : null, ['Browser', c.browser ? cap(c.browser) : no], ['System', c.os ? cap(c.os) : no], ['Country', c.country ? country(c.country) : no], ['Projects', list(v.projects.map((p) => projectLink(p)))]))),
      section('Latest sessions', { key: 'sessions', end: a(href('analytics/journeys', { ...theirs, traffic: 'all' }), 'All its sessions') }, sessionsTable('v-sessions', v.recent_sessions, { short: 'visitor', none: 'It has no sessions.' }))] };
  });

  // ---------- Parts of other pages ----------
  // projectParts is a project's traffic and audience, each only when Tide can say something about it.
  async function projectParts(ctx, id, { name, traffic, services, shared, window }) {
    await loadNames();
    const get = reader(ctx.signal, window), sitesOf = services.filter((x) => x.hosts.length);
    const env = await get(`projects/${encodeURIComponent(id)}`, { bucket: window.bucket });
    const { project: p, stats: st, traffic: t, custom_events: custom } = env.data, kind = p.instrumentation ? p.instrumentation.state : '', logged = kind !== 'none' && !(traffic && traffic.length && traffic.every((x) => !x.origin));
    // One of several projects Tide counts together goes by its own labels.
    const closed = shared.length ? sitesOf.length > 0 && sitesOf.every((x) => x.analytics === 'operational-only') : onlyOperational(p, traffic || []);
    const legacy = kind === 'legacy', counted = logged && !closed && !legacy, when = window.label.toLowerCase(), keep = { project: id };
    const sessions = counted ? await soft(get('sessions', { project: id, traffic: 'browser', limit: 5 })) : null;
    const together = shared.length ? notice('info', `Counted together with ${shared.join(' and ')}.`, `Tide keeps them as one project, ${p.name}, so the figures below cover all of them`, traffic && traffic.length ? ' except in the table per site.' : '.') : null;
    const notes = [together, !logged ? notice('info', 'Not measured at the origin.', `${NOT_LOGGED}.${t.edge || (traffic || []).some((x) => x.edge) ? ' Only Cloudflare\'s estimate is known.' : ''}`) : closed ? notice('info', 'Operational only.', 'Its label keeps its requests out of the audience figures, so it has no visitors or sessions here by design. The table counts every request.') : legacy ? notice('info', 'Visitors are unknown.', `${LEGACY}.`) : null];
    const tt = state.overview && state.overview.traffic;
    const trafficSec = section('Traffic', { key: 'traffic', sub: when, end: a(href('analytics/traffic', closed ? { ...keep, view: 'operational' } : keep), 'Explore its traffic') }, coverage(env), notes,
      logged && !closed ? figures(figure('Requests', fmtCount(st.requests), 'at the origin', href('analytics/events', { ...keep, kind: 'http' })), figure('Server errors', h('span', { class: st.responses_5xx ? 'bad-text' : '' }, fmtCount(st.responses_5xx)), share(st.responses_5xx, st.requests), href('analytics/events', { ...keep, kind: 'http', answer: 'server' })), figure('Response time, 95%', isNum(t.origin_latency_ms.p95) ? fmtMs(t.origin_latency_ms.p95) : '—', isNum(t.origin_latency_ms.p50) ? `half within ${fmtMs(t.origin_latency_ms.p50)}` : 'none timed'),
        figure('Automated', legacy ? unknown(LEGACY, 'Unknown') : share(st.automated_requests, st.requests), legacy ? '' : plural(st.automated_requests, 'request'), legacy ? null : href('analytics/agents', keep))) : null,
      logged && !closed ? trend(`pt-${name}`, env, t.buckets, window, legacy ? [['requests', 'Requests', C.requests], ['responses_5xx', 'Server errors', C.errors]] : [['requests', 'Requests', C.requests], ['automated_requests', 'Automated', C.automated], ['page_views', 'Page views', C.pages], ['responses_5xx', 'Server errors', C.errors]], { height: 170, stay: true }) : null,
      traffic && traffic.length && tt ? part('Every request, per site', sites(`ps-${name}`, { ...tt, hosts: tt.hosts.filter((x) => traffic.some((y) => y.host === x.host)) }, { inProject: true }), hint('Monitors and excluded requests included. The edge is Cloudflare\'s estimate and the origin what the services logged; they\'re never added.')) : t.edge && !logged ? edgeSection('edge', env, t.edge, window, '', true) : null,
      logged && !closed ? [part('Failing endpoints', failing(`pf-${name}`, t.top_failing_routes, 6, keep)), h('div', { class: 'cols two inner' }, part('Busiest paths', busiest(`pr-${name}`, t.top_routes, 6, keep)), part('Answers', answers(`pa-${name}`, t.status_classes)))] : null, custom && custom.length ? part('Events it logs itself', ranking(`pc-${name}`, custom.map((x) => ({ name: x.name, value: x.count, href: href('analytics/events', { ...keep, kind: 'custom', event: x.name }) })))) : null);
    const audience = counted ? section('Audience', { key: 'audience', sub: `${when}, ${ofBrowsers}`, end: a(href('analytics/audience', keep), 'Explore its audience') }, figures(figure('Visitors', fmtCount(st.visitors), null, href('analytics/audience', keep)), figure('Sessions', fmtCount(st.sessions_started), null, href('analytics/journeys', keep)), figure('Page views', fmtCount(st.page_views))),
      st.visitors ? h('div', { class: 'cols three inner' }, part('Browsers', ranking(`pb-${name}`, named(t.audience.browsers), { limit: 5 })), part('Systems', ranking(`po-${name}`, named(t.audience.operating_systems), { limit: 5 })), part('Countries', ranking(`pco-${name}`, t.audience.countries.map((x) => ({ name: country(x.name), value: x.count })), { limit: 5 }), hint(COUNTRY))) : null,
      part('Latest sessions', sessions.err ? failed(sessions.err) : sessionsTable(`pse-${name}`, sessions.value.data.items, { short: 'project', none: 'None in this range.' }))) : null;
    return { env, p, traffic: [trafficSec], audience, figures: counted ? [figure('Visitors', fmtCount(st.visitors), when, href('analytics/audience', keep))] : null };
  }
  // windowFor is the time a project's traffic covers: the page's range, a day at least, as the traffic per site does.
  function windowFor(range, t) {
    const from = t ? Date.parse(t.from) : Math.min(range.from, range.to - DAY), to = t ? Date.parse(t.to) : range.to;
    return { from, to, span: to - from, bucket: to - from <= 2 * DAY ? 'hour' : 'day', label: rangeLabel(t ? t.range : range.key === '1h' ? '24h' : range.key) };
  }

  V.tide = {
    // project is the traffic and audience parts of a project Sonar watches.
    project: (ctx, p, o) => projectParts(ctx, p.tide ? p.tide.id : p.traffic[0].tide_project || p.name, { name: p.name, traffic: p.traffic || [], services: p.services || [], shared: p.tide ? p.tide.shared_with : [], window: windowFor(ctx.range, o.traffic) }),
    // projectPage is the page of a project only Tide knows, or of several it counts as one.
    async projectPage(ctx, name, o) {
      const crumbs = [['Projects', href('projects')]], members = o.projects.filter((p) => p.tide && p.tide.id === name);
      if (members.length === 1) { history.replaceState(history.state, '', projectHref(members[0].name, Object.fromEntries(ctx.params))); V.redraw(); return { title: name, body: [] }; }
      let r;
      try { r = await projectParts(ctx, name, { name, traffic: o.traffic ? o.traffic.hosts.filter((x) => x.tide_project === name) : [], services: [], shared: [], window: windowFor(ctx.range, o.traffic) }); } catch (err) {
        if (err.status !== 404 && err.code !== 'not_connected') throw err;
        return { title: name, crumbs, body: [empty(o.projects.length ? `No source knows a project called ${name}. ` : 'Sonar can\'t be read, so its projects are unknown. ', a(href('projects'), 'Every project'))] };
      }
      const alone = !members.length;
      return { title: r.p.name, crumbs, at: r.env.generated_at, sub: !o.projects.length ? 'Its traffic, as Tide knows it' : alone ? 'Known to Tide only' : 'Counted by Tide as one project', body: [notice('info', !o.projects.length ? 'Sonar can\'t be read.' : alone ? 'Sonar doesn\'t watch a project by this name.' : 'This is several deployed projects.', alone ? 'So its health, resources and deploys are unknown; this is its traffic.' : ['Tide counts them as one. Health, resources and deploys are on their own pages: ', list(members.map((p) => V.project(p.name))), '.']), ...r.traffic, r.audience,
        section('Details', { key: 'details' }, facts(['Known as', [r.p.id, ...r.p.aliases.filter((x) => x !== r.p.id)].join(', ')], ['Sites', r.p.hosts.join(', ') || 'none'], ['Services', r.p.services.join(', ') || 'none']))] };
    },
    quality,
  };

  // quality is Tide's own state for the data-quality page: readiness, sources, gaps and storage.
  async function quality(ctx) {
    const get = reader(ctx.signal), [st, src, sto, health] = await Promise.all(['status', 'sources', 'storage', 'health'].map((x) => soft(get(x))));
    const hp = health.value && health.value.health, end = a(projectHref('tide'), 'Its page');
    if (st.err) return [section('Tide', { key: 'tide', sub: 'Analytics', end: st.err.code === 'not_connected' ? null : end }, st.err.code === 'not_connected' ? empty('Not connected, so traffic and visitors are unknown.') : [hp ? status(hp.ready ? 'healthy' : 'degraded', hp.ready ? 'Ready' : 'Not ready') : status('down', 'Unreachable'), failed(st.err)])];
    if (!catalog) await soft(loadNames());
    const d = st.value.data, all = src.value ? src.value.data : d.sources, aux = (x) => x.capability === 'reference' || x.capability === 'backfill', lists = catalog ? catalog.verification_lists : [];
    const listOf = (x) => (x.source === 'verification' ? lists.find((l) => l.id === x.partition) : null);
    // A list whose last load failed is failing, whatever its partition says.
    const stateOf = (x) => { const l = listOf(x); return l && l.last_error ? status('degraded', 'Failing') : status(...(SOURCE_STATE[x.state] || ['unknown', cap(x.state)])); };
    const troubles = (x) => { const l = listOf(x), b = x.backfill; return [l && l.last_error || x.last_error ? h('div', { class: 'under bad-text' }, (l && l.last_error) || x.last_error) : null, ((x.runtime && x.runtime.warnings) || []).map((w) => h('div', { class: 'under warn-text' }, w)), x.runtime && x.runtime.state === 'misconfigured' ? h('div', { class: 'under warn-text' }, 'It\'s on in Tide\'s settings, without its token') : null,
      b ? h('div', { class: 'under' }, b.state === 'complete' ? 'History read' : `Reading its history, ${isNum(b.progress) ? fmtPct(b.progress * 100, 0) : 'progress unknown'}`) : null]; };
    const count = (k) => (x) => (x.state === 'disabled' ? dim('—') : fmtCount(x.durable[k])), lost = (x) => x.durable.malformed + x.durable.suppressed;
    const s = sto.value && sto.value.data, GB = 1024 ** 3;
    return [section('Tide', { key: 'tide', sub: 'Analytics', end }, coverage(st.value), figures(figure('Service', hp ? status(hp.ready ? 'healthy' : 'degraded', hp.ready ? 'Ready' : 'Not ready') : status('unknown', 'Unknown'), hp ? hp.reason || '' : ''), figure('Taking in events', d.ingesting ? 'Yes' : h('span', { class: 'warn-text' }, 'No'), d.lease_note || ['since ', at(d.started_at)]), figure('Gaps, 24 hours', fmtCount(d.gaps_noted_24h), 'requests may be missing'),
      figure('Its answers, 95%', isNum(d.api.p95_ms) ? fmtMs(d.api.p95_ms) : '—', `${fmtCount(d.api.errors_5xx)} failed, ${fmtCount(d.api.throttled_429)} throttled`)), d.attention.length ? part('Problems it reports', h('ul', { class: 'attention' }, d.attention.map((x) => h('li', null, mark(x.startsWith('sonar: ') ? 'unknown' : 'warn'), h('div', { class: 'what' }, x.replace(/^sonar: /, 'Project metadata: ')))))) : null,
    part('What it reads', table('tide-sources', [{ key: 's', label: 'Source', cell: (x) => [sourceName(x.source), h('div', { class: 'under' }, [x.source === 'blackbox' ? '' : x.label || x.partition, ['sampled', 'estimated'].includes(x.capability) ? x.capability : ''].filter(Boolean).join(', ')), troubles(x)] }, { key: 'st', label: 'State', cell: stateOf }, { key: 'd', label: 'Behind by', num: true, tip: 'How late it is. A quiet source isn\'t late', cell: (x) => (isNum(x.delay_seconds) ? fmtSpan(x.delay_seconds) : '—') },
      { key: 'n', label: 'Newest event', num: true, cell: (x) => (x.newest_event_at ? ago(x.newest_event_at) : '—') }, { key: 'r', label: 'Last read', num: true, hide: 's', cell: (x) => (x.state === 'disabled' && !x.last_success_at ? '—' : ago(x.last_success_at)) }, { key: 'a', label: 'Accepted', num: true, cell: count('accepted') }, { key: 'i', label: 'Ignored', num: true, hide: 'm', cell: count('ignored') }, { key: 'u', label: 'Duplicates', num: true, hide: 'm', cell: count('deduplicated') },
      { key: 'l', label: 'Unusable', num: true, tip: 'Malformed or suppressed', cell: (x) => (x.state === 'disabled' ? dim('—') : h('span', { class: lost(x) ? 'warn-text' : '' }, fmtCount(lost(x)))) }], all.filter((x) => !aux(x))), hint(`Counts run ${d.counter_semantics.durable}. A source that is off isn't collected: its counts are unknown, not zero.`)),
    all.some(aux) ? part('What supports it', table('tide-aux', [{ key: 's', label: 'Data', cell: (x) => { const l = listOf(x); return [x.source === 'verification' ? `${(l && l.operator) || cap(x.partition)}'s address list` : x.source === 'sonar' ? sourceName(x.source) : `${sourceName(x.source)}, history`, l ? h('div', { class: 'under' }, `${plural(l.prefixes, 'range')}, checks ${l.agents.map(agentName).join(', ')}`) : null, troubles(x)]; } }, { key: 'st', label: 'State', cell: stateOf },
      { key: 'r', label: 'Last loaded', num: true, cell: (x) => ago(x.last_success_at) }], all.filter(aux)), hint('These never decide whether an answer is complete. An agent whose list isn\'t loaded stays unverified.')) : null,
    part('Storage', sto.err ? failed(sto.err) : h('div', { class: 'cols two inner' }, h('div', null, s.urgent_gb ? meter('Database', s.database_bytes / (s.urgent_gb * GB) * 100, `${fmtBytes(s.database_bytes)} of ${s.urgent_gb} GB`) : null, facts(['Warns at', `${s.warn_gb} GB, urgent at ${s.urgent_gb} GB`], ['Level now', s.warning_level === 'none' ? 'None' : h('span', { class: 'warn-text' }, cap(s.warning_level))],
      ['Grows', s.growth_basis === 'none' || !isNum(s.growth_bytes_per_day) ? dim('not enough data yet') : `${fmtBytes(s.growth_bytes_per_day)} a day${isNum(s.projected_days_to_warn) ? `, reaching the warning in about ${plural(Math.round(s.projected_days_to_warn), 'day')}` : ''}`], ['Oldest event', s.oldest_event ? at(s.oldest_event) : '—']), s.notes.map((n) => hint(`${cap(n)}.`))),
    h('div', null, ranking('tide-storage', Object.entries(s.category_bytes).sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ name: cap(k), value: n })), { fmt: fmtBytes, limit: 6 }), s.daily_samples.length > 1 ? part('Database size', chart('tide-size', { unit: 'day', scale: 'bytes', height: 110, bucket: DAY, label: 'Tide\'s database size each day', series: [{ name: 'Database size', color: SERIES[0], points: s.daily_samples.map((x) => ({ t: Date.parse(x.day), v: x.database_bytes })) }] })) : null))))];
  }
})();
