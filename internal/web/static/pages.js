'use strict';
// Vista's operations pages: Overview, Projects, a project, Infrastructure, Activity, Incidents, Logs and Data quality.
(() => {
  const V = window.Vista;
  const { h, put, mark, status, projectStatus, LABEL, isNum, date, plural, fmtCount, fmtPct, fmtMs, fmtUptime, fmtBytes, fmtRate, fmtBits, fmtSpan, fmtFull,
    ago, since, at, cap, dim, unknown, list, state, HOUR, DAY, OPS, rangeLabel, inRange, iso, href, go, note, a, projectHref, project, api, soft, cached, query,
    section, part, cols, figure, figures, facts, empty, hint, notice, failed, tag, more, choice, select, staleTag, staleOf, staleSources, ranking, meter, table, SERIES, ERR, WARN, chart, spark, dayStrip, tickTimes } = V;

  // ---------- Shared readings ----------
  // coreCount is the host's cores, or 0 when Sonar hasn't read them.
  const coreCount = (o) => (o.host.now && o.host.now.core_pcts ? o.host.now.core_pcts.length : 0);
  // cpuShare is a container's CPU as a share of the whole host, or of one core when the core count isn't known.
  const cpuShare = (c, cores) => (isNum(c.usage.cpu_cores) ? c.usage.cpu_cores / (cores || 1) * 100 : null);
  const cpuTip = (cores) => (cores ? `Share of the server's ${cores} cores, now` : 'Share of one core, now');
  const netRate = (c) => (isNum(c.usage.net_rx_bytes_per_s) ? c.usage.net_rx_bytes_per_s + (c.usage.net_tx_bytes_per_s || 0) : null);
  const sum = (items, f) => items.reduce((n, x) => n + (f(x) || 0), 0);
  // sumKnown is a sum, or null when none of the parts is known.
  const sumKnown = (items, f) => { const got = items.map(f).filter(isNum); return got.length ? got.reduce((x, y) => x + y, 0) : null; };
  const errorTone = (n, node) => (n ? h('span', { class: 'bad-text' }, node) : node);
  // logsHref is a search of the logs, keeping the range on the page.
  const logsHref = (params) => href('logs', params);
  const RANK = { down: 0, degraded: 1, unknown: 2, updating: 3, healthy: 4 };
  const NOT_READ = { sonar: 'Sonar can\'t be read, so this is unknown', blackbox: 'Blackbox can\'t be read, so this is unknown' };
  // sourceNotices names the sources behind a page that can't be read now.
  const sourceNotices = (sources) => (sources || []).filter((x) => x.state === 'unavailable' || x.state === 'stale')
    .map((x) => notice('warn', `${x.name} isn't answering.`, x.state === 'stale' ? 'What it reports here is its last answer. ' : 'What it reports is missing here. ', a(href('sources', { section: x.id }), 'Data quality')));

  // absent says why a source has nothing about a project: it can't be read, or it doesn't have it.
  const absent = (o, id, without) => { const x = (o.sources || []).find((y) => y.id === id); return !x || x.state === 'ok' ? without : x.state === 'not_connected' ? `${x.name} isn't connected.` : `${x.name} can't be read, so this is unknown.`; };

  // containerStatus is a container's state and health.
  function containerStatus(c) {
    if (c.state !== 'running') return status(c.state === 'restarting' ? 'degraded' : 'down', cap(c.state || 'unknown'), `Exit code ${c.exit_code}`);
    return c.health === 'unhealthy' ? status('down', 'Unhealthy') : c.health === 'starting' ? status('degraded', 'Starting') : status('healthy', 'Running');
  }
  const containerRank = (c) => (c.state !== 'running' ? 0 : c.health === 'unhealthy' ? 1 : c.health === 'starting' ? 2 : 3);

  // versionOf is the running version from Sonar, else the one Lighthouse last deployed, marked as such.
  const versionOf = (p) => (p.version ? h('span', { class: 'mono' }, p.version) : p.lighthouse && p.lighthouse.version
    ? h('span', { class: 'mono', tip: 'Deployed by Lighthouse; Sonar doesn\'t report the running version' }, p.lighthouse.version, dim(' deployed')) : unknown('No source reports its version'));
  const DEPLOYS = { ok: ['healthy', 'Deploying normally'], failing: ['degraded', 'Deploys failing'], broken: ['down', 'Broken'], stopped: ['unknown', 'Stopped'], not_deployed: ['unknown', 'Not deployed yet'] };
  const deployState = (st) => status(...(DEPLOYS[st] || ['unknown', cap(st)]));
  const checked = (p) => p.monitoring === 'outside check';

  // attentionRow is one thing that needs a look, with where to go for it.
  const attentionRow = (x) => h('li', null, mark(x.level, 10), h('div', null, h('div', { class: 'what' }, x.link ? h('a', { href: x.link, 'data-fk': `at-${x.title}` }, x.title) : x.title), x.detail ? h('div', { class: 'why' }, x.detail) : null),
    h('div', { class: 'when' }, x.at ? ago(x.at) : null, h('span', null, x.source)));
  // attentionList is rows of them, the first few until asked for all.
  function attentionList(id, items, limit = 7) {
    const box = h('div');
    const draw = () => put(box, h('ul', { class: 'attention' }, (state.shown[id] ? items : items.slice(0, limit)).map(attentionRow)),
      items.length > limit ? h('button', { type: 'button', class: 'link', 'data-fk': `${id}-all`, onclick: () => { state.shown[id] = !state.shown[id]; draw(); tickTimes(box); } }, state.shown[id] ? 'Show fewer' : `Show all ${items.length}`) : null);
    draw();
    return box;
  }

  // ---------- Events ----------
  const eventLevel = (e) => (e.kind === 'deploy' ? 'healthy' : e.kind === 'deploy_failed' ? 'down' : e.kind === 'log_gap' ? 'warn' : /down$/.test(e.title) ? 'down' : /degraded$/.test(e.title) ? 'degraded' : 'unknown');
  // stepsButton opens a deploy's steps, read when first opened.
  function stepsButton(id) {
    const box = h('div', { class: 'steps', hidden: true });
    const btn = h('button', { class: 'link', type: 'button', 'aria-expanded': 'false', 'data-fk': `steps-${id}`, onclick: async () => {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', String(!box.hidden));
      if (box.hidden || box.childNodes.length) return;
      put(box, dim('Reading the steps…'));
      try {
        const d = await api(`/api/v1/deployments/${id}`);
        put(box, d.steps.length ? h('ol', null, d.steps.map((st) => h('li', null, status(st.status === 'succeeded' ? 'healthy' : st.status === 'failed' ? 'down' : 'unknown', st.step),
          dim(st.finished_at ? ` ${fmtSpan((Date.parse(st.finished_at) - Date.parse(st.started_at)) / 1000)}` : ` ${st.status}`), st.status === 'failed' && st.log ? h('pre', null, st.log) : null))) : dim('Lighthouse recorded no steps for it.'));
      } catch (err) { put(box, failed(err)); }
    } }, 'Steps');
    return [btn, box];
  }
  // eventRow is one event on a timeline, with what it leads to.
  // clock is a time of day, under a heading that names the day.
  const clock = (v) => h('time', { datetime: v, tip: fmtFull(v) }, date(v).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  const eventHref = (e) => (e.kind === 'state' ? href('incidents', { project: e.project }) : e.kind === 'log_gap' ? e.link || href('activity', { kind: 'log_gap' }) : projectHref(e.project, { section: 'deploys' }));
  const eventRow = (e, { compact, inProject, inDay } = {}) => {
    const steps = !compact && e.deploy_id ? stepsButton(e.deploy_id) : [];
    return h('li', { class: 'event' }, h('span', { class: 'event-at' }, compact ? ago(e.at) : inDay ? clock(e.at) : at(e.at)), mark(eventLevel(e), 10),
    h('div', null, h('div', { class: 'what' }, compact ? h('a', { href: eventHref(e), 'data-fk': `ec-${e.kind}-${e.project}-${e.at}` }, e.title) : e.title, e.kind === 'log_gap' && e.container && !e.title.includes(e.container) ? dim(` in ${e.container}`) : null), e.detail ? h('div', { class: 'why' }, e.detail) : null, steps[1]),
    compact ? null : h('div', { class: 'links' }, e.project && !inProject ? project(e.project) : null, steps[0], e.kind === 'state' ? a(href('incidents', { project: e.project }), 'Incidents') : null,
      e.link ? h('a', { href: e.link, 'data-fk': `ev-${e.kind}-${e.project}-${e.at}` }, 'Logs around it') : null));
  };
  // eventRuns folds three or more neighboring events of one kind and project, and any log gaps of one place, into one row that opens.
  function eventRuns(events, opts = {}) {
    const out = [];
    for (const e of events) {
      const key = [e.kind, e.project, e.container, e.kind === 'state' ? eventLevel(e) : ''].join('|');
      const last = e.kind === 'log_gap' ? out.find((x) => x.key === key) : out[out.length - 1];
      if (last && last.key === key) last.items.push(e); else out.push({ key, items: [e] });
    }
    return out.flatMap(({ items }) => {
      if (items.length < (items[0].kind === 'log_gap' ? 2 : 3)) return items.map((e) => eventRow(e, opts));
      const e = items[0], rest = h('ul', { class: 'events inner', hidden: true });
      const btn = h('button', { type: 'button', class: 'link', 'aria-expanded': 'false', 'data-fk': `run-${e.kind}-${e.at}`, onclick: () => {
        rest.hidden = !rest.hidden;
        btn.setAttribute('aria-expanded', String(!rest.hidden));
        if (!rest.childNodes.length) { V.add(rest, items.map((x) => eventRow(x, { ...opts, compact: false }))); tickTimes(rest); }
      } }, `Show all ${items.length}`);
      const subject = e.kind === 'log_gap' ? e.container || e.project : e.project;
      const what = { deploy: 'deploys', deploy_failed: 'failed deploys', log_gap: 'log gaps', state: 'spells of trouble' }[e.kind] || 'events';
      const title = `${items.length} ${what}${subject ? ` in ${subject}` : ''}${e.kind === 'log_gap' ? '' : ' in a row'}`;
      return [h('li', { class: 'event' }, h('span', { class: 'event-at' }, opts.compact ? ago(e.at) : opts.inDay ? clock(e.at) : at(e.at)), mark(eventLevel(e), 10),
        h('div', null, h('div', { class: 'what' }, opts.compact ? a(href('activity', { project: e.project, kind: e.kind }), title) : title), h('div', { class: 'why' }, 'Since ', at(items[items.length - 1].at)), rest),
        opts.compact ? null : h('div', { class: 'links' }, e.project && !opts.inProject ? project(e.project) : null, btn))];
    });
  }

  // errorTotals adds up error and warning lines, for one project or all of them.
  function errorTotals(errors, name) {
    if (!errors) return null;
    const mine = errors.buckets.filter((b) => !name || b.project === name);
    return { error: sum(mine, (b) => b.error), warn: sum(mine, (b) => b.warn) };
  }
  // errorChart is error and warning lines per bucket; choosing a time opens its lines.
  function errorChart(id, errors, range, name, { height = 120 } = {}) {
    const step = errors.bucket === 'day' ? DAY : HOUR;
    const first = Math.floor(range.from / step) * step, n = Math.ceil((range.to - first) / step);
    const err = Array.from({ length: n }, (_, i) => ({ t: first + i * step, v: 0 })), warn = err.map((p) => ({ ...p }));
    for (const b of errors.buckets) {
      const i = Math.floor((Date.parse(b.start) - first) / step);
      if ((!name || b.project === name) && i >= 0 && i < n) { err[i].v += b.error; warn[i].v += b.warn; }
    }
    return chart(id, { kind: 'columns', height, unit: errors.bucket === 'day' ? 'day' : 'time', bucket: step, from: first, to: first + n * step, since: range.from, label: 'Error and warning lines over time',
      series: [{ name: 'Errors', color: ERR, points: err }, { name: 'Warnings', color: WARN, points: warn }], pickText: 'Click or drag to open these lines',
      pick: (from, to) => { location.hash = href('logs', { from: iso(Math.max(from, range.from)), to: iso(to), project: name, level: 'warn' }); } });
  }

  // ---------- Overview ----------
  // verdict is the ecosystem's condition in one sentence.
  function verdict(o) {
    const serious = o.attention.filter((x) => x.level === 'down' || x.level === 'degraded'), bad = o.sources.filter((x) => x.state === 'stale' || x.state === 'unavailable');
    const t = o.totals, warnings = o.attention.length - serious.length;
    if (serious.length) return [serious.some((x) => x.level === 'down') ? 'down' : 'degraded', serious.length === 1 && !warnings ? serious[0].title : `${plural(serious.length, 'problem')}${warnings ? ` and ${plural(warnings, 'warning')}` : ''}`];
    if (bad.length) return ['warn', `${bad.map((x) => x.name).join(' and ')} ${bad.length === 1 ? 'isn\'t' : 'aren\'t'} answering, so some of this is unknown`];
    if (t.total && t.healthy + t.updating === t.total && o.spark.state === 'healthy') return ['healthy', 'Everything is working'];
    return ['unknown', 'Some states are unknown'];
  }
  // gauge is a resource now, its trend over the range and a color only near its limit.
  const gauge = (label, value, under, line, pct, to) => h('div', { class: 'fig gauge' }, h('dt', null, label),
    h('dd', { class: `fig-val ${pct > 90 ? 'bad-text' : pct > 75 ? 'warn-text' : ''}` }, h('a', { href: to, 'data-fk': `g-${label}` }, value)), h('dd', { class: 'fig-sub' }, under), h('dd', null, line));
  // mainLink is the host's network interface with traffic: its rates now and its history.
  function mainLink(host) {
    const now = (host.now && host.now.network) || [], live = now.find((n) => isNum(n.rx_bytes_per_s)) || null;
    const name = live ? live.interface : host.network[0] && host.network[0].interface;
    return { name, now: live, series: host.network.find((n) => n.interface === name) || null };
  }
  const diskPct = (p) => (isNum(p.disk_used_bytes) && p.disk_total_bytes ? p.disk_used_bytes / p.disk_total_bytes * 100 : null);

  // heaviest ranks containers by what they use now.
  function heaviest(o) {
    const cores = coreCount(o), by = { cpu: ['CPU', (c) => cpuShare(c, cores), (v) => fmtPct(v, 1)], memory: ['Memory', (c) => c.usage.memory_bytes, fmtBytes], network: ['Network', netRate, fmtBits] };
    const box = h('div');
    const draw = () => {
      const k = state.topBy || 'cpu', [, value, fmt] = by[k];
      const items = (o.containers || []).map((c) => ({ name: c.name || c.service, value: value(c), href: projectHref(c.project, { section: 'resources' }) })).filter((x) => isNum(x.value)).sort((x, y) => y.value - x.value).slice(0, 6);
      put(box, choice('Measure', Object.entries(by).map(([id, [text]]) => [id, text]), k, (v) => { state.topBy = v; draw(); box.querySelector(`[data-fk="Measure-${v}"]`).focus(); }),
        o.containers ? ranking('heaviest', items, { fmt, none: 'Sonar has no measurements yet.' }) : empty(NOT_READ.sonar));
    };
    draw();
    return box;
  }

  // recoveredList is what already ended, a line each.
  const recoveredList = (items) => h('ul', { class: 'recovered' }, items.slice(0, 4).map((x) => h('li', null, mark('recovered', 10), x.link ? h('a', { href: x.link, tip: x.detail, 'data-fk': `rec-${x.title}` }, x.title) : h('span', { tip: x.detail }, x.title), h('span', { class: 'when' }, ago(x.at)))),
    items.length > 4 ? h('li', null, h('span'), a(href('activity', { range: '24h' }), `${items.length - 4} more`)) : null);

  // calm says nothing needs attention, claiming no more than the sources tell.
  const calm = (o) => (o.sources.every((x) => x.state === 'ok') && o.totals.total && o.totals.healthy === o.totals.total ? h('p', { class: 'fine' }, mark('healthy'), 'Nothing. Every source is answering and every project is healthy.')
    : h('p', { class: 'fine' }, mark('info'), 'Nothing, as far as the connected sources report.'));

  V.page('overview', { title: 'Overview', ranges: OPS, async render({ range, signal }) {
    const [o, act] = await Promise.all([V.overview(range.key), soft(api(`/api/v1/activity?range=${range.key}`, { signal }))]);
    const n = o.host.now, cores = coreCount(o), pts = o.host.points, net = mainLink(o.host), d = n && n.disk, db = o.databases, t = o.totals;
    const [tone, said] = verdict(o);
    const running = o.containers ? o.containers.filter((c) => c.state === 'running').length : null;
    const answering = o.sources.filter((x) => x.state === 'ok').length, connected = o.sources.filter((x) => x.state !== 'not_connected').length;
    const errs = o.errors ? o.errors.totals : null, errors = errs && sum(errs, (x) => x.error);
    const infra = (key) => href('infrastructure', { section: key });
    const line = (values, label, max) => spark(values, { label: `${label} over the range`, max });
    const lesser = o.attention.length;
    const events = act.value ? eventRuns(act.value.events.slice(0, 60), { compact: true }).slice(0, 7) : null;
    return { title: 'Overview', at: o.generated_at, body: [
      h('div', { class: `verdict ${V.TONE[tone] || 'none'}`, 'data-key': 'verdict' }, mark(tone, 20), h('div', null, h('p', { class: 'verdict-said', role: 'status' }, said),
        h('p', { class: 'verdict-facts' }, t.total ? a(href('projects'), `${t.healthy} of ${t.total} projects healthy`) : dim('Projects unknown'), running != null ? a(infra('containers'), `${plural(running, 'container')} running`) : null,
          a(href('sources'), `${answering} of ${connected} sources answering`), errs ? h('a', { href: logsHref({ level: 'error' }), 'data-fk': 'v-errors' }, errorTone(errors, `${plural(errors, 'error line')}`)) : dim('Errors unknown'), staleTag(staleOf(o, 'projects', 'containers', 'errors'))))),
      cols('two-wide',
        section('Needs attention', { key: 'attention', cls: 'lead' }, lesser ? attentionList('attention', o.attention) : calm(o),
          o.recovered.length ? part('Recovered in the last 24 hours', recoveredList(o.recovered)) : null),
        section('What changed', { key: 'changes', end: a(href('activity'), 'All activity'), stale: staleSources(act.value && act.value.sources) },
          act.err ? failed(act.err) : events.length ? h('ul', { class: 'events compact' }, events) : empty(`Nothing ${inRange(range)}, as far as the sources that answer know.`))),
      section('Resources', { key: 'resources', end: a(href('infrastructure'), 'Infrastructure'), stale: staleOf(o, 'host', 'databases') }, n ? h('dl', { class: 'figs gauges' },
        gauge('CPU', fmtPct(n.cpu_pct, 0), cores ? `of ${cores} cores, load ${n.load1.toFixed(2)}` : `load ${n.load1.toFixed(2)}`, line(pts.map((p) => (p.cpu_pct ? p.cpu_pct.avg : null)), 'CPU', 100), n.cpu_pct, infra('host')),
        gauge('Memory', fmtPct(n.memory_used_pct, 0), `${fmtBytes(n.memory_used)} of ${fmtBytes(n.memory_total)}`, line(pts.map((p) => (p.mem_used_pct ? p.mem_used_pct.avg : null)), 'Memory', 100), n.memory_used_pct, infra('host')),
        gauge('Disk', d ? fmtPct(d.used_pct, 0) : '—', d ? `${fmtBytes(d.available)} free` : 'Not measured', line(pts.map(diskPct), 'Disk', 100), d ? d.used_pct : 0, infra('storage')),
        gauge('Database connections', db ? fmtCount(db.connections) : '—', db ? `of ${db.max_connections} allowed` : 'Not read', null, db ? db.connections / db.max_connections * 100 : 0, infra('databases')),
        gauge('Network', net.now ? fmtBits(net.now.rx_bytes_per_s + net.now.tx_bytes_per_s) : '—', net.now ? `↓ ${fmtBits(net.now.rx_bytes_per_s)} ↑ ${fmtBits(net.now.tx_bytes_per_s)}` : 'Not measured',
          net.series ? line(net.series.points.map((p) => (p.minutes ? p.rx_bytes + p.tx_bytes : null)), 'Network traffic') : null, 0, infra('network'))) : empty(NOT_READ.sonar)),
      section('Projects', { key: 'projects', sub: `errors ${inRange(range)}`, end: a(href('projects'), 'Compare projects'), stale: staleOf(o, 'projects', 'errors') }, o.projects.length ? h('ul', { class: 'matrix' },
        o.projects.slice().sort((x, y) => RANK[x.state] - RANK[y.state] || (x.infrastructure ? 1 : 0) - (y.infrastructure ? 1 : 0) || x.name.localeCompare(y.name)).map((p) => h('li', null, h('span', { tip: LABEL[p.state] }, mark(p.state, 10), h('span', { class: 'sr' }, LABEL[p.state])), project(p.name),
          p.errors && p.errors.error ? h('a', { class: 'count', href: logsHref({ project: p.name, level: 'error' }), 'data-fk': `m-${p.name}` }, plural(p.errors.error, 'error')) : null))) : empty(NOT_READ.sonar)),
      cols('two', section('Repeated errors', { key: 'repeated', sub: rangeLabel(range.key), end: a(logsHref({ level: 'error' }), 'All error lines'), stale: staleOf(o, 'errors') }, repeated(o)),
        section('Heaviest containers', { key: 'heaviest', sub: 'Now', end: a(infra('containers'), 'All containers'), stale: staleOf(o, 'containers') }, heaviest(o))),
    ] };
  } });

  // repeated is the errors Blackbox saw more than once, most often first.
  function repeated(o, name, limit = 6) {
    if (!o.errors || !o.errors.groups) return empty(NOT_READ.blackbox);
    const groups = o.errors.groups.filter((g) => !name || g.project === name).slice(0, limit);
    if (!groups.length) return empty(name && o.errors.total_groups > o.errors.groups.length ? 'None among the most frequent errors.' : 'No error lines in this range.');
    return h('ul', { class: 'repeats' }, groups.map((g) => h('li', null, h('b', null, `×${fmtCount(g.count)}`), h('div', null, h('a', { class: 'mono', href: logsHref({ around: g.newest_id }), 'data-fk': `rep-${g.newest_id}` }, g.fingerprint),
      h('div', { class: 'why' }, name ? null : [g.project ? project(g.project) : g.service, ' '], 'last ', ago(g.last_seen), ', first ', ago(g.first_seen))))));
  }

  // ---------- Projects ----------
  V.page('projects', { title: 'Projects', ranges: OPS, async render({ range, params }) {
    const o = await V.overview(range.key), cores = coreCount(o), t = o.totals;
    const f = { q: params.get('q') || '', type: params.get('type') || '', state: params.get('state') || '' };
    const use = new Map(o.projects.map((p) => { const mine = (o.containers || []).filter((c) => c.project === p.name); return [p.name, { list: mine, cpu: sumKnown(mine, (c) => cpuShare(c, cores)), memory: sumKnown(mine, (c) => c.usage.memory_bytes),
      limit: mine.length && mine.every((c) => c.memory_limit) ? sum(mine, (c) => c.memory_limit) : 0 }]; }));
    const requests = (p) => { const on = (p.traffic || []).filter((x) => x.origin); return on.length ? sum(on, (x) => x.origin.requests) : null; };
    const columns = [
      { key: 'name', label: 'Project', sort: (p) => p.name, cell: (p) => [project(p.name), checked(p) ? h('div', { class: 'under' }, 'Public') : null] },
      { key: 'state', label: 'Health', sort: (p) => RANK[p.state], cell: (p) => [projectStatus(p), h('div', { class: 'under' }, p.state_since ? [p.state_since_exact ? 'for ' : 'for over ', since(p.state_since)] : null)] },
      { key: 'version', label: 'Version', sort: (p) => (p.lighthouse && p.lighthouse.deployed_at ? Date.parse(p.lighthouse.deployed_at) : null), first: 'desc', tip: 'Sorts by the last deploy', cell: (p) => [versionOf(p),
        h('div', { class: 'under' }, !p.lighthouse ? unknown(absent(o, 'lighthouse', 'Lighthouse doesn\'t deploy it.'), 'deploy time unknown') : p.lighthouse.state === 'ok' ? (p.lighthouse.deployed_at ? ago(p.lighthouse.deployed_at) : '') : deployState(p.lighthouse.state))] },
      { key: 'errors', label: 'Errors', num: true, tip: `Error lines ${inRange(range)}, and warnings under them`, sort: (p) => (p.errors ? p.errors.error : null), cell: (p) => (p.errors ? [h('a', { href: logsHref({ project: p.name, level: 'error' }), 'data-fk': `pe-${p.name}` }, errorTone(p.errors.error, fmtCount(p.errors.error))),
        p.errors.warn ? h('div', { class: 'under' }, plural(p.errors.warn, 'warning')) : null] : unknown(NOT_READ.blackbox)) },
      { key: 'cpu', label: 'CPU', num: true, tip: cpuTip(cores), sort: (p) => use.get(p.name).cpu, cell: (p) => (isNum(use.get(p.name).cpu) ? fmtPct(use.get(p.name).cpu, 1) : unknown('Not measured')) },
      { key: 'memory', label: 'Memory', num: true, tip: 'In use now, of its limit', sort: (p) => use.get(p.name).memory, cell: (p) => { const u = use.get(p.name); return isNum(u.memory) ? [fmtBytes(u.memory), h('div', { class: 'under' }, u.limit ? `of ${fmtBytes(u.limit)}` : 'no limit')] : unknown('Not measured'); } },
      { key: 'requests', label: 'Requests', num: true, hide: 'm', tip: o.traffic ? `Logged by its services, ${rangeLabel(o.traffic.range).toLowerCase()}, monitors included` : 'Tide can\'t be read', sort: requests, cell: (p) => { const v = requests(p); return isNum(v) ? h('a', { href: projectHref(p.name, { section: 'traffic' }), 'data-fk': `pr-${p.name}` }, fmtCount(v), p.tide && p.tide.shared_with.length ? '*' : '') : unknown(p.traffic && p.traffic.length ? 'Its services log no requests Tide can count' : 'Tide lists no site of it'); } },
      { key: 'response', label: 'Response', num: true, hide: 'm', tip: 'Outside check, median of the last hour', sort: (p) => p.response_ms ?? null, cell: (p) => (isNum(p.response_ms) ? fmtMs(p.response_ms) : unknown(checked(p) ? 'No successful check in the last hour' : 'Not checked from outside')) },
      { key: 'uptime', label: 'Uptime, 30 d', num: true, first: 'asc', sort: (p) => p.uptime_30d.pct, cell: (p) => [fmtUptime(p.uptime_30d), h('div', { class: 'under' }, `${Math.round(p.uptime_30d.coverage_pct)}% observed`)] },
      { key: 'days', label: 'Last 30 days', hide: 's', cell: (p) => dayStrip(p.days.slice(-30)) },
    ];
    const box = h('div'), count = h('span');
    const draw = () => {
      const rows = o.projects.filter((p) => p.name.toLowerCase().includes(f.q.trim().toLowerCase()) && (!f.state || p.state === f.state) && (!f.type || (f.type === 'infrastructure') === !!p.infrastructure));
      count.textContent = rows.length === o.projects.length ? plural(rows.length, 'project') : `${rows.length} of ${plural(o.projects.length, 'project')}`;
      put(box, table('projects', columns, rows, { none: o.projects.length ? 'No project matches.' : NOT_READ.sonar, groups: [['Applications', (p) => !p.infrastructure], ['Infrastructure', (p) => p.infrastructure]] }));
      tickTimes(box);
    };
    draw();
    // Filters live in the address, so Back returns to the same list, and never touch what a project's page is.
    const set = (k, v) => { f[k] = v; note({ [k]: v }); draw(); };
    const shared = o.projects.filter((p) => p.tide && p.tide.shared_with.length);
    return { title: 'Projects', sub: 'Every project Sonar watches. Open one for its health, resources, deploys, traffic and logs.', at: o.generated_at, body: [
      ...sourceNotices(o.sources),
      section('All projects', { key: 'all', sub: count, stale: staleOf(o, 'projects', 'errors', 'deploys', 'containers'), cls: 'bare' }, h('div', { class: 'filters' },
        h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Find a project'), h('input', { type: 'search', placeholder: 'Find a project', value: f.q, 'data-fk': 'projects-q', oninput: (e) => set('q', e.target.value) })),
        select('Type', [['', 'Every type'], ['applications', 'Applications'], ['infrastructure', 'Infrastructure']], f.type, (v) => set('type', v)),
        select('Health', [['', 'Any health'], ...['down', 'degraded', 'unknown', 'updating', 'healthy'].filter((k) => t[k] || f.state === k).map((k) => [k, `${LABEL[k]} (${t[k]})`])], f.state, (v) => set('state', v))), box,
      hint('Uptime leaves out time nobody observed. ', shared.length ? `* Tide counts ${shared.map((p) => p.name).join(' and ')} together where no label says which one owns a site.` : null)),
    ] };
  } });

  // ---------- A project ----------
  // problemsOf lists a project's failing checks, stopped or unhealthy containers and failing deploys.
  function problemsOf(p, containers) {
    const out = [];
    for (const c of p.checks || []) if (c.state !== 'operational') out.push({ level: c.state === 'down' ? 'down' : 'degraded', title: `The outside check of ${c.url} is ${c.state}`, source: 'Sonar', at: c.last_at,
      detail: [c.last_status ? `HTTP ${c.last_status}` : 'No answer', c.last_error, c.consecutive_failures ? `${plural(c.consecutive_failures, 'failure')} in a row` : ''].filter(Boolean).join(', ') });
    for (const c of containers) {
      const name = c.name || c.service;
      const said = { exited: 'has exited', dead: 'is dead', restarting: 'keeps restarting', paused: 'is paused', created: 'hasn\'t started', removing: 'is being removed' }[c.state];
      if (c.state !== 'running') out.push({ level: c.state === 'restarting' ? 'degraded' : 'down', title: `Container ${name} ${said || 'isn\'t running'}`, source: 'Sonar', at: c.finished_at, detail: [`Exit code ${c.exit_code}`, c.restart_count ? plural(c.restart_count, 'restart') : ''].filter(Boolean).join(', ') });
      else if (c.health === 'unhealthy' || c.health === 'starting') out.push({ level: c.health === 'unhealthy' ? 'down' : 'degraded', title: `Container ${name} is ${c.health}`, source: 'Sonar', detail: 'Its Docker healthcheck is failing or hasn\'t passed yet' });
    }
    const lh = p.lighthouse;
    if (lh && (lh.state === 'failing' || lh.state === 'broken')) out.push({ level: 'degraded', title: lh.state === 'broken' ? 'Lighthouse reports it broken' : 'Its deploys are failing', source: 'Lighthouse', at: lh.last_error_at, detail: lh.last_error });
    return out;
  }
  // unpinned is true for a pulled image without a version; one Compose builds is named after its project.
  const unpinned = (c) => /(:latest|^[^:@]+)$/.test(c.image) && !c.image.startsWith(`${c.project}-`);
  // containersTable is containers with their state and use now.
  function containersTable(id, containers, cores, { inProject } = {}) {
    const uptime = (c) => (c.state === 'running' && date(c.started_at) ? Date.now() - Date.parse(c.started_at) : null);
    return table(id, [
      { key: 'name', label: 'Container', sort: (c) => c.name || c.service, cell: (c) => [h('span', { class: 'mono' }, c.name || c.service), inProject ? null : h('div', { class: 'under' }, c.project ? project(c.project) : 'no project')] },
      { key: 'status', label: 'State', sort: containerRank, cell: containerStatus },
      { key: 'cpu', label: 'CPU', num: true, tip: cpuTip(cores), sort: (c) => cpuShare(c, cores), cell: (c) => fmtPct(cpuShare(c, cores), 1) },
      { key: 'memory', label: 'Memory', num: true, tip: 'In use now, of its limit', sort: (c) => c.usage.memory_bytes ?? null, cell: (c) => [fmtBytes(c.usage.memory_bytes), h('div', { class: `under ${c.memory_limit ? '' : 'warn-text'}`, tip: c.memory_limit ? '' : 'Nothing stops it from using the server\'s whole memory' }, c.memory_limit ? `of ${fmtBytes(c.memory_limit)}` : 'no limit')] },
      { key: 'net', label: 'Network', num: true, tip: 'Received and sent, now', sort: netRate, cell: (c) => (isNum(c.usage.net_rx_bytes_per_s) ? h('span', { class: 'nowrap' }, `↓ ${fmtBits(c.usage.net_rx_bytes_per_s)} ↑ ${fmtBits(c.usage.net_tx_bytes_per_s)}`) : '—') },
      { key: 'disk', label: 'Disk I/O', num: true, hide: 'm', tip: 'Read and written, now', sort: (c) => sumKnown([c.usage.blk_read_bytes_per_s, c.usage.blk_write_bytes_per_s], (x) => x), cell: (c) => (isNum(c.usage.blk_read_bytes_per_s) ? h('span', { class: 'nowrap' }, `R ${fmtRate(c.usage.blk_read_bytes_per_s)} W ${fmtRate(c.usage.blk_write_bytes_per_s)}`) : '—') },
      { key: 'restarts', label: 'Restarts', num: true, tip: 'Since the container was created', sort: (c) => c.restart_count, cell: (c) => h('span', { class: c.restart_count ? 'warn-text' : '' }, fmtCount(c.restart_count)) },
      { key: 'uptime', label: 'Up for', num: true, sort: uptime, cell: (c) => (c.state === 'running' ? since(c.started_at) : ['stopped ', ago(c.finished_at)]) },
      { key: 'image', label: 'Image', hide: 'm', sort: (c) => c.image, cell: (c) => [h('span', { class: 'mono clip', tip: c.image }, c.image), unpinned(c) ? h('div', { class: 'under warn-text', tip: 'Not pinned to a version, so what runs can change on the next pull' }, 'no fixed version') : null] },
    ], containers.slice().sort((x, y) => containerRank(x) - containerRank(y) || (y.usage.cpu_cores || 0) - (x.usage.cpu_cores || 0)), { none: 'No container matches.' });
  }
  // usageCharts is a project's CPU and memory over the range, a line per service.
  function usageCharts(name, u, cores) {
    if (!u) return dim('Reading its history…');
    if (u.err) return failed(u.err);
    const { services, from, to } = u.value;
    if (!services.length) return empty('Sonar has no measurements of it in this range.');
    const lines = (f) => services.slice(0, 4).map((sv, i) => ({ name: sv.service, color: SERIES[i], points: sv.points.map((p) => ({ t: Date.parse(p.t), v: f(p) })) }));
    const pts = services[0].points, bucket = pts.length > 1 ? Date.parse(pts[1].t) - Date.parse(pts[0].t) : 0;
    const base = { from: Date.parse(from), to: Date.parse(to), bucket, height: 150, pickText: 'Drag to open its logs then', pick: (x, y) => { location.hash = href('logs', { project: name, from: iso(x), to: iso(y) }); } };
    return [h('div', { class: 'cols two inner' }, part(cores ? `CPU, share of ${cores} cores` : 'CPU, share of one core', chart(`cpu-${name}`, { ...base, scale: 'pct', label: `${name} CPU over time`, series: lines((p) => (p.cpu_cores ? p.cpu_cores.avg / (cores || 1) * 100 : null)) })),
      part('Memory', chart(`mem-${name}`, { ...base, scale: 'bytes', label: `${name} memory over time`, series: lines((p) => (p.memory_bytes ? p.memory_bytes.avg : null)) }))), services.length > 4 ? hint(`The first 4 of ${services.length} services are drawn.`) : null];
  }
  // incidentRows is incidents as a table; together marks the ones that began with others.
  const cause = (detail) => (detail || '').replace(/^For .+?\.(?: (?=[A-Z])|$)/, ''); // the table has its length already
  function incidentsTable(id, incidents, { inProject, together } = {}) {
    return table(id, [
      { key: 'start', label: 'Began', sort: (i) => Date.parse(i.start), first: 'desc', cell: (i) => at(i.start) },
      inProject ? null : { key: 'project', label: 'Project', sort: (i) => i.project, cell: (i) => project(i.project) },
      { key: 'state', label: 'State', sort: (i) => i.state, cell: (i) => status(i.state) },
      { key: 'lasted', label: 'Lasted', num: true, sort: (i) => Date.parse(i.end) - Date.parse(i.start), cell: (i) => (i.ongoing ? [since(i.start), h('div', { class: 'under bad-text' }, 'ongoing')] : [fmtSpan((Date.parse(i.end) - Date.parse(i.start)) / 1000), i.over ? null : h('div', { class: 'under', tip: 'Sonar hasn\'t reported it operational since' }, 'recovery not seen')]) },
      { key: 'detail', label: 'What wasn\'t up', cell: (i) => [h('div', { class: 'detail' }, cause(i.detail) || dim('Sonar gave no detail')), together && together(i) ? h('div', { class: 'under' }, together(i)) : null] },
      { key: 'links', label: '', cell: (i) => h('a', { class: 'nowrap', 'data-fk': `il-${i.project}-${i.start}`, href: href('logs', { project: i.project, from: iso(Date.parse(i.start) - 3 * 60e3), to: iso(Math.min(Date.parse(i.end) + 3 * 60e3, Date.now())) }) }, 'Logs then') },
    ], incidents, { limit: inProject ? 5 : 25, none: 'None in the last 30 days.' });
  }

  V.page('projects/:name', { title: 'Project', ranges: OPS, async render(ctx) {
    const { args: { name }, range, signal } = ctx, enc = encodeURIComponent(name);
    const o = await V.overview(range.key);
    const p = o.projects.find((x) => x.name === name);
    if (!p) return V.tide.projectPage(ctx, name, o);
    const view = (d) => projectView(ctx, p, o, d);
    ctx.show(view({}));
    const [usage, act, history, inc, lines, releases, tide] = await Promise.all([
      soft(api(`/api/v1/projects/${enc}/usage?range=${range.key}`, { signal })), soft(cached(`/api/v1/activity?range=${range.key}`, 12)), soft(cached('/api/v1/activity?range=30d', 60)), soft(cached('/api/v1/incidents', 60)),
      soft(api(query('/api/v1/logs', { project: name, level: 'error', range: range.key, limit: 6 }), { signal })), p.lighthouse ? soft(cached(`/api/v1/projects/${enc}/releases`, 60)) : null, has(p) ? soft(V.tide.project(ctx, p, o)) : null]);
    return view({ done: true, usage, act, history, inc, lines, releases, tide });
  } });

  // projectView is a project's page: only the parts it has something to say in.
  function projectView(ctx, p, o, d) {
    const { range } = ctx, { name } = p, cores = coreCount(o);
    const containers = (o.containers || []).filter((c) => c.project === name), problems = problemsOf(p, containers);
    const memory = sumKnown(containers, (c) => c.usage.memory_bytes), limit = containers.length && containers.every((c) => c.memory_limit) ? sum(containers, (c) => c.memory_limit) : 0, cpu = sumKnown(containers, (c) => cpuShare(c, cores));
    const waiting = (x, draw) => (!x ? (d.done ? null : dim('Reading…')) : x.err ? failed(x.err) : draw(x.value));
    const deploys = d.history && d.history.value ? d.history.value.events.filter((e) => e.project === name && (e.kind === 'deploy' || e.kind === 'deploy_failed')) : null;
    const incidents = d.inc && d.inc.value && d.inc.value.incidents ? d.inc.value.incidents.filter((i) => i.project === name) : null;
    const seen = p.days.filter((x) => x.state !== 'no_data'), hurt = seen.filter((x) => x.down_minutes).length;
    const urls = (p.services || []).map((x) => x.public_url).filter(Boolean);
    const hosts = (p.services || []).filter((x) => x.hosts.length);
    const tide = d.tide && d.tide.value;
    const quiet = p.state === 'healthy' && !problems.length;
    const storage = [p.disk && isNum(p.disk.data_bytes) ? ['Data folder', `${fmtBytes(p.disk.data_bytes)}, ${plural(p.disk.data_files, 'file')}`] : null, p.disk ? ['Images', fmtBytes(p.disk.image_bytes)] : null,
      p.disk ? [h('span', { tip: 'What its containers wrote outside their volumes' }, 'Containers'), fmtBytes(p.disk.container_bytes)] : null, p.disk && p.disk.volume_bytes ? ['Volumes', fmtBytes(p.disk.volume_bytes)] : null,
      ...(p.databases || []).map((x) => [`Database ${x.name}`, `${fmtBytes(x.size_bytes)}, ${plural(x.connections, 'connection')}`])].filter(Boolean);
    return { title: name, crumbs: [['Projects', href('projects')]], at: o.generated_at, sub: `${p.infrastructure ? 'Infrastructure' : 'Application'}${urls.length ? ` at ${urls.map((u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '')).join(', ')}` : ''}`, body: [
      h('div', { class: `verdict small ${V.TONE[p.state] || 'none'}`, 'data-key': 'verdict' }, mark(p.state, 16), h('div', null, h('p', { class: 'verdict-said', role: 'status' }, p.state === 'unknown' && p.last_known ? `Unknown. It was ${LABEL[p.last_known].toLowerCase()} when Sonar last answered` : LABEL[p.state],
        p.state_since && p.state !== 'unknown' ? h('span', { class: 'verdict-for' }, p.state_since_exact ? ' for ' : ' for over ', since(p.state_since)) : null),
      h('p', { class: 'verdict-facts' }, h('span', null, 'Version ', versionOf(p)), p.lighthouse ? h('span', null, p.lighthouse.deployed_at ? ['deployed ', ago(p.lighthouse.deployed_at)] : deployState(p.lighthouse.state)) : null,
        h('span', { tip: checked(p) ? 'Sonar calls its public address' : 'Sonar only knows whether its containers run' }, checked(p) ? 'checked from outside' : 'known by its containers only'), staleTag(staleOf(o, 'projects', 'containers', 'errors'))))),
      problems.length ? section('What\'s wrong', { key: 'problems', cls: 'lead' }, attentionList(`wrong-${name}`, problems)) : !quiet && (p.state === 'down' || p.state === 'degraded') ? hint('No check or container explains it here. Its newest error lines may.') : null,
      figures(figure('Uptime, 30 days', fmtUptime(p.uptime_30d), `${Math.round(p.uptime_30d.coverage_pct)}% of the time observed`), checked(p) ? figure('Response', fmtMs(p.response_ms), 'outside check, last hour') : null,
        figure('Error lines', p.errors ? errorTone(p.errors.error, fmtCount(p.errors.error)) : unknown(NOT_READ.blackbox), p.errors ? plural(p.errors.warn, 'warning') : '', p.errors ? logsHref({ project: name, level: 'error' }) : null),
        figure('CPU now', fmtPct(cpu, 1), cores ? `of ${cores} cores` : 'of one core'), figure('Memory now', fmtBytes(memory), limit ? `of ${fmtBytes(limit)}` : containers.length ? 'no limit on every container' : 'no containers'),
        tide ? tide.figures : null),
      V.jumps([['availability', 'Availability'], ['resources', 'Resources'], ['deploys', 'Deploys'], has(p) || hosts.length ? ['traffic', 'Traffic'] : null, tide && tide.audience ? ['audience', 'Audience'] : null, ['logs', 'Errors and logs'], ['activity', 'Activity'], ['details', 'Details']]),
      section('Availability', { key: 'availability', sub: `${plural(hurt, 'day')} with downtime of the ${seen.length} observed`, end: a(href('incidents', { project: name }), 'Incidents') }, dayStrip(p.days, { large: true }),
        p.days.length ? h('div', { class: 'strip-axis' }, h('span', null, V.fmtDay(p.days[0].date, true)), h('span', null, `${fmtUptime(p.uptime_90d)} over 90 days, ${Math.round(p.uptime_90d.coverage_pct)}% observed`), h('span', null, 'Today, UTC')) : null,
        p.checks && p.checks.length ? table(`checks-${name}`, [{ key: 'url', label: 'Outside check', cell: (c) => h('span', { class: 'mono' }, c.url) }, { key: 'state', label: 'State', cell: (c) => status(c.state === 'operational' ? 'healthy' : c.state) },
          { key: 'answer', label: 'Last answer', cell: (c) => [c.last_status ? `HTTP ${c.last_status}` : c.last_at ? 'No answer' : 'Not checked yet', isNum(c.last_latency_ms) ? `, ${fmtMs(c.last_latency_ms)}` : ''] }, { key: 'at', label: 'Checked', num: true, cell: (c) => ago(c.last_at) }], p.checks) : null,
        incidents && incidents.length ? part(`Incidents, last 30 days (${incidents.length})`, incidentsTable(`inc-${name}`, incidents, { inProject: true })) : d.inc && d.inc.err ? failed(d.inc.err) : null),
      section('Resources', { key: 'resources', stale: staleOf(o, 'containers') }, !o.containers ? empty(NOT_READ.sonar) : containers.length ? containersTable(`ctr-${name}`, containers, cores, { inProject: true }) : empty('Sonar reports no containers for it.'),
        usageCharts(name, d.usage, cores), storage.length ? part('Storage', facts(storage)) : null),
      section('Deploys', { key: 'deploys', sub: 'Last 30 days', stale: staleOf(o, 'deploys'), end: p.lighthouse ? a(href('activity', { project: name, kind: 'deploy', range: '30d' }), 'In activity') : null },
        p.lighthouse ? facts(['State', deployState(p.lighthouse.state)], ['Follows', p.lighthouse.mode === 'releases' ? 'Version tags' : 'Its branch'], p.lighthouse.last_error ? ['Last problem', [p.lighthouse.last_error, ' ', ago(p.lighthouse.last_error_at)]] : null) : hint(absent(o, 'lighthouse', 'Lighthouse doesn\'t deploy it.')),
        d.history && d.history.err ? failed(d.history.err) : !deploys ? dim('Reading…') : table(`dep-${name}`, [{ key: 'at', label: 'When', sort: (e) => Date.parse(e.at), cell: (e) => at(e.at) }, { key: 'version', label: 'Version', cell: (e) => h('span', { class: 'mono' }, e.version || '—') },
          { key: 'outcome', label: 'Outcome', cell: (e) => (e.kind === 'deploy' ? status('healthy', 'Deployed') : status('down', 'Failed')) }, { key: 'detail', label: 'Detail', cell: (e) => [e.detail, e.deploy_id ? h('div', { class: 'under' }, stepsButton(e.deploy_id)) : null] }, { key: 'source', label: 'Reported by', hide: 's', cell: (e) => e.source }], deploys, { limit: 6, none: 'None in the last 30 days.' }),
        d.releases && d.releases.value && d.releases.value.releases.length ? more(`rel-${name}`, `Releases (${d.releases.value.releases.length})`, () => table(`rel-t-${name}`, [{ key: 'tag', label: 'Release', cell: (r) => h('span', { class: 'mono' }, r.tag) }, { key: 'status', label: 'Status', cell: (r) => cap(r.status) },
          { key: 'at', label: 'Published', cell: (r) => at(r.published_at || r.created_at) }, { key: 'note', label: 'Note', cell: (r) => r.note || '' }], d.releases.value.releases, { limit: 10 })) : null),
      ...(!has(p) ? [hosts.length ? section('Traffic', { key: 'traffic' }, empty(absent(o, 'tide', 'Tide doesn\'t count its traffic.'))) : null] : d.tide ? (d.tide.err ? [section('Traffic', { key: 'traffic' }, failed(d.tide.err))] : [...tide.traffic, tide.audience]) : [section('Traffic', { key: 'traffic' }, dim('Reading…'))]),
      section('Errors and logs', { key: 'logs', sub: rangeLabel(range.key), stale: staleOf(o, 'errors'), end: list([a(logsHref({ project: name, level: 'error' }), 'Its errors'), a(logsHref({ project: name }), 'all its logs')]) },
        d.act && d.act.value && d.act.value.errors && range.key !== '1h' && p.errors && p.errors.error + p.errors.warn ? errorChart(`err-${name}`, d.act.value.errors, range, name, { height: 90 }) : null,
        h('div', { class: 'cols two inner' }, part('Newest error lines', waiting(d.lines, (x) => (x.records.length ? h('div', { class: 'logs brief' }, x.records.map((r) => logRow(r, { inProject: true }))) : empty(`None ${inRange(range)}.`)))), part('Repeated errors', repeated(o, name)))),
      section('Activity', { key: 'activity', sub: rangeLabel(range.key), end: a(href('activity', { project: name }), 'All its activity') }, waiting(d.act, (x) => { const mine = x.events.filter((e) => e.project === name); return mine.length ? h('ul', { class: 'events' }, eventRuns(mine, { inProject: true }).slice(0, 8)) : empty(`Nothing ${inRange(range)}, as far as the sources that answer know.`); })),
      section('Details', { key: 'details' }, p.services && p.services.length ? table(`svc-${name}`, [{ key: 'service', label: 'Service', cell: (x) => h('span', { class: 'mono' }, x.service) }, { key: 'state', label: 'State', cell: (x) => [status(x.state), x.counted ? null : h('div', { class: 'under' }, 'one-off job, not counted')] },
        { key: 'hosts', label: 'Addresses', cell: (x) => (x.hosts.length ? x.hosts.map((v) => h('div', { class: 'mono' }, v)) : dim('none')) }, { key: 'analytics', label: 'Its traffic counts as', cell: (x) => (!x.hosts.length ? '' : x.analytics === 'operational-only' ? 'Operational only, never audience' : x.analytics === 'audience' ? 'Audience' : unknown('Its label can\'t be read', 'unknown')) }], p.services) : hint('Sonar\'s detail of its services can\'t be read.'),
      p.tide ? hint(`Tide counts it as ${p.tide.name}`, p.tide.shared_with.length ? [', together with ', list(p.tide.shared_with.map((x) => project(x)))] : '', '.') : hosts.length ? null : hint('It has no public address, so it has no visitor or traffic figures.')),
    ] };
  }
  // has is true for a project Tide counts or lists a site of.
  const has = (p) => !!(p.tide || (p.traffic && p.traffic.length));

  // ---------- Infrastructure ----------
  // hostChart is the server's CPU, memory and disk over the range, with deploys marked under it.
  function hostChart(host) {
    const pts = host.points.map((p) => ({ t: Date.parse(p.t), p }));
    // One-minute averages: five-second extremes would show a short build as a full CPU.
    const line = (key) => pts.map(({ t, p }) => ({ t, v: p[key] ? p[key].avg : null, min: p[key] ? p[key].minute_min : null, max: p[key] ? p[key].minute_max : null }));
    return chart('host', { scale: 'pct', max: 100, height: 220, bucket: host.bucket_seconds * 1000, from: host.from ? Date.parse(host.from) : undefined, to: host.to ? Date.parse(host.to) : undefined, label: 'CPU, memory and disk use over time', none: 'Sonar has no history of the server in this range.',
      series: [{ name: 'CPU', color: SERIES[0], points: line('cpu_pct'), band: true }, { name: 'Memory', color: SERIES[1], points: line('mem_used_pct'), band: true }, { name: 'Disk', color: SERIES[2], points: pts.map(({ t, p }) => ({ t, v: diskPct(p) })) }],
      marks: host.deploys.map((x) => ({ t: Date.parse(x.started), bad: x.outcome !== 'ok', label: `${x.project} ${x.to || ''} ${x.outcome === 'ok' ? 'deployed' : x.outcome}`.replace(/\s+/g, ' ') })),
      pickText: 'Drag to open the logs of that time', pick: (from, to) => { location.hash = href('logs', { from: iso(from), to: iso(to) }); } });
  }
  V.page('infrastructure', { title: 'Infrastructure', ranges: OPS, async render({ range, params }) {
    const o = await V.overview(range.key), n = o.host.now, cores = coreCount(o), db = o.databases, disk = o.disk, net = mainLink(o.host), sp = o.spark, d = n && n.disk;
    const rate = (p, k) => (p.minutes ? p[k] / (p.minutes * 60) : null);
    const f = { q: params.get('q') || '', show: params.get('show') || '' }, box = h('div'), count = h('span');
    const draw = () => {
      const rows = (o.containers || []).filter((c) => `${c.name} ${c.project} ${c.image}`.toLowerCase().includes(f.q.trim().toLowerCase()) && (!f.show || (f.show === 'trouble' ? containerRank(c) < 3 || c.restart_count > 0 : f.show === 'unlimited' ? !c.memory_limit : true)));
      count.textContent = o.containers ? `${rows.length === o.containers.length ? '' : `${rows.length} of `}${o.containers.length}` : '';
      put(box, o.containers ? containersTable('containers', rows, cores) : empty(NOT_READ.sonar));
      tickTimes(box);
    };
    draw();
    const set = (k, v) => { f[k] = v; note({ [k]: v }); draw(); };
    const share = (b) => b / d.total * 100, reserved = d ? d.total - d.used - d.available : 0;
    const use = disk && disk.projects.map((p) => ({ ...p, all: (p.data_bytes || 0) + p.image_bytes + p.container_bytes + p.volume_bytes })).sort((x, y) => y.all - x.all);
    const services = o.projects.filter((p) => p.infrastructure), silent = o.infrastructure.filter((i) => !i.reported);
    const sub = 'The server every project runs on';
    // Without Sonar nothing here is known: said once, not in every section.
    if (!n && !o.containers) return { title: 'Infrastructure', sub, at: o.generated_at, body: [...(sourceNotices(o.sources).length ? sourceNotices(o.sources) : [empty(NOT_READ.sonar)]), o.logs && o.logs.max_bytes ? section('Storage', { key: 'storage' }, meter('Log storage', o.logs.stored_bytes / o.logs.max_bytes * 100, `${fmtBytes(o.logs.stored_bytes)} of its ${fmtBytes(o.logs.max_bytes)} cap`)) : null] };
    return { title: 'Infrastructure', sub, at: o.generated_at, body: [
      h('div', { class: `verdict small ${V.TONE[sp.state] || 'none'}`, 'data-key': 'verdict' }, mark(sp.state, 16), h('div', null, h('p', { class: 'verdict-said', role: 'status' }, sp.state === 'unknown' ? 'The server\'s state is unknown' : `The server is ${(LABEL[sp.state] || sp.state).toLowerCase()}`),
        h('p', { class: 'verdict-facts' }, n ? h('span', null, 'up for ', since(n.booted_at)) : dim('Sonar hasn\'t read it'), n ? h('span', null, 'read ', ago(n.read_at)) : null, ...sp.reasons.map((x) => h('span', null, x)), staleTag(staleOf(o, 'host'))))),
      sp.conditions.length ? section('Conditions', { key: 'conditions', cls: 'lead' }, h('ul', { class: 'attention' }, sp.conditions.map((c) => h('li', null, mark(c.level === 'critical' ? 'down' : 'degraded'), h('div', null, h('div', { class: 'what' }, c.message)), h('div', { class: 'when' }, h('span', null, 'since '), at(c.since)))))) : null,
      V.jumps([['host', 'Host'], ['storage', 'Storage'], ['network', 'Network'], ['databases', 'Databases'], ['containers', 'Containers'], ['services', 'Services']]),
      section('Host', { key: 'host', sub: rangeLabel(o.host.range), stale: staleOf(o, 'host') }, n ? figures(figure('CPU', fmtPct(n.cpu_pct), cores ? `${(n.cpu_pct / 100 * cores).toFixed(1)} of ${cores} cores busy` : 'now'),
        figure('Load', h('span', { class: cores && n.load1 > cores ? 'warn-text' : '', tip: 'Processes running or waiting, averaged over one minute. Above the core count, work waits' }, n.load1.toFixed(2)), `5 min ${n.load5.toFixed(2)}, 15 min ${n.load15.toFixed(2)}`),
        figure('Memory', fmtPct(n.memory_used_pct), `${fmtBytes(n.memory_used)} of ${fmtBytes(n.memory_total)}`), figure('Swap', n.swap_total ? fmtPct(n.swap_used / n.swap_total * 100) : 'None', n.swap_total ? `${fmtBytes(n.swap_used)} of ${fmtBytes(n.swap_total)}` : 'the server has no swap')) : empty(NOT_READ.sonar),
      hostChart(o.host), hint('The shading is the range of one-minute averages.')),
      section('Storage', { key: 'storage', sub: disk ? ['by project, measured ', ago(disk.measured_at)] : null, stale: staleOf(o, 'disk', 'logs') }, h('div', { class: 'cols narrow-wide inner' }, h('div', null, d ? [meter('Filesystem', d.used_pct, `${fmtBytes(d.used)} of ${fmtBytes(d.total)}`),
        disk ? [isNum(disk.totals.data_bytes) ? meter('Data folders', share(disk.totals.data_bytes), fmtBytes(disk.totals.data_bytes)) : null, meter('Images', share(disk.totals.image_bytes), fmtBytes(disk.totals.image_bytes)), meter('Volumes', share(disk.totals.volume_bytes), fmtBytes(disk.totals.volume_bytes)), meter('Build cache', share(disk.totals.build_cache_bytes), fmtBytes(disk.totals.build_cache_bytes))] : null,
        d.inodes ? meter('File entries', (d.inodes - d.inodes_free) / d.inodes * 100, `${fmtPct((d.inodes - d.inodes_free) / d.inodes * 100)} of inodes`) : null] : empty(NOT_READ.sonar),
      o.logs && o.logs.max_bytes ? meter('Log storage', o.logs.stored_bytes / o.logs.max_bytes * 100, `${fmtBytes(o.logs.stored_bytes)} of its ${fmtBytes(o.logs.max_bytes)} cap`) : null,
      d ? hint(`${fmtBytes(d.available)} free. `, reserved > 0 ? `Used and free don't add up to the total: ${fmtBytes(reserved)} is reserved for the system.` : null) : null),
      use ? table('disk', [{ key: 'project', label: 'Project', sort: (p) => p.project, cell: (p) => project(p.project) }, { key: 'all', label: 'In all', num: true, sort: (p) => p.all, cell: (p) => fmtBytes(p.all) },
        { key: 'data', label: 'Data folder', num: true, sort: (p) => p.data_bytes ?? null, cell: (p) => [isNum(p.data_bytes) ? fmtBytes(p.data_bytes) : dim('none'), p.data_unreadable ? h('div', { class: 'under warn-text' }, `${p.data_unreadable} unreadable`) : null] }, { key: 'images', label: 'Images', num: true, tip: 'Only layers no other project shares', sort: (p) => p.image_bytes, cell: (p) => fmtBytes(p.image_bytes) },
        { key: 'containers', label: 'Containers', num: true, hide: 's', tip: 'What containers wrote outside their volumes', sort: (p) => p.container_bytes, cell: (p) => fmtBytes(p.container_bytes) }, { key: 'volumes', label: 'Volumes', num: true, hide: 's', sort: (p) => p.volume_bytes, cell: (p) => fmtBytes(p.volume_bytes) }], use, { limit: 8 }) : empty('Sonar hasn\'t measured each project\'s storage yet, or can\'t be read.'))),
      section('Network', { key: 'network', sub: net.name ? `${net.name}, ${rangeLabel(o.host.range).toLowerCase()}` : null, stale: staleOf(o, 'host') }, net.now ? figures(figure('Received now', fmtBits(net.now.rx_bytes_per_s)), figure('Sent now', fmtBits(net.now.tx_bytes_per_s))) : null,
        net.series ? chart('network', { scale: 'bits', height: 150, bucket: o.host.bucket_seconds * 1000, from: o.host.from ? Date.parse(o.host.from) : undefined, to: o.host.to ? Date.parse(o.host.to) : undefined, label: `Traffic on ${net.name} over time`,
          series: [{ name: 'Received', color: SERIES[0], points: net.series.points.map((p) => ({ t: Date.parse(p.t), v: rate(p, 'rx_bytes') })) }, { name: 'Sent', color: SERIES[1], points: net.series.points.map((p) => ({ t: Date.parse(p.t), v: rate(p, 'tx_bytes') })) }] }) : empty('Sonar has no network history.')),
      section('Databases', { key: 'databases', sub: db ? ['sparkdb, read ', ago(db.read_at)] : null, stale: staleOf(o, 'databases') }, db ? [meter('Connections', db.connections / db.max_connections * 100, `${db.connections} of ${db.max_connections}`), table('databases', [{ key: 'name', label: 'Database', sort: (x) => x.name, cell: (x) => h('span', { class: 'mono' }, x.name) },
        { key: 'project', label: 'Project', sort: (x) => x.project, cell: (x) => (x.project ? project(x.project) : dim('none')) }, { key: 'size', label: 'Size', num: true, sort: (x) => x.size_bytes, cell: (x) => fmtBytes(x.size_bytes) },
        { key: 'conn', label: 'Connections', num: true, sort: (x) => x.connections, cell: (x) => [fmtCount(x.connections), x.active ? dim(`, ${x.active} active`) : null] }], db.databases.slice().sort((x, y) => y.size_bytes - x.size_bytes), { limit: 12 })] : empty('Sonar hasn\'t read the database server, or can\'t be read.')),
      section('Containers', { key: 'containers', sub: count, stale: staleOf(o, 'containers') }, h('div', { class: 'filters' }, h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Find a container'), h('input', { type: 'search', placeholder: 'Find a container, project or image', value: f.q, 'data-fk': 'ctr-q', oninput: (e) => set('q', e.target.value) })),
        select('Show', [['', 'Every container'], ['trouble', 'Not healthy or restarted'], ['unlimited', 'Without a memory limit']], f.show, (v) => set('show', v))), box),
      section('Infrastructure services', { key: 'services', stale: staleOf(o, 'projects') }, table('services', [{ key: 'name', label: 'Service', sort: (p) => p.name, cell: (p) => project(p.name) }, { key: 'state', label: 'Health', sort: (p) => RANK[p.state], cell: projectStatus }, { key: 'version', label: 'Version', cell: versionOf },
        { key: 'uptime', label: 'Uptime, 30 d', num: true, sort: (p) => p.uptime_30d.pct, cell: (p) => [fmtUptime(p.uptime_30d), h('div', { class: 'under' }, `${Math.round(p.uptime_30d.coverage_pct)}% observed`)] }, { key: 'days', label: 'Last 30 days', hide: 's', cell: (p) => dayStrip(p.days.slice(-30)) }], services, { none: NOT_READ.sonar }),
      silent.length ? hint(`Sonar doesn't report ${silent.map((i) => i.name).join(', ')} yet.`) : null),
    ] };
  } });

  // ---------- Activity ----------
  V.page('activity', { title: 'Activity', ranges: OPS, async render({ range, params, signal }) {
    const x = await api(`/api/v1/activity?range=${range.key}`, { signal });
    const name = params.get('project') || '', kind = params.get('kind') || '';
    const mine = x.events.filter((e) => !name || e.project === name), rows = mine.filter((e) => !kind || e.kind === kind || (kind === 'deploy' && e.kind === 'deploy_failed'));
    const count = (k) => mine.filter((e) => e.kind === k).length, errs = errorTotals(x.errors, name);
    // tally counts a kind of event, unknown rather than zero when none of its sources can be read.
    const gone = (id) => x.sources.some((y) => y.id === id && (y.state === 'unavailable' || y.state === 'not_connected'));
    const tally = (n, ...ids) => (!n && ids.every(gone) ? unknown(ids.length > 1 ? 'Neither Lighthouse nor Sonar can be read, so this is unknown' : NOT_READ[ids[0]]) : fmtCount(n)), failures = count('deploy_failed'), deploys = count('deploy') + failures;
    // Events under a heading for each local day, newest first.
    const days = [];
    for (const e of rows.slice(0, state.shown.activity || 120)) { const day = new Date(e.at).toDateString(); if (!days.length || days[days.length - 1].day !== day) days.push({ day, events: [] }); days[days.length - 1].events.push(e); }
    const dayName = (d) => (d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - DAY).toDateString() ? 'Yesterday' : new Date(d).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }));
    return { title: 'Activity', sub: 'Deploys, health changes and log gaps, in the order they happened', at: x.generated_at,
      tools: select('Project', [['', 'Every project'], ...x.projects.map((p) => [p, p])], name, (v) => go({ project: v })), body: [
        ...sourceNotices(x.sources),
        figures(figure('Deploys', tally(deploys, 'lighthouse', 'sonar'), failures ? h('span', { class: 'bad-text' }, `${failures} failed`) : deploys ? 'none failed' : ''), figure('Health changes', tally(count('state'), 'sonar'), 'down or degraded', href('incidents', { project: name })), figure('Log gaps', tally(count('log_gap'), 'blackbox'), 'lines may be missing'),
          figure('Error lines', errs ? errorTone(errs.error, fmtCount(errs.error)) : unknown(NOT_READ.blackbox), errs ? plural(errs.warn, 'warning') : '', errs ? logsHref({ project: name, level: 'error' }) : null)),
        x.errors && range.key !== '1h' ? section('Errors and warnings', { key: 'errors', sub: `per ${x.errors.bucket}${name ? `, ${name}` : ''}`, stale: staleSources(x.sources) }, errorChart('activity-errors', x.errors, range, name, { height: 110 })) : null,
        section('Timeline', { key: 'timeline', sub: `${plural(rows.length, 'event')}, newest first` }, h('div', { class: 'filters' }, choice('Kind', [['', 'All'], ['deploy', 'Deploys'], ['deploy_failed', 'Failed deploys'], ['state', 'Health'], ['log_gap', 'Log gaps']], kind, (v) => go({ kind: v }))),
          rows.length ? days.map((d) => h('div', { class: 'day' }, h('h3', null, dayName(d.day)), h('ul', { class: 'events' }, eventRuns(d.events, { inDay: true })))) : empty('Nothing matches, as far as the sources that answer know.'),
          rows.length > (state.shown.activity || 120) ? h('button', { type: 'button', class: 'link', 'data-fk': 'act-more', onclick: () => { state.shown.activity = (state.shown.activity || 120) + 200; V.redraw(); } }, `Show more of the ${fmtCount(rows.length)} events`) : null,
          x.notes.map((t) => hint(t))),
      ] };
  } });

  // ---------- Incidents ----------
  V.page('incidents', { title: 'Incidents', async render({ params, signal }) {
    const [inc, ov] = await Promise.all([api('/api/v1/incidents', { signal }), soft(V.overview())]);
    const o = ov.value, name = params.get('project') || '', which = params.get('state') || '', view = params.get('view') || '';
    // Only Sonar's latest answer says what's active: an old one leaves it unknown rather than zero.
    const current = !!(o && o.projects.length && !o.projects.some((p) => p.last_known)), all = inc.incidents || [];
    const now = current ? o.projects.filter((p) => !name || p.name === name) : [], active = now.filter((p) => p.state === 'down' || p.state === 'degraded'), unsure = now.filter((p) => p.state === 'unknown');
    // calmly says no trouble is known, without calling an unknown project well.
    const calmly = () => (!now.length ? h('p', { class: 'fine' }, mark('unknown'), `Unknown: Sonar doesn't report ${name}.`) : unsure.length ? h('p', { class: 'fine' }, mark('unknown'), name ? `${name}'s state is unknown.` : unsure.length === now.length ? 'Unknown: Sonar has no current state for any project.' : 'No project is known to be down or degraded.')
      : h('p', { class: 'fine' }, mark(name ? now[0].state : 'healthy'), !name ? 'No project is down or degraded.' : now[0].state === 'updating' ? `${name} is updating.` : `${name} is up.`));
    const rows = all.filter((i) => (!name || i.project === name) && (!which || i.state === which)), mine = all.filter((i) => !name || i.project === name);
    const lasted = (i) => (Date.parse(i.end) - Date.parse(i.start)) / 1000, down = sum(mine.filter((i) => i.state === 'down'), lasted), worse = sum(mine.filter((i) => i.state === 'degraded'), lasted);
    const projects = [...new Set([...all.map((i) => i.project), ...inc.availability.map((x) => x.project)])].sort();
    const others = new Map();
    for (const i of all) if (i.group) others.set(i.group, [...(others.get(i.group) || []), i]);
    const together = (i) => { const with_ = [...new Set((others.get(i.group) || []).map((x) => x.project))].filter((x) => x !== i.project); return with_.length ? `Began within two minutes of ${with_.join(', ')}` : ''; };
    // Projects in trouble per UTC day, with the days nobody observed shaded rather than left looking calm.
    const end = Math.floor(Date.now() / DAY) * DAY + DAY, first = end - 90 * DAY, zero = () => Array.from({ length: 90 }, (_, i) => ({ t: first + i * DAY, v: 0 })), perDown = zero(), perWorse = zero();
    for (const d of inc.days) { const i = Math.round((Date.parse(`${d.date}T00:00:00Z`) - first) / DAY); if (i >= 0 && i < 90 && (!name || d.project === name)) (d.state === 'down' ? perDown : perWorse)[i].v++; }
    const seen = new Set(o ? o.projects.filter((p) => !name || p.name === name).flatMap((p) => p.days.filter((d) => d.state !== 'no_data').map((d) => d.date)) : []);
    const shades = !o ? [] : perDown.filter((p) => !seen.has(iso(p.t).slice(0, 10))).map((p) => ({ from: p.t, to: p.t + DAY, kind: 'unknown', name: 'Nobody observed', label: 'Not observed that day: unknown, not free of incidents' }));
    const byName = new Map(o ? o.projects.map((p) => [p.name, p]) : []);
    const stats = inc.availability.filter((x) => !name || x.project === name).map((x) => { const his = all.filter((i) => i.project === x.project); return { ...x, count: his.length, down: sum(his.filter((i) => i.state === 'down'), lasted), degraded: sum(his.filter((i) => i.state === 'degraded'), lasted) }; });
    const repeats = [...new Set(rows.map((i) => i.project))].map((p) => ({ project: p, items: rows.filter((i) => i.project === p) })).sort((x, y) => y.items.length - x.items.length);
    return { title: 'Incidents', sub: 'When projects were down or degraded. Incidents cover the last 30 days, the daily history the last 90.', at: inc.generated_at,
      tools: select('Project', [['', 'Every project'], ...projects.map((p) => [p, p])], name, (v) => go({ project: v })), body: [
        ...sourceNotices(inc.sources),
        section('Now', { key: 'now', cls: 'lead' }, !current ? h('p', { class: 'fine' }, mark('unknown'), 'Unknown: Sonar\'s current states can\'t be read. What follows is its last answer.') : active.length ? h('ul', { class: 'attention' }, active.map((p) => h('li', null, mark(p.state, 10),
          h('div', null, h('div', { class: 'what' }, project(p.name), ` is ${p.state}`), h('div', { class: 'why' }, (all.find((i) => i.project === p.name && i.ongoing) || {}).detail || problemsOf(p, (o.containers || []).filter((c) => c.project === p.name)).map((x) => x.title).join(', ') || 'Its page has the detail')), h('div', { class: 'when' }, h('span', null, 'for '), since(p.state_since)))))
          : calmly(), !name && unsure.length && unsure.length < now.length ? hint('Sonar has no current state for ', list(unsure.map((p) => project(p.name))), '.') : null),
        inc.incidents ? figures(figure('Incidents, 30 days', fmtCount(mine.length), `in ${plural(new Set(mine.map((i) => i.project)).size, 'project')}`), figure('Time down, 30 days', fmtSpan(down), name ? 'in all' : 'added up over projects'), figure('Time degraded, 30 days', fmtSpan(worse), name ? 'in all' : 'added up over projects'),
          !name && inc.overall_30d ? figure('Public projects up, 30 days', fmtUptime(inc.overall_30d), `${Math.round(inc.overall_30d.coverage_pct)}% observed`) : null) : empty('Sonar\'s state changes can\'t be read.'),
        section('Projects in trouble each day', { key: 'days', sub: 'Last 90 days, UTC' }, chart('incident-days', { kind: 'columns', unit: 'day', bucket: DAY, from: first, to: end, height: 130, label: 'Projects down or degraded each day', shades, series: [{ name: 'Down', color: ERR, points: perDown }, { name: 'Degraded', color: WARN, points: perWorse }] })),
        section('History', { key: 'history', sub: `${plural(rows.length, 'incident')}, last 30 days` }, h('div', { class: 'filters' }, choice('State', [['', 'All'], ['down', 'Down'], ['degraded', 'Degraded']], which, (v) => go({ state: v })), choice('Order', [['', 'By time'], ['project', 'By project']], view, (v) => go({ view: v }))),
          !inc.incidents ? empty('Sonar\'s state changes can\'t be read.') : view === 'project' ? repeats.map((r) => more(`rep-${r.project}`, [h('b', null, r.project), ` ${plural(r.items.length, 'incident')}, ${fmtSpan(sum(r.items, lasted))} in all`], () => [h('p', null, project(r.project, `Open ${r.project}`)), incidentsTable(`hist-${r.project}`, r.items, { inProject: true, together })]))
            : incidentsTable('history', rows, { together })),
        section('Availability by project', { key: 'availability' }, table('availability', [{ key: 'project', label: 'Project', sort: (x) => x.project, cell: (x) => project(x.project) }, { key: 'count', label: 'Incidents, 30 d', num: true, sort: (x) => x.count, cell: (x) => (x.count ? a(href('incidents', { project: x.project, section: 'history' }), fmtCount(x.count)) : '0') },
          { key: 'down', label: 'Time down', num: true, sort: (x) => x.down, cell: (x) => (x.down ? fmtSpan(x.down) : dim('none')) }, { key: 'u30', label: 'Uptime, 30 d', num: true, first: 'asc', sort: (x) => x.uptime_30d.pct, cell: (x) => [fmtUptime(x.uptime_30d), h('div', { class: 'under' }, `${Math.round(x.uptime_30d.coverage_pct)}% observed`)] },
          { key: 'u90', label: 'Uptime, 90 d', num: true, first: 'asc', hide: 's', sort: (x) => x.uptime_90d.pct, cell: (x) => [fmtUptime(x.uptime_90d), h('div', { class: 'under' }, `${Math.round(x.uptime_90d.coverage_pct)}% observed`)] }, { key: 'days', label: 'Last 30 days', hide: 's', cell: (x) => dayStrip(((byName.get(x.project) || {}).days || []).slice(-30)) }], stats, { none: 'Sonar can\'t be read.' }), inc.notes.map((t) => hint(t))),
      ] };
  } });

  // ---------- Logs ----------
  const LEVELS = [['', 'All levels'], ['error', 'Errors'], ['warn', 'Warnings and up'], ['info', 'Info and up']];
  // fieldsOf is a line's structured fields worth showing beside its message, an error first.
  function fieldsOf(attrs) {
    if (!attrs || typeof attrs !== 'object') return [];
    const all = Object.entries(attrs).filter(([, v]) => v !== '' && ['string', 'number', 'boolean'].includes(typeof v));
    return all.sort(([x], [y]) => (y === 'err' || y === 'error' ? 1 : 0) - (x === 'err' || x === 'error' ? 1 : 0));
  }
  // logRow is one log line; its project links to its page, and the rest opens its fields.
  function logRow(r, { target, inProject } = {}) {
    const level = r.level || 'unknown', open = h('div', { class: 'log-open', hidden: true });
    const toggle = () => { open.hidden = !open.hidden; btn.setAttribute('aria-expanded', String(!open.hidden)); if (!open.hidden && !open.childNodes.length) V.add(open, logDetail(r)); };
    const btn = h('button', { type: 'button', class: 'log-at', 'aria-expanded': 'false', 'aria-label': `Details of the line at ${fmtFull(r.ts)}`, 'data-fk': `log-${r.id}`, onclick: toggle }, at(r.ts, true));
    const fields = fieldsOf(r.attrs).slice(0, 4);
    return h('div', { class: `log ${level}${target ? ' target' : ''}` }, h('div', { class: 'log-line' }, btn, h('span', { class: 'log-level' }, level === 'unknown' ? '' : level), inProject ? h('span', { class: 'log-from' }, r.service) : h('span', { class: 'log-from' }, r.project ? project(r.project) : dim(r.container), r.service && r.service !== r.project ? dim(` ${r.service}`) : null),
      h('button', { type: 'button', class: 'log-msg', tabindex: -1, onclick: () => { if (!String(getSelection())) toggle(); } }, r.message, r.truncated ? dim(' (cut short)') : null, fields.map(([k, v]) => h('span', { class: `log-field${k === 'err' || k === 'error' ? ' err' : ''}` }, h('i', null, `${k}=`), String(v).slice(0, 120))))), open);
  }
  // logDetail is a line's fields and what they lead to.
  function logDetail(r) {
    const around = h('div'), scalars = fieldsOf(r.attrs), rest = r.attrs && typeof r.attrs === 'object' ? Object.fromEntries(Object.entries(r.attrs).filter(([, v]) => v !== null && typeof v === 'object')) : r.attrs;
    const narrow = (k, v) => { const p = { ...Object.fromEntries(V.here().params), around: '', section: '' }; if (!p.project && r.project) p.project = r.project; return href('logs', { ...p, field: [...new Set([...V.here().params.getAll('field'), `${k}=${v}`])].slice(-5) }); };
    return [facts(['Time', `${fmtFull(r.ts)} (${r.ts})`], ['Container', `${r.container}, ${r.stream}`], ['Version', r.version || '—'], r.redacted ? ['Hidden', 'Blackbox hid a secret in this line'] : null),
      scalars.length ? h('table', { class: 'fields' }, h('tbody', null, scalars.map(([k, v]) => h('tr', null, h('th', { scope: 'row' }, k), h('td', { class: 'mono' }, String(v)), h('td', null, `${k}=${v}`.length <= 200 ? a(narrow(k, v), 'Only this') : null))))) : null,
      rest && (typeof rest !== 'object' || Object.keys(rest).length) ? h('pre', null, JSON.stringify(rest, null, 2)) : null,
      h('div', { class: 'links' }, h('button', { type: 'button', class: 'link', onclick: async (e) => {
        e.target.disabled = true;
        put(around, dim('Reading…'));
        try { const c = await api(`/api/v1/logs/${r.id}/context?before=15&after=15`); put(around, h('div', { class: 'logs' }, c.records.map((x) => logRow(x, { target: x.id === c.target, inProject: true })))); } catch (err) { put(around, failed(err)); e.target.disabled = false; }
      } }, 'Lines around it'), a(href('logs', { around: r.id }), 'Link to this line'), r.project ? a(href('activity', { project: r.project }), 'What else happened') : null), around];
  }

  V.page('logs', { title: 'Logs', ranges: OPS, custom: 'minute', async render(ctx) {
    const { params, range, signal } = ctx, around = params.get('around');
    if (around) {
      const c = await api(`/api/v1/logs/${encodeURIComponent(around)}/context?before=30&after=30`, { signal }), hit = c.records.find((r) => r.id === c.target);
      const t = hit && Date.parse(hit.ts);
      return { title: 'Line in context', crumbs: [['Logs', href('logs')]], sub: 'The same container, 30 lines either side', body: [section(hit ? fmtFull(hit.ts) : 'Lines', { key: 'context', end: hit ? a(href('logs', { project: hit.project, service: hit.service, from: iso(t - 10 * 60e3), to: iso(t + 10 * 60e3) }), 'Everything it logged then') : null }, h('div', { class: 'logs' }, c.records.map((r) => logRow(r, { target: r.id === c.target }))))] };
    }
    const f = Object.fromEntries(['q', 'project', 'service', 'level', 'version', 'stream', 'order'].map((k) => [k, params.get(k) || ''])), fields = params.getAll('field').filter((x) => x.includes('=')).slice(0, 5);
    const window = range.key ? { range: range.key } : { from: iso(range.from), to: iso(range.to) }, search = { ...f, field: fields, ...window, limit: 100 };
    const [found, srcs, ec] = await Promise.all([soft(api(query('/api/v1/logs', search), { signal })), soft(cached('/api/v1/log-sources', 60)), range.key && range.key !== '1h' ? soft(api(`/api/v1/error-counts?range=${range.key}`, { signal })) : null]);
    const sources = srcs.value ? srcs.value.sources : [], projects = [...new Set(sources.map((x) => x.project).filter(Boolean))].sort(), services = [...new Set(sources.filter((x) => !f.project || x.project === f.project).map((x) => x.service))].sort();
    const rows = h('div', { class: 'logs' }), foot = h('div', { class: 'table-foot' }), count = h('span');
    let n = 0;
    // take adds a page of lines; once more are asked for, the list stays as it is.
    const take = (page) => {
      n += page.records.length;
      rows.append(...page.records.map((r) => logRow(r)));
      count.textContent = `${plural(n, 'line')}${page.next_cursor ? ' so far' : ''}, ${f.order === 'oldest' ? 'oldest' : 'newest'} first${page.unknown_left_out ? `; ${fmtCount(page.unknown_left_out)} without a level left out` : ''}`;
      put(foot, page.next_cursor ? h('button', { type: 'button', class: 'btn', 'data-fk': 'logs-more', onclick: async (e) => {
        e.target.disabled = true;
        rows.setAttribute('data-hold', '');
        try { take(await api(query('/api/v1/logs', { ...search, cursor: page.next_cursor }))); tickTimes(rows); } catch (err) { put(foot, failed(err)); }
      } }, f.order === 'oldest' ? 'Load newer lines' : 'Load older lines') : null);
    };
    if (found.value) take(found.value);
    const chip = (text, changes) => h('a', { class: 'chip', href: V.changed(changes), 'data-fk': `chip-${text}`, 'aria-label': `Remove ${text}` }, text, V.icon('close', 11));
    const form = h('form', { class: 'filters', role: 'search', onsubmit: (e) => { e.preventDefault(); const x = e.target.elements; form.classList.remove('dirty'); go({ q: x.q.value.trim(), version: x.version.value.trim() }); }, oninput: (e) => { if (e.target.matches('input')) form.classList.add('dirty'); } },
      h('label', { class: 'field grow' }, h('span', { class: 'sr' }, 'Search text'), h('input', { type: 'search', name: 'q', placeholder: 'Text in the message or a field', value: f.q, maxlength: 200, 'data-fk': 'logs-q' })),
      select('Project', [['', 'Every project'], ...projects.map((p) => [p, p])], f.project, (v) => go({ project: v, service: '' })), select('Service', [['', 'Every service'], ...services.map((x) => [x, x])], f.service, (v) => go({ service: v })), select('Level', LEVELS, f.level, (v) => go({ level: v })),
      h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Version'), h('input', { type: 'text', class: 'short', name: 'version', placeholder: 'Version', value: f.version, maxlength: 100, 'data-fk': 'logs-v' })),
      select('Order', [['', 'Newest first'], ['oldest', 'Oldest first']], f.order === 'oldest' ? 'oldest' : '', (v) => go({ order: v })), h('button', { type: 'submit', class: 'btn' }, 'Search'));
    const chips = [f.q ? chip(`“${f.q}”`, { q: '' }) : null, f.project ? chip(f.project, { project: '', service: '' }) : null, f.service ? chip(`service ${f.service}`, { service: '' }) : null, f.level ? chip((LEVELS.find(([k]) => k === f.level) || [0, f.level])[1], { level: '' }) : null, f.version ? chip(`version ${f.version}`, { version: '' }) : null, f.stream ? chip(f.stream, { stream: '' }) : null,
      ...fields.map((x) => chip(x, { field: fields.filter((y) => y !== x) }))].filter(Boolean);
    const errors = ec && ec.value && ec.value.errors, totals = errorTotals(errors, f.project);
    return { title: 'Logs', sub: 'What every container wrote, kept for up to 30 days', body: [
      srcs.value && srcs.value.source && srcs.value.source.state !== 'ok' ? sourceNotices([srcs.value.source]) : null,
      h('div', { class: 'workspace', 'data-key': 'filters' }, form, chips.length ? h('div', { class: 'chips' }, chips, chips.length > 1 ? a(href('logs'), 'Clear all') : null) : null),
      errors ? section('Errors and warnings', { key: 'errors', sub: `${plural(totals.error, 'error')}, ${plural(totals.warn, 'warning')}${f.project ? ` in ${f.project}` : ''}, whatever the other filters`, cls: 'slim', stale: staleSources([ec.value.source]) }, totals.error + totals.warn ? errorChart('logs-errors', errors, range, f.project, { height: 70 }) : null) : null,
      (() => { const el = section('Lines', { key: 'lines', sub: count }, found.err ? failed(found.err) : n ? [rows, foot] : empty('No line matches. ', chips.length ? a(href('logs', { project: f.project }), 'Search without the filters') : null)); el.dataset.live = 'top'; return el; })(),
    ].flat() };
  } });

  // ---------- Data quality ----------
  const GIVES = { sonar: 'Health, uptime, resources, containers and databases', blackbox: 'Logs, error counts and log gaps', lighthouse: 'Deploys, their steps and releases', tide: 'Traffic, visitors, sessions and automated agents' };
  // ownReport is what a source says about its own health, apart from whether it answers.
  function ownReport(x) {
    if (x.state === 'not_connected') return dim('—');
    if (x.reported === 'problems') return status('warn', plural(x.warnings.length, 'problem'));
    return x.reported === 'ok' ? status('healthy', 'No problems') : x.reported === 'none' ? unknown('It reports nothing about its own health; Vista only knows whether it answers', 'Not reported') : status('unknown', 'Unknown', 'There is no current answer to judge by');
  }
  V.page('sources', { title: 'Data quality', every: 30, async render(ctx) {
    const o = await V.overview();
    const view = (d) => {
      const ver = (n) => (o.projects.find((x) => x.name === n) || {}).version, versions = { sonar: ver('sonar'), blackbox: o.logs && o.logs.version, lighthouse: ver('lighthouse'), tide: o.tide_version || ver('tide') };
      const bad = o.sources.filter((x) => x.state === 'stale' || x.state === 'unavailable'), told = o.sources.flatMap((x) => x.warnings), l = o.logs, connected = o.sources.filter((x) => x.state !== 'not_connected');
      const tone = bad.length ? 'warn' : told.length ? 'warn' : 'healthy';
      const collectors = o.spark.collectors, kept = d.srcs && d.srcs.value ? d.srcs.value.sources : [], lines = sum(kept, (x) => x.lines) || 1;
      const strangers = [...(o.traffic ? o.traffic.hosts.filter((x) => !x.project) : []).map((x) => ({ what: x.host, kind: 'Site', why: x.projects ? ['Counted with ', list(x.projects.map((p) => project(p))), '; no label says which one owns it'] : x.tide_project ? ['Tide\'s project ', project(x.tide_project, x.tide_project_name), ' matches no project Sonar watches'] : 'No project\'s label lists it' })),
        ...(o.containers || []).filter((c) => !c.project).map((c) => ({ what: c.name || c.service, kind: 'Container', why: 'It has no compose project' })), ...kept.filter((x) => !x.project).map((x) => ({ what: x.service, kind: 'Log source', why: 'Blackbox knows no project for it' }))];
      const seen = o.projects.filter((p) => p.uptime_30d.coverage_pct < 95).sort((x, y) => x.uptime_30d.coverage_pct - y.uptime_30d.coverage_pct);
      const lh = o.projects.filter((p) => p.lighthouse), src = (id) => o.sources.find((x) => x.id === id) || { state: 'not_connected', name: cap(id) };
      return { title: 'Data quality', sub: 'Whether the sources answer, how fresh and complete their data is, and what Vista can\'t know', at: o.generated_at, body: [
        h('div', { class: `verdict small ${V.TONE[tone]}`, 'data-key': 'verdict' }, mark(tone, 16), h('div', null, h('p', { class: 'verdict-said', role: 'status' }, bad.length ? `${bad.map((x) => x.name).join(' and ')} ${bad.length === 1 ? 'isn\'t' : 'aren\'t'} answering` : `Every ${connected.length < o.sources.length ? 'connected ' : ''}source answers, ${told.length ? 'but some report problems' : 'and none reports a problem'}`),
          h('p', { class: 'verdict-facts' }, h('span', null, bad.length ? 'Last answers are shown with their age, and live states as unknown, never as healthy' : `${connected.length} of ${o.sources.length} sources connected`)))),
        V.jumps([['all', 'Sources'], ['sonar', 'Sonar'], ['blackbox', 'Blackbox'], lh.length ? ['lighthouse', 'Lighthouse'] : null, ['tide', 'Tide'], ['unattributed', 'Unattributed']]),
        section('Sources', { key: 'all' }, table('sources', [{ key: 'name', label: 'Source', cell: (x) => [a(href('sources', { section: x.id }), x.name), h('div', { class: 'under' }, versions[x.id] ? `version ${versions[x.id]}` : 'version not reported')] }, { key: 'state', label: 'Connection', tip: 'Whether Vista can read it', cell: (x) => [status(x.state), x.detail && x.state !== 'ok' ? h('div', { class: 'under' }, x.detail) : null] },
          { key: 'own', label: 'Its own report', tip: 'What it says about its own health in its latest answer', cell: ownReport }, { key: 'last', label: 'Last answer', num: true, cell: (x) => (x.state === 'not_connected' ? '—' : ago(x.last_ok)) }, { key: 'gives', label: 'What rests on it', hide: 's', cell: (x) => GIVES[x.id] || '' }], o.sources),
        told.length ? part('Problems they report', attentionList('told', told.map((x) => ({ ...x, link: '' })), 10)) : null),
        section('Sonar', { key: 'sonar', sub: 'Health and resources', end: a(projectHref('sonar'), 'Its page') }, src('sonar').state === 'not_connected' ? empty('Not connected, so states and resources are unknown.') : [collectors.length ? table('collectors', [{ key: 'name', label: 'Collector', cell: (c) => cap(c.name) }, { key: 'state', label: 'State', cell: (c) => status(c.state === 'available' ? 'healthy' : c.state === 'unsupported' ? 'unknown' : 'warn', cap(c.state)) }, { key: 'last', label: 'Last reading', num: true, cell: (c) => ago(c.last_ok) }, { key: 'error', label: 'Problem', cell: (c) => c.error || '' }], collectors) : empty('Its collectors can\'t be read.'),
          seen.length ? part('Projects observed less than 95% of the last 30 days', ranking('coverage', seen.map((p) => ({ name: p.name, value: p.uptime_30d.coverage_pct, href: projectHref(p.name, { section: 'availability' }) })), { fmt: (v) => fmtPct(v, 0), max: 100, limit: 6 }), hint('Time nobody observed is left out of uptime: it\'s unknown, not up.')) : null]),
        section('Blackbox', { key: 'blackbox', sub: 'Logs', stale: staleOf(o, 'logs'), end: a(projectHref('blackbox'), 'Its page') }, l ? [figures(figure('Reading lag', fmtSpan(l.lag_seconds), 'behind the containers'), figure('Gaps, 24 hours', fmtCount(l.gaps_24h), 'lines may be missing', href('activity', { kind: 'log_gap', range: '24h' })), figure('Streams open', fmtCount(l.streams_open), l.streams_refused ? h('span', { class: 'warn-text' }, `${l.streams_refused} refused`) : 'none refused'), figure('Oldest line', at(l.oldest), 'older ones were removed')),
          l.max_bytes ? meter('Storage', l.stored_bytes / l.max_bytes * 100, `${fmtBytes(l.stored_bytes)} of its ${fmtBytes(l.max_bytes)} cap`) : null] : empty('Blackbox can\'t be read, or isn\'t connected.'),
        !l ? null : d.srcs ? (d.srcs.err ? failed(d.srcs.err) : table('logvolume', [{ key: 'from', label: 'Lines from', sort: (x) => `${x.project || ''}/${x.service}`, cell: (x) => [x.project ? project(x.project) : dim('no project'), x.service !== x.project ? dim(` ${x.service}`) : null] }, { key: 'lines', label: 'Kept', num: true, sort: (x) => x.lines, cell: (x) => fmtCount(x.lines) }, { key: 'share', label: 'Share', num: true, cell: (x) => fmtPct(x.lines / lines * 100) },
          { key: 'newest', label: 'Newest', num: true, sort: (x) => (x.newest ? Date.parse(x.newest) : null), cell: (x) => ago(x.newest) }, { key: 'streams', label: 'Streams open', num: true, sort: (x) => x.open_streams, cell: (x) => fmtCount(x.open_streams) }], kept.slice().sort((x, y) => y.lines - x.lines), { limit: 8, none: 'It keeps no lines yet.' })) : dim('Reading…')),
        lh.length ? section('Lighthouse', { key: 'lighthouse', sub: 'Deploys', stale: staleOf(o, 'deploys'), end: a(projectHref('lighthouse'), 'Its page') }, facts(['Projects it deploys', fmtCount(lh.length)], ['Deploying normally', fmtCount(lh.filter((p) => p.lighthouse.state === 'ok').length)], lh.some((p) => p.lighthouse.state !== 'ok') ? ['Otherwise', list(lh.filter((p) => p.lighthouse.state !== 'ok').map((p) => [project(p.name), ' ', deployState(p.lighthouse.state)]))] : null,
          o.projects.some((p) => !p.lighthouse) ? ['Projects it doesn\'t deploy', list(o.projects.filter((p) => !p.lighthouse).map((p) => project(p.name)))] : null)) : null,
        ...(d.tide || [section('Tide', { key: 'tide' }, dim('Reading…'))]),
        section('Unattributed', { key: 'unattributed', sub: 'What no source ties to one project' }, table('strangers', [{ key: 'what', label: 'Name', cell: (x) => h('span', { class: 'mono' }, x.what) }, { key: 'kind', label: 'Kind', cell: (x) => x.kind }, { key: 'why', label: 'Why', cell: (x) => x.why }], strangers, { none: bad.length || connected.length < o.sources.length ? 'None among the sources that answer.' : 'Every site, container and log source belongs to a project.' })),
      ] };
    };
    ctx.show(view({}));
    const [srcs, tide] = await Promise.all([soft(cached('/api/v1/log-sources', 30)), V.tide.quality(ctx)]);
    return view({ srcs, tide });
  } });
})();
