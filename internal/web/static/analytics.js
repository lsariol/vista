'use strict';
// Vista's Analytics pages, from Tide; values go on the page as text, and an address only on its visitor's own page.
(() => {
  const V = window.VistaUI;
  const { h, s, put, icon, badge, kv, section, panelHead, heading, plural, ago, fmtTime, fmtFull, fmtCount, fmtBytes,
    fmtSeconds, fmtPct, isNum, niceMax, lineChart, sortRows, sortHeader, store, banner, segment, setCrumb, soft, SERIES, STATUS } = V;

  const TABS = [
    ['', 'Overview'], ['journeys', 'Journeys'], ['audience', 'Audience'], ['agents', 'Automated'], ['projects', 'Projects'],
    ['traffic', 'Traffic'], ['acquisition', 'Acquisition'], ['events', 'Events and security'], ['collection', 'Collection'],
  ];
  const PAGE = { id: 'analytics', label: 'Analytics', icon: 'chart', render, auto: true, ownRange: true, after: 'incidents', group: 'inv',
    sub: 'Visitors, journeys, automated agents and traffic across the projects, as Tide reports them',
    links: [...TABS.slice(1).map(([id, label]) => [label, `#/analytics/${id}`]), ['Operational traffic', '#/analytics/traffic?view=operational']] };
  V.registerPage(PAGE);
  const PRESETS = [['24h', 'Last 24 hours', 1], ['7d', 'Last 7 days', 7], ['30d', 'Last 30 days', 30], ['90d', 'Last 90 days', 90],
    ['12m', 'Last 12 months', 365], ['custom', 'Chosen dates']];
  const DAY = 864e5;
  const PALETTE = SERIES;
  // M gives each measure one color across Analytics; every chart's set of colors was checked together for color-blind separation.
  const M = { requests: SERIES[0], automated: SERIES[2], pages: SERIES[3], visitors: SERIES[4], ai: SERIES[6], cache: SERIES[6],
    e5: STATUS.critical, e4: SERIES[3], failed: STATUS.critical, unverified: SERIES[3], unidentified: SERIES[6] };

  // ---------- Ranges and addresses ----------

  // iso is a time as RFC 3339 without milliseconds, as Tide takes it.
  const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

  // readRange is the range the address names: a rolling preset, or chosen dates.
  function readRange(params) {
    let preset = params.get('p') || store.get('vista.analytics.range', '7d');
    if (!PRESETS.some(([k]) => k === preset)) preset = '7d';
    let from, to, problem = '';
    if (preset === 'custom') {
      from = Date.parse(params.get('from') || '');
      to = Date.parse(params.get('to') || '');
      problem = !isNum(from) || !isNum(to) ? 'The address\'s dates aren\'t readable'
        : from >= to ? 'The address\'s first date isn\'t before its last'
          : to - from > 366 * DAY ? 'The address\'s dates span more than the 366 days Tide answers' : '';
      if (problem) preset = '7d';
    }
    if (preset !== 'custom') {
      const days = PRESETS.find(([k]) => k === preset)[2];
      to = Math.ceil(Date.now() / 60000) * 60000;
      from = to - days * DAY;
    }
    const span = to - from;
    const bucket = span <= 2 * DAY ? 'hour' : span <= 120 * DAY ? 'day' : 'month';
    const label = preset === 'custom' ? `${new Date(from).toLocaleDateString()} to ${new Date(to - 1).toLocaleDateString()}`
      : PRESETS.find(([k]) => k === preset)[1];
    return { preset, from, to, span, bucket, label, problem };
  }

  // keep is the parameters a link inside Analytics carries along: the range and the project.
  function keep(params) {
    const out = {};
    for (const k of ['p', 'from', 'to', 'project']) if (params.get(k)) out[k] = params.get(k);
    if (out.p !== 'custom') { delete out.from; delete out.to; }
    return out;
  }
  // link is the address of an Analytics view with the range kept, plus extra parameters.
  function link(sub, params, extra = {}) {
    const all = { ...keep(params), ...extra };
    const qs = new URLSearchParams(Object.entries(all).filter(([, v]) => v != null && v !== '')).toString();
    return `#/analytics${sub ? `/${sub}` : ''}${qs ? `?${qs}` : ''}`;
  }
  // visitorHref is a visitor's own page; the opaque ID is the only thing in the address.
  const visitorHref = (id) => `#/analytics/visitor/${encodeURIComponent(id)}`;
  // sessionHref links a session with what's needed to find it again if its ID changes.
  const sessionHref = (params, id, visitor, at) => link(`journeys/${encodeURIComponent(id)}`, params, { visitor, at });

  // reader reads Vista's analytics API for one render, cancelled when a newer one starts.
  function reader(signal, range) {
    const base = range ? { from: iso(range.from), to: iso(range.to) } : {};
    return (path, extra = {}, { noRange = false } = {}) => {
      const q = new URLSearchParams(Object.entries({ ...(noRange ? {} : base), ...extra }).filter(([, v]) => v != null && v !== ''));
      const qs = q.toString();
      return V.api(`/api/v1/analytics/${path}${qs ? `?${qs}` : ''}`, { signal });
    };
  }

  // ---------- Values ----------

  // num is a count, or a dash with its reason when it's unknown.
  const num = (v, why = 'Unknown') => (isNum(v) ? fmtCount(v) : h('span', { class: 'muted', title: why }, '—'));
  // pageText is a page as host and path.
  const pageText = (p) => (p && (p.host || p.path) ? `${p.host || ''}${p.path || ''}` : 'unknown page');
  // names maps Tide's project IDs to their names.
  const names = new Map();
  // projectName is a project's name from its ID, when Tide listed it.
  const projectName = (id) => (id ? names.get(id) || id : 'no project');
  // projectLink links a project's Analytics page.
  const projectLink = (params, id) => (id ? h('a', { href: link(`projects/${encodeURIComponent(id)}`, params) }, projectName(id)) : h('span', { class: 'muted' }, 'no project'));
  // visitorLink is a visitor's label, always a link to its page.
  const visitorLink = (id, label) => (id ? h('a', { class: 'visitor-link', href: visitorHref(id), title: 'Open this visitor' }, label || `Visitor #${id.slice(0, 4).toUpperCase()}…`)
    : h('span', { class: 'muted', title: 'No trusted address, so no visitor' }, 'no visitor'));

  // share is part of a whole as a percentage, with a decimal under 10%, the same wherever it's shown.
  const share = (part, whole) => (whole ? fmtPct(part / whole * 100, part / whole < 0.1 ? 1 : 0) : '—');

  // changeText compares a value with the previous period of the same length.
  function changeText(c) {
    if (!c || c.previous == null) return h('span', { class: 'muted', title: 'Tide has no figures for the previous period of the same length: unknown, not zero' }, 'not measured then');
    if (c.change_ratio == null) return h('span', { class: 'muted' }, `previous period ${fmtCount(c.previous)}`);
    const pct = c.change_ratio * 100;
    return h('span', { class: pct > 0 ? 't-healthy' : pct < 0 ? 't-degraded' : 'muted', title: `Previous period: ${fmtCount(c.previous)}` },
      `${pct > 0 ? '▲' : pct < 0 ? '▼' : '='} ${fmtPct(Math.abs(pct), Math.abs(pct) < 10 ? 1 : 0)} vs prior period`);
  }

  // ---------- Coverage ----------

  const COVERAGE = {
    complete_within_observed_scope: ['healthy', 'Complete within what Tide observes'],
    partial: ['degraded', 'Partial'], sampled: ['updating', 'Sampled'], unknown: ['unknown', 'Unknown'],
    disabled: ['not_connected', 'Not collected'], stale: ['stale', 'Stale'],
  };
  const SOURCE_STATE = { ok: ['healthy', 'answering'], behind: ['updating', 'catching up'], degraded: ['degraded', 'failing'], stale: ['stale', 'stale'],
    unknown: ['unknown', 'never answered'], disabled: ['not_connected', 'off'] };
  const SOURCE_NAME = { blackbox: 'Blackbox log feed', cloudflare_access: 'Cloudflare Access', cloudflare_security: 'Cloudflare security events',
    cloudflare_edge: 'Cloudflare edge estimates', verification: 'Address list', sonar: 'Project metadata from Sonar' };
  // sourceName is a collection source's readable name.
  const sourceName = (x) => SOURCE_NAME[x] || x;
  // attnRows is Tide's attention list; a "sonar: " line is a label Tide couldn't use, from Sonar's project list.
  const attnRows = (list) => list.map((a) => {
    const sonar = a.startsWith('sonar: ');
    return h('div', { class: 'attn' }, h('i', { class: `dot ${sonar ? 'info' : 'warn'}` }), h('div', { class: 'attn-body' },
      h('div', { class: 'attn-title' }, sonar ? `${SOURCE_NAME.sonar}: ${a.slice(7)}` : a)));
  });
  // auxiliary says whether a partition only supports others (a history pass, an address list, Sonar's projects): it never decides coverage.
  const auxiliary = (x) => x.capability === 'reference' || x.capability === 'backfill';
  const CLASS = { browser: 'Browsers', automated: 'Automated', other: 'Other clients', unknown: 'Unknown clients' };
  const VERIFY = { verified: 'Verified', failed: 'Failed verification', unverified: 'Unverified', unidentified: 'Unidentified' };
  const BASIS = { user_agent: 'By User-Agent', historical: 'By older, coarser rules', not_logged: 'No User-Agent logged', none: 'Not classified' };
  const EXCLUSION = { monitor: 'Monitor checks', internal_address: 'Spark\'s own address', address: 'Private addresses', user_agent: 'Configured agents',
    path: 'Configured paths', host: 'Operational-only hosts', unknown: 'Stored before reasons were kept' };

  // collected says whether Tide collects a source at all: a disabled source's count is "not collected", never zero.
  function collected(env, src) {
    const list = (env && env.coverage ? env.coverage.sources : []).filter((x) => x.source === src);
    return list.length > 0 && !list.every((x) => x.state === 'disabled');
  }
  // offValue is shown instead of a count from a source that's off.
  const offValue = (what) => h('span', { class: 'muted', title: `${what} isn't collected: the source is off in Tide's settings` }, 'Not collected');

  // coverageBox says how complete an answer is: its state, notes, gaps and sources.
  function coverageBox(env, { what = 'This view' } = {}) {
    if (!env || !env.coverage) return null;
    const c = env.coverage;
    const [st, label] = COVERAGE[c.state] || ['unknown', c.state];
    const gaps = c.gaps || [];
    return h('div', { class: `coverage cov-${st}`, role: 'note' },
      h('div', { class: 'coverage-head' }, badge(st, label),
        h('span', { class: 'muted' }, `${what}${env.range ? `, ${fmtFull(env.range.from)} to ${fmtFull(env.range.to)}` : ''}`),
        env.generated_at ? h('span', { class: 'muted', title: fmtFull(env.generated_at) }, ` · Tide answered ${ago(env.generated_at)}`) : null),
      c.notes && c.notes.length ? h('ul', { class: 'notes' }, c.notes.map((n) => h('li', null, n))) : null,
      gaps.length ? h('div', { class: 'gap-list' }, gaps.map((g) => h('div', { class: 'gap' }, h('i', { class: 'dot warn' }),
        h('span', null, h('strong', null, `${sourceName(g.source)} gap`), ` (${g.kind})`, g.container ? ` in ${g.container}` : '', ': ',
          g.from ? fmtFull(g.from) : 'unknown start', ' to ', g.to ? fmtFull(g.to) : 'unknown end', g.detail ? ` · ${g.detail}` : '')))) : null,
      c.sources && c.sources.length ? h('div', { class: 'chips' }, c.sources.map((x) => {
        const [sst, word] = SOURCE_STATE[x.state] || ['unknown', x.state];
        return h('span', { class: `chip ${sst === 'healthy' ? 'ok' : sst === 'not_connected' ? '' : 'warn'}`,
          title: [x.note, x.capability === 'sampled' ? 'Sampled: each event stands for several' : '', x.capability === 'estimated' ? 'Estimated from Cloudflare\'s samples' : '',
            x.last_success_at ? `Last read ${fmtFull(x.last_success_at)}` : ''].filter(Boolean).join(' · ') },
        `${sourceName(x.source)}${(x.label || x.partition) && x.source !== 'blackbox' ? ` (${x.label || x.partition})` : ''}: ${word}${['sampled', 'estimated'].includes(x.capability) && x.state !== 'disabled' ? `, ${x.capability}` : ''}`);
      })) : null);
  }

  // ---------- Charts ----------

  // nullShades are the trend's buckets with no value: time Tide didn't observe, unknown rather than zero.
  function nullShades(buckets, key, end, label = 'Not observed: before Tide\'s first observation, so unknown, not zero') {
    const out = [];
    for (let i = 0; i < buckets.length; i++) {
      if (buckets[i][key] != null) continue;
      const from = Date.parse(buckets[i].start);
      let j = i;
      while (j + 1 < buckets.length && buckets[j + 1][key] == null) j++;
      out.push({ from, to: j + 1 < buckets.length ? Date.parse(buckets[j + 1].start) : end, kind: 'unknown', label });
      i = j;
    }
    return out;
  }
  // gapShades are the coverage's known gaps.
  const gapShades = (env) => ((env && env.coverage && env.coverage.gaps) || []).filter((g) => g.from && g.to)
    .map((g) => ({ from: Date.parse(g.from), to: Date.parse(g.to), kind: 'gap', label: `${sourceName(g.source)} gap (${g.kind}): data may be missing` }));

  // trendChart draws buckets' counts, with unobserved time and gaps shaded and the previous period dashed.
  function trendChart(env, buckets, range, lines, { previous, height = 220, nullLabel } = {}) {
    if (!buckets || !buckets.length) return h('div', { class: 'empty' }, 'Tide returned no buckets for this range.');
    const series = lines.map(([key, name, color]) => ({ name, color, points: buckets.map((b) => ({ t: Date.parse(b.start), v: b[key] })) }));
    if (previous && previous.length) {
      const [key, name, color] = lines[0];
      series.push({ name: `${name}, previous period`, color, dash: true,
        points: previous.slice(0, buckets.length).map((b) => ({ t: Date.parse(b.start) + range.span, v: b[key] })) });
    }
    let top = niceMax(Math.max(4, ...series.flatMap((se) => se.points.map((p) => (isNum(p.v) ? p.v : 0)))) * 1.1);
    if (top < 20) top = Math.ceil(top / 4) * 4; // quarters stay whole numbers
    const axis = (v) => (v >= 1e4 ? `${(v / 1e3).toFixed(0)}k` : fmtCount(Math.round(v)));
    return [
      lineChart({ height, from: range.from, to: range.to, yMax: top, axis, tipFmt: fmtCount, label: lines.map((l) => l[1]).join(', ') + ' over time',
        series, shades: [...nullShades(buckets, lines[0][0], range.to, nullLabel), ...gapShades(env)] }),
      h('div', { class: 'legend' },
        series.map((se) => h('span', null, h('i', { class: se.dash ? 'dashed' : '', style: { background: se.dash ? null : se.color, borderColor: se.color } }), se.name)),
        nullShades(buckets, lines[0][0], range.to).length ? h('span', null, h('i', { class: 'shade-key unknown' }), 'Not observed') : null,
        gapShades(env).length ? h('span', null, h('i', { class: 'shade-key gap' }), 'Known gap') : null,
        h('span', { class: 'muted' }, `Per ${range.bucket}`)),
    ];
  }

  // bars is a list of labelled counts as bars; "unknown" stays a label of its own.
  function bars(list, { fmt = fmtCount, max: limit = 8, hrefFor } = {}) {
    if (!list || !list.length) return h('div', { class: 'empty' }, 'None in this range.');
    const top = list.slice(0, limit);
    const max = Math.max(1, ...top.map((x) => x.count));
    return h('div', { class: 'bars top-list' }, top.map((x) => h('div', { class: 'top-row' },
      hrefFor ? h('a', { class: 'top-name', href: hrefFor(x), title: x.name }, x.name) : h('span', { class: `top-name ${x.name === 'unknown' ? 'muted' : ''}`, title: x.name }, x.name),
      h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: `${Math.max(2, x.count / max * 100)}%` } })),
      h('span', { class: 'bar-value' }, fmt(x.count)))),
    list.length > limit ? h('div', { class: 'muted small' }, `and ${list.length - limit} more`) : null);
  }

  // ---------- Page frame ----------

  // render draws the Analytics view the address names.
  async function render(ctx) {
    const { params, rest } = ctx;
    const [sub = '', arg = ''] = rest;
    const range = readRange(params);
    const views = { '': viewOverview, journeys: arg ? viewSession : viewJourneys, audience: viewAudience, visitor: viewVisitor,
      agents: arg ? viewAgent : viewAgents, projects: arg ? viewProject : viewProjects, traffic: viewTraffic, acquisition: viewAcquisition,
      events: viewEvents, collection: viewCollection };
    const view = views[sub] || viewOverview;
    const get = reader(ctx.signal, range);
    const vctx = { ...ctx, sub, arg, range, get };
    try {
      await loadNames(get);
      const body = await view(vctx);
      const tb = toolbar(vctx, sub, range);
      crumbs(sub, arg, params);
      return [heading(PAGE, tb.tools), tb.bar, body];
    } catch (err) {
      const tb = toolbar(vctx, sub, range);
      crumbs(sub, arg, params);
      if (err && err.code === 'not_connected') {
        return [heading(PAGE, tb.tools), tb.bar, h('div', { class: 'card panel' }, panelHead('◎', 'Tide isn\'t connected'),
          h('p', null, 'Analytics reads Tide, Spark\'s analytics service. Vista has no address or token for it, so there is nothing to show; ',
            'every other page works as before.'),
          h('p', { class: 'muted' }, err.message))];
      }
      // A refresh that fails keeps the page it had; a first load keeps the views reachable.
      if (ctx.quiet || (err && err.name === 'AbortError')) throw err;
      return [heading(PAGE, tb.tools), tb.bar, h('div', { class: 'error-box', role: 'alert' }, err.message),
        sub !== 'collection' ? h('p', { class: 'note' }, 'Tide\'s own state is under ', h('a', { href: link('collection', params) }, 'Collection'), '.') : null];
    }
  }

  // crumbs shows the view, and the item open in it, after the page in the breadcrumb.
  function crumbs(sub, arg, params) {
    const tabId = sub === 'visitor' ? 'audience' : sub;
    const tab = TABS.find(([id]) => id === tabId);
    if (!sub || !tab) { setCrumb(); return; }
    const parts = [[tab[1], arg || sub === 'visitor' ? link(tabId, params) : null]];
    if (sub === 'visitor') parts.push(['Visitor', null]);
    else if (arg) parts.push([sub === 'projects' ? projectName(arg) : sub === 'agents' ? agentName(arg) : 'Session', null]);
    else if (sub === 'traffic' && params.get('view') === 'operational') parts.push(['Operational', null]);
    setCrumb(...parts);
  }

  let namesAt = 0;
  // loadNames keeps project names and Tide's catalog for labels and filters, refreshed every five minutes.
  async function loadNames(get) {
    if (Date.now() - namesAt < 300e3) return;
    const [r, c] = await Promise.all([soft(get('projects', {}, { noRange: true })), soft(get('catalog', {}, { noRange: true }))]);
    if (r.err) {
      if (r.err.code === 'not_connected') throw r.err;
      return;
    }
    names.clear();
    for (const p of r.value.data) names.set(p.project.id, p.project.name);
    if (c.value) catalog = c.value.data;
    namesAt = Date.now();
  }

  // catalog is Tide's agent catalog, when it could be read: agents, categories, AI services and address lists.
  let catalog = null;
  // catalogAgent is an agent's catalog entry, when the catalog was read.
  const catalogAgent = (id) => (catalog && id ? catalog.agents.find((a) => a.id === id) : null);
  // agentName is an agent's name, or its ID when the catalog doesn't have it.
  const agentName = (id) => (catalogAgent(id) || {}).name || id;
  // agentLink links an agent's own page.
  const agentLink = (params, id, label) => (id ? h('a', { href: link(`agents/${encodeURIComponent(id)}`, params) }, label || agentName(id)) : h('span', { class: 'muted' }, 'unidentified'));
  // words turns an ID's underscores into spaces.
  const words = (x) => String(x || '').replace(/_/g, ' ');
  // categoryName is a category's readable name.
  const categoryName = (id) => (id === 'ai' ? 'AI agents' : words(id));
  // classChip marks a client that isn't a browser: automated with its agent, other or unknown.
  function classChip(params, cls, agent) {
    if (!cls || cls === 'browser') return null;
    if (cls === 'automated') return h('span', { class: 'chip tiny warn', title: 'Declared automated by its User-Agent' }, agent ? agentName(agent) : 'automated');
    return h('span', { class: 'chip tiny', title: cls === 'other' ? 'Neither a browser nor a known bot' : 'No User-Agent to tell' }, CLASS[cls] || cls);
  }

  // toolbar is the views and the range, project and comparison controls.
  function toolbar(ctx, sub, range) {
    const { params } = ctx;
    const tabs = h('nav', { class: 'tabs', 'aria-label': 'Analytics views' }, TABS.map(([id, label]) => h('a', {
      href: link(id, params), 'aria-current': sub === id || (sub === 'visitor' && id === 'audience') ? 'page' : null, 'data-fk': `tab-${id}` }, label)));
    const go = (changes) => {
      const next = { ...Object.fromEntries(params), ...changes };
      for (const k of Object.keys(next)) if (next[k] === '' || next[k] == null) delete next[k];
      const qs = new URLSearchParams(next).toString();
      location.hash = `#/analytics${sub ? `/${sub}` : ''}${ctx.arg ? `/${encodeURIComponent(ctx.arg)}` : ''}${qs ? `?${qs}` : ''}`;
    };
    // checkDates is the chosen days as a range, or what's wrong with them.
    const checkDates = (form) => {
      const f = new FormData(form);
      const a = String(f.get('from') || ''), b = String(f.get('to') || '');
      const from = a ? new Date(`${a}T00:00`) : null, to = b ? new Date(`${b}T00:00`) : null;
      if (!from || !to || isNaN(from) || isNaN(to)) return { problem: 'Choose both dates.' };
      to.setDate(to.getDate() + 1); // the last day is included
      if (to <= from) return { problem: 'The first day must be on or before the last.' };
      if (to - from > 366 * DAY) return { problem: 'Tide answers at most 366 days at once.' };
      return { from, to };
    };
    const showCheck = (form) => {
      const c = checkDates(form);
      form.querySelector('.form-msg').textContent = c.problem || '';
      form.querySelector('button').disabled = !!c.problem;
      form.querySelector('input[name="to"]').setAttribute('aria-invalid', String(!!c.problem));
      return c;
    };
    const dates = h('form', { class: 'range-dates', hidden: range.preset !== 'custom' && !range.problem, novalidate: true,
      oninput: (e) => { e.currentTarget.classList.add('dirty'); showCheck(e.currentTarget); },
      onsubmit: (e) => {
        e.preventDefault();
        const c = showCheck(e.target);
        if (c.problem) return;
        e.target.classList.remove('dirty');
        go({ p: 'custom', from: iso(c.from), to: iso(c.to) });
      } },
    h('label', null, h('span', { class: 'sr-only' }, 'First day'), h('input', { class: 'input', type: 'date', name: 'from', value: localDay(range.from) })),
    h('span', { class: 'muted' }, 'to'),
    h('label', null, h('span', { class: 'sr-only' }, 'Last day'), h('input', { class: 'input', type: 'date', name: 'to', value: localDay(range.to - 1) })),
    h('button', { class: 'btn', type: 'submit' }, 'Show'), h('span', { class: 'form-msg t-degraded', role: 'alert' }, range.problem ? `${range.problem}, so the last 7 days are shown.` : ''));
    const preset = h('select', { class: 'select', 'aria-label': 'Time range', onchange: (e) => {
      if (e.target.value === 'custom') { dates.hidden = false; dates.classList.add('dirty'); dates.querySelector('input').focus(); return; }
      store.set('vista.analytics.range', e.target.value);
      go({ p: e.target.value, from: '', to: '' });
    } }, PRESETS.map(([k, label]) => h('option', { value: k, selected: k === range.preset }, label)));
    const projects = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const project = params.get('project') || '';
    const showProject = ['', 'journeys', 'audience', 'agents', 'traffic', 'acquisition', 'events'].includes(sub) && !(sub === 'journeys' && ctx.arg);
    const projectSel = showProject ? h('select', { class: 'select', 'aria-label': 'Project', onchange: (e) => go({ project: e.target.value, cursor: '' }) },
      h('option', { value: '' }, 'Every project'), projects.map(([id, name]) => h('option', { value: id, selected: id === project }, name)),
      project && !names.has(project) ? h('option', { value: project, selected: true }, project) : null) : null;
    const compare = sub === '' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: params.get('cmp') === '1',
      onchange: (e) => go({ cmp: e.target.checked ? '1' : '' }) }), 'Draw the previous period on the chart') : null;
    const showRange = !['collection', 'visitor'].includes(sub) && !(sub === 'journeys' && ctx.arg);
    const tide = h('a', { class: 'badge blue', href: link('collection', params), title: 'Where these figures come from' }, h('i', { class: 'bdot', 'aria-hidden': 'true' }), 'Tide');
    const more = showRange ? [clientFilters(ctx, sub, go), compare].flat().filter(Boolean) : [];
    return {
      tools: [showRange ? [projectSel, preset] : null, tide],
      bar: h('div', { class: 'a-toolbar' }, tabs, showRange ? dates : null, more.length ? h('div', { class: 'filters' }, more) : null),
    };
  }

  // clientFilters are the client selects a view takes: traffic class, agent, category and verification, as Tide accepts them.
  function clientFilters({ params, arg }, sub, go) {
    const sel = (key, label, options, value = params.get(key) || '') => h('select', { class: 'select', 'aria-label': label,
      onchange: (e) => go({ [key]: e.target.value, cursor: '' }) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)),
    value && !options.some(([v]) => v === value) ? h('option', { value, selected: true }, value) : null);
    const classes = [['', 'Every client'], ...Object.entries(CLASS)];
    const agents = [['', 'Every agent'], ...(catalog ? catalog.agents.slice().sort((a, b) => a.name.localeCompare(b.name)).map((a) => [a.id, a.name]) : [])];
    const verification = [['', 'Any verification'], ['verified', 'Verified'], ['failed', 'Failed verification'], ['unverified', 'Unverified']];
    const categories = [['', 'Every category'], ['ai', 'AI agents'], ...(catalog ? catalog.categories.map((c) => [c.id, words(c.id)]) : [])];
    if (sub === 'audience') {
      const t = params.get('traffic') || '';
      return sel('traffic', 'Clients', [['', 'Browsers'], ['all', 'Every client'], ...classes.slice(2)], t === 'browser' ? '' : t);
    }
    if (sub === 'journeys' && !arg) return [sel('traffic', 'Clients', classes), sel('agent', 'Agent', agents)];
    if (sub === 'traffic' && params.get('view') === 'operational') return null;
    if (sub === 'traffic' || sub === 'events') return [sel('traffic', 'Clients', classes), sel('agent', 'Agent', agents), sel('verification', 'Verification', verification)];
    if (sub === 'agents') return [arg ? null : sel('category', 'Category', categories), sel('verification', 'Verification', verification)];
    return null;
  }
  // clientQuery is the client filters from the address, for a view that takes them all.
  const clientQuery = (params) => ({ traffic: params.get('traffic') || '', agent: params.get('agent') || '', verification: params.get('verification') || '' });

  // localDay is a time's local date for a date field.
  function localDay(t) {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // statTile is a count with a comparison or note under it.
  function statTile(title, ico, value, small, href) {
    return V.tile(title, ico, value, small, null, href);
  }

  // ---------- Overview ----------

  // viewOverview is the Analytics overview: requests, engagement and automated traffic over the range.
  async function viewOverview({ params, range, get }) {
    const project = params.get('project') || '';
    const prevRange = { from: range.from - range.span, to: range.from };
    const [ov, tr, st, prev] = await Promise.all([
      get('overview', { project, bucket: range.bucket }),
      soft(get('transitions', { project })),
      soft(get('status', {}, { noRange: true })),
      params.get('cmp') === '1' ? soft(get('overview', { project, bucket: range.bucket, from: iso(prevRange.from), to: iso(prevRange.to) })) : Promise.resolve(null),
    ]);
    V.setUpdated(ov.generated_at);
    const d = ov.data, en = d.engagement, au = d.automated;
    const access = collected(ov, 'cloudflare_access'), security = collected(ov, 'cloudflare_security');
    const tiles = h('div', { class: 'grid grid-kpis' },
      statTile('Requests', 'network', fmtCount(d.requests.current), changeText(d.requests), link('traffic', params)),
      statTile('Page views, browsers', 'logs', fmtCount(en.page_views.current), changeText(en.page_views)),
      statTile('Visitors, browsers', 'globe', fmtCount(en.visitors.value), visitorsSmall(en.visitors), link('audience', params)),
      statTile('Automated requests', 'target', fmtCount(au.requests.current),
        isNum(au.share_of_requests) ? `${share(au.share_of_requests, 1)} of requests` : changeText(au.requests), link('agents', params)),
      statTile('Server errors at the origin', 'errors', h('span', { class: d.responses_5xx ? 'red' : '' }, fmtCount(d.responses_5xx)),
        `${fmtCount(d.responses_4xx)} client errors (4xx)`, link('events', params, { kind: 'http' })),
      statTile('Sign-ins and security', 'alert', access ? fmtCount(d.auth_decisions) : offValue('Cloudflare Access'),
        security ? `${fmtCount(d.security_events_sampled)} sampled security events` : 'Cloudflare security events: not collected', link('events', params, { kind: 'security' })));
    const trendHost = h('article', { class: 'card panel grid' },
      panelHead('〽', 'Requests over time', h('span', { class: 'muted' }, range.label)),
      trendChart(ov, d.trend, range, [['requests', 'Requests', M.requests], ['automated_requests', 'Automated', M.automated], ['page_views', 'Page views, browsers', M.pages],
        ['visitors', 'Visitors, browsers', M.visitors]], { previous: prev && prev.value ? prev.value.data.trend : null }),
      prev && prev.err ? h('p', { class: 'note t-degraded' }, `The previous period couldn't be read: ${prev.err.message}`) : null);
    const others = h('p', { class: 'note' }, 'Requests count every client at the origin; page views, visitors and sessions count browsers only. ',
      `${plural(d.requests_without_visitor, 'request', 'requests')} had no trusted address, so no visitor; `,
      `${fmtCount(d.requests_excluded)} were excluded (monitor checks, private networks, configured agents, operational-only hosts) and aren't in these figures.`);
    return [
      coverageBox(ov, { what: 'Overview' }),
      tiles,
      trendHost, others,
      h('div', { class: 'grid grid-3' }, engagementCard(params, en), classesCard(d.traffic_classes, d.requests.current), automatedCard(params, au)),
      h('div', { class: 'grid grid-2-1' }, topProjectsCard(params, d.top_projects, d.requests.current), flowCard(params, tr, { compact: true })),
      h('div', { class: 'grid grid-3' },
        h('article', { class: 'card panel' }, panelHead('◎', 'Referrers', h('a', { href: link('acquisition', params) }, 'Acquisition')),
          h('div', { class: 'eyebrow' }, 'From AI products'), aiReferralBars(d.ai_referrals),
          h('div', { class: 'eyebrow section-gap' }, 'Other sites'), bars(d.top_referrers),
          h('p', { class: 'note' }, 'Browser sessions that arrived from a link, by the referrer they sent.')),
        edgeBriefCard(params, ov, d.edge),
        h('article', { class: 'card panel' }, panelHead('⚠', 'Failures at the origin', h('a', { href: link('traffic', params) }, 'Failing endpoints')),
          trendChart(ov, d.trend, range, [['responses_5xx', 'Server errors', M.e5], ['responses_4xx', 'Client errors', M.e4]], { height: 150 })),
        sourceHealthCard(params, ov, st)),
    ];
  }

  // visitorsSmall says whether a visitor count is visitors or visitor-windows.
  const visitorsSmall = (vc) => (vc.unit === 'visitor_windows'
    ? h('span', { title: 'The range spans several 90-day windows; one person is a different visitor in each, so these are visitor-windows' }, `visitor-windows across ${vc.windows.length} windows`)
    : 'distinct visitors');

  // engagementCard is browser engagement, with page views from other clients counted apart.
  function engagementCard(params, en) {
    return h('article', { class: 'card panel' }, panelHead('⌁', 'Browser engagement', h('a', { href: link('journeys', params, { traffic: 'browser' }) }, 'Journeys')),
      kv('Sessions started', h('span', null, fmtCount(en.sessions_started.current), ' ', changeText(en.sessions_started))),
      kv('Pages per session', isNum(en.page_views_per_session) ? en.page_views_per_session.toFixed(1) : h('span', { class: 'muted' }, 'No sessions')),
      kv('Single-page sessions', isNum(en.single_page_session_ratio) ? fmtPct(en.single_page_session_ratio * 100, 0) : h('span', { class: 'muted' }, 'No sessions')),
      kv('Median session', isNum(en.median_session_duration_s) ? fmtSeconds(en.median_session_duration_s) : h('span', { class: 'muted' }, 'No sessions')),
      kv('Unclassified page views', h('span', { title: 'HTML pages fetched by other or unknown clients: not counted as browser page views' }, fmtCount(en.unclassified_page_views))),
      h('p', { class: 'note' }, 'Browsers only: what a User-Agent declares a browser. Page views from clients Tide couldn\'t classify are counted apart, never as engagement.'));
  }

  // classesCard splits requests by client class: the four add up to the requests.
  function classesCard(c, total) {
    const list = Object.keys(CLASS).map((k) => ({ name: CLASS[k], count: c[k] }));
    return h('article', { class: 'card panel' }, panelHead('▣', 'Requests by client'),
      total ? bars(list, { fmt: (n) => `${fmtCount(n)} · ${share(n, total)}` }) : h('div', { class: 'empty' }, 'No requests in this range.'),
      h('p', { class: 'note' }, 'From the User-Agent each request declared. Automated clients name themselves; other clients are neither browsers nor known bots; unknown requests logged no User-Agent.'));
  }

  // automatedCard is the busiest agents and their requests by verification: every category, as the Automated view has them.
  function automatedCard(params, au) {
    // Tide before v0.1.3 sends no unverified count: it shows as unknown, never as zero.
    const unv = isNum(au.unverified_requests) ? au.unverified_requests : null;
    const v = [['Verified', au.verified_requests, 't-healthy', 'verified'], ['Failed verification', au.failed_verification_requests, au.failed_verification_requests ? 't-degraded' : '', 'failed'],
      ['Unverified', unv, '', 'unverified'], ['Unidentified bots', au.unidentified_requests, '']];
    return h('article', { class: 'card panel' }, panelHead('◇', 'Automated agents', h('a', { href: link('agents', params) }, 'Automated')),
      au.top_agents.length ? bars(au.top_agents.map((a) => ({ name: a.name, count: a.requests, id: a.id })), { max: 6, hrefFor: (x) => link(`agents/${encodeURIComponent(x.id)}`, params) })
        : h('div', { class: 'empty' }, 'No named agent in this range.'),
      h('div', { class: 'section-gap' }, v.map(([label, n, cls, key]) => kv(key ? h('a', { href: link('agents', params, { verification: key }) }, label) : label,
        h('span', { class: cls }, num(n, 'This version of Tide doesn\'t report it; the Automated view has it'))))),
      unv == null ? h('p', { class: 'note' }, 'This version of Tide doesn\'t report unverified requests here; the Automated view has them.') : null,
      h('p', { class: 'note' }, `${plural(au.agents, 'named agent', 'named agents')}. An agent is named by its User-Agent, which anyone can copy; verified means its address is on the operator's published list.`));
  }

  // aiReferralBars is browser sessions that came from an AI product's link.
  const aiReferralBars = (list) => (list && list.length ? bars(list.map((x) => ({ name: x.name, count: x.sessions })), { max: 5 })
    : h('div', { class: 'muted small' }, 'None in this range.'));

  // edgeBriefCard is Cloudflare's estimate for the same hosts, never added to the origin's counts.
  function edgeBriefCard(params, env, e) {
    const head = panelHead('☁', 'At the edge', h('a', { href: link('traffic', params) }, 'Traffic'));
    if (!e) {
      return h('article', { class: 'card panel' }, head, h('div', { class: 'all-clear off' }, h('i', { class: 'dot not_connected' }),
        collected(env, 'cloudflare_edge') ? 'No edge estimate covers this range.' : 'Not collected: Tide\'s edge source is off, so edge figures are unknown here, not zero.'));
    }
    return h('article', { class: 'card panel' }, head,
      kv('Estimated requests', `≈ ${fmtCount(e.estimated_requests)}`), kv('Served from cache', `≈ ${fmtCount(e.served_from_cache)}`),
      kv('Automated', `≈ ${fmtCount(e.automated_requests)} · ${fmtCount(e.ai_requests)} AI`), kv('Bytes sent', `≈ ${fmtBytes(e.estimated_bytes)}`),
      kv('Excluded', `≈ ${fmtCount(e.excluded_requests)}`),
      h('p', { class: 'note' }, 'Estimated from Cloudflare\'s samples, cached answers included. Edge and origin count different things and are never added together. ',
        'Every host\'s unfiltered traffic is under ', h('a', { href: link('traffic', params, { view: 'operational' }) }, 'Traffic › Operational'), '.'));
  }

  // topProjectsCard ranks the projects, each linking to its own Analytics page.
  function topProjectsCard(params, list, total) {
    const wrap = h('div', { class: 'scroll-x' });
    const cols = [
      { key: 'name', label: 'Project', sort: (p) => p.name, cell: (p) => h('td', { class: 'name-cell' }, h('a', { href: link(`projects/${encodeURIComponent(p.id)}`, params) }, p.name)) },
      { key: 'requests', label: 'Requests', num: true, sort: (p) => p.requests, cell: (p) => h('td', { class: 'num' }, fmtCount(p.requests),
        total ? h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.max(1, p.requests / total * 100)}%` } })) : null) },
      { key: 'auto', label: 'Automated', num: true, sort: (p) => p.automated_requests, cell: (p) => h('td', { class: 'num' }, fmtCount(p.automated_requests)) },
      { key: 'pv', label: 'Page views', num: true, title: 'Browsers only', sort: (p) => p.page_views, cell: (p) => h('td', { class: 'num' }, fmtCount(p.page_views)) },
      { key: 'visitors', label: 'Visitors', num: true, title: 'Browsers only', sort: (p) => p.visitors, cell: (p) => h('td', { class: 'num' }, fmtCount(p.visitors)) },
      { key: 'sessions', label: 'Sessions', num: true, title: 'Browsers only', sort: (p) => p.sessions_started, cell: (p) => h('td', { class: 'num' },
        h('a', { href: link('journeys', params, { project: p.id, traffic: 'browser' }) }, fmtCount(p.sessions_started))) },
      { key: 'e5', label: '5xx', num: true, title: 'Server errors', sort: (p) => p.responses_5xx, cell: (p) => h('td', { class: `num ${p.responses_5xx ? 'red' : ''}` }, fmtCount(p.responses_5xx)) },
    ];
    const draw = () => put(wrap, h('table', { class: 'table' }, h('thead', null, sortHeader('a-top', cols, draw)),
      h('tbody', null, sortRows('a-top', list, cols).map((p) => h('tr', null, cols.map((c) => c.cell(p)))))));
    if (list.length) draw();
    return h('article', { class: 'card panel' }, panelHead('◇', 'Projects', h('a', { href: link('projects', params) }, 'All projects')),
      list.length ? wrap : h('div', { class: 'empty' }, 'No project had requests in this range.'),
      list.length ? h('p', { class: 'note' }, 'Page views, visitors and sessions count browsers only.') : null);
  }

  // flowCard is the moves between projects, observed versus inferred.
  function flowCard(params, tr, { compact = false } = {}) {
    const head = panelHead('⇅', 'Between projects', compact ? h('a', { href: link('acquisition', params) }, 'Acquisition') : null);
    if (!tr) return null;
    if (tr.err) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, tr.err.message));
    const flows = tr.value.data.flows;
    if (!flows.length) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, 'No session moved between projects in this range.'));
    const list = flows.slice(0, compact ? 6 : 50);
    const max = Math.max(...list.map((f) => f.total));
    return h('article', { class: 'card panel' }, head,
      h('div', { class: 'flow-list' }, list.map((f) => h('div', { class: 'flow-row' },
        h('span', { class: 'flow-names' }, projectLink(params, f.from_project), h('span', { class: 'muted' }, ' → '), projectLink(params, f.to_project)),
        h('div', { class: 'flow-bar', title: `${fmtCount(f.observed_referrer)} with an observed referrer, ${fmtCount(f.inferred_chronology)} inferred from timing` },
          h('span', { class: 'obs', style: { width: `${f.observed_referrer / max * 100}%` } }), h('span', { class: 'inf', style: { width: `${f.inferred_chronology / max * 100}%` } })),
        h('span', { class: 'bar-value' }, fmtCount(f.total))))),
      h('div', { class: 'legend' }, h('span', null, h('i', { class: 'obs-key' }), 'Observed referrer'), h('span', null, h('i', { class: 'inf-key' }), 'Inferred from timing')));
  }

  // sourceHealthCard is what Tide's answer rests on, and what needs attention in Tide.
  function sourceHealthCard(params, env, st) {
    const status = st && st.value ? st.value.data : null;
    return h('article', { class: 'card panel' }, panelHead('◉', 'Collection', h('a', { href: link('collection', params) }, 'Details')),
      (env.coverage.sources || []).map((x) => {
        const [sst, word] = SOURCE_STATE[x.state] || ['unknown', x.state];
        return h('div', { class: 'list-row' }, h('div', { class: 'list-main' }, h('strong', null, sourceName(x.source)),
          (x.label || x.partition) && x.source !== 'blackbox' ? h('span', { class: 'muted' }, ` ${x.label || x.partition}`) : null,
          h('small', null, x.note || '', x.newest_event_at ? ` · newest event ${ago(x.newest_event_at)}` : '')), badge(sst, word));
      }),
      status ? (status.attention.length
        ? h('div', { class: 'section' }, attnRows(status.attention))
        : h('div', { class: 'all-clear' }, h('i', { class: 'dot healthy' }), 'Tide reports nothing needing attention.'))
        : h('p', { class: 'note' }, st && st.err ? `Tide's status couldn't be read: ${st.err.message}` : ''));
  }

  // ---------- Journeys ----------

  // pager loads a list page by page; after the first extra page the view stops refreshing itself.
  function pager(first, loadMore, drawRows, { noun = 'items', into = 'tbody' } = {}) {
    const body = into === 'tbody' ? h('tbody') : h('div', { class: into });
    const box = h('div');
    const foot = h('div', { class: 'pager' });
    let count = 0;
    const seen = new Set();
    const take = (page) => {
      // Pages are read live, so an item can move between pages: show each once.
      const fresh = page.items.filter((x) => !seen.has(x.id));
      for (const x of fresh) seen.add(x.id);
      count += fresh.length;
      body.append(...fresh.map(drawRows));
      put(foot, page.next_cursor ? h('button', { class: 'btn', type: 'button', 'data-fk': 'more', onclick: async (e) => {
        e.target.disabled = true;
        box.classList.add('paged'); // keep what's loaded: refreshes wait while it's open
        try {
          take(await loadMore(page.next_cursor));
        } catch (err) {
          if (err.name !== 'AbortError') put(foot, h('div', { class: 'error-box' }, err.message));
        }
      } }, `Load more ${noun}`) : h('span', { class: 'muted' }, count ? `${plural(count, noun.replace(/s$/, ''), noun)}; that's all.` : ''));
    };
    take(first);
    return { body, box, foot, empty: count === 0 };
  }

  // viewJourneys lists sessions, newest first, with their paths.
  async function viewJourneys({ params, range, get }) {
    const project = params.get('project') || '', visitor = params.get('visitor') || '';
    const traffic = params.get('traffic') || '', agent = params.get('agent') || '';
    const env = await get('sessions', { project, visitor, traffic, agent, limit: 50 });
    V.setUpdated(env.generated_at);
    const row = (x) => h('tr', null,
      h('td', { class: 'mono', title: fmtFull(x.started_at) }, h('a', { href: sessionHref(params, x.id, x.visitor_id, x.started_at), 'data-fk': x.id }, fmtTime(x.started_at))),
      h('td', null, visitorLink(x.visitor_id, x.visitor_label), classChip(params, x.traffic_class, x.agent), automationChip(x.automation),
        x.returning ? h('span', { class: 'chip tiny', title: 'This visitor had an earlier session in the same 90-day window' }, 'returning') : null),
      h('td', { class: 'wrap' }, h('span', { class: 'mono-ish' }, pageText(x.entry)), x.exit && pageText(x.exit) !== pageText(x.entry) ? [h('span', { class: 'muted' }, ' → '), h('span', { class: 'mono-ish' }, pageText(x.exit))] : null),
      h('td', null, x.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])),
      h('td', { class: 'num' }, fmtCount(x.page_views)), h('td', { class: 'num' }, fmtCount(x.events)),
      h('td', { class: 'num' }, fmtSeconds(x.observed_duration_s)),
      h('td', { class: 'muted clip', title: x.referrer || 'No referrer: direct or unknown' }, x.referrer ? hostOf(x.referrer) : 'direct or unknown',
        x.referrer_ai_service ? h('span', { class: 'chip tiny ok', title: 'A link from an AI product' }, 'AI') : null));
    const list = pager(env.data, (cursor) => get('sessions', { project, visitor, traffic, agent, limit: 50, cursor }).then((e) => e.data), row, { noun: 'sessions' });
    list.box.append(h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Started', 'Visitor', 'Entry → exit', 'Projects', 'Pages', 'Events', 'Duration', 'Referrer'].map((t, i) => h('th', { class: i >= 4 && i <= 6 ? 'num' : '' }, t)))),
      list.body)), list.foot);
    return [
      coverageBox(env, { what: 'Sessions' }),
      visitor ? h('div', { class: 'filters' }, h('span', { class: 'fchip on' }, 'Only ', visitorLink(visitor), h('a', { href: link('journeys', params, {}), 'aria-label': 'Show every visitor', class: 'chip-x' }, '×'))) : null,
      h('article', { class: 'card panel' }, panelHead('⌁', 'Sessions that started in the range', h('span', { class: 'muted' }, 'Newest first')),
        list.empty ? h('div', { class: 'empty' }, 'No session started in this range.') : list.box,
        h('p', { class: 'note' }, 'Every client\'s sessions unless a client is chosen above; automated ones are marked with their agent. ',
          'A session continues within 15 minutes of activity, and up to 60 with evidence. A late event can change a session, so its address may stop working; Vista then looks it up again.')),
    ];
  }

  // hostOf is a referrer's host, shown instead of its whole address.
  function hostOf(u) {
    try { return new URL(u).host || u; } catch { return u; }
  }

  // viewSession is one session's path through the pages and its events in order.
  async function viewSession({ params, arg, get }) {
    let env, moved = null;
    try {
      env = await get(`sessions/${encodeURIComponent(arg)}`, {}, { noRange: true });
    } catch (err) {
      if (err.status !== 404) throw err;
      // The ID changed after a late event: find the session that covers the remembered time, as Tide's README says.
      const visitor = params.get('visitor'), at = Date.parse(params.get('at') || '');
      if (!visitor || !isNum(at)) return [h('div', { class: 'error-box' }, err.message)];
      const near = await get('sessions', { visitor, from: iso(at - 3600e3), to: iso(at + 3600e3), limit: 50 }, { noRange: true });
      const match = near.data.items.find((x) => Date.parse(x.started_at) <= at && at <= Date.parse(x.ended_at))
        || near.data.items.find((x) => Math.abs(Date.parse(x.started_at) - at) < 60e3);
      if (!match) {
        return [h('div', { class: 'card panel' }, panelHead('⌁', 'This session is gone'),
          h('p', null, 'Tide no longer has it: it was merged into another, re-derived or deleted.'),
          h('div', { class: 'quick-links' }, h('a', { class: 'btn', href: link('journeys', params, { visitor }) }, 'This visitor\'s sessions'),
            h('a', { class: 'btn', href: visitorHref(visitor) }, 'The visitor')))];
      }
      moved = arg;
      history.replaceState(null, '', sessionHref(params, match.id, match.visitor_id, match.started_at));
      env = await get(`sessions/${encodeURIComponent(match.id)}`, {}, { noRange: true });
    }
    V.setUpdated(env.generated_at);
    const d = env.data, x = d.session;
    return [
      moved ? h('div', { class: 'banner degraded', role: 'status' }, h('span', { class: 'banner-ico' }, icon('alert', 18)),
        h('div', { class: 'banner-body' }, 'A late event changed this session\'s ID; this is the session that now covers the same time.')) : null,
      coverageBox(env, { what: 'This session' }),
      h('article', { class: 'card panel summary' },
        panelHead('⌁', h('span', null, 'Session of ', visitorLink(x.visitor_id, x.visitor_label)), x.returning ? h('span', { class: 'pill' }, 'Returning visitor') : null),
        h('div', { class: 'kv-grid' },
          kv('Started', fmtFull(x.started_at)), kv('Ended', fmtFull(x.ended_at)), kv('Observed for', fmtSeconds(x.observed_duration_s)),
          kv('Page views', fmtCount(x.page_views)), kv('Events', fmtCount(x.events)),
          kv('Client', h('span', null, x.traffic_class === 'automated' ? ['Automated: ', agentLink(params, x.agent)] : CLASS[x.traffic_class] || x.traffic_class, automationChip(x.automation))),
          kv('Came from', x.referrer ? h('span', { class: 'mono-ish', title: x.referrer }, x.referrer,
            x.referrer_ai_service ? h('span', { class: 'chip tiny ok' }, aiServiceName(x.referrer_ai_service)) : null) : h('span', { class: 'muted' }, 'Direct or unknown')),
          kv('Entry', pageText(x.entry)), kv('Exit', pageText(x.exit)),
          kv('Projects', h('span', null, x.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])))),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: visitorHref(x.visitor_id) }, icon('globe', 15), 'Visitor'),
          h('a', { class: 'btn', href: link('journeys', params, { visitor: x.visitor_id }) }, icon('pulse', 15), 'Their sessions'),
          h('a', { class: 'btn', href: link('events', params, { session: x.id, p: 'custom',
            from: iso(Date.parse(x.started_at) - 60e3), to: iso(Date.parse(x.ended_at) + 60e3) }) }, icon('logs', 15), 'Events'))),
      h('article', { class: 'card panel grid' }, panelHead('⇅', 'Path through the pages'), journeyFlow(d),
        h('div', { class: 'legend' }, h('span', null, h('i', { class: 'line-key' }), 'Observed referrer'), h('span', null, h('i', { class: 'line-key dashed' }), 'Inferred from timing'))),
      h('article', { class: 'card panel' }, panelHead('▤', 'Timeline', h('span', { class: 'muted' }, `${plural(d.timeline.length, 'event', 'events')}, oldest first`)),
        timeline(params, d.timeline),
        h('p', { class: 'note' }, 'Repeated requests in a row are grouped; open a group or an event for its detail and its line in Blackbox while Blackbox still keeps it (30 days).')),
    ];
  }

  // journeyFlow draws the session's pages in order, linked by how each move is known.
  function journeyFlow(d) {
    const nodes = [];
    const edges = [];
    if (d.transitions.length) {
      nodes.push(d.transitions[0].from);
      for (const t of d.transitions) { edges.push(t.evidence); nodes.push(t.to); }
    } else if (d.session.entry) {
      nodes.push(d.session.entry);
    }
    if (!nodes.length) return h('div', { class: 'empty' }, 'No page views in this session.');
    const projects = [...new Set(nodes.map((n) => n.project || ''))];
    const color = (n) => PALETTE[projects.indexOf(n.project || '') % PALETTE.length];
    const cols = Math.min(4, nodes.length), nw = 196, nh = 52, gx = 56, gy = 44;
    const W = cols * nw + (cols - 1) * gx + 8, rows = Math.ceil(nodes.length / cols), H = rows * nh + (rows - 1) * gy + 8;
    const pos = (i) => {
      const r = Math.floor(i / cols), c = r % 2 ? cols - 1 - (i % cols) : i % cols; // snake, so each move stays short
      return { x: 4 + c * (nw + gx), y: 4 + r * (nh + gy) };
    };
    const svg = s('svg', { class: 'journey', viewBox: `0 0 ${W} ${H}`, role: 'img',
      'aria-label': `Pages in order: ${nodes.map(pageText).join(', then ')}` },
    s('defs', null, s('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#9fc6ea' }))));
    edges.forEach((ev, i) => {
      const a = pos(i), b = pos(i + 1);
      let d1;
      if (a.y === b.y) {
        const ltr = b.x > a.x;
        d1 = `M${ltr ? a.x + nw : a.x},${a.y + nh / 2} L${ltr ? b.x - 2 : b.x + nw + 2},${b.y + nh / 2}`;
      } else {
        d1 = `M${a.x + nw / 2},${a.y + nh} L${b.x + nw / 2},${b.y - 2}`;
      }
      const observed = ev === 'observed_referrer';
      svg.append(s('path', { d: d1, stroke: '#9fc6ea', 'stroke-width': 1.6, fill: 'none', 'stroke-dasharray': observed ? null : '5 4', 'marker-end': 'url(#arrow)' },
        s('title', null, observed ? 'Observed: the next page named this one as its referrer' : 'Inferred: next in time, without a referrer')));
    });
    nodes.forEach((n, i) => {
      const { x, y } = pos(i);
      const full = pageText(n);
      const short = full.length > 30 ? `${full.slice(0, 29)}…` : full;
      svg.append(s('g', null, s('title', null, `${i + 1}. ${projectName(n.project)}: ${full}`),
        s('rect', { x, y, width: nw, height: nh, rx: 7, fill: '#102239', stroke: color(n), 'stroke-width': 1.4 }),
        s('text', { x: x + 10, y: y + 19, fill: color(n), 'font-size': 11 }, `${i + 1}. ${projectName(n.project)}`),
        s('text', { x: x + 10, y: y + 37, fill: '#e7effa', 'font-size': 12 }, short)));
    });
    return h('div', { class: 'journey-wrap', style: { maxWidth: `${W}px` } }, svg);
  }

  // groupKey is what makes consecutive events "the same" for grouping.
  const groupKey = (e) => [e.kind, e.method, e.host, e.path, e.status, e.event, e.action, e.page_view].join('|');

  // timeline lists a session's events oldest first, grouping repeats.
  function timeline(params, events) {
    const groups = [];
    for (const e of events) {
      const last = groups[groups.length - 1];
      if (last && groupKey(last[0]) === groupKey(e)) last.push(e);
      else groups.push([e]);
    }
    return h('div', { class: 'timeline' }, groups.map((g) => (g.length === 1 ? eventRow(params, g[0], { inSession: true }) : groupRow(params, g))));
  }

  // groupRow is a run of the same request, opening to each one.
  function groupRow(params, g) {
    const more = h('div', { class: 'ev-more group-items', hidden: true });
    const btn = h('button', { class: 'ev-line', type: 'button', 'aria-expanded': 'false', 'data-fk': `g-${g[0].id}`, onclick: () => {
      more.hidden = !more.hidden;
      btn.setAttribute('aria-expanded', String(!more.hidden));
      if (!more.hidden && !more.childNodes.length) more.append(...g.map((e) => eventRow(params, e, { inSession: true })));
    } },
    h('span', { class: 'ev-time', title: `${fmtFull(g[0].time)} to ${fmtFull(g[g.length - 1].time)}` }, clock(g[0].time)),
    kindTag(g[0]), h('span', { class: 'ev-what' }, h('span', { class: 'count-pill' }, `×${g.length}`), ' ', whatText(g[0])),
    statusText(g[0]), h('span', { class: 'ev-where muted' }, projectName(g[0].project)));
    return h('div', { class: 'ev' }, btn, more);
  }

  // clock is a time of day with seconds.
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const KIND = { http: 'Request', auth: 'Sign-in', security: 'Security', custom: 'Event' };
  // kindTag is an event's kind as a tag.
  const kindTag = (e) => h('span', { class: `kind k-${e.kind}` }, KIND[e.kind] || e.kind);
  // whatText says what an event was.
  function whatText(e) {
    if (e.kind === 'http') return [h('span', { class: 'muted' }, e.method || ''), ' ', h('span', { class: 'mono-ish' }, `${e.host || ''}${e.path || ''}`),
      e.page_view ? h('span', { class: 'chip tiny ok', title: e.client.traffic_class === 'browser' ? 'Counted as a browser page view' : 'An HTML page, fetched by a client that isn\'t a browser' },
        e.client.traffic_class === 'browser' ? 'page view' : 'page') : null, classChip(null, e.client.traffic_class, e.client.agent || e.client.agent_token),
      e.static ? h('span', { class: 'chip tiny' }, 'asset') : null, e.background ? h('span', { class: 'chip tiny' }, 'background') : null];
    if (e.kind === 'auth') return [`Access sign-in ${e.auth_allowed == null ? '' : e.auth_allowed ? 'allowed' : 'denied'}`, e.host ? h('span', { class: 'muted' }, ` · ${e.host}${e.path || ''}`) : null];
    if (e.kind === 'security') return [`${(e.security_action || 'security action').replace(/_/g, ' ')}`, e.host ? h('span', { class: 'muted' }, ` · ${e.host}${e.path || ''}`) : null,
      e.sampled ? h('span', { class: 'chip tiny warn', title: 'Sampled: this event stands for several' }, e.sample_interval ? `sampled, 1 in ${e.sample_interval}` : 'sampled') : null];
    return [h('span', { class: 'mono-ish' }, [e.event, e.action].filter(Boolean).join(' · ') || 'custom event')];
  }
  // statusText is a request's status, colored by class.
  const statusText = (e) => h('span', { class: `ev-status ${e.status >= 500 ? 'red' : e.status >= 400 ? 'yellow' : 'muted'}` }, e.status != null ? String(e.status) : '');

  // eventRow is one event, opening to its detail.
  function eventRow(params, e, { inSession = false } = {}) {
    const more = h('div', { class: 'ev-more', hidden: true });
    const btn = h('button', { class: 'ev-line', type: 'button', 'aria-expanded': 'false', 'data-fk': `e-${e.id}`, onclick: () => {
      more.hidden = !more.hidden;
      btn.setAttribute('aria-expanded', String(!more.hidden));
      if (!more.hidden && !more.childNodes.length) V.add(more, [eventDetail(params, e, inSession)]);
    } },
    h('span', { class: 'ev-time', title: fmtFull(e.time) }, inSession ? clock(e.time) : fmtTime(e.time)),
    kindTag(e), h('span', { class: 'ev-what' }, whatText(e),
      inSession && e.referrer_evidence === 'observed_referrer' ? h('span', { class: 'chip tiny ok', title: e.referrer || '' }, 'from referrer') : null,
      inSession && e.referrer_evidence === 'inferred_chronology' ? h('span', { class: 'chip tiny', title: 'Linked by time, no referrer' }, 'inferred') : null),
    statusText(e),
    h('span', { class: 'ev-where muted' }, inSession ? projectName(e.project) : (e.visitor_label || 'no visitor')));
    return h('div', { class: 'ev' }, btn, more);
  }

  // eventDetail is an event's fields, its links and its source records.
  function eventDetail(params, e, inSession) {
    const refs = (e.refs || []).map((r) => {
      if (r.source === 'blackbox' && r.blackbox_id != null) {
        return r.likely_retained === false
          ? h('div', { class: 'muted' }, `Blackbox line ${r.blackbox_id}: likely past Blackbox's 30 days, so no longer kept.`)
          : h('div', null, h('a', { href: V.hashFor('logs', { around: r.blackbox_id }) }, `Blackbox line ${r.blackbox_id} in context`));
      }
      return h('div', { class: 'muted' }, `${sourceName(r.source)}: no record Vista can open`);
    });
    let attrs = '';
    if (e.attributes != null) { try { attrs = JSON.stringify(e.attributes, null, 2); } catch { attrs = String(e.attributes); } }
    return [
      kv('Time', `${fmtFull(e.time)} · ${e.time} UTC`),
      !inSession ? kv('Visitor', visitorLink(e.visitor_id, e.visitor_label)) : null,
      !inSession && e.session_id ? kv('Session', h('a', { href: sessionHref(params, e.session_id, e.visitor_id, e.time) }, 'Open the session')) : null,
      kv('Project', h('span', null, projectLink(params, e.project), e.service ? h('span', { class: 'muted' }, ` / ${e.service}`) : null)),
      e.referrer ? kv('Referrer', h('span', { class: 'mono-ish' }, e.referrer, e.referrer_evidence ? h('span', { class: 'muted' }, ` (${words(e.referrer_evidence)})`) : null,
        e.referrer_ai_service ? h('span', { class: 'chip tiny ok' }, aiServiceName(e.referrer_ai_service)) : null)) : null,
      e.kind === 'http' ? kv('Answer', [e.status != null ? `${e.status}` : '—', isNum(e.origin_duration_ms) ? ` · ${e.origin_duration_ms} ms at the origin` : '',
        e.content_type ? ` · ${e.content_type}` : ''].join('')) : null,
      e.page_view ? kv('Page because', words(e.page_view_basis || 'unknown')) : null,
      e.kind === 'http' ? kv('Client', clientDetail(params, e.client)) : null,
      kv('Seen by', (e.sources || []).map(sourceName).join(' and ') || 'unknown'),
      kv('Address trust', words(e.ip_trust)),
      e.excluded ? kv('Excluded', e.excluded) : null,
      e.sampled ? kv('Sampled', e.sample_interval ? `Each sampled event stands for ${e.sample_interval}` : 'Yes') : null,
      h('div', { class: 'log-actions' }, refs),
      attrs ? h('pre', null, attrs) : null,
    ];
  }

  // clientDetail is what an event's User-Agent declared, and whether its agent was verified.
  function clientDetail(params, c) {
    const what = c.traffic_class === 'automated'
      ? [c.agent ? agentLink(params, c.agent) : h('span', null, c.agent_token || 'an unnamed bot'), c.agent_category ? h('span', { class: 'muted' }, ` · ${words(c.agent_category)}`) : null]
      : [CLASS[c.traffic_class] || c.traffic_class, [c.browser, c.os].some(Boolean) ? h('span', { class: 'muted' }, ` · ${[c.browser, c.os].filter(Boolean).join(' · ')}`) : null];
    return h('span', null, what, automationChip(c.automation), c.verification ? h('span', { class: `chip tiny ${c.verification === 'verified' ? 'ok' : c.verification === 'failed' ? 'warn' : ''}` }, VERIFY[c.verification] || c.verification) : null,
      h('span', { class: 'muted' }, ` (${(BASIS[c.basis] || c.basis).toLowerCase()})`));
  }
  // AUTOMATION is why Tide counts a client as automated though its User-Agent doesn't say so.
  const AUTOMATION = { probe: ['Probed for files', 'it asked for files sites commonly expose by mistake, as scanners do'],
    rapid: ['Too fast for a person', 'its requests came faster than a person browses'] };
  // automationChip marks a client Tide counts as undeclared automation.
  function automationChip(a) {
    if (!a) return null;
    const [label, why] = AUTOMATION[a] || [words(a), 'Tide inferred it'];
    return h('span', { class: 'chip tiny warn', title: `Undeclared automation: ${why}` }, label);
  }
  // aiServiceName is an AI product's name from the catalog.
  const aiServiceName = (id) => ((catalog && catalog.ai_services.find((x) => x.id === id)) || {}).name || id;

  // ---------- Audience and visitors ----------

  // viewAudience is who visited: visitor counts, coarse client details and the visitors active in the range.
  async function viewAudience({ params, get }) {
    const project = params.get('project') || '';
    const chosen = params.get('traffic') || 'browser';
    const traffic = chosen === 'all' ? '' : chosen;
    const [ov, tr, env] = await Promise.all([get('overview', { project }), soft(get('traffic', { project, traffic: 'browser' })), get('visitors', { project, traffic, limit: 50 })]);
    V.setUpdated(env.generated_at);
    const en = ov.data.engagement, vc = en.visitors;
    const a = tr.value ? tr.value.data.audience : null;
    const row = (v) => h('tr', null,
      h('td', null, visitorLink(v.id, v.label), v.sessions > 1 ? h('span', { class: 'chip tiny', title: 'More than one session in this 90-day window' }, 'returning') : null),
      h('td', { class: 'num', title: fmtFull(v.first_seen) }, fmtTime(v.first_seen)),
      h('td', { class: 'num', title: fmtFull(v.last_seen) }, ago(v.last_seen)),
      h('td', { class: 'num' }, h('a', { href: link('journeys', params, { visitor: v.id }) }, fmtCount(v.sessions))),
      h('td', { class: 'num' }, fmtCount(v.page_views)), h('td', { class: 'num' }, fmtCount(v.events)),
      h('td', null, v.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])),
      h('td', { class: 'muted' }, clientText(v), v.agents.map((id) => h('span', { class: 'chip tiny warn' }, agentName(id)))));
    const list = pager(env.data, (cursor) => get('visitors', { project, traffic, limit: 50, cursor }).then((e) => e.data), row, { noun: 'visitors' });
    list.box.append(h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Visitor', 'First seen', 'Last seen', 'Sessions', 'Page views', 'Events', 'Projects', 'Client'].map((t, i) => h('th', { class: i >= 1 && i <= 5 ? 'num' : '' }, t)))),
      list.body)), list.foot);
    const who = chosen === 'all' ? 'Every client' : CLASS[chosen] || chosen;
    return [
      coverageBox(env, { what: 'Visitors' }),
      h('div', { class: 'grid grid-auto' },
        statTile(vc.unit === 'visitor_windows' ? 'Visitor-windows, browsers' : 'Visitors, browsers', 'globe', fmtCount(vc.value),
          vc.unit === 'visitor_windows' ? `across ${vc.windows.length} 90-day windows` : 'in one 90-day window'),
        statTile('Sessions started, browsers', 'pulse', fmtCount(en.sessions_started.current), changeText(en.sessions_started), link('journeys', params, { traffic: 'browser' })),
        statTile('Unclassified page views', 'logs', fmtCount(en.unclassified_page_views), 'From clients that aren\'t browsers or known bots'),
        statTile('Requests without a visitor', 'network', fmtCount(ov.data.requests_without_visitor), 'No trusted address')),
      h('article', { class: 'card panel' }, panelHead('◎', 'What a visitor is'),
        h('p', null, 'A visitor is one client address within one fixed 90-day window, under an opaque label: not a verified person. ',
          'Shared addresses, VPNs and NAT join people; one person on two networks is two visitors. IDs never link across windows, ',
          'so a range spanning windows counts visitor-windows. The counts above are browsers only; automated agents are under ',
          h('a', { href: link('agents', params) }, 'Automated'), '.'),
        vc.windows.length ? h('div', { class: 'chips' }, vc.windows.map((w) => h('span', { class: 'chip', title: `${fmtFull(w.window_start)} to ${fmtFull(w.window_end)}` },
          `Window ${w.window}: ${fmtCount(w.visitors)} visitors, ends ${new Date(w.window_end).toLocaleDateString()}`))) : null),
      a ? h('div', { class: 'grid grid-auto' },
        h('article', { class: 'card panel' }, panelHead('◎', 'Browsers'), bars(a.browsers)),
        h('article', { class: 'card panel' }, panelHead('▣', 'Operating systems'), bars(a.operating_systems)),
        h('article', { class: 'card panel' }, panelHead('◎', 'Countries'), bars(a.countries),
          h('p', { class: 'note' }, 'Only when Cloudflare gives it; otherwise unknown.')),
        h('p', { class: 'note span-all' }, 'These count browser visitors. A visitor seen with two browsers or from two countries counts in both, so a list can add up to more than the total.'))
        : h('div', { class: 'error-box' }, `Coarse client details couldn't be read: ${tr.err.message}`),
      h('article', { class: 'card panel' }, panelHead('◇', 'Visitors active in the range', h('span', { class: 'muted' }, `${who} · most recent first`)),
        list.empty ? h('div', { class: 'empty' }, 'No visitor was active in this range.') : list.box,
        h('p', { class: 'note' }, 'Every visitor seen is listed, with or without a page view, so the list can be longer than the visitor count above. ',
          'Sessions, page views and events count only the range; first and last seen span the visitor\'s whole 90-day window. Open a visitor for their addresses and journeys.')),
    ];
  }

  // clientText is a visitor's coarse client.
  const clientText = (v) => {
    const c = v.client;
    const parts = [c.traffic_class && c.traffic_class !== 'browser' ? CLASS[c.traffic_class] || c.traffic_class : '', c.browser, c.os, c.country].filter(Boolean);
    return parts.join(' · ') || 'not observed';
  };

  // viewVisitor is one visitor: the addresses they were seen from, their projects and their sessions.
  async function viewVisitor({ params, arg, get }) {
    let env;
    try {
      env = await get(`visitors/${encodeURIComponent(arg)}`, {}, { noRange: true });
    } catch (err) {
      if (err.status === 404) {
        return [h('div', { class: 'card panel' }, panelHead('◎', 'No such visitor'), h('p', null, err.message),
          h('p', { class: 'muted' }, 'A deleted visitor stays deleted. If Tide\'s visitor key changed, every earlier visitor link stopped working.'))];
      }
      throw err;
    }
    V.setUpdated(env.generated_at);
    const v = env.data;
    const c = v.client;
    return [
      h('article', { class: 'card panel visitor-head' },
        h('div', { class: 'panel-head' }, h('div', null, h('div', { class: 'eyebrow' }, 'Visitor'), h('h2', { class: 'visitor-title' }, v.label)),
          h('span', { class: 'pill' }, `Window ${v.window}, until ${new Date(v.window_end).toLocaleDateString()}`)),
        h('div', { class: 'banner info', role: 'note' }, h('span', { class: 'banner-ico' }, icon('alert', 18)),
          h('div', { class: 'banner-body' }, h('strong', null, 'An approximate identity. '), v.note || 'A visitor is one client address within one 90-day window, not a verified person.')),
        h('div', { class: 'section' }, h('h3', null, 'Observed addresses'),
          v.addresses.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Address'), h('th', { class: 'num' }, 'First seen'), h('th', { class: 'num' }, 'Last seen'))),
            h('tbody', null, v.addresses.map((a) => h('tr', null, h('td', { class: 'mono ip' }, a.ip),
              h('td', { class: 'num', title: fmtFull(a.first_seen) }, fmtFull(a.first_seen)), h('td', { class: 'num', title: fmtFull(a.last_seen) }, fmtFull(a.last_seen)))))))
            : h('div', { class: 'muted' }, 'Tide holds no address for this visitor.'),
          h('p', { class: 'note' }, 'Shown only here, to signed-in admins. Tide records every read of this page. Vista keeps no copy and doesn\'t put it in the page\'s address.'))),
      h('div', { class: 'grid grid-1-1' },
        h('article', { class: 'card panel' }, panelHead('◇', 'Activity'),
          kv('First seen', fmtFull(v.first_seen)), kv('Last seen', `${fmtFull(v.last_seen)} (${ago(v.last_seen)})`),
          kv('Sessions', h('a', { href: link('journeys', params, { visitor: v.id, p: '90d' }) }, fmtCount(v.sessions))),
          kv('Page views', fmtCount(v.page_views)), kv('Requests and events', fmtCount(v.events)),
          kv('Failures', h('a', { href: link('events', params, { visitor: v.id, kind: 'http', p: '90d' }) }, 'Their requests, with statuses, in Events')),
          kv('Projects', h('span', null, v.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])))),
        h('article', { class: 'card panel' }, panelHead('▣', 'Client'),
          kv('Type', c.traffic_class ? CLASS[c.traffic_class] || c.traffic_class : h('span', { class: 'muted' }, 'Not observed')),
          v.traffic_classes.length > 1 ? kv('Seen as', v.traffic_classes.map((x) => CLASS[x] || x).join(', ')) : null,
          v.agents.length ? kv('Agents', h('span', null, v.agents.map((id, i) => [i ? ', ' : '', agentLink(params, id)]))) : null,
          kv('Browser', c.browser || h('span', { class: 'muted' }, 'Not observed')),
          kv('Operating system', c.os || h('span', { class: 'muted' }, 'Not observed')), kv('Country', c.country || h('span', { class: 'muted' }, 'Not observed')),
          h('p', { class: 'note' }, 'The last client seen, in coarse families only; Tide keeps no user agent or anything finer.'))),
      h('article', { class: 'card panel' }, panelHead('⌁', 'Recent sessions', h('a', { href: link('journeys', params, { visitor: v.id, p: '90d' }) }, 'All their sessions')),
        v.recent_sessions.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, ['Started', 'Entry → exit', 'Projects', 'Pages', 'Duration'].map((t, i) => h('th', { class: i >= 3 ? 'num' : '' }, t)))),
          h('tbody', null, v.recent_sessions.map((x) => h('tr', null,
            h('td', { class: 'mono' }, h('a', { href: sessionHref(params, x.id, x.visitor_id, x.started_at) }, fmtTime(x.started_at))),
            h('td', { class: 'wrap' }, pageText(x.entry), pageText(x.exit) !== pageText(x.entry) ? ` → ${pageText(x.exit)}` : ''),
            h('td', null, x.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])),
            h('td', { class: 'num' }, fmtCount(x.page_views)), h('td', { class: 'num' }, fmtSeconds(x.observed_duration_s)))))))
          : h('div', { class: 'empty' }, 'No sessions.')),
    ];
  }

  // ---------- Projects ----------

  // notLogged is the projects Tide never read a request line for: unknown at the origin, not zero.
  function notLogged(hosts) {
    const m = new Map();
    if (hosts && hosts.value) for (const p of hosts.value.data.projects) if (p.origin === null) m.set(p.id, p);
    return m;
  }
  // otherNames is a project's aliases, its ID left out: a project made from Sonar's labels has its Compose name as both.
  const otherNames = (p) => p.aliases.filter((a) => a !== p.id).join(', ');
  // ORIGIN says where Tide learned of a project: a name with no alias becomes a project from Sonar's labels.
  const ORIGIN = { config: 'Tide\'s settings', sonar: 'Sonar\'s labels (its Compose name)', discovered: 'Its log lines' };
  const NOT_LOGGED = 'Tide has never read a request line for this project\'s sites, so its origin figures are unknown, not zero';
  // instrumentation is what a project's request lines let Tide count, as Tide v0.1.3 reports it; null when Tide doesn't say.
  const instrumentation = (p) => (p && p.instrumentation ? p.instrumentation.state : null);
  const LEGACY = 'Its request lines carry no client information, so Tide can\'t tell browsers from bots: engagement is unknown, not zero';
  const UNINSTRUMENTED = 'This site writes no request lines Tide can count, so its origin figures are unknown, not zero';
  const OPERATIONAL = 'Operational only: its labels keep its hosts out of the audience figures, so they\'re empty by design, not zero traffic';

  // operationalHosts is, per project, its hosts /v1/hosts marks operational-only; it lists only hosts with traffic in the range.
  function operationalHosts(hosts) {
    const m = new Map();
    if (hosts && hosts.value) {
      for (const x of hosts.value.data.hosts) {
        if (x.project && x.analytics === 'operational-only') m.set(x.project, [...(m.get(x.project) || []), x.host]);
      }
    }
    return m;
  }
  // allOperational says whether every hostname the project owns is operational-only; one without traffic isn't known to be.
  const allOperational = (ops, p) => { const o = ops.get(p.id) || []; return o.length > 0 && p.hosts.every((x) => o.includes(x)); };
  // operationalBanner says which of a project's hosts are left out of the audience figures, and where their requests are.
  function operationalBanner(params, p, ops) {
    const o = ops.get(p.id) || [];
    if (!o.length) return null;
    const one = o.length === 1, full = allOperational(ops, p);
    return banner('info', 'info', full ? 'Operational only' : `${plural(o.length, 'host', 'hosts')} operational only`,
      [`Its labels mark ${o.join(', ')} operational-only: Tide keeps ${one ? 'its' : 'their'} requests out of the audience figures`,
        full ? ', so the figures here are empty by design, not zero traffic. ' : '. ',
        'Every request is under ', h('a', { href: link('traffic', params, { view: 'operational', project: p.id }) }, 'Traffic › Operational'), ', as excluded.']);
  }

  // viewProjects compares the projects Tide counts, marking those it never logged at the origin.
  async function viewProjects({ params, range, get }) {
    const [env, hosts] = await Promise.all([get('projects'), soft(get('hosts', { bucket: range.bucket }))]);
    V.setUpdated(env.generated_at);
    const rows = env.data;
    const off = notLogged(hosts), ops = operationalHosts(hosts);
    for (const x of rows) if (instrumentation(x.project) === 'none' && !off.has(x.project.id)) off.set(x.project.id, {});
    const legacy = (x) => instrumentation(x.project) === 'legacy';
    const total = rows.reduce((n, x) => n + x.stats.requests, 0);
    const wrap = h('div', { class: 'scroll-x' });
    // unknownWhy is why a project's figure isn't shown: not logged at the origin, operational only, or no client information.
    const unknownWhy = (x, browsers) => (off.has(x.project.id) ? NOT_LOGGED : allOperational(ops, x.project) ? OPERATIONAL : browsers && legacy(x) ? LEGACY : '');
    // stat is a count from the origin, or a dash with its reason.
    const stat = (key, cls, browsers) => ({ num: true, sort: (x) => (unknownWhy(x, browsers) ? null : x.stats[key]),
      cell: (x) => (unknownWhy(x, browsers) ? h('td', { class: 'num' }, h('span', { class: 'muted', title: unknownWhy(x, browsers) }, '—'))
        : h('td', { class: `num ${cls && cls(x) ? cls(x) : ''}` }, fmtCount(x.stats[key]))) });
    const cols = [
      { key: 'name', label: 'Project', sort: (x) => x.project.name, cell: (x) => h('td', { class: 'name-cell' },
        h('a', { href: link(`projects/${encodeURIComponent(x.project.id)}`, params) }, x.project.name), h('div', { class: 'cov' }, x.project.hosts.join(', ') || 'no hosts'),
        off.has(x.project.id) ? h('div', { class: 'cov', title: NOT_LOGGED }, h('span', { class: 'chip tiny' }, 'not logged at the origin'),
          off.get(x.project.id).edge ? h('span', { title: 'Every request Cloudflare estimates for its sites, excluded and imported hours included, as under Traffic › Operational' }, ` ≈ ${fmtCount(off.get(x.project.id).edge.requests)} requests at the edge, unfiltered`) : '') : null,
        legacy(x) ? h('div', { class: 'cov', title: LEGACY }, h('span', { class: 'chip tiny' }, 'no client information')) : null,
        ops.has(x.project.id) ? h('div', { class: 'cov', title: OPERATIONAL }, h('span', { class: 'chip tiny' },
          allOperational(ops, x.project) ? 'operational only' : `operational: ${ops.get(x.project.id).join(', ')}`)) : null) },
      { key: 'requests', label: 'Requests', num: true, sort: (x) => (unknownWhy(x) ? null : x.stats.requests), cell: (x) => (unknownWhy(x)
        ? h('td', { class: 'num' }, h('span', { class: 'muted', title: unknownWhy(x) }, '—'))
        : h('td', { class: 'num' }, fmtCount(x.stats.requests),
          total ? h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.max(1, x.stats.requests / total * 100)}%` } })) : null)) },
      { key: 'auto', label: 'Automated', ...stat('automated_requests', null, true) },
      { key: 'pv', label: 'Page views', title: 'Browsers only', ...stat('page_views', null, true) },
      { key: 'visitors', label: 'Visitors', title: 'Browsers only', ...stat('visitors', null, true) },
      { key: 'sessions', label: 'Sessions', title: 'Browsers only', ...stat('sessions_started', null, true) },
      { key: 'e5', label: '5xx', title: 'Server errors at the origin', ...stat('responses_5xx', (x) => (x.stats.responses_5xx ? 'red' : '')) },
      { key: 'aliases', label: 'Also called', cell: (x) => h('td', { class: 'muted' }, otherNames(x.project) || '—') },
    ];
    const draw = () => put(wrap, h('table', { class: 'table' }, h('thead', null, sortHeader('a-projects', cols, draw)),
      h('tbody', null, sortRows('a-projects', rows.slice().sort((a, b) => b.stats.requests - a.stats.requests), cols).map((x) => h('tr', null, cols.map((c) => c.cell(x)))))));
    draw();
    return [coverageBox(env, { what: 'Projects' }),
      h('article', { class: 'card panel' }, panelHead('◇', 'Projects Tide counts'), rows.length ? wrap : h('div', { class: 'empty' }, 'Tide counts no project yet.'),
        h('p', { class: 'note' }, 'Figures at the origin: requests count every client; page views, visitors and sessions count browsers only. ',
          'A site is counted once it logs its requests in the standard format. “Not logged at the origin” and a project not listed here mean unknown, not zero traffic; ',
          '“no client information” means its lines don\'t say what client asked, so its browser figures are unknown; ',
          '“operational” hosts are kept out of these figures by their project\'s labels, and counted under Traffic › Operational.',
          hosts.err ? ` Which projects aren't logged couldn't be read: ${hosts.err.message}` : ''))];
  }

  // viewProject is one project's figures, trend and pages, optionally beside another project.
  async function viewProject({ params, arg, range, get }) {
    const cmp = params.get('vs') || '';
    const [env, ov, other, hosts] = await Promise.all([
      get(`projects/${encodeURIComponent(arg)}`, { bucket: range.bucket }),
      soft(get('overview', { project: arg })),
      cmp ? soft(get(`projects/${encodeURIComponent(cmp)}`)) : Promise.resolve(null),
      soft(get('hosts', { project: arg, bucket: range.bucket })),
    ]);
    V.setUpdated(env.generated_at);
    const p = env.data.project, st = env.data.stats, t = env.data.traffic;
    const ops = operationalHosts(hosts);
    if (notLogged(hosts).has(p.id) || instrumentation(p) === 'none') return viewProjectNotLogged(params, env, range, ops);
    const o = ov.value ? ov.value.data : null;
    const legacy = instrumentation(p) === 'legacy';
    // browsers is a browser figure, unknown for a site whose lines carry no client information.
    const browsers = (v) => (legacy ? h('span', { class: 'muted', title: LEGACY }, 'unknown') : fmtCount(v));
    const others = [...names.entries()].filter(([id]) => id !== p.id);
    const compareSel = h('select', { class: 'select', 'aria-label': 'Compare with another project', onchange: (e) => {
      location.hash = link(`projects/${encodeURIComponent(p.id)}`, params, { vs: e.target.value });
    } }, h('option', { value: '' }, 'Compare with…'), others.map(([id, name]) => h('option', { value: id, selected: id === cmp }, name)));
    const ost = other && other.value ? other.value.data.stats : null;
    const cmpRow = (label, key) => h('tr', null, h('th', { scope: 'row' }, label), h('td', { class: 'num' }, fmtCount(st[key])),
      h('td', { class: 'num' }, ost ? fmtCount(ost[key]) : '—'));
    const lat = t.origin_latency_ms;
    const ms = (v) => `${Math.round(v)} ms`;
    return [
      coverageBox(env, { what: p.name }),
      operationalBanner(params, p, ops),
      legacy ? banner('info', 'info', 'No client information in its request lines', `${LEGACY}. Requests and server errors at the origin are counted${p.instrumentation.requests_from ? ` since ${fmtFull(p.instrumentation.requests_from)}` : ''}.`) : null,
      h('article', { class: 'card panel summary' },
        panelHead('◇', p.name, h('div', { class: 'panel-tools' }, compareSel)),
        h('div', { class: 'kv-grid' }, kv('ID', h('span', { class: 'mono' }, p.id)), kv('Also called', otherNames(p) || '—'),
          kv('Hosts', p.hosts.join(', ') || '—'), kv('Services', p.services.join(', ') || '—'), kv('Known from', ORIGIN[p.origin] || words(p.origin))),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: V.hashFor('projects', { project: p.aliases[0] || p.id }) }, icon('box', 15), 'Status and deploys'),
          h('a', { class: 'btn', href: link('journeys', params, { project: p.id }) }, icon('pulse', 15), 'Journeys'),
          h('a', { class: 'btn', href: link('agents', params, { project: p.id }) }, icon('target', 15), 'Automated'),
          h('a', { class: 'btn', href: link('traffic', params, { project: p.id }) }, icon('network', 15), 'Traffic'),
          h('a', { class: 'btn', href: link('events', params, { project: p.id }) }, icon('logs', 15), 'Events'),
          h('a', { class: 'btn', href: V.hashFor('logs', { project: p.aliases[0] || p.id, range: '24h' }) }, icon('logs', 15), 'Logs'))),
      h('div', { class: 'grid grid-kpis' },
        statTile('Requests', 'network', fmtCount(st.requests), o ? changeText(o.requests) : ''),
        statTile('Automated requests', 'target', browsers(st.automated_requests), legacy ? 'No client information' : o ? changeText(o.automated.requests) : ''),
        statTile('Page views, browsers', 'logs', browsers(st.page_views), legacy ? 'No client information' : o ? changeText(o.engagement.page_views) : ''),
        statTile('Visitors, browsers', 'globe', browsers(st.visitors), legacy ? 'No client information' : o ? visitorsSmall(o.engagement.visitors) : 'distinct visitors'),
        statTile('Server errors at the origin', 'errors', h('span', { class: st.responses_5xx ? 'red' : '' }, fmtCount(st.responses_5xx)),
          legacy ? 'Browser sessions unknown' : `${fmtCount(st.sessions_started)} browser sessions started`),
        statTile('Origin time, p95', 'gauge', isNum(lat.p95) ? ms(lat.p95) : '—',
          isNum(lat.p50) ? `p50 ${ms(lat.p50)} · p99 ${ms(lat.p99)}` : 'No timed requests')),
      cmp ? h('article', { class: 'card panel' }, panelHead('⇅', `${p.name} and ${projectName(cmp)}`),
        other.err ? h('div', { class: 'empty' }, other.err.message) : h('div', { class: 'scroll-x' }, h('table', { class: 'table compare' },
          h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, p.name), h('th', { class: 'num' }, projectName(cmp)))),
          h('tbody', null, cmpRow('Requests', 'requests'), cmpRow('Automated requests', 'automated_requests'), cmpRow('Page views, browsers', 'page_views'),
            cmpRow('Visitors, browsers', 'visitors'), cmpRow('Sessions started, browsers', 'sessions_started'), cmpRow('Server errors at the origin', 'responses_5xx'))))) : null,
      h('article', { class: 'card panel grid' }, panelHead('〽', 'Requests over time', h('span', { class: 'muted' }, range.label)),
        trendChart(env, t.buckets, range, legacy ? [['requests', 'Requests', M.requests], ['responses_5xx', 'Server errors', M.e5]]
          : [['requests', 'Requests', M.requests], ['automated_requests', 'Automated', M.automated], ['page_views', 'Page views, browsers', M.pages],
            ['responses_5xx', 'Server errors', M.e5]])),
      h('div', { class: 'grid grid-3' },
        h('article', { class: 'card panel' }, panelHead('▥', 'Answers'), bars(t.status_classes), h('div', { class: 'eyebrow section-gap' }, 'Methods'), bars(t.methods)),
        originCard(t),
        h('article', { class: 'card panel' }, panelHead('◎', 'Custom events'), bars(env.data.custom_events),
          h('p', { class: 'note' }, 'Events the app logs itself, such as a signup.'))),
      h('div', { class: 'grid grid-2-1' },
        h('article', { class: 'card panel' }, panelHead('▤', 'Top pages and routes'), routesTable(params, t.top_routes)),
        h('article', { class: 'card panel' }, panelHead('◎', 'Browsers'), bars(t.audience.browsers), h('div', { class: 'eyebrow section-gap' }, 'Countries'), bars(t.audience.countries))),
      failingCard(params, t.top_failing_routes, t.status_classes),
      edgeCard(params, env, t.edge, range),
    ];
  }

  // viewProjectNotLogged is a project Tide has never read a request line for: only the edge's estimate is known.
  function viewProjectNotLogged(params, env, range, ops) {
    const p = env.data.project;
    return [
      coverageBox(env, { what: p.name }),
      operationalBanner(params, p, ops),
      h('article', { class: 'card panel summary' }, panelHead('◇', p.name),
        h('div', { class: 'kv-grid' }, kv('ID', h('span', { class: 'mono' }, p.id)), kv('Also called', otherNames(p) || '—'),
          kv('Hosts', p.hosts.join(', ') || '—'), kv('Services', p.services.join(', ') || '—'), kv('Known from', ORIGIN[p.origin] || words(p.origin))),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: V.hashFor('projects', { project: p.aliases[0] || p.id }) }, icon('box', 15), 'Status and deploys'),
          h('a', { class: 'btn', href: V.hashFor('logs', { project: p.aliases[0] || p.id, range: '24h' }) }, icon('logs', 15), 'Logs'))),
      banner('info', 'info', instrumentation(p) === 'none' ? 'Not instrumented' : 'Not logged at the origin',
        `${instrumentation(p) === 'none' ? UNINSTRUMENTED : `Tide has never read a request line for ${p.hosts.join(', ') || 'its sites'}, so its origin figures are unknown, not zero`}: its requests, visitors, sessions and server errors there aren't known. `
          + 'A site is counted once it logs its requests in the standard format. Cloudflare\'s estimate at the edge is below.'),
      edgeCard(params, env, env.data.traffic.edge, range),
    ];
  }

  // originCard is requests at the origin by client, how each was classified, what was left out and the bytes sent.
  function originCard(t) {
    const total = Object.values(t.traffic_classes).reduce((n, x) => n + x, 0);
    const b = t.classification_basis;
    return h('article', { class: 'card panel' }, panelHead('◉', 'Clients at the origin'),
      Object.keys(CLASS).map((k) => kv(CLASS[k], `${fmtCount(t.traffic_classes[k])}${total ? ` · ${share(t.traffic_classes[k], total)}` : ''}`)),
      h('div', { class: 'eyebrow section-gap' }, 'Classified'), Object.keys(BASIS).map((k) => (b[k] ? kv(BASIS[k], fmtCount(b[k])) : null)),
      h('div', { class: 'eyebrow section-gap' }, 'Excluded, not counted above'),
      t.exclusions.length ? t.exclusions.map((x) => kv(EXCLUSION[x.name] || words(x.name), fmtCount(x.count))) : h('div', { class: 'muted small' }, 'None.'),
      kv('Bytes sent', isNum(t.response_bytes.origin_observed) ? `${fmtBytes(t.response_bytes.origin_observed)} over ${plural(t.response_bytes.origin_samples, 'request', 'requests')}` : 'Not measured'),
      h('p', { class: 'note' }, 'Requests the services logged. Imported history and the edge\'s estimate are never added to these.'));
  }

  // edgeCard is Cloudflare's estimate in full: sampled, cached answers included, never added to the origin's counts.
  function edgeCard(params, env, e, range, scope) {
    const head = panelHead('☁', 'At the edge, estimated', h('span', { class: 'muted' }, scope ? `Cloudflare · ${scope}` : 'Cloudflare'));
    if (!e) {
      return h('article', { class: 'card panel' }, head, h('div', { class: 'all-clear off' }, h('i', { class: 'dot not_connected' }),
        collected(env, 'cloudflare_edge') ? 'No edge estimate covers this range.' : 'Not collected: Tide\'s edge source is off, so edge figures are unknown here, not zero.'));
    }
    const est = (n) => `≈ ${fmtCount(n)}`;
    return h('article', { class: 'card panel grid' }, head,
      h('div', { class: 'grid grid-auto' },
        statTile('Estimated requests', 'network', est(e.estimated_requests), `${est(e.served_from_cache)} from cache`),
        statTile('Automated at the edge', 'target', est(e.traffic_classes.automated), `${est(e.ai_requests)} from AI agents`),
        statTile('Bytes sent', 'disk', `≈ ${fmtBytes(e.estimated_bytes)}`, isNum(e.mean_sample_interval) ? `1 in ${e.mean_sample_interval.toFixed(1)} requests sampled, on average` : ''),
        statTile('Excluded', 'alert', est(e.excluded_requests), e.exclusions.map((x) => `${EXCLUSION[x.name] || words(x.name)} ${fmtCount(x.count)}`).join(' · ') || 'None')),
      trendChart(env, e.trend, range, [['estimated_requests', 'Estimated requests', M.requests], ['automated_requests', 'Automated', M.automated], ['served_from_cache', 'From cache', M.cache]],
        { height: 170, nullLabel: 'Before Tide\'s first edge estimate: unknown, not zero' }),
      h('div', { class: 'grid grid-3' },
        h('article', { class: 'card panel' }, panelHead('▣', 'Clients'), bars(Object.keys(CLASS).map((k) => ({ name: CLASS[k], count: e.traffic_classes[k] })), { fmt: est }),
          h('div', { class: 'eyebrow section-gap' }, 'Cache'), bars(e.cache_statuses, { fmt: est })),
        h('article', { class: 'card panel' }, panelHead('▥', 'Answers'), bars(e.status_classes, { fmt: est }),
          h('div', { class: 'eyebrow section-gap' }, 'Hosts'), bars(e.hosts, { fmt: est })),
        h('article', { class: 'card panel' }, panelHead('◇', 'Agents'), bars(e.agents.map((x) => ({ ...x, id: x.name, name: agentName(x.name) })), { fmt: est, hrefFor: (x) => link(`agents/${encodeURIComponent(x.id)}`, params) }),
          h('div', { class: 'eyebrow section-gap' }, 'Top paths'), bars(e.top_paths, { fmt: est }))),
      h('p', { class: 'note' }, 'Cloudflare\'s figures are estimated from samples and include answers served from its cache, so they count different things than the origin. ',
        'They\'re shown apart and never added to origin counts. Every host\'s unfiltered traffic, imported history included, is under ', h('a', { href: link('traffic', params, { view: 'operational' }) }, 'Traffic › Operational'), '.'));
  }

  // pathCell is a path with its host; the route template Tide matched is a hint in its title.
  const pathCell = (r) => h('td', { class: 'mono-ish wrap', title: r.route && r.route !== r.path ? `Route ${r.route}` : '' }, `${r.host || ''}${r.path}`);
  // errorsCell is a path's client and server errors; a Tide before v0.1.4 doesn't count them, so they're unknown.
  const errorsCell = (r) => (isNum(r.responses_4xx) && isNum(r.responses_5xx)
    ? h('td', { class: `num ${r.responses_5xx ? 'red' : ''}` }, `${fmtCount(r.responses_4xx)} / ${fmtCount(r.responses_5xx)}`)
    : h('td', { class: 'num' }, num(null, 'This version of Tide doesn\'t count errors per path')));

  // routesTable is the busiest paths, with the errors each answered.
  function routesTable(params, routes) {
    if (!routes.length) return h('div', { class: 'empty' }, 'No requests in this range.');
    return h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Path'), h('th', { class: 'num' }, 'Requests'), h('th', { class: 'num' }, 'Page views'),
        h('th', { class: 'num', title: 'Requests answered with a client error (4xx) or a server error (5xx)' }, '4xx / 5xx'))),
      h('tbody', null, routes.map((r) => h('tr', null, pathCell(r),
        h('td', { class: 'num' }, fmtCount(r.requests)), h('td', { class: 'num' }, fmtCount(r.page_views)), errorsCell(r))))));
  }

  // failingCard is the paths with the most server errors, then client errors, as Tide ranks them.
  function failingCard(params, routes, statuses) {
    const head = panelHead('⚠', 'Top failing endpoints', h('span', { class: 'muted' }, 'Most server errors, then client errors'));
    if (!routes) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, 'This version of Tide doesn\'t report failing paths.'));
    if (!routes.length) return h('article', { class: 'card panel' }, head, h('div', { class: 'all-clear' }, h('i', { class: 'dot healthy' }), 'No request was answered with an error in this range.'));
    const max = Math.max(1, ...routes.map((r) => r.responses_5xx + r.responses_4xx));
    // Tide lists 20 paths at most; they hold every error answer unless more paths failed.
    const answered = (statuses || []).filter((x) => x.name === '4xx' || x.name === '5xx').reduce((n, x) => n + x.count, 0);
    const more = answered > routes.reduce((n, r) => n + r.responses_4xx + r.responses_5xx, 0);
    return h('article', { class: 'card panel' }, head,
      h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, h('th', null, 'Path'), h('th', null, 'Errors'), h('th', { class: 'num', title: 'Server errors' }, '5xx'),
          h('th', { class: 'num', title: 'Client errors' }, '4xx'), h('th', { class: 'num' }, 'Requests'))),
        h('tbody', null, routes.map((r) => h('tr', null, pathCell(r),
          h('td', { class: 'bar-cell' }, h('div', { class: 'stack-bar slim', role: 'img', 'aria-label': `${r.responses_5xx} server errors, ${r.responses_4xx} client errors` },
            r.responses_5xx ? h('span', { style: { width: `${r.responses_5xx / max * 100}%`, background: M.e5 } }) : null,
            r.responses_4xx ? h('span', { style: { width: `${r.responses_4xx / max * 100}%`, background: M.e4 } }) : null)),
          h('td', { class: `num ${r.responses_5xx ? 'red' : ''}` }, fmtCount(r.responses_5xx)), h('td', { class: 'num' }, fmtCount(r.responses_4xx)),
          h('td', { class: 'num' }, fmtCount(r.requests))))))),
      h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: M.e5 } }), 'Server errors (5xx)'), h('span', null, h('i', { style: { background: M.e4 } }), 'Client errors (4xx)')),
      h('p', { class: 'note' }, `Up to 20 paths, static files and background requests included${more ? '; more paths failed than are listed' : ''}. `,
        'These are audience requests: an operational-only host\'s errors are under ', h('a', { href: link('traffic', params, { view: 'operational' }) }, 'Traffic › Operational'), '.'));
  }

  // ---------- Traffic ----------

  // viewTraffic is the audience's traffic by client, or every site's operational traffic.
  async function viewTraffic(ctx) {
    const { params, range, get } = ctx;
    const project = params.get('project') || '';
    const cq = clientQuery(params);
    const view = params.get('view') === 'operational' ? 'operational' : '';
    const side = ['edge', 'origin'].includes(params.get('show')) ? params.get('show') : '';
    const go = (changes) => { location.hash = link('traffic', params, { view, show: side, ...cq, ...changes }); };
    const bar = h('div', { class: 'toolbar' },
      segment('Figures', [['', 'Audience'], ['operational', 'Operational']], view, (v) => go({ view: v, show: '' })),
      !view ? segment('Measured at', [['', 'Edge and origin'], ['origin', 'Origin only'], ['edge', 'Edge only']], side, (v) => go({ show: v })) : null,
      h('span', { class: 'muted small' }, view ? 'Every request, monitors and excluded ones included, per host' : 'Requests Tide counts, excluded ones left out'));
    if (view) return [bar, await operationalTraffic(ctx)];
    const env = await get('traffic', { project, bucket: range.bucket, ...cq });
    V.setUpdated(env.generated_at);
    const t = env.data;
    const sum = (key) => t.buckets.reduce((n, b) => n + (isNum(b[key]) ? b[key] : 0), 0);
    const filtered = cq.traffic || cq.agent || cq.verification;
    const edge = edgeCard(params, env, t.edge, range, filtered ? 'the chosen clients only' : '');
    if (side === 'edge') return [bar, coverageBox(env, { what: 'Traffic' }), edge];
    return [
      bar,
      coverageBox(env, { what: 'Traffic' }),
      h('div', { class: 'grid grid-kpis' },
        statTile('Requests', 'network', fmtCount(sum('requests')), filtered ? 'Matching the chosen clients' : 'Every client, at the origin'),
        statTile('Automated', 'target', fmtCount(sum('automated_requests')), 'Declared bots and tools', link('agents', params)),
        statTile('Page views, browsers', 'logs', fmtCount(sum('page_views')), 'HTML pages browsers fetched'),
        statTile('Server errors at the origin', 'errors', h('span', { class: sum('responses_5xx') ? 'red' : '' }, fmtCount(sum('responses_5xx'))), `${fmtCount(sum('responses_4xx'))} client errors (4xx)`),
        statTile('Origin time, p95', 'gauge', isNum(t.origin_latency_ms.p95) ? `${Math.round(t.origin_latency_ms.p95)} ms` : '—',
          isNum(t.origin_latency_ms.p50) ? `p50 ${Math.round(t.origin_latency_ms.p50)} ms over ${plural(t.origin_latency_ms.samples, 'request', 'requests')}` : 'No timed requests'),
        statTile('Bytes sent', 'disk', isNum(t.response_bytes.origin_observed) ? fmtBytes(t.response_bytes.origin_observed) : '—',
          isNum(t.response_bytes.origin_observed) ? `over ${plural(t.response_bytes.origin_samples, 'request', 'requests')}` : 'Not measured')),
      h('article', { class: 'card panel grid' }, panelHead('〽', 'Requests at the origin', h('span', { class: 'muted' }, range.label)),
        trendChart(env, t.buckets, range, [['requests', 'Requests', M.requests], ['automated_requests', 'Automated', M.automated], ['page_views', 'Page views, browsers', M.pages],
          ['responses_5xx', 'Server errors', M.e5]])),
      h('div', { class: 'grid grid-3' },
        originCard(t),
        h('article', { class: 'card panel' }, panelHead('▥', 'Answers'), bars(t.status_classes), h('div', { class: 'eyebrow section-gap' }, 'Methods'), bars(t.methods)),
        h('article', { class: 'card panel' }, panelHead('◎', 'Browsers'), bars(t.audience.browsers), h('div', { class: 'eyebrow section-gap' }, 'Operating systems'),
          bars(t.audience.operating_systems), h('div', { class: 'eyebrow section-gap' }, 'Countries'), bars(t.audience.countries),
          h('p', { class: 'note' }, 'Browsers only, in coarse families.'))),
      failingCard(params, t.top_failing_routes, t.status_classes),
      h('article', { class: 'card panel' }, panelHead('▤', 'Top pages and routes'), routesTable(params, t.top_routes)),
      side === 'origin' ? null : edge,
      h('p', { class: 'note' }, 'These are the audience figures: requests Tide counts, excluded ones left out. ', h('a', { href: link('traffic', params, { view: 'operational' }) }, 'Operational'),
        ' shows each host\'s traffic instead, every request included, with imported history.'),
    ];
  }

  // operationalTraffic is every host's traffic as Vista's Overview reads it from Tide: edge and origin side by side, never added.
  async function operationalTraffic({ params, range, signal }) {
    const preset = { '24h': '24h', '7d': '7d', '30d': '30d' }[range.preset];
    if (!preset) {
      return banner('neutral', 'info', `Not available for ${range.label.toLowerCase()}`,
        'Operational traffic covers the last 24 hours, 7 days or 30 days, the ranges Vista reads per host from Tide. Choose one of those to see it.');
    }
    const o = await V.api(`/api/v1/overview?range=${preset}`, { signal });
    const project = params.get('project') || '';
    const t = o.traffic && project ? { ...o.traffic, hosts: o.traffic.hosts.filter((x) => x.tide_project === project) } : o.traffic;
    return V.trafficCard(t, o.sources);
  }

  // ---------- Automated ----------

  // verificationBar splits a count by verification, each part a link that filters by it.
  function verificationBar(params, sub, v) {
    const total = v.verified + v.failed + v.unverified + v.unidentified;
    if (!total) return h('div', { class: 'muted small' }, 'No automated requests.');
    const parts = [['verified', M.requests], ['failed', M.failed], ['unverified', M.unverified], ['unidentified', M.unidentified]];
    return h('div', null,
      h('div', { class: 'stack-bar', role: 'img', 'aria-label': parts.map(([k]) => `${VERIFY[k]}: ${v[k]}`).join(', ') },
        parts.map(([k, color]) => (v[k] ? h('span', { style: { width: `${v[k] / total * 100}%`, background: color }, title: `${VERIFY[k]}: ${fmtCount(v[k])}` }) : null))),
      h('div', { class: 'legend' }, parts.map(([k, color]) => h('span', null, h('i', { style: { background: color } }),
        k === 'unidentified' ? `${VERIFY[k]} ${fmtCount(v[k])}` : h('a', { href: link(sub, params, { verification: k }) }, `${VERIFY[k]} ${fmtCount(v[k])}`)))));
  }

  // viewAgents is automated traffic by agent, category and verification.
  async function viewAgents({ params, range, get }) {
    const project = params.get('project') || '', category = params.get('category') || '', verification = params.get('verification') || '';
    const env = await get('agents', { project, category, verification, bucket: range.bucket });
    V.setUpdated(env.generated_at);
    const d = env.data;
    const wrap = h('div', { class: 'scroll-x' });
    const cols = [
      { key: 'name', label: 'Agent', sort: (x) => x.agent.name, cell: (x) => h('td', { class: 'name-cell' }, agentLink(params, x.agent.id, x.agent.name),
        h('div', { class: 'cov' }, [x.agent.operator, words(x.agent.category)].filter(Boolean).join(' · ')), x.agent.ai ? h('span', { class: 'chip tiny' }, 'AI') : null) },
      { key: 'requests', label: 'Requests', num: true, sort: (x) => x.requests, cell: (x) => h('td', { class: 'num' }, fmtCount(x.requests),
        d.requests ? h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.max(1, x.requests / d.requests * 100)}%` } })) : null) },
      { key: 'pages', label: 'Pages', num: true, title: 'HTML pages fetched', sort: (x) => x.html_pages, cell: (x) => h('td', { class: 'num' }, fmtCount(x.html_pages)) },
      { key: 'errors', label: '4xx / 5xx', num: true, title: 'Client and server errors at the origin', sort: (x) => x.responses_4xx + x.responses_5xx, cell: (x) => h('td', { class: `num ${x.responses_5xx ? 'red' : ''}` }, `${fmtCount(x.responses_4xx)} / ${fmtCount(x.responses_5xx)}`) },
      { key: 'bytes', label: 'Bytes', num: true, sort: (x) => x.response_bytes || 0, cell: (x) => h('td', { class: 'num' }, isNum(x.response_bytes) ? fmtBytes(x.response_bytes) : '—') },
      { key: 'verified', label: 'Verified', num: true, sort: (x) => x.verification.verified, cell: (x) => h('td', { class: 'num' },
        x.agent.verifiable ? fmtCount(x.verification.verified) : h('span', { class: 'muted', title: 'Its operator publishes no address list, so it can\'t be verified' }, 'n/a')) },
      { key: 'failed', label: 'Failed', num: true, title: 'Claimed the name from an address not on the operator\'s list', sort: (x) => x.verification.failed,
        cell: (x) => h('td', { class: `num ${x.verification.failed ? 'yellow' : ''}` }, fmtCount(x.verification.failed)) },
      { key: 'edge', label: 'At the edge', num: true, title: 'Cloudflare\'s estimate; never added to the origin\'s', sort: (x) => x.edge_estimated_requests || 0,
        cell: (x) => h('td', { class: 'num' }, isNum(x.edge_estimated_requests) ? `≈ ${fmtCount(x.edge_estimated_requests)}` : '—') },
      { key: 'last', label: 'Last seen', num: true, sort: (x) => Date.parse(x.last_seen), cell: (x) => h('td', { class: 'num', title: fmtFull(x.last_seen) }, ago(x.last_seen)) },
    ];
    const draw = () => put(wrap, h('table', { class: 'table' }, h('thead', null, sortHeader('a-agents', cols, draw)),
      h('tbody', null, sortRows('a-agents', d.agents, cols).map((x) => h('tr', null, cols.map((c) => c.cell(x)))))));
    if (d.agents.length) draw();
    return [
      coverageBox(env, { what: 'Automated traffic' }),
      h('div', { class: 'grid grid-kpis' },
        statTile('Automated requests', 'target', fmtCount(d.requests), category ? `In ${categoryName(category)}` : 'Declared bots, at the origin'),
        statTile('From AI agents', 'chart', fmtCount(d.ai_requests), 'Crawlers, search, assistants', link('agents', params, { category: 'ai' })),
        statTile('Verified', 'alert', h('span', { class: 't-healthy' }, fmtCount(d.verification.verified)), 'On the operator\'s list', link('agents', params, { verification: 'verified' })),
        statTile('Failed verification', 'errors', h('span', { class: d.verification.failed ? 't-degraded' : '' }, fmtCount(d.verification.failed)), 'Name used from elsewhere',
          link('agents', params, { verification: 'failed' })),
        statTile('Unverified', 'search', fmtCount(d.verification.unverified), 'No list to check', link('agents', params, { verification: 'unverified' })),
        statTile('Unidentified bots', 'network', fmtCount(d.verification.unidentified), 'Not in the catalog')),
      h('article', { class: 'card panel grid' }, panelHead('〽', 'Automated requests over time', h('span', { class: 'muted' }, range.label)),
        trendChart(env, d.trend, range, [['requests', 'Automated', M.automated], ['ai_requests', 'AI agents', M.ai], ['failed_verification', 'Failed verification', M.failed]]),
        verificationBar(params, 'agents', d.verification)),
      h('article', { class: 'card panel' }, panelHead('◇', 'Agents', h('span', { class: 'muted' }, plural(d.agents.length, 'agent', 'agents'))),
        d.agents.length ? wrap : h('div', { class: 'empty' }, 'No named agent in this range.'),
        h('p', { class: 'note' }, 'An agent is named by the User-Agent it declares, which anyone can copy. Verified means the request came from an address on the operator\'s published list; ',
          'failed means it claimed the name from somewhere else. An agent whose operator publishes no list stays unverified.')),
      h('div', { class: 'grid grid-3' },
        h('article', { class: 'card panel' }, panelHead('▣', 'Categories'),
          d.categories.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Category'), h('th', { class: 'num' }, 'Requests'), h('th', { class: 'num' }, 'Agents'))),
            h('tbody', null, d.categories.map((c) => h('tr', null,
              h('td', null, h('a', { href: link('agents', params, { category: c.category }) }, words(c.category)), c.ai ? h('span', { class: 'chip tiny' }, 'AI') : null,
                h('div', { class: 'cov' }, categoryText(c.category))),
              h('td', { class: 'num' }, fmtCount(c.requests)), h('td', { class: 'num' }, fmtCount(c.agents)))))))
            : h('div', { class: 'empty' }, 'None in this range.')),
        h('article', { class: 'card panel' }, panelHead('◎', 'Operators'), bars(d.operators),
          h('div', { class: 'eyebrow section-gap' }, 'Unidentified bots, by the name they declare'), bars(d.unidentified),
          h('p', { class: 'note' }, 'Names as declared, not verified: Tide doesn\'t know these bots.')),
        h('article', { class: 'card panel' }, panelHead('▥', 'Answers'), bars(d.status_classes), h('div', { class: 'eyebrow section-gap' }, 'Projects'),
          bars(namedProjects(d.projects), { hrefFor: (x) => link(`projects/${encodeURIComponent(x.id)}`, params) }),
          kv('Bytes sent', isNum(d.response_bytes.origin_observed) ? fmtBytes(d.response_bytes.origin_observed) : 'Not measured'))),
      h('article', { class: 'card panel' }, panelHead('▤', 'Paths automated agents fetched'), routesTable(params, d.top_paths)),
      edgeCard(params, env, d.edge, range, 'automated clients only'),
      catalogCard(params),
    ];
  }

  // namedProjects labels project counts with the projects' names.
  const namedProjects = (list) => list.map((x) => ({ ...x, id: x.name, name: projectName(x.name) }));

  // categoryText is a category's description from the catalog.
  const categoryText = (id) => ((catalog && catalog.categories.find((c) => c.id === id)) || {}).description || '';

  // catalogCard is what Tide recognizes: its agents by category, and the AI products it counts referrals from.
  function catalogCard(params) {
    if (!catalog) return h('article', { class: 'card panel' }, panelHead('☰', 'Catalog'), h('div', { class: 'empty' }, 'Tide\'s catalog couldn\'t be read.'));
    const byCat = new Map();
    for (const a of catalog.agents) byCat.set(a.category, [...(byCat.get(a.category) || []), a]);
    return h('article', { class: 'card panel' }, panelHead('☰', 'What Tide recognizes', h('span', { class: 'muted' }, plural(catalog.agents.length, 'agent', 'agents'))),
      h('div', { class: 'kv-grid' }, catalog.categories.filter((c) => byCat.has(c.id)).map((c) => kv(h('span', { title: c.description }, words(c.id)),
        h('span', null, byCat.get(c.id).map((a, i) => [i ? ', ' : '', agentLink(params, a.id, a.name)]))))),
      h('div', { class: 'eyebrow section-gap' }, 'AI products counted as referrers'),
      h('div', { class: 'chips' }, catalog.ai_services.map((x) => h('span', { class: 'chip', title: x.hosts.join(', ') }, `${x.name} · ${x.operator}`))),
      catalog.notes.length ? h('ul', { class: 'notes' }, catalog.notes.map((n) => h('li', null, n))) : null);
  }

  // viewAgent is one automated agent: its verification, the paths it fetched and its recent requests.
  async function viewAgent({ params, arg, range, get }) {
    const project = params.get('project') || '', verification = params.get('verification') || '';
    let env;
    try {
      env = await get(`agents/${encodeURIComponent(arg)}`, { project, verification, bucket: range.bucket });
    } catch (err) {
      if (err.status === 404) return [h('div', { class: 'card panel' }, panelHead('◇', 'No such agent'), h('p', null, err.message),
        h('a', { class: 'btn', href: link('agents', params) }, 'Every agent'))];
      throw err;
    }
    V.setUpdated(env.generated_at);
    const d = env.data, st = d.stats, a = st.agent;
    return [
      coverageBox(env, { what: a.name }),
      h('article', { class: 'card panel summary' },
        panelHead('◇', a.name, a.ai ? h('span', { class: 'pill' }, 'AI agent') : null),
        h('div', { class: 'kv-grid' }, kv('Operator', a.operator || h('span', { class: 'muted' }, 'None: a tool or library')), kv('Category', words(a.category)),
          kv('Purpose', a.purpose), kv('Can be verified', a.verifiable ? 'Yes: its operator publishes its addresses' : 'No: no published address list'),
          kv('First seen', fmtFull(st.first_seen)), kv('Last seen', `${fmtFull(st.last_seen)} (${ago(st.last_seen)})`),
          kv('Projects', h('span', null, st.projects.map((p, i) => [i ? ', ' : '', projectLink(params, p)])))),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: link('journeys', params, { traffic: 'automated', agent: a.id }) }, icon('pulse', 15), 'Its sessions'),
          h('a', { class: 'btn', href: link('events', params, { kind: 'http', agent: a.id }) }, icon('logs', 15), 'Its requests'),
          h('a', { class: 'btn', href: link('agents', params, { category: a.category }) }, icon('target', 15), `Every ${words(a.category)}`))),
      h('div', { class: 'grid grid-kpis' },
        statTile('Requests', 'network', fmtCount(st.requests), `${fmtCount(st.html_pages)} HTML pages`),
        statTile('Verified', 'alert', a.verifiable ? h('span', { class: 't-healthy' }, fmtCount(st.verification.verified)) : 'n/a', a.verifiable ? 'From its operator\'s addresses' : 'No list to check'),
        statTile('Failed verification', 'errors', h('span', { class: st.verification.failed ? 't-degraded' : '' }, fmtCount(st.verification.failed)), 'Claimed the name from elsewhere'),
        statTile('Errors', 'errors', h('span', { class: st.responses_5xx ? 'red' : '' }, `${fmtCount(st.responses_4xx)} / ${fmtCount(st.responses_5xx)}`), '4xx / 5xx'),
        statTile('Bytes sent', 'disk', isNum(st.response_bytes) ? fmtBytes(st.response_bytes) : '—', `to ${plural(st.visitors, 'visitor', 'visitors')}`),
        statTile('At the edge', 'globe', isNum(st.edge_estimated_requests) ? `≈ ${fmtCount(st.edge_estimated_requests)}` : '—', 'Estimated; never added to the origin\'s')),
      h('article', { class: 'card panel grid' }, panelHead('〽', 'Requests over time', h('span', { class: 'muted' }, range.label)),
        trendChart(env, d.trend, range, [['requests', 'Requests', M.automated], ['failed_verification', 'Failed verification', M.failed]]),
        verificationBar(params, `agents/${encodeURIComponent(a.id)}`, st.verification)),
      h('div', { class: 'grid grid-2-1' },
        h('article', { class: 'card panel' }, panelHead('▤', 'Paths it fetched'), routesTable(params, d.top_paths)),
        h('article', { class: 'card panel' }, panelHead('▥', 'Answers'), bars(d.status_classes), h('div', { class: 'eyebrow section-gap' }, 'Projects'),
          bars(namedProjects(d.projects), { hrefFor: (x) => link(`projects/${encodeURIComponent(x.id)}`, params) }))),
      h('article', { class: 'card panel' }, panelHead('▤', 'Recent requests', h('span', { class: 'muted' }, 'Newest first')),
        d.recent.length ? h('div', { class: 'timeline' }, d.recent.map((e) => eventRow(params, e))) : h('div', { class: 'empty' }, 'None in this range.')),
      edgeCard(params, env, d.edge, range, `${a.name} only`),
    ];
  }

  // ---------- Acquisition ----------

  // viewAcquisition is where sessions came from and how visitors moved between projects.
  async function viewAcquisition({ params, get }) {
    const project = params.get('project') || '';
    const [ref, tr] = await Promise.all([get('referrals', { project }), get('transitions', { project })]);
    V.setUpdated(ref.generated_at);
    const r = ref.data, t = tr.data;
    return [
      coverageBox(ref, { what: 'Referrals' }),
      h('div', { class: 'grid grid-auto' },
        statTile('Sessions from other sites', 'globe', fmtCount(r.external_referrers.reduce((n, x) => n + x.count, 0)), `From ${plural(r.external_referrers.length, 'site', 'sites')}`),
        statTile('Sessions from AI products', 'chart', fmtCount(r.ai_referrals.reduce((n, x) => n + x.sessions, 0)), `Part of other sites · ${plural(r.ai_referrals.length, 'product', 'products')}`),
        statTile('Sessions from Spark\'s own sites', 'network', fmtCount(r.internal_referrers.reduce((n, x) => n + x.count, 0)), 'Entered from another Spark host'),
        statTile('Direct or unknown sessions', 'target', fmtCount(r.direct_or_unknown_sessions), 'No referrer'),
        statTile('Moves between projects', 'chart', fmtCount(t.flows.reduce((n, f) => n + f.total, 0)), `${fmtCount(t.flows.reduce((n, f) => n + f.observed_referrer, 0))} observed`)),
      h('article', { class: 'card panel grid' }, panelHead('⇅', 'How visitors move between projects'), flowDiagram(params, t.flows),
        h('div', { class: 'legend' }, h('span', null, h('i', { class: 'obs-key' }), 'Observed referrer'), h('span', null, h('i', { class: 'inf-key' }), 'Inferred from timing')),
        h('p', { class: 'note' }, 'Observed means the next page named the previous one as its referrer. Inferred means it came next in time without one: likely, not proven.')),
      h('div', { class: 'grid grid-1-1' }, flowCard(params, { value: tr }), overlapCard(params, t.visitor_overlap)),
      h('p', { class: 'note' }, 'Browser sessions only, by where each session entered: other sites, Spark\'s own sites and direct or unknown add up to the sessions started. ',
        'Automated agents aren\'t counted here.'),
      h('div', { class: 'grid grid-3' },
        h('article', { class: 'card panel' }, panelHead('◎', 'Other sites', h('span', { class: 'muted' }, 'Sessions')), bars(r.external_referrers, { max: 12 }),
          h('div', { class: 'eyebrow section-gap' }, 'Of which AI products'), aiReferralBars(r.ai_referrals)),
        h('article', { class: 'card panel' }, panelHead('◎', 'Spark\'s own sites', h('span', { class: 'muted' }, 'Sessions')), bars(r.internal_referrers, { max: 12 })),
        h('article', { class: 'card panel' }, panelHead('▤', 'Landing pages'), r.landing_pages.length
          ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Page'), h('th', null, 'Project'), h('th', { class: 'num' }, 'Sessions'))),
            h('tbody', null, r.landing_pages.slice(0, 25).map((l) => h('tr', null, h('td', { class: 'mono-ish wrap' }, pageText(l.page)),
              h('td', null, projectLink(params, l.page.project)), h('td', { class: 'num' }, fmtCount(l.sessions)))))))
          : h('div', { class: 'empty' }, 'No sessions in this range.'))),
    ];
  }

  // overlapCard is visitors seen on both of two projects in the same window.
  function overlapCard(params, list) {
    return h('article', { class: 'card panel' }, panelHead('◉', 'Shared visitors'),
      list.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, h('th', null, 'Projects'), h('th', { class: 'num' }, 'Visitors on both'))),
        h('tbody', null, list.map((o) => h('tr', null, h('td', null, projectLink(params, o.project_a), ' and ', projectLink(params, o.project_b)),
          h('td', { class: 'num' }, fmtCount(o.visitors)))))))
        : h('div', { class: 'empty' }, 'No visitor was seen on two projects in this range.'),
      h('p', { class: 'note' }, 'Within one 90-day window, since visitors never link across windows.'));
  }

  // flowDiagram draws projects on the left sending visitors to projects on the right, split by evidence.
  function flowDiagram(params, flows) {
    const list = flows.filter((f) => f.total > 0).slice(0, 24);
    if (!list.length) return h('div', { class: 'empty' }, 'No session moved between projects in this range.');
    const key = (p) => p || '(none)';
    const sum = (k) => {
      const m = new Map();
      for (const f of list) m.set(key(f[k]), (m.get(key(f[k])) || 0) + f.total);
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const left = sum('from_project'), right = sum('to_project');
    const total = list.reduce((n, f) => n + f.total, 0);
    const W = 760, nodeW = 14, gap = 10, H = Math.max(160, Math.max(left.length, right.length) * 34 + 40);
    const scale = (H - 20 - gap * Math.max(left.length, right.length)) / total;
    const place = (side) => { let y = 10; const m = new Map(); for (const [k, v] of side) { const hgt = Math.max(4, v * scale); m.set(k, { y, h: hgt, used: 0 }); y += hgt + gap; } return m; };
    const L = place(left), R = place(right);
    const colors = new Map(left.map(([k], i) => [k, PALETTE[i % PALETTE.length]]));
    const x0 = 160, x1 = W - 160;
    const svg = s('svg', { class: 'flows', viewBox: `0 0 ${W} ${H}`, role: 'img',
      'aria-label': list.map((f) => `${projectName(f.from_project)} to ${projectName(f.to_project)}: ${f.total}`).join('; ') },
    s('defs', null, s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      s('rect', { width: 6, height: 6, fill: 'rgba(159,198,234,0.08)' }), s('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'rgba(159,198,234,0.55)', 'stroke-width': 2 }))));
    const band = (a, b, ha, hb, fill, title) => {
      const xm = (x0 + nodeW + x1) / 2;
      svg.append(s('path', { d: `M${x0 + nodeW},${a} C${xm},${a} ${xm},${b} ${x1},${b} L${x1},${b + hb} C${xm},${b + hb} ${xm},${a + ha} ${x0 + nodeW},${a + ha} Z`,
        fill, opacity: 0.85 }, s('title', null, title)));
    };
    for (const f of list) {
      const a = L.get(key(f.from_project)), b = R.get(key(f.to_project));
      const label = `${projectName(f.from_project)} → ${projectName(f.to_project)}`;
      for (const [n, fill, word] of [[f.observed_referrer, colors.get(key(f.from_project)), 'observed referrer'], [f.inferred_chronology, 'url(#hatch)', 'inferred from timing']]) {
        if (!n) continue;
        const hh = n * scale;
        band(a.y + a.used, b.y + b.used, hh, hh, fill, `${label}: ${fmtCount(n)} ${word}`);
        a.used += hh; b.used += hh;
      }
    }
    for (const [side, m, x, anchor, tx] of [[left, L, x0, 'end', x0 - 8], [right, R, x1, 'start', x1 + nodeW + 8]]) {
      for (const [k, v] of side) {
        const n = m.get(k);
        svg.append(s('rect', { x, y: n.y, width: nodeW, height: n.h, rx: 2, fill: colors.get(k) || '#7d8ea3' }),
          s('text', { x: tx, y: n.y + n.h / 2 + 4, 'text-anchor': anchor, fill: '#e7effa', 'font-size': 12 }, `${projectName(k === '(none)' ? '' : k)} (${fmtCount(v)})`));
      }
    }
    return h('div', { class: 'flows-wrap' }, svg);
  }

  // ---------- Events and security ----------

  const EVENT_FIELDS = [['service', 'Service'], ['host', 'Host'], ['source', 'Source'], ['event', 'Event'], ['action', 'Action']];

  // viewEvents lists requests, sign-ins, security and custom events with filters.
  async function viewEvents({ params, range, get }) {
    const f = { project: params.get('project') || '', kind: params.get('kind') || '', order: params.get('order') || 'desc',
      visitor: params.get('visitor') || '', session: params.get('session') || '', ...clientQuery(params) };
    for (const [k] of EVENT_FIELDS) f[k] = params.get(k) || '';
    const query = { ...f, limit: 100 };
    const [env, sec] = await Promise.all([get('events', query), soft(get('security', { project: f.project, host: f.host }))]);
    V.setUpdated(env.generated_at);
    const form = h('form', { class: 'filters', onsubmit: (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const next = { kind: fd.get('kind'), order: fd.get('order'), visitor: f.visitor, session: f.session, ...clientQuery(params) };
      for (const [k] of EVENT_FIELDS) next[k] = String(fd.get(k) || '').trim();
      location.hash = link('events', params, next);
    } },
    h('select', { class: 'select', name: 'kind', 'aria-label': 'Kind', onchange: (e) => e.target.form.requestSubmit() }, [['', 'Every kind'], ['http', 'Requests'], ['auth', 'Sign-ins'], ['security', 'Security'], ['custom', 'Custom events']]
      .map(([v, l]) => h('option', { value: v, selected: v === f.kind }, l))),
    EVENT_FIELDS.map(([k, l]) => h('input', { class: 'input short', name: k, placeholder: l, 'aria-label': l, value: f[k], maxlength: 128, pattern: '[A-Za-z0-9_.:\\-]+' })),
    h('select', { class: 'select', name: 'order', 'aria-label': 'Order', onchange: (e) => e.target.form.requestSubmit() }, h('option', { value: 'desc', selected: f.order === 'desc' }, 'Newest first'), h('option', { value: 'asc', selected: f.order === 'asc' }, 'Oldest first')),
    h('button', { class: 'btn', type: 'submit' }, 'Filter'));
    const chip = (label, key) => (f[key] ? h('span', { class: 'fchip on' }, label, h('a', { href: link('events', params, { ...f, [key]: '' }), class: 'chip-x', 'aria-label': `Remove the ${key} filter` }, '×')) : null);
    const list = pager(env.data, (cursor) => get('events', { ...query, cursor }).then((e) => e.data), (e) => eventRow(params, e), { noun: 'events', into: 'timeline' });
    list.box.append(list.body, list.foot);
    return [
      coverageBox(env, { what: 'Events' }),
      securityCard(sec),
      form,
      f.visitor || f.session ? h('div', { class: 'filters' }, f.visitor ? chip(['Only ', visitorLink(f.visitor)], 'visitor') : null, chip('Only one session', 'session')) : null,
      h('article', { class: 'card panel' }, panelHead('▤', 'Events', h('span', { class: 'muted' }, `${range.label} · ${f.order === 'asc' ? 'oldest' : 'newest'} first`)),
        list.empty ? h('div', { class: 'empty' }, 'No events match.') : list.box,
        h('p', { class: 'note' }, 'Open an event for its detail, its session and its line in Blackbox. Sampled security events each stand for several; their counts are never compared with requests.')),
    ];
  }

  // securityCard is sign-in decisions and sampled security actions, or why they aren't collected.
  function securityCard(sec) {
    const head = panelHead('⚠', 'Sign-ins and security');
    if (!sec) return null;
    if (sec.err) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, sec.err.message));
    const env = sec.value, d = env.data;
    const access = collected(env, 'cloudflare_access'), security = collected(env, 'cloudflare_security');
    if (!access && !security) {
      return h('article', { class: 'card panel' }, head, h('div', { class: 'all-clear off' }, h('i', { class: 'dot not_connected' }),
        'Not collected: Tide\'s Cloudflare sources are off, so sign-in decisions and security actions are unknown here, not zero.'));
    }
    return h('article', { class: 'card panel' }, head, coverageBox(env, { what: 'Security' }),
      h('div', { class: 'grid grid-1-1' },
        h('div', null, h('div', { class: 'eyebrow' }, 'Access decisions'), !access ? offValue('Cloudflare Access') : d.auth_decisions.length
          ? h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'Application'), h('th', { class: 'num' }, 'Allowed'), h('th', { class: 'num' }, 'Denied'))),
            h('tbody', null, d.auth_decisions.map((a) => h('tr', null, h('td', null, a.host || a.app || 'unknown'), h('td', { class: 'num' }, fmtCount(a.allowed)),
              h('td', { class: `num ${a.denied ? 'yellow' : ''}` }, fmtCount(a.denied))))))
          : h('div', { class: 'muted' }, 'None in this range.')),
        h('div', null, h('div', { class: 'eyebrow' }, 'Security actions (sampled)'), !security ? offValue('Cloudflare security events') : d.security_actions.length
          ? h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'Action'), h('th', { class: 'num' }, 'Sampled'), h('th', { class: 'num', title: 'Sampled events times their sample interval, as Tide estimates' }, 'Estimated'))),
            h('tbody', null, d.security_actions.map((a) => h('tr', null, h('td', null, a.action.replace(/_/g, ' '), a.source ? h('span', { class: 'muted' }, ` · ${a.source}`) : null),
              h('td', { class: 'num' }, fmtCount(a.sampled_events)), h('td', { class: 'num' }, `≈ ${fmtCount(a.estimated_events)}`)))))
          : h('div', { class: 'muted' }, 'None in this range.'))),
      h('p', { class: 'note' }, `${fmtCount(d.events_with_visitor)} of these events have a visitor from a trusted address; ${fmtCount(d.events_without_visitor)} don't.`));
  }

  // ---------- Collection ----------

  // viewCollection is Tide's own state: its sources, coverage, gaps and storage.
  async function viewCollection({ get }) {
    const [st, src, sto, health] = await Promise.all([
      soft(get('status', {}, { noRange: true })), soft(get('sources', {}, { noRange: true })), soft(get('storage', {}, { noRange: true })), soft(get('health', {}, { noRange: true }))]);
    const hp = health.value && health.value.health;
    // Tide's health answers without its database, so it still says something when the rest can't.
    const healthTile = statTile('Tide', 'server', hp ? h('span', { class: hp.ready ? 't-healthy' : 't-degraded' }, h('i', { class: `dot lg ${hp.ready ? 'healthy' : 'degraded'}` }), ' ', hp.ready ? 'Ready' : 'Not ready')
      : h('span', { class: 't-down' }, 'Unreachable'), hp ? (hp.ready ? `Version ${hp.version}` : hp.reason || 'Not ready') : (health.value && health.value.detail) || (health.err && health.err.message) || '');
    if (st.err) {
      if (st.err.code === 'not_connected') throw st.err;
      return [h('div', { class: 'grid grid-auto' }, healthTile), h('div', { class: 'error-box', role: 'alert' }, `Tide's status couldn't be read: ${st.err.message}`)];
    }
    V.setUpdated(st.value.generated_at);
    const d = st.value.data;
    const all = src.value ? src.value.data : d.sources;
    const sources = all.filter((x) => !auxiliary(x)), aux = all.filter(auxiliary);
    return [
      h('div', { class: 'grid grid-kpis' },
        healthTile,
        statTile('Ingesting', 'pulse', d.ingesting ? 'Yes' : h('span', { class: 't-degraded' }, 'No'), d.lease_note || `Since ${fmtFull(d.started_at)}`),
        statTile('Database', 'disk', fmtBytes(d.storage.database_bytes), `Warning level: ${d.storage.warning_level}`),
        statTile('Gaps noted, 24 hours', 'alert', fmtCount(d.gaps_noted_24h), 'Known or possible loss'),
        statTile('API answers', 'chart', fmtCount(d.api.requests), `${fmtCount(d.api.errors_5xx)} failed · ${fmtCount(d.api.throttled_429)} throttled`),
        statTile('API time, p95', 'gauge', isNum(d.api.p95_ms) ? `${d.api.p95_ms.toFixed(1)} ms` : '—', isNum(d.api.p50_ms) ? `p50 ${d.api.p50_ms.toFixed(1)} ms` : 'No answers timed')),
      h('article', { class: 'card panel', id: 'attention' }, panelHead('♧', 'Needs attention'),
        d.attention.length ? attnRows(d.attention)
          : h('div', { class: 'all-clear' }, h('i', { class: 'dot healthy' }), 'Tide reports nothing needing attention.')),
      h('article', { class: 'card panel' }, panelHead('◉', 'Sources'), sourcesTable(sources),
        h('p', { class: 'note' }, 'Delay is how late a source is; quiet is only how long ago its newest event happened, which is long on a quiet night and says nothing about a fault. ',
          `Durable counters run ${d.counter_semantics.durable}; runtime ones ${d.counter_semantics.runtime}. A source that is off is not collected: its counts are unknown, not zero.`)),
      auxCard(aux),
      storageCard(sto),
    ];
  }

  // sourcesTable is each source partition's state, delay, quiet time, history pass and counters.
  function sourcesTable(list) {
    return h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Source', 'State', 'Delay', 'Quiet for', 'Last read', 'Received', 'Accepted', 'Ignored', 'Duplicates', 'Malformed', 'Suppressed']
        .map((t, i) => h('th', { class: i >= 2 ? 'num' : '' }, t)))),
      h('tbody', null, list.map((x) => {
        const [sst, word] = SOURCE_STATE[x.state] || ['unknown', x.state];
        const off = x.state === 'disabled';
        const c = (v) => h('td', { class: 'num' }, off ? h('span', { class: 'muted' }, '—') : fmtCount(v));
        return h('tr', null,
          h('td', { class: 'name-cell' }, sourceName(x.source), h('div', { class: 'cov', title: x.label ? x.partition : '' }, `${x.label || x.partition} · ${words(x.capability)}`),
            x.note ? h('div', { class: 'cov' }, x.note) : null, lastError(x), warningList(x),
            backfillText(x.backfill),
            x.runtime && x.runtime.state === 'misconfigured' ? h('div', { class: 'cov t-degraded' }, 'Enabled in Tide\'s settings without its token') : null),
          h('td', null, badge(sst, word), x.consecutive_failures ? h('div', { class: 'cov' }, plural(x.consecutive_failures, 'failure', 'failures'), ' in a row') : null),
          h('td', { class: 'num', title: x.caught_up_at ? `Last reached its newest data ${fmtFull(x.caught_up_at)}` : '' }, isNum(x.delay_seconds) ? fmtSeconds(x.delay_seconds) : '—'),
          h('td', { class: 'num', title: x.newest_event_at ? `Newest event ${fmtFull(x.newest_event_at)}` : '' }, isNum(x.seconds_since_newest_event) ? fmtSeconds(x.seconds_since_newest_event) : '—'),
          h('td', { class: 'num', title: x.last_success_at ? fmtFull(x.last_success_at) : '' }, x.last_success_at ? ago(x.last_success_at) : (off ? 'off' : 'never')),
          c(x.durable.received), c(x.durable.accepted), c(x.durable.ignored), c(x.durable.deduplicated), c(x.durable.malformed), c(x.durable.suppressed));
      }))));
  }

  // lastError is a source's error; Tide clears it once the source answers again, so one that's there is current.
  const lastError = (x) => (x.last_error ? h('div', { class: 'cov t-down', title: x.last_error_at ? `Since ${fmtFull(x.last_error_at)}` : '' }, x.last_error) : null);
  // warningList is what a working source found wrong in what it read, such as a label Tide couldn't use.
  const warningList = (x) => (x.runtime && x.runtime.warnings && x.runtime.warnings.length
    ? h('ul', { class: 'notes cov t-degraded' }, x.runtime.warnings.map((w) => h('li', null, w))) : null);

  // backfillText is a one-time pass over a source's history: its range and progress.
  function backfillText(b) {
    if (!b) return null;
    const span = b.from && b.to ? ` over ${new Date(b.from).toLocaleDateString()} to ${new Date(b.to).toLocaleDateString()}` : '';
    if (b.state === 'complete') return h('div', { class: 'cov' }, `History read${span}${b.completed_at ? `, finished ${ago(b.completed_at)}` : ''}`);
    return h('div', { class: 'cov t-updating' }, `Reading its history${span}: ${isNum(b.progress) ? fmtPct(b.progress * 100, 0) : 'progress unknown'}`);
  }

  // auxCard is what only supports the sources: history passes and the address lists verification checks against.
  function auxCard(aux) {
    const lists = catalog ? catalog.verification_lists : [];
    if (!aux.length && !lists.length) return null;
    const row = (x) => {
      const [sst, word] = SOURCE_STATE[x.state] || ['unknown', x.state];
      const list = x.source === 'verification' ? lists.find((l) => l.id === x.partition) : null;
      const title = x.source === 'verification' ? `${(list && list.operator) || x.partition}'s address list`
        : x.source === 'sonar' ? sourceName(x.source) : `${sourceName(x.source)} history`;
      return h('tr', null,
        h('td', { class: 'name-cell' }, title,
          h('div', { class: 'cov' }, `${x.partition} · ${words(x.capability)}`), list ? h('div', { class: 'cov' }, `${plural(list.prefixes, 'address range', 'address ranges')} · checks ${list.agents.map(agentName).join(', ')}`) : null,
          x.source === 'sonar' && x.note ? h('div', { class: 'cov' }, x.note) : null,
          list && list.last_error ? h('div', { class: 'cov t-down' }, list.last_error) : lastError(x), warningList(x), backfillText(x.backfill)),
        h('td', null, badge(sst, word)),
        h('td', { class: 'num' }, isNum(x.delay_seconds) ? fmtSeconds(x.delay_seconds) : '—'),
        h('td', { class: 'num', title: x.last_success_at ? fmtFull(x.last_success_at) : '' }, x.last_success_at ? ago(x.last_success_at) : 'never'));
    };
    return h('article', { class: 'card panel' }, panelHead('⛓', 'History, address lists and project metadata'),
      h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Partition', 'State', 'Overdue by', 'Last loaded'].map((t, i) => h('th', { class: i >= 2 ? 'num' : '' }, t)))),
        h('tbody', null, aux.map(row)))),
      h('p', { class: 'note' }, 'These support the sources and never decide whether an answer is complete. An agent whose operator\'s list isn\'t loaded stays unverified, never verified. ',
        'Sonar\'s project list says which project owns each hostname and whether its traffic counts in the audience; while it fails, Tide keeps the last good one.'));
  }

  // GROWTH says what Tide's storage forecast rests on.
  const GROWTH = { samples: 'Daily size samples', stored_data: 'The age of the data it stores' };

  // storageCard is Tide's size against its thresholds, its growth and what takes the room.
  function storageCard(sto) {
    const head = panelHead('⛁', 'Storage');
    if (sto.err) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, sto.err.message));
    const d = sto.value.data;
    const gb = 1024 ** 3;
    const pct = d.urgent_gb ? d.database_bytes / (d.urgent_gb * gb) * 100 : null;
    const cats = Object.entries(d.category_bytes).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name: name.replace(/_/g, ' '), count }));
    const samples = d.daily_samples.map((x) => ({ t: Date.parse(x.day), v: x.database_bytes }));
    return h('article', { class: 'card panel grid' }, head,
      h('div', { class: 'grid grid-1-1' },
        h('div', null,
          h('div', { class: 'bar-row' }, h('span', { class: 'bar-label' }, 'Database'), h('span', { class: 'bar-pct' }, fmtBytes(d.database_bytes)),
            h('div', { class: 'bar-track', title: `Warning at ${d.warn_gb} GB, urgent at ${d.urgent_gb} GB` },
              h('div', { class: `bar-fill ${d.warning_level === 'urgent' ? 'bad' : d.warning_level === 'warning' ? 'warn' : ''}`, style: { width: `${Math.min(100, pct || 0)}%` } })),
            h('span', { class: 'bar-value' }, `of ${d.urgent_gb} GB`)),
          kv('Warning level', d.warning_level === 'none' ? 'None' : h('span', { class: 't-degraded' }, d.warning_level)),
          kv('Thresholds', `${d.warn_gb} GB warning, ${d.urgent_gb} GB urgent`),
          kv('Growth', d.growth_basis === 'none' ? h('span', { class: 'muted' }, 'Not enough data for a forecast')
            : isNum(d.growth_bytes_per_day) ? `${fmtBytes(d.growth_bytes_per_day)} a day, ${fmtBytes(d.growth_bytes_per_30_days)} in 30 days` : 'Not known yet'),
          kv('Warning reached in', d.growth_basis === 'none' ? h('span', { class: 'muted' }, 'Not enough data for a forecast')
            : isNum(d.projected_days_to_warn) ? `about ${fmtCount(Math.round(d.projected_days_to_warn))} days` : 'Not known yet'),
          d.growth_basis && d.growth_basis !== 'none' ? kv('Forecast from', GROWTH[d.growth_basis] || words(d.growth_basis)) : null,
          kv('Oldest event', d.oldest_event ? fmtFull(d.oldest_event) : '—'),
          kv('Last warned', d.last_warned_at ? fmtFull(d.last_warned_at) : 'Never'),
          h('ul', { class: 'notes' }, d.notes.map((n) => h('li', null, n)))),
        h('div', null, h('div', { class: 'eyebrow' }, 'By kind of data'), bars(cats, { fmt: fmtBytes, max: 10 }),
          d.categories_sampled_at ? h('div', { class: 'muted small' }, `Measured ${ago(d.categories_sampled_at)}`) : null)),
      samples.length > 1 ? [h('div', { class: 'eyebrow' }, 'Size, each day'),
        lineChart({ height: 140, series: [{ name: 'Database', color: SERIES[0], points: samples }], yMax: niceMax(Math.max(...samples.map((p) => p.v)) * 1.1),
          axis: fmtBytes, tipFmt: fmtBytes, unit: 'day', label: 'Tide\'s database size each day' })] : null);
  }
})();
