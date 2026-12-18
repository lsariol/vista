'use strict';
// Vista's dashboard: every source value goes on the page as text, never HTML, since log lines are untrusted.
(() => {
  // ---------- DOM helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const SVGNS = 'http://www.w3.org/2000/svg';

  // h makes an HTML element with attributes and children.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    setAttrs(el, attrs);
    add(el, kids);
    return el;
  }
  // s makes an SVG element with attributes and children.
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v != null) el.setAttribute(k, String(v));
    }
    add(el, kids);
    return el;
  }
  // Line icons, drawn on a 24-unit grid with the text color.
  const ICONS = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
    server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01M12 7h4M12 17h4',
    pulse: 'M3 12h4l3-8 4 16 3-8h4',
    logs: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7',
    alert: 'M12 3 2 20h20zM12 10v4M12 17h.01',
    bell: 'M6 9a6 6 0 1 1 12 0c0 6 3 8 3 8H3s3-2 3-8M10.3 21a2 2 0 0 0 3.4 0',
    layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5l10 5 10-5',
    cpu: 'M7 7h10v10H7zM10 10h4v4h-4zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3',
    memory: 'M3 7h18v9H3zM7 10v3M11 10v3M15 10v3M6 16v3M10 16v3M14 16v3M18 16v3',
    disk: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    network: 'M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4',
    chart: 'M3 3v18h18M7 15l4-5 3 3 5-7',
    deploy: 'M12 16V4M7 9l5-5 5 5M4 20h16',
    errors: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01',
    pie: 'M12 3a9 9 0 1 0 9 9h-9zM15 2.5A9 9 0 0 1 21.5 9H15z',
    gauge: 'M12 14l4-4M3.5 18a9 9 0 1 1 17 0',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
    target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    bars: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  };
  // icon is a line icon by name.
  function icon(name, size = 18) {
    return s('svg', { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] || ICONS.layers }));
  }
  // The panels name their icons with a character; this is the drawing for each.
  const GLYPH = { '◇': 'box', '⚠': 'errors', '♧': 'bell', '〽': 'chart', '⇪': 'deploy', 'ϟ': 'server', '○': 'target', '◉': 'layers', '▤': 'logs',
    '⌁': 'pulse', '⌖': 'target', '▥': 'bars', '⇅': 'network', '◫': 'disk', '⛁': 'disk', '◎': 'globe', '▣': 'cpu' };
  // iconFor is the icon a panel names by its character.
  const iconFor = (g) => h('span', { class: 'ico' }, icon(GLYPH[g] || g, 16));

  // setAttrs sets attributes, listeners, classes, safe links and styles.
  function setAttrs(el, attrs) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'href') el.setAttribute('href', safeHref(v));
      else if (k === 'style') Object.assign(el.style, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  // add appends children, values as text.
  function add(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.append(k instanceof Node ? k : String(k));
    }
  }
  // put replaces el's children as add appends them: values as text, nested lists flattened, null and false left out.
  function put(el, ...kids) {
    el.replaceChildren();
    add(el, kids);
    return el;
  }
  // Only links inside Vista are made from data.
  const safeHref = (v) => (String(v).startsWith('#/') ? String(v) : '#/');

  // ---------- Formatting ----------

  // isNum is true for a finite number.
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  // fmtPct is a percentage, or a dash without one.
  const fmtPct = (v, d = 0) => (isNum(v) ? `${v.toFixed(d)}%` : '—');
  // fmtUptime is an uptime, with two decimals near 100%.
  const fmtUptime = (u) => {
    if (!u || !isNum(u.pct)) return '—';
    return `${u.pct >= 99.95 ? u.pct.toFixed(2) : u.pct.toFixed(1)}%`;
  };
  // fmtBytes is a size in bytes, in the largest fitting unit.
  function fmtBytes(n) {
    if (!isNum(n)) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
  }
  // fmtSeconds is a short duration in seconds, minutes or hours.
  function fmtSeconds(sec) {
    if (!isNum(sec)) return '—';
    if (sec < 90) return `${Math.round(sec)} s`;
    if (sec < 5400) return `${Math.round(sec / 60)} min`;
    return `${(sec / 3600).toFixed(1)} h`;
  }
  // fmtMinutes is a number of minutes, in hours from 90.
  const fmtMinutes = (m) => (m < 90 ? `${m} min` : `${(m / 60).toFixed(1)} h`);
  // Network rates are shown in bits per second, as links are sold.
  function fmtBits(bytesPerS) {
    if (!isNum(bytesPerS)) return '—';
    const b = bytesPerS * 8;
    if (b >= 1e9) return `${(b / 1e9).toFixed(1)} Gbps`;
    if (b >= 1e6) return `${(b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} Mbps`;
    if (b >= 1e3) return `${(b / 1e3).toFixed(b >= 1e5 ? 0 : 1)} kbps`;
    return `${Math.round(b)} bps`;
  }
  // fmtRate is bytes per second.
  const fmtRate = (bytesPerS) => (isNum(bytesPerS) ? `${fmtBytes(bytesPerS)}/s` : '—');
  // fmtDuration is a long duration in days, hours and minutes.
  function fmtDuration(sec) {
    if (!isNum(sec)) return '—';
    const d = Math.floor(sec / 86400), hr = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    if (d) return `${plural(d, 'day', 'days')}, ${plural(hr, 'hour', 'hours')}`;
    if (hr) return `${plural(hr, 'hour', 'hours')}, ${m} min`;
    return `${m} min`;
  }
  // fmtCount is a number with the viewer's separators.
  const fmtCount = (n) => (isNum(n) ? n.toLocaleString() : '—');
  // toDate is an ISO time as a Date, or null.
  const toDate = (iso) => (iso ? new Date(iso) : null);
  // fmtTime is a time of day, with the date when it isn't today.
  function fmtTime(iso) {
    const d = toDate(iso);
    if (!d) return '—';
    const sameDay = d.toDateString() === new Date().toDateString();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return sameDay ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
  }
  // fmtFull is a full date and time.
  function fmtFull(iso) {
    const d = toDate(iso);
    return d ? d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' }) : '—';
  }
  // ago is how long ago a moment was.
  function ago(iso) {
    const d = toDate(iso);
    if (!d) return '—';
    const sec = (Date.now() - d.getTime()) / 1000;
    if (sec < 45) return 'just now';
    if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
    if (sec < 86400 * 2) return `${Math.round(sec / 3600)} h ago`;
    return `${Math.round(sec / 86400)} days ago`;
  }
  // plural is n with the singular or plural noun.
  const plural = (n, one, many) => `${typeof n === 'number' ? n.toLocaleString() : n} ${n === 1 ? one : many}`;

  const LABEL = {
    healthy: 'Healthy', updating: 'Updating', degraded: 'Degraded', down: 'Down', unknown: 'Unknown',
    ok: 'Answering', stale: 'Stale', unavailable: 'Unavailable', not_connected: 'Not connected',
    warn: 'Warning', info: 'Note',
  };
  // badge is a state's dot and label.
  function badge(state, text) {
    return h('span', { class: 'state' }, h('i', { class: `dot ${state}` }), h('span', { class: `t-${state}` }, text || LABEL[state] || state));
  }
  // projectBadge is a project's state, with the last known one when Sonar is stale.
  function projectBadge(p) {
    if (p.state === 'unknown' && p.last_known) {
      return h('span', { title: 'Sonar isn\'t answering; this was its last report.' },
        badge('unknown'), h('span', { class: 'muted small' }, ` (last: ${LABEL[p.last_known] || p.last_known})`));
    }
    return badge(p.state);
  }

  // ---------- API ----------

  // api reads Vista's JSON API, throwing its error message on failure.
  async function api(path, { signal } = {}) {
    let res;
    try {
      res = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin', signal });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error('Vista can\'t be reached. If your sign-in has expired, reload the page.');
    }
    noteBuild(res.headers.get('X-Vista-Build'));
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      const e = new Error(body && body.error ? body.error : `Vista answered ${res.status}.`);
      e.status = res.status;
      e.code = body && body.code;
      throw e;
    }
    if (body === null) throw new Error('Vista sent an unreadable answer. If your sign-in has expired, reload the page.');
    return body;
  }

  // ---------- Updates ----------

  // BUILD is the build this page was loaded with; the server sends its own with every answer.
  const BUILD = (document.querySelector('meta[name="vista-build"]') || {}).content || '';
  let newBuild = '';
  // noteBuild notices that Vista was updated under this page, and reloads it when that's safe.
  function noteBuild(build) {
    if (!build || build === BUILD || build === newBuild) return;
    newBuild = build;
    reloadIfIdle();
  }
  // reloadIfIdle loads the new build unless someone is busy; it tries once, then offers a button instead.
  function reloadIfIdle() {
    if (!newBuild) return false;
    let tried = '';
    try { tried = sessionStorage.getItem('vista.reloadedFor') || ''; } catch { /* private window */ }
    if (tried !== newBuild && !userBusy() && $('#drawerBackdrop').hidden) {
      try { sessionStorage.setItem('vista.reloadedFor', newBuild); } catch { /* private window */ }
      location.reload();
      return true;
    }
    $('#reload').hidden = false;
    return false;
  }

  // ---------- State ----------
  const store = {
    get(k, def) { try { return localStorage.getItem(k) ?? def; } catch { return def; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
  };
  const state = {
    range: ['1h', '24h', '7d', '30d'].includes(store.get('vista.range')) ? store.get('vista.range') : '1h',
    overview: null,
    projectFilter: '',
    projectStatus: 'all',
    containerFilter: '',
    containerStatus: 'all',
    topBy: 'cpu',
    sorts: {},
    token: 0,
  };

  // ---------- Pages and routing ----------
  // ownRange marks a page the top bar's range doesn't apply to: it has its own, or fixed periods. The menu is hidden there.
  const PAGES = [
    { id: 'overview', label: 'Overview', icon: 'home', render: renderOverview, auto: true, sub: 'What needs attention on Spark and its projects' },
    { id: 'projects', label: 'Projects', icon: 'box', render: renderProjects, auto: true, sub: 'Every project Sonar watches, with its version and availability' },
    { id: 'spark', label: 'Spark', icon: 'server', render: renderSpark, auto: true, sub: 'The server itself: its resources and the infrastructure every project relies on' },
    { id: 'activity', label: 'Activity', icon: 'pulse', render: renderActivity, auto: true, sub: 'Deploys, health changes, errors and log gaps on one timeline' },
    { id: 'logs', label: 'Logs', icon: 'logs', render: renderLogs, auto: false, ownRange: true, sub: 'Search what every container wrote, kept by Blackbox' },
    { id: 'incidents', label: 'Incidents', icon: 'bell', render: renderIncidents, auto: true, ownRange: true, sub: 'Availability and the days projects were down or degraded' },
    { id: 'sources', label: 'Sources', icon: 'layers', render: renderSources, auto: true, ownRange: true, sub: 'Where Vista\'s information comes from, and how fresh it is' },
  ];

  // parseHash is the page, argument and parameters in the address.
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, qs = ''] = raw.split('?');
    const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    const page = PAGES.find((p) => p.id === parts[0]) || PAGES[0];
    return { page, arg: parts[1] || '', rest: parts.slice(1), params: new URLSearchParams(qs) };
  }
  // hashFor is the address of a page with parameters.
  const hashFor = (page, params) => {
    const qs = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v != null && v !== '')).toString();
    return `#/${page}${qs ? `?${qs}` : ''}`;
  };

  // buildNav draws the page links.
  function buildNav() {
    put($('#nav'), ...PAGES.map((p) => h('a', { href: `#/${p.id}`, 'data-page': p.id, 'aria-label': p.label, title: p.label },
      h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, icon(p.icon)),
      h('span', { class: 'nav-label' }, p.label),
      p.id === 'overview' ? h('span', { class: 'nav-count', id: 'navCount', hidden: true }) : null)));
  }

  // route draws the page the address names, keeping the old page if a refresh fails.
  async function route({ quiet = false } = {}) {
    const { page, arg, rest, params } = parseHash();
    const token = ++state.token;
    // A newer navigation or refresh cancels the reads of the one before.
    if (state.abort) state.abort.abort();
    const abort = new AbortController();
    state.abort = abort;
    document.querySelectorAll('#nav a').forEach((a) => {
      if (a.dataset.page === page.id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const linkedRange = ['1h', '24h', '7d', '30d'].includes(params.get('range')) ? params.get('range') : '';
    // Activity and Logs keep their own range; on the other pages a linked range becomes state.range.
    if (linkedRange && page.id !== 'activity' && page.id !== 'logs') state.range = linkedRange;
    $('#range').value = linkedRange || state.range;
    $('#range').hidden = !!page.ownRange;
    state.pageTitle = page.id === 'overview' ? 'Vista' : `${page.label} · Vista`;
    setTitle();
    const target = $('#page');
    if (!quiet) put(target, skeleton());
    $('#refresh').classList.add('busy');
    let nodes;
    try {
      nodes = await page.render({ params, arg, rest, page, signal: abort.signal, quiet });
      if (token === state.token) setRefreshError(null);
    } catch (err) {
      if (err && err.name === 'AbortError') return; // a newer navigation took over
      // A refresh that fails keeps the page it has, and says so.
      if (quiet && token === state.token && target.querySelector('.heading')) {
        $('#refresh').classList.remove('busy');
        setRefreshError(err.message);
        return;
      }
      nodes = [heading(page), h('div', { class: 'error-box' }, err.message)];
    }
    if (token !== state.token) return; // a newer navigation won
    $('#refresh').classList.remove('busy');
    state.routedAt = Date.now();
    const y = window.scrollY;
    const focused = quiet ? focusKey(document.activeElement) : null;
    put(target, ...[nodes].flat(Infinity).filter(Boolean));
    if (quiet) {
      window.scrollTo(0, y);
      if (focused) refocus(focused);
    }
    const open = params.get('project') || (page.id === 'projects' ? arg : '');
    if (open) openProject(open, { fromRoute: true });
    else if (!quiet) closeDrawer(false);
  }

  // focusKey identifies the focused control on the page, so a refresh can focus its replacement.
  function focusKey(el) {
    if (!el || el === document.body || !$('#page').contains(el)) return null;
    return { tag: el.tagName, key: el.dataset.fk || el.getAttribute('href') || el.textContent.trim().slice(0, 80) };
  }
  // refocus focuses the control a refresh replaced, if it's still there.
  function refocus({ tag, key }) {
    for (const el of $('#page').querySelectorAll(tag)) {
      if ((el.dataset.fk || el.getAttribute('href') || el.textContent.trim().slice(0, 80)) === key) { el.focus({ preventScroll: true }); return; }
    }
  }

  // setTitle puts the problem count and page name in the tab.
  function setTitle() {
    document.title = `${state.problems ? `(${state.problems}) ` : ''}${state.pageTitle || 'Vista'}`;
  }

  // setRefreshError marks the page as older than it should be, or clears the mark.
  function setRefreshError(msg) {
    const el = $('#updated');
    el.classList.toggle('warn', !!msg);
    if (msg) {
      el.textContent = `Couldn't refresh · showing ${state.updatedText || 'older data'}`;
      el.title = `${msg} Vista tries again in 30 seconds.`;
    } else if (state.updatedText) {
      el.textContent = `Updated ${state.updatedText}`;
    }
  }

  // userBusy is true while someone types, chooses, selects text or reads what they opened.
  function userBusy() {
    const page = $('#page');
    const a = document.activeElement;
    if (a && page.contains(a) && a.matches('input, select, textarea')) return true;
    if (page.querySelector('.log-more:not([hidden]), .steps:not([hidden]), .ev-more:not([hidden]), .paged, form.dirty')) return true;
    const sel = window.getSelection();
    return !!(sel && !sel.isCollapsed && page.contains(sel.anchorNode));
  }

  // skeleton is the page's shape while its first answer loads.
  function skeleton() {
    const box = (cls) => h('div', { class: `skel ${cls}` });
    return h('div', { class: 'skeleton', 'aria-busy': 'true', 'aria-label': 'Loading' },
      box('skel-title'), box('skel-sub'),
      h('div', { class: 'grid grid-kpis' }, [1, 2, 3, 4, 5, 6].map(() => box('skel-tile'))),
      h('div', { class: 'grid grid-2-1' }, box('skel-panel'), box('skel-panel')),
      h('div', { class: 'grid grid-3' }, box('skel-panel short'), box('skel-panel short'), box('skel-panel short')));
  }

  // heading is a page's title and subtitle, with optional controls.
  function heading(page, extra) {
    return h('div', { class: 'heading' },
      h('div', null, h('h1', null, page.label), h('div', { class: 'subtitle' }, page.sub)),
      extra || null);
  }

  // setUpdated shows when the page's data was generated.
  function setUpdated(iso) {
    const el = $('#updated');
    state.updatedText = iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    el.textContent = iso ? `Updated ${state.updatedText}` : '';
    el.title = iso ? `${fmtFull(iso)}. Vista refreshes every 30 seconds while you aren't typing or reading something you opened.` : '';
  }

  // loadOverview reads the Overview's data and updates the problem count.
  async function loadOverview({ countOnly = false } = {}) {
    const o = await api(`/api/v1/overview?range=${encodeURIComponent(state.range)}`);
    state.overview = o;
    if (!countOnly) setUpdated(o.generated_at);
    const serious = o.attention.filter((a) => a.level === 'down' || a.level === 'degraded').length;
    const count = $('#navCount');
    if (count) {
      count.hidden = serious === 0;
      count.textContent = String(serious);
      count.title = `${plural(serious, 'problem', 'problems')} need attention`;
    }
    state.problems = serious;
    setTitle();
    return o;
  }

  // ---------- Shared pieces ----------

  // sourcesPill says whether every source is answering.
  function sourcesPill(sources) {
    const bad = sources.filter((x) => x.state === 'unavailable' || x.state === 'stale');
    if (bad.length) {
      return h('a', { href: '#/sources', class: 'pill warn' }, '● ', `${bad.map((x) => x.name).join(', ')} not answering`);
    }
    const off = sources.filter((x) => x.state === 'not_connected').length;
    return h('a', { href: '#/sources', class: 'pill' }, '● ', off ? `Sources answering · ${off} not connected` : 'All sources answering');
  }

  // tile is one of the Overview's stat tiles.
  function tile(title, ico, big, small, extra, link) {
    return h('article', { class: 'card kpi' },
      h('div', { class: 'kpi-top' }, link ? h('a', { href: link }, title) : title),
      h('div', { class: 'kpi-body' }, h('span', { class: 'kpi-ico' }, icon(ico, 30)),
        h('div', { class: 'kpi-values' }, h('div', { class: 'big' }, big), small ? h('div', { class: 'small' }, small) : null)),
      extra || null);
  }

  // sparkArea is a small filled trend, scaled to its own range so movement shows.
  let sparkId = 0;
  // sparkArea is a small filled trend, scaled to its own range so movement shows.
  function sparkArea(values, color) {
    const W = 120, H = 34;
    const nums = values.filter(isNum);
    let lo = Math.min(...nums), hi = Math.max(...nums);
    const pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.02, 1e-9);
    lo -= pad; hi += pad;
    const pts = values.map((v, i) => (isNum(v) ? [i / Math.max(1, values.length - 1) * W, H - 1 - (v - lo) / (hi - lo) * (H - 3)] : null));
    const svg = s('svg', { class: 'spark-area', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const id = `sg${++sparkId}`;
    svg.append(s('defs', null, s('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.35 }), s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }))));
    for (const seg of segments(pts.map((p) => (p ? { x: p[0], y: p[1], v: 1 } : { v: null })))) {
      const line = seg.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      svg.append(s('path', { d: `${line} L${seg[seg.length - 1].x.toFixed(1)},${H} L${seg[0].x.toFixed(1)},${H} Z`, fill: `url(#${id})` }),
        s('path', { d: line, fill: 'none', stroke: color, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
    }
    return svg;
  }

  // rowOpens makes a table row open something by click, Enter or Space, and reachable with Tab.
  const rowOpens = (open, label) => ({ class: 'clickable', tabindex: 0, title: label, 'data-fk': label,
    onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } });

  // STATE_RANK orders states worst first.
  const STATE_RANK = { down: 0, degraded: 1, unknown: 2, updating: 3, healthy: 4 };
  // sortRows orders rows by the table's chosen column, unknown values last.
  function sortRows(id, rows, cols) {
    const sort = state.sorts[id];
    const col = sort && cols.find((c) => c.key === sort.key);
    if (!col || !col.sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return rows.slice().sort((a, b) => {
      const x = col.sort(a), y = col.sort(b);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // unknowns last
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
    });
  }
  // sortHeader is a heading row; a click sorts, a second reverses, a third restores the order.
  function sortHeader(id, cols, redraw) {
    const sort = state.sorts[id] || {};
    return h('tr', null, cols.map((c) => {
      const cls = c.num ? 'num' : '';
      if (!c.sort) return h('th', { class: cls, title: c.title }, c.label);
      const active = sort.key === c.key;
      const first = c.first || (c.num ? 'desc' : 'asc');
      return h('th', { class: `${cls} sortable${active ? ' sorted' : ''}`, title: c.title, 'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
        h('button', { type: 'button', class: 'sort-btn', onclick: () => {
          if (!active) state.sorts[id] = { key: c.key, dir: first };
          else if (sort.dir === first) state.sorts[id] = { key: c.key, dir: first === 'asc' ? 'desc' : 'asc' };
          else delete state.sorts[id];
          redraw();
        } }, c.label, h('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕')));
    }));
  }
  // fmtFor is how long ago a moment was, without "ago": "14 min", "3 h", "6 days".
  function fmtFor(iso) {
    const sec = (Date.now() - Date.parse(iso)) / 1000;
    if (!isNum(sec)) return '—';
    if (sec < 5400) return `${Math.max(1, Math.round(sec / 60))} min`;
    if (sec < 172800) return `${Math.round(sec / 3600)} h`;
    return `${Math.round(sec / 86400)} days`;
  }
  // shortRange is a range's short label.
  const shortRange = (r) => ({ '1h': '1 h', '24h': '24 h', '7d': '7 d', '30d': '30 d' }[r] || r);

  // dayStrip is a project's daily history as a strip of days.
  function dayStrip(days, large) {
    if (!days || !days.length) return h('span', { class: 'muted' }, '—');
    return h('div', { class: `days${large ? ' large' : ''}`, role: 'img', 'aria-label': `${days.length} days of history` },
      days.map((d) => h('span', { class: `day ${d.state}`, title: dayTitle(d) })));
  }
  // dayTitle describes one day of a project's history.
  function dayTitle(d) {
    if (d.state === 'no_data') return `${d.date} (UTC): no data`;
    const parts = [`${d.date} (UTC): ${isNum(d.uptime_pct) ? `${d.uptime_pct.toFixed(2)}% up` : 'not enough data'}`];
    if (d.down_minutes) parts.push(`${fmtMinutes(d.down_minutes)} down`);
    if (d.degraded_minutes) parts.push(`${fmtMinutes(d.degraded_minutes)} degraded`);
    if (d.updates) parts.push(plural(d.updates, 'deploy', 'deploys'));
    parts.push(`${Math.round(d.coverage_pct)}% observed`);
    return parts.join(', ');
  }

  // ---------- Charts ----------

  // lineChart draws a time chart at its container's width; nulls are gaps.
  function lineChart(opts) {
    const wrap = h('div', { class: 'chart-wrap' });
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      if (!wrap.isConnected) { ro.disconnect(); return; }
      const w = Math.floor(wrap.clientWidth);
      if (w > 0 && w !== lastW) { lastW = w; drawChart(wrap, w, opts); }
    });
    ro.observe(wrap);
    return wrap;
  }

  // drawChart draws a time chart's grid, lines, deploy markers and tooltip at width W.
  let chartSeq = 0;
  function drawChart(wrap, W, { height = 190, from, to, series, markers = [], shades = [], label, yMax = 100,
    axis = (v) => `${Math.round(v)}%`, tipFmt = (v) => fmtPct(v, 1), unit }) {
    const H = height, pad = { l: 52, r: 10, t: 10, b: 22 };
    const x0 = pad.l, x1 = W - pad.r, y0 = pad.t, y1 = H - pad.b;
    const all = series.flatMap((se) => se.points.map((p) => p.t));
    const tMin = from ?? Math.min(...all), tMax = to ?? Math.max(...all);
    const span = Math.max(1, tMax - tMin);
    const X = (t) => x0 + (x1 - x0) * (t - tMin) / span;
    const Y = (v) => y1 - (y1 - y0) * Math.max(0, Math.min(v, yMax)) / yMax;
    const svg = s('svg', { class: 'chart', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });

    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const y = Y(f * yMax);
      svg.append(s('line', { class: 'grid-line', x1: x0, x2: x1, y1: y, y2: y }),
        s('text', { x: x0 - 6, y: y + 3, 'text-anchor': 'end' }, axis(f * yMax)));
    }
    const ticks = W < 500 ? 3 : 6;
    for (let i = 0; i <= ticks; i++) {
      const t = tMin + span * i / ticks;
      const anchor = i === 0 ? 'start' : i === ticks ? 'end' : 'middle';
      svg.append(s('text', { x: X(t), y: H - 5, 'text-anchor': anchor }, tickLabel(t, span, unit)));
    }
    // Shaded spans: gaps and times nothing was observed.
    for (const sh of shades) {
      const a = Math.max(sh.from, tMin), b = Math.min(sh.to, tMax);
      if (b <= a) continue;
      svg.append(s('rect', { class: `shade ${sh.kind || ''}`, x: X(a), y: y0, width: Math.max(1.5, X(b) - X(a)), height: y1 - y0 }, s('title', null, sh.label)));
    }
    for (const m of markers) {
      if (m.t < tMin || m.t > tMax) continue;
      svg.append(s('line', { x1: X(m.t), x2: X(m.t), y1: y0, y2: y1, stroke: m.color, 'stroke-width': 1.2, 'stroke-dasharray': '3 3', opacity: 0.8 },
        s('title', null, m.label)));
    }
    // A bucket can start before the range (a day bucket at midnight): lines stay inside the plot.
    const clipId = `clip-${++chartSeq}`;
    svg.append(s('defs', null, s('clipPath', { id: clipId }, s('rect', { x: x0, y: 0, width: Math.max(0, x1 - x0), height: H }))));
    const plot = s('g', { 'clip-path': `url(#${clipId})` });
    svg.append(plot);
    for (const se of series) {
      for (const seg of segments(se.points)) {
        if (se.band && seg.every((p) => isNum(p.min) && isNum(p.max))) {
          const top = seg.map((p) => `${X(p.t).toFixed(1)},${Y(p.max).toFixed(1)}`);
          const bottom = seg.slice().reverse().map((p) => `${X(p.t).toFixed(1)},${Y(p.min).toFixed(1)}`);
          plot.append(s('polygon', { points: [...top, ...bottom].join(' '), fill: se.color, opacity: 0.12 }));
        }
        if (seg.length === 1) {
          plot.append(s('circle', { cx: X(seg[0].t), cy: Y(seg[0].v), r: 1.8, fill: se.color }));
        } else {
          const d = seg.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
          plot.append(s('path', { d, fill: 'none', stroke: se.color, 'stroke-width': 1.7, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': se.dash ? '5 4' : null }));
        }
      }
    }

    // Hover: a crosshair and the values at the nearest bucket.
    const cross = s('line', { y1: y0, y2: y1, stroke: '#9fc6ea', 'stroke-width': 1, opacity: 0 });
    const hit = s('rect', { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0), fill: 'transparent' });
    svg.append(cross, hit);
    const tip = h('div', { class: 'chart-tip', hidden: true });
    const base = series[0] ? series[0].points : [];
    hit.addEventListener('mousemove', (ev) => {
      if (!base.length) return;
      const rect = svg.getBoundingClientRect();
      const t = tMin + (ev.clientX - rect.left - x0) / (x1 - x0) * span;
      let best = 0;
      for (let i = 1; i < base.length; i++) if (Math.abs(base[i].t - t) < Math.abs(base[best].t - t)) best = i;
      const px = X(base[best].t);
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('opacity', 0.6);
      const at = new Date(base[best].t);
      const rows = [h('div', { class: 'muted' }, unit === 'day' ? at.toLocaleDateString([], { dateStyle: 'medium' }) : fmtFull(at.toISOString()))];
      for (const se of series) {
        const p = se.points[best];
        let v = p && isNum(p.v) ? tipFmt(p.v) : 'no data';
        if (p && isNum(p.v) && se.band && isNum(p.min) && isNum(p.max)) v +=` (${tipFmt(p.min)}–${tipFmt(p.max)})`;
        rows.push(h('div', null, h('span', { style: { color: se.color } }, '● '), `${se.name}: ${v}`));
      }
      const near = markers.filter((m) => Math.abs(X(m.t) - px) < 6);
      for (const m of near) rows.push(h('div', { style: { color: m.color } }, m.label));
      for (const sh of shades) if (base[best].t >= sh.from && base[best].t < sh.to) rows.push(h('div', { class: 'muted' }, sh.label));
      put(tip, ...rows);
      tip.hidden = false;
      const left = Math.min(Math.max(px + 12, 0), W - 190);
      tip.style.left = `${left}px`;
      tip.style.top = `${y0}px`;
    });
    hit.addEventListener('mouseleave', () => { tip.hidden = true; cross.setAttribute('opacity', 0); });
    put(wrap, svg, tip);
  }

  // niceMax rounds a chart's top up to 1, 2, 2.5 or 5 times a power of ten.
  function niceMax(v) {
    if (!isNum(v) || v <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  // segments splits points into runs without gaps.
  function segments(points) {
    const out = [];
    let cur = [];
    for (const p of points) {
      if (isNum(p.v)) cur.push(p);
      else if (cur.length) { out.push(cur); cur = []; }
    }
    if (cur.length) out.push(cur);
    return out;
  }

  // tickLabel is a time axis label: a time of day, a weekday, a date or a month, by how long the axis is.
  // unit 'day' labels days whatever the span, for a chart of one value a day.
  function tickLabel(t, span, unit) {
    const d = new Date(t);
    if (span <= 36 * 3600e3 && unit !== 'day') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (span <= 10 * 864e5 && unit !== 'day') return d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
    if (span <= 200 * 864e5) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return d.toLocaleDateString([], { month: 'short', year: 'numeric' });
  }

  // hostChart is the host's CPU, memory and disk over the range, with deploys marked.
  function hostChart(host, { height, band } = {}) {
    if (!host.points.length) {
      return h('div', { class: 'empty' }, 'No host history: Sonar can\'t be read.');
    }
    const pts = host.points.map((p) => ({ t: Date.parse(p.t), p }));
    // One-minute averages, since 5-second extremes would show a short build as a full CPU.
    const pick = (key) => pts.map(({ t, p }) => ({ t, v: p[key] ? p[key].avg : null,
      min: p[key] ? p[key].minute_min : null, max: p[key] ? p[key].minute_max : null }));
    const disk = pts.map(({ t, p }) => ({ t, v: isNum(p.disk_used_bytes) && p.disk_total_bytes ? p.disk_used_bytes / p.disk_total_bytes * 100 : null }));
    const markers = host.deploys.map((d) => ({
      t: Date.parse(d.started),
      color: d.outcome === 'ok' ? '#20d58a' : '#fc526b',
      label: `${d.project} deploy ${d.outcome === 'ok' ? '' : `${d.outcome} `}${d.to || ''}`.replace(/\s+/g, ' ').trim(),
    }));
    const hasDisk = disk.some((p) => isNum(p.v));
    return [
      lineChart({
        height: height || 190, band,
        from: host.from ? Date.parse(host.from) : undefined,
        to: host.to ? Date.parse(host.to) : undefined,
        label: 'Host CPU, memory and disk use over time',
        series: [
          { name: 'CPU', color: COLORS.cpu, points: pick('cpu_pct'), band },
          { name: 'Memory', color: COLORS.mem, points: pick('mem_used_pct'), band },
          hasDisk ? { name: 'Disk', color: COLORS.disk, points: disk } : null,
        ].filter(Boolean),
        markers,
      }),
      h('div', { class: 'legend' },
        h('span', null, h('i', { style: { background: COLORS.cpu } }), 'CPU'),
        h('span', null, h('i', { style: { background: COLORS.mem } }), 'Memory'),
        hasDisk ? h('span', null, h('i', { style: { background: COLORS.disk } }), 'Disk') : null,
        h('span', null, h('i', { class: 'deploy' }), 'Deploy'),
        h('span', null, h('i', { class: 'deploy-bad' }), 'Failed deploy')),
    ];
  }

  const COLORS = { cpu: '#30a7ff', mem: '#ae75fc', disk: '#20d58a', rx: '#30a7ff', tx: '#20d58a', err: '#fc526b', warn: '#ffbe45' };

  // mainInterface is the host's network link: the first with current rates.
  function mainInterface(host) {
    const now = host.now && host.now.network ? host.now.network : [];
    const live = now.find((n) => isNum(n.rx_bytes_per_s));
    const name = live ? live.interface : (host.network[0] && host.network[0].interface);
    return { name, now: live || null, series: host.network.find((n) => n.interface === name) || null };
  }

  // networkChart is the main interface's traffic in and out over the range.
  function networkChart(host, { height = 150 } = {}) {
    const { name, series } = mainInterface(host);
    if (!series || !series.points.length) return h('div', { class: 'empty' }, 'No network history: Sonar doesn\'t serve it yet.');
    const rate = (p, key) => (p.minutes ? p[key] / (p.minutes * 60) : null);
    const rx = series.points.map((p) => ({ t: Date.parse(p.t), v: rate(p, 'rx_bytes') }));
    const tx = series.points.map((p) => ({ t: Date.parse(p.t), v: rate(p, 'tx_bytes') }));
    const top = niceMax(Math.max(...rx.map((p) => p.v || 0), ...tx.map((p) => p.v || 0)) * 1.1);
    return [
      lineChart({ height, yMax: top, axis: fmtBits, tipFmt: fmtBits, label: `Network traffic on ${name}`,
        from: host.from ? Date.parse(host.from) : undefined, to: host.to ? Date.parse(host.to) : undefined,
        series: [{ name: 'Download', color: COLORS.rx, points: rx }, { name: 'Upload', color: COLORS.tx, points: tx }] }),
      h('div', { class: 'legend' },
        h('span', null, h('i', { style: { background: COLORS.rx } }), 'Download'),
        h('span', null, h('i', { style: { background: COLORS.tx } }), 'Upload'),
        h('span', { class: 'muted' }, `Average per ${fmtSeconds(host.bucket_seconds)} on ${name}`)),
    ];
  }

  // networkCard is the main interface's rates now and over the range.
  function networkCard(host) {
    const { name, now } = mainInterface(host);
    return h('article', { class: 'card panel' },
      panelHead('⇅', 'Network I/O', h('span', { class: 'muted' }, rangeLabel(host.range))),
      h('div', { class: 'net-now', title: host.now ? `Sonar's reading at ${fmtFull(host.now.read_at)}` : '' },
        h('div', null, h('div', { class: 'big blue' }, '↓ ', now ? fmtBits(now.rx_bytes_per_s) : '—'), h('div', { class: 'small' }, 'Download now')),
        h('div', null, h('div', { class: 'big green' }, '↑ ', now ? fmtBits(now.tx_bytes_per_s) : '—'), h('div', { class: 'small' }, 'Upload now'))),
      networkChart(host),
      name ? null : h('p', { class: 'note' }, 'Sonar hasn\'t read the host\'s network yet.'));
  }

  // panelHead is a panel's icon, title and optional extra.
  const panelHead = (ico, title, extra) => h('div', { class: 'panel-head' },
    h('div', { class: 'panel-title' }, iconFor(ico), title), extra || null);

  // bar is a labelled meter; pct is of the whole track.
  function meter(label, pct, value, color) {
    const cls = !color ? (pct > 90 ? 'bad' : pct > 75 ? 'warn' : '') : '';
    return h('div', { class: 'bar-row' },
      h('span', { class: 'bar-label', title: label }, label),
      h('span', { class: 'bar-pct' }, isNum(pct) ? fmtPct(pct, pct < 10 && pct > 0 ? 1 : 0) : '—'),
      h('div', { class: 'bar-track' }, h('div', { class: `bar-fill ${cls}`, style: { width: `${Math.min(100, Math.max(0, pct || 0))}%`, background: color || null } })),
      h('span', { class: 'bar-value' }, value));
  }

  // serverCard is the server's uptime, cores, memory and containers running.
  function serverCard(host, containers) {
    const n = host.now;
    const running = containers ? containers.filter((c) => c.state === 'running').length : null;
    return h('article', { class: 'card panel' },
      panelHead('▣', 'Server information'),
      n ? [
        kv('Uptime', fmtDuration(n.uptime_seconds)),
        kv('Started', n.booted_at ? fmtFull(n.booted_at) : '—'),
        kv('CPU', n.core_pcts && n.core_pcts.length ? `${plural(n.core_pcts.length, 'core', 'cores')}, ${fmtPct(n.cpu_pct, 1)} in use` : fmtPct(n.cpu_pct, 1)),
        kv('Memory', `${fmtBytes(n.memory_total)} (${fmtBytes(n.memory_used)} used)`),
        kv('Swap', n.swap_total ? `${fmtBytes(n.swap_total)} (${fmtBytes(n.swap_used)} used)` : 'None'),
        kv('Load average', `${n.load1.toFixed(2)} · ${n.load5.toFixed(2)} · ${n.load15.toFixed(2)}`),
        kv('Disk', n.disk ? `${fmtBytes(n.disk.total)} (${fmtBytes(n.disk.available)} free)` : '—'),
        kv('Containers', containers ? `${containers.length} (${running} running, ${containers.length - running} not)` : '—'),
        kv('Read by Sonar', `${fmtTime(n.read_at)} (${ago(n.read_at)})`),
      ] : h('div', { class: 'empty' }, 'Sonar hasn\'t read the host yet, or can\'t be read.'));
  }

  // diskCard is the filesystem's use, Docker's share and Blackbox's storage.
  function diskCard(host, disk, logs) {
    const d = host.now && host.now.disk;
    const rows = [];
    if (d) rows.push(meter('Filesystem', d.used_pct, `${fmtBytes(d.used)} / ${fmtBytes(d.total)}`));
    if (d && disk) {
      const t = disk.totals;
      const share = (b) => b / d.total * 100;
      if (isNum(t.data_bytes)) rows.push(meter('Data folders', share(t.data_bytes), fmtBytes(t.data_bytes), '#ffa53d'));
      rows.push(meter('Images', share(t.image_bytes), fmtBytes(t.image_bytes), '#30a7ff'));
      rows.push(meter('Volumes', share(t.volume_bytes), fmtBytes(t.volume_bytes), '#ae75fc'));
      rows.push(meter('Build cache', share(t.build_cache_bytes), fmtBytes(t.build_cache_bytes), '#8397b0'));
    }
    if (logs && logs.max_bytes) rows.push(meter('Logs (cap)', logs.stored_bytes / logs.max_bytes * 100, `${fmtBytes(logs.stored_bytes)} / ${fmtBytes(logs.max_bytes)}`, '#20d58a'));
    return h('article', { class: 'card panel' },
      panelHead('◫', 'Disk usage', disk ? h('span', { class: 'muted', title: fmtFull(disk.measured_at) }, `measured ${ago(disk.measured_at)}`) : null),
      rows.length ? h('div', { class: 'bars' }, rows) : h('div', { class: 'empty' }, 'Sonar hasn\'t measured the disk yet, or can\'t be read.'),
      h('p', { class: 'note' }, 'Shares are of the whole disk. Logs are measured against Blackbox\'s own cap.'));
  }

  // databasesCard is sparkdb's connections and each database's size.
  function databasesCard(db) {
    return h('article', { class: 'card panel' },
      panelHead('⛁', 'Databases', db ? h('span', { class: 'muted' }, `sparkdb, read ${ago(db.read_at)}`) : null),
      db ? [
        meter('Connections', db.connections / db.max_connections * 100, `${db.connections} / ${db.max_connections}`),
        h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, h('th', null, 'Database'), h('th', null, 'Project'), h('th', { class: 'num' }, 'Size'), h('th', { class: 'num' }, 'Connections'))),
          h('tbody', null, db.databases.slice().sort((a, b) => b.size_bytes - a.size_bytes).map((d) => h('tr', null,
            h('td', { class: 'mono' }, d.name), h('td', null, d.project || '—'), h('td', { class: 'num' }, fmtBytes(d.size_bytes)),
            h('td', { class: 'num' }, `${d.connections}${d.active ? ` (${d.active} active)` : ''}`)))))),
      ] : h('div', { class: 'empty' }, 'Sonar hasn\'t read sparkdb yet, or can\'t be read.'));
  }

  // diskByProjectCard is each project's data, images, containers and volumes on disk.
  function diskByProjectCard(disk) {
    if (!disk) return h('article', { class: 'card panel' }, panelHead('◫', 'Disk use by project'), h('div', { class: 'empty' }, 'Sonar hasn\'t measured it yet, or can\'t be read.'));
    const rows = disk.projects.map((p) => ({ ...p, total: (p.data_bytes || 0) + p.image_bytes + p.container_bytes + p.volume_bytes }))
      .sort((a, b) => b.total - a.total);
    return h('article', { class: 'card panel' }, panelHead('◫', 'Disk use by project'),
      h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, h('th', null, 'Project'), h('th', { class: 'num' }, 'Data folder'), h('th', { class: 'num' }, 'Images'),
          h('th', { class: 'num', title: 'What the containers wrote outside their volumes' }, 'Containers'), h('th', { class: 'num' }, 'Volumes'), h('th', { class: 'num' }, 'In all'))),
        h('tbody', null, rows.map((p) => h('tr', rowOpens(() => openProject(p.project), `Open ${p.project}`),
          h('td', { class: 'name-cell' }, p.project),
          h('td', { class: 'num' }, isNum(p.data_bytes) ? fmtBytes(p.data_bytes) : '—', p.data_unreadable ? h('div', { class: 'cov' }, `${p.data_unreadable} unreadable`) : null),
          h('td', { class: 'num' }, fmtBytes(p.image_bytes)), h('td', { class: 'num' }, fmtBytes(p.container_bytes)), h('td', { class: 'num' }, fmtBytes(p.volume_bytes)),
          h('td', { class: 'num' }, fmtBytes(p.total))))))),
      h('p', { class: 'note' }, 'Images count only layers no other project shares.'));
  }

  // EXCLUDED names Tide's reasons for leaving requests out of the audience figures.
  const EXCLUDED = { monitor: 'monitor checks', internal_address: 'Spark\'s own address', address: 'private addresses', user_agent: 'configured agents',
    path: 'configured paths', host: 'configured hosts', unknown: 'stored before reasons were kept' };
  const exclusionText = (list) => list.map((e) => `${EXCLUDED[e.name] || e.name}: ${fmtCount(e.count)}`).join(', ');

  // trafficSpark is a host's requests per bucket; a bucket its source doesn't cover is a gap, not zero.
  function trafficSpark(values, color) {
    if (!values || !values.some(isNum)) return null;
    return sparkArea(values, color);
  }

  // trafficCard is every site's operational traffic from Tide: edge and origin side by side, never added.
  function trafficCard(t, sources) {
    const head = panelHead('◎', 'Traffic per site', h('span', { class: 'muted' }, t ? `${rangeLabel(t.range)} · every request, from Tide` : 'From Tide'));
    if (!t) {
      const tide = (sources || []).find((x) => x.id === 'tide');
      return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, tide && tide.state === 'not_connected'
        ? 'Tide isn\'t connected, so traffic per site isn\'t shown.' : `Tide can't be read${tide && tide.detail ? `: ${tide.detail}` : '.'}`));
    }
    const est = (n) => `≈ ${fmtCount(n)}`;
    const edgeReq = (x) => (x.edge ? x.edge.requests : -1);
    const cols = [
      { key: 'host', label: 'Site', sort: (x) => x.host, cell: (x) => h('td', { class: 'mono' }, x.host) },
      { key: 'project', label: 'Project', sort: (x) => x.project || x.tide_project_name || '', cell: (x) => h('td', null, x.project
        ? h('button', { type: 'button', class: 'link-btn', onclick: () => openProject(x.project) }, x.project)
        : x.tide_project ? h('span', { class: 'muted', title: 'Tide\'s project; no Vista project matches it' }, x.tide_project_name || x.tide_project)
          : h('span', { class: 'muted', title: 'No project lists this host' }, 'none')) },
      { key: 'trend', label: 'At the edge over time', title: `Per ${t.bucket}; a gap is time without edge figures`, cell: (x) => h('td', { class: 'trend-cell' }, trafficSpark(x.edge_trend, COLORS.rx)) },
      { key: 'edge', label: 'At the edge', num: true, title: 'Cloudflare\'s estimate of every request, cached and excluded ones included', sort: edgeReq,
        cell: (x) => h('td', { class: 'num' }, x.edge ? [est(x.edge.requests),
          x.edge.historical_requests ? h('div', { class: 'cov', title: 'Hours imported from Sonar\'s history: requests, server errors and bytes only' }, `${fmtCount(x.edge.historical_requests)} imported`) : null,
          x.edge.excluded_requests ? h('div', { class: 'cov', title: exclusionText(x.edge.exclusions) }, `${fmtCount(x.edge.excluded_requests)} excluded`) : null]
          : h('span', { class: 'muted', title: 'No edge figures cover this range' }, '—')) },
      { key: 'e5', label: 'Edge 5xx', num: true, title: 'Server errors (5xx) Cloudflare answered at the edge, estimated; the origin\'s are under At the origin', sort: (x) => (x.edge ? x.edge.status_classes['5xx'] : -1), cell: (x) => {
        if (!x.edge) return h('td', { class: 'num muted' }, '—');
        const n = x.edge.status_classes['5xx'], r = x.edge.requests ? n / x.edge.requests : 0;
        return h('td', { class: `num ${!n ? '' : r < 0.01 ? 'yellow' : 'red'}` }, fmtCount(n), x.edge.requests ? h('div', { class: 'cov' }, fmtPct(r * 100, r < 0.01 ? 2 : 1)) : null);
      } },
      { key: 'bytes', label: 'Edge bytes', num: true, title: 'Bytes the edge sent, estimated', sort: (x) => (x.edge ? x.edge.bytes : -1), cell: (x) => h('td', { class: 'num' }, x.edge ? `≈ ${fmtBytes(x.edge.bytes)}` : '—') },
      { key: 'cache', label: 'From cache', num: true, title: 'Requests Cloudflare answered from its cache, estimated', sort: (x) => (x.edge ? x.edge.served_from_cache : -1), cell: (x) => h('td', { class: 'num' },
        x.edge && x.edge.requests > x.edge.historical_requests ? est(x.edge.served_from_cache) : h('span', { class: 'muted', title: 'Imported hours don\'t say' }, '—')) },
      { key: 'origin', label: 'At the origin', num: true, title: 'Request lines the services logged, excluded ones included', sort: (x) => (x.origin ? x.origin.requests : -1),
        cell: (x) => h('td', { class: 'num' }, x.origin ? [fmtCount(x.origin.requests),
          x.origin.status_classes['5xx'] ? h('div', { class: 'cov red', title: 'Server errors the services logged' }, `${fmtCount(x.origin.status_classes['5xx'])} origin 5xx`) : null]
          : h('span', { class: 'muted', title: 'Tide has never read a request line for this host: unknown, not zero' }, 'not logged')) },
    ];
    const wrap = h('div', { class: 'scroll-x' });
    const draw = () => {
      const rows = sortRows('traffic', t.hosts.slice().sort((a, b) => edgeReq(b) - edgeReq(a) || (b.origin ? b.origin.requests : -1) - (a.origin ? a.origin.requests : -1)), cols);
      put(wrap, h('table', { class: 'table' }, h('thead', null, sortHeader('traffic', cols, draw)),
        h('tbody', null, rows.map((x) => h('tr', null, cols.map((c) => c.cell(x)))))));
    };
    if (t.hosts.length) draw();
    const ec = t.edge_coverage, b = t.buckets;
    const hours = b.reduce((n, x) => n + x.hours, 0), edgeHours = b.reduce((n, x) => n + x.edge_hours, 0), imported = b.reduce((n, x) => n + x.historical_hours, 0);
    const notes = [
      ec.detailed_from ? `Edge estimates since ${fmtFull(ec.detailed_from)}${ec.historical_from ? `; hours before that imported from ${ec.historical_sources.join(' and ') || 'an earlier collector'}, with requests, server errors and bytes only` : ''}.`
        : 'No edge figures: Tide\'s edge source hasn\'t read yet or is off.',
      hours && edgeHours < hours ? `${plural(hours - edgeHours, 'hour', 'hours')} of this range ${hours - edgeHours === 1 ? 'has' : 'have'} no edge figures: unknown, not zero. A ${t.bucket} with none is a gap in the trend.` : '',
      imported ? `${plural(imported, 'hour', 'hours')} in this range ${imported === 1 ? 'is' : 'are'} imported.` : '',
      t.coverage.state !== 'complete_within_observed_scope' ? (t.coverage.notes || []).join('; ') : '',
    ].filter(Boolean);
    return h('article', { class: 'card panel' }, head,
      !t.hosts.length ? h('div', { class: 'empty' }, 'No traffic recorded in this range.') : wrap,
      h('ul', { class: 'notes' }, notes.map((n) => h('li', null, n))),
      h('p', { class: 'note' }, 'Operational traffic: every request, monitors and excluded ones included. The edge figures are Cloudflare\'s estimates, cached answers included; ',
        'the origin counts are the request lines the services logged. They count different things and are never added together. ',
        'Audience figures, with monitors and private traffic left out, are under ', h('a', { href: '#/analytics/traffic' }, 'Analytics'), '.'));
  }

  // logVolumeCard is what Blackbox keeps per service: lines, the newest, open streams.
  function logVolumeCard(sources, err) {
    const head = panelHead('▤', 'Log volume by service', h('span', { class: 'muted' }, 'What Blackbox keeps, up to 30 days'));
    if (err) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, err));
    const total = sources.reduce((n, x) => n + x.lines, 0) || 1;
    const wrap = h('div', { class: 'scroll-x' });
    const cols = [
      { key: 'source', label: 'Project / service', sort: (x) => `${x.project || ''}/${x.service}`,
        cell: (x) => h('td', null, h('strong', null, x.project || 'no project'), x.service && x.service !== x.project ? h('span', { class: 'muted' }, ` / ${x.service}`) : null) },
      { key: 'lines', label: 'Lines kept', num: true, sort: (x) => x.lines,
        cell: (x) => h('td', { class: 'num' }, fmtCount(x.lines), h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.max(1, x.lines / total * 100)}%` } }))) },
      { key: 'share', label: 'Share', num: true, sort: (x) => x.lines, cell: (x) => h('td', { class: 'num muted' }, fmtPct(x.lines / total * 100, 1)) },
      { key: 'newest', label: 'Newest line', num: true, sort: (x) => (x.newest ? Date.parse(x.newest) : null),
        cell: (x) => h('td', { class: 'num', title: x.newest ? fmtFull(x.newest) : '' }, x.newest ? ago(x.newest) : '—') },
      { key: 'streams', label: 'Streams', num: true, title: 'Containers Blackbox is reading now', sort: (x) => x.open_streams, cell: (x) => h('td', { class: 'num' }, String(x.open_streams)) },
      { key: 'versions', label: 'Versions', cell: (x) => h('td', { class: 'mono muted clip', title: (x.versions || []).join(', ') }, (x.versions || []).slice(-3).join(', ') || '—') },
    ];
    const draw = () => {
      const rows = sortRows('logvol', sources.slice().sort((a, b) => b.lines - a.lines), cols);
      put(wrap, h('table', { class: 'table' }, h('thead', null, sortHeader('logvol', cols, draw)),
        h('tbody', null, rows.map((x) => h('tr', x.project ? rowOpens(() => openProject(x.project), `Open ${x.project}`) : null, cols.map((c) => c.cell(x)))))));
    };
    draw();
    return h('article', { class: 'card panel' }, head, sources.length ? wrap : h('div', { class: 'empty' }, 'Blackbox holds no lines yet.'));
  }

  // sparkHealthCard is Spark's state from Sonar's conditions, with the reasons.
  function sparkHealthCard(spark) {
    return h('article', { class: 'card panel' },
      panelHead('ϟ', 'Spark health'),
      h('div', { class: `big t-${spark.state}` }, '● ', LABEL[spark.state]),
      spark.reasons.length ? h('ul', { class: 'notes' }, spark.reasons.map((r) => h('li', null, r))) : null,
      spark.conditions.length
        ? h('div', { class: 'section' }, spark.conditions.map((c) => h('div', { class: 'attn' },
          h('i', { class: `dot ${c.level === 'critical' ? 'down' : 'warn'}` }),
          h('div', { class: 'attn-body' }, h('div', { class: 'attn-title' }, c.message)),
          h('div', { class: 'attn-meta', title: fmtFull(c.since) }, `since ${ago(c.since)}`))))
        : spark.state === 'healthy' ? h('p', { class: 'note' }, 'Sonar reports no conditions on the server.') : null,
      spark.collectors.length ? h('div', { class: 'chips' }, spark.collectors.map((c) => h('span', {
        class: `chip ${c.state === 'available' ? 'ok' : c.state === 'unsupported' ? 'off' : 'warn'}`,
        title: c.error || (c.last_ok ? `Last reading ${fmtFull(c.last_ok)}` : c.state),
      }, c.name))) : null);
  }

  // donut is the projects by state, as a ring.
  function donut(t) {
    const parts = [['healthy', t.healthy, '#20d58a'], ['updating', t.updating, '#299dff'], ['degraded', t.degraded, '#ffbe45'], ['down', t.down, '#fc526b'], ['unknown', t.unknown, '#8397b0']];
    const r = 52, c = 2 * Math.PI * r;
    const svg = s('svg', { viewBox: '0 0 140 140', class: 'donut', role: 'img', 'aria-label': `${t.total} projects: ${parts.filter((p) => p[1]).map((p) => `${p[1]} ${p[0]}`).join(', ') || 'none'}` },
      s('circle', { cx: 70, cy: 70, r, stroke: '#20354e', 'stroke-width': 17, fill: 'none' }));
    let offset = 0;
    for (const [, n, color] of parts) {
      if (!n || !t.total) continue;
      const len = c * n / t.total;
      svg.append(s('circle', { cx: 70, cy: 70, r, stroke: color, 'stroke-width': 17, fill: 'none', 'stroke-dasharray': `${len} ${c - len}`, 'stroke-dashoffset': -offset, transform: 'rotate(-90 70 70)' }));
      offset += len;
    }
    svg.append(s('text', { x: 70, y: 72, 'font-size': 26, 'text-anchor': 'middle', 'font-weight': 700, fill: '#edf5ff' }, String(t.total)),
      s('text', { x: 70, y: 90, 'font-size': 12, 'text-anchor': 'middle', fill: '#c5d2e4' }, 'Projects'));
    return h('div', { class: 'donut-area' }, svg,
      h('div', { class: 'legend-list' }, parts.filter(([k, n]) => n || k !== 'updating').map(([k, n]) => h('div', null, badge(k, `${n} ${LABEL[k]}`)))));
  }

  // ---------- Overview ----------

  // renderOverview is the Overview page.
  async function renderOverview({ page }) {
    const o = await loadOverview();
    const host = o.host, n = host.now;
    const cores = n && n.core_pcts ? n.core_pcts.length : 0;
    const pts = host.points;
    const net = mainInterface(host);
    const ctrs = o.containers;
    const running = ctrs ? ctrs.filter((c) => c.state === 'running').length : 0;
    const disk = n && n.disk;
    const rx = net.now ? net.now.rx_bytes_per_s : null, tx = net.now ? net.now.tx_bytes_per_s : null;

    // The big figures are Sonar's latest reading; the line under each is the chosen range.
    const trend = (values, color) => [sparkArea(values, color), h('div', { class: 'kpi-note' }, `Line: ${rangeLabel(host.range).toLowerCase()}`)];
    const tiles = h('div', { class: 'grid grid-kpis' },
      tile('Spark health', 'pulse', h('span', { class: `t-${o.spark.state}` }, h('i', { class: `dot lg ${o.spark.state}` }), ' ', LABEL[o.spark.state]),
        o.spark.state !== 'unknown' && n ? h('span', { title: `Up ${fmtDuration(n.uptime_seconds)}` }, `Up ${n.uptime_seconds >= 86400
          ? `${Math.floor(n.uptime_seconds / 86400)} d ${Math.floor((n.uptime_seconds % 86400) / 3600)} h` : fmtDuration(n.uptime_seconds)}`) : (o.spark.reasons[0] || ''), null, '#/spark'),
      tile('Containers', 'box', ctrs ? `${running} / ${ctrs.length}` : '—', ctrs ? 'Running' : 'Sonar can\'t be read',
        ctrs && ctrs.length ? h('div', { class: 'progress' }, h('span', { style: { width: `${running / ctrs.length * 100}%`, background: 'var(--green)' } })) : null),
      tile('CPU usage', 'cpu', n ? fmtPct(n.cpu_pct) : '—', n && cores && isNum(n.cpu_pct) ? `Now, of all ${cores} cores (${(n.cpu_pct / 100 * cores).toFixed(1)} busy)` : n ? 'Now' : '',
        trend(pts.map((p) => (p.cpu_pct ? p.cpu_pct.avg : null)), COLORS.cpu)),
      tile('Memory usage', 'memory', n && n.memory_total ? fmtPct(n.memory_used_pct) : '—', n && n.memory_total ? `Now, ${fmtBytes(n.memory_used)} / ${fmtBytes(n.memory_total)}` : '',
        trend(pts.map((p) => (p.mem_used_pct ? p.mem_used_pct.avg : null)), COLORS.mem)),
      tile('Disk usage', 'disk', disk ? fmtPct(disk.used_pct) : '—', disk ? `Now, ${fmtBytes(disk.used)} / ${fmtBytes(disk.total)}` : '',
        trend(pts.map((p) => (isNum(p.disk_used_bytes) && p.disk_total_bytes ? p.disk_used_bytes / p.disk_total_bytes * 100 : null)), COLORS.disk)),
      tile('Network (total)', 'network', isNum(rx) && isNum(tx) ? fmtBits(rx + tx) : '—', isNum(rx) ? `Now, ↓ ${fmtBits(rx)}  ↑ ${fmtBits(tx)}` : '',
        trend(net.series ? net.series.points.map((p) => (p.minutes ? (p.rx_bytes + p.tx_bytes) / (p.minutes * 60) : null)) : [], COLORS.rx)));

    return [
      heading(page, sourcesPill(o.sources)),
      problemBanner(o.attention),
      tiles,
      h('div', { class: 'grid grid-2-1' },
        h('article', { class: 'card panel' }, panelHead('〽', 'System resource usage', h('span', { class: 'muted' }, rangeLabel(host.range))), hostChart(host, { height: 230 })),
        topContainersCard(ctrs, cores)),
      h('div', { class: 'grid grid-3' }, serverCard(host, ctrs), diskCard(host, o.disk, o.logs), networkCard(host)),
      containersCard(ctrs, cores),
      h('div', { class: 'grid grid-3' }, attentionPanel(o.attention),
        h('article', { class: 'card panel' }, panelHead('◇', 'Project status', h('a', { href: '#/projects' }, 'All projects')), donut(o.totals)),
        loadCard(n)),
      h('div', { class: 'grid grid-1-1' }, deploysPanel(host), errorsCard(o.errors, host.range)),
      h('p', { class: 'note' }, 'States, the server, containers and uptime come from Sonar; errors and logs from Blackbox; deploys from Lighthouse. ',
        'Anything a source can\'t say is shown as unknown or “—”, never as zero or healthy.'),
    ];
  }

  // cpuShare is a container's CPU as a share of the whole host, or of one core when the core count isn't known.
  const cpuShare = (c, cores) => (isNum(c.usage.cpu_cores) ? c.usage.cpu_cores / (cores || 1) * 100 : null);
  // netRate is a container's network traffic in and out together.
  const netRate = (c) => (isNum(c.usage.net_rx_bytes_per_s) ? c.usage.net_rx_bytes_per_s + (c.usage.net_tx_bytes_per_s || 0) : null);

  // topContainersCard is the five containers using the most CPU, memory or network.
  function topContainersCard(ctrs, cores) {
    const body = h('div', { class: 'bars top-list' });
    const by = {
      cpu: { label: 'CPU usage', value: (c) => cpuShare(c, cores), fmt: (v) => fmtPct(v, 1) },
      memory: { label: 'Memory', value: (c) => c.usage.memory_bytes, fmt: fmtBytes },
      network: { label: 'Network', value: netRate, fmt: fmtBits },
    };
    const note = h('p', { class: 'note' });
    const draw = () => {
      const m = by[state.topBy];
      note.textContent = { cpu: cores ? `Now. CPU is a share of all ${cores} cores.` : 'Now. CPU is a share of one core.',
        memory: 'Memory in use now.', network: 'Traffic in and out now.' }[state.topBy];
      const list = (ctrs || []).map((c) => ({ c, v: m.value(c) })).filter((x) => isNum(x.v)).sort((a, b) => b.v - a.v).slice(0, 5);
      const max = list.length ? list[0].v : 1;
      put(body, ...(list.length ? list.map(({ c, v }) => h('div', { class: 'top-row', title: `${c.project}/${c.service}` },
        h('button', { class: 'link-btn top-name', type: 'button', onclick: () => openProject(c.project) }, c.name || c.service),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: `${Math.max(2, v / max * 100)}%` } })),
        h('span', { class: 'bar-value' }, m.fmt(v))))
        : [h('div', { class: 'empty' }, ctrs ? 'Sonar has no measurements yet.' : 'Sonar can\'t be read.')]));
    };
    draw();
    const pick = h('select', { class: 'select', 'aria-label': 'Measure', onchange: (e) => { state.topBy = e.target.value; draw(); } },
      Object.entries(by).map(([k, m]) => h('option', { value: k, selected: k === state.topBy }, m.label)));
    return h('article', { class: 'card panel' }, panelHead('▥', h('span', null, 'Container resource usage ', h('span', { class: 'muted' }, '(Top 5)')), pick), body, note);
  }

  // containersCard is every container with its state, use and restarts, filtered and sorted.
  function containersCard(ctrs, cores) {
    const wrap = h('div', { class: 'scroll-x' });
    const count = h('span', { class: 'muted' });
    const uptime = (c) => (c.state === 'running' && c.started_at ? Date.now() - Date.parse(c.started_at) : null);
    const health = (c) => (c.state !== 'running' ? 0 : c.health === 'unhealthy' ? 1 : c.health === 'starting' ? 2 : 3);
    const cols = [
      { key: 'name', label: 'Name', sort: (c) => c.name || c.service, cell: (c) => h('td', { class: 'name-cell' }, c.name || c.service) },
      { key: 'project', label: 'Project', sort: (c) => c.project, cell: (c) => h('td', { class: 'muted' }, c.project) },
      { key: 'status', label: 'Status', sort: health, cell: (c) => h('td', null, containerBadge(c)) },
      { key: 'image', label: 'Image', sort: (c) => c.image, cell: (c) => h('td', { class: 'mono muted clip', title: c.image }, c.image) },
      { key: 'cpu', label: 'CPU', num: true, title: cores ? `Share of all ${cores} cores, now` : 'Share of one core, now', sort: (c) => cpuShare(c, cores),
        cell: (c) => h('td', { class: 'num' }, fmtPct(cpuShare(c, cores), 1)) },
      { key: 'memory', label: 'Memory', num: true, title: 'Used / limit', sort: (c) => c.usage.memory_bytes ?? null,
        cell: (c) => h('td', { class: 'num' }, fmtBytes(c.usage.memory_bytes), h('span', { class: 'muted' }, c.memory_limit ? ` / ${fmtBytes(c.memory_limit)}` : ' / no limit')) },
      { key: 'net', label: 'Network', num: true, title: 'Received ↓ and sent ↑, now', sort: netRate,
        cell: (c) => h('td', { class: 'num' }, isNum(c.usage.net_rx_bytes_per_s) ? `↓ ${fmtBits(c.usage.net_rx_bytes_per_s)} ↑ ${fmtBits(c.usage.net_tx_bytes_per_s)}` : '—') },
      { key: 'disk', label: 'Disk I/O', num: true, title: 'Read and written, now', sort: (c) => (isNum(c.usage.blk_read_bytes_per_s) ? c.usage.blk_read_bytes_per_s + (c.usage.blk_write_bytes_per_s || 0) : null),
        cell: (c) => h('td', { class: 'num' }, isNum(c.usage.blk_read_bytes_per_s) ? `R ${fmtRate(c.usage.blk_read_bytes_per_s)} · W ${fmtRate(c.usage.blk_write_bytes_per_s)}` : '—') },
      { key: 'restarts', label: 'Restarts', num: true, title: 'Since the container was created', sort: (c) => c.restart_count,
        cell: (c) => h('td', { class: `num ${c.restart_count ? 'yellow' : ''}` }, String(c.restart_count)) },
      { key: 'uptime', label: 'Uptime', num: true, sort: uptime,
        cell: (c) => h('td', { class: 'num muted', title: c.started_at ? `Started ${fmtFull(c.started_at)}` : '' },
          c.state === 'running' ? (c.started_at ? fmtFor(c.started_at) : '—') : (c.finished_at ? `stopped ${ago(c.finished_at)}` : 'stopped')) },
    ];
    const draw = () => {
      const q = state.containerFilter.trim().toLowerCase();
      let rows = (ctrs || []).filter((c) => `${c.name} ${c.project} ${c.image}`.toLowerCase().includes(q))
        .filter((c) => state.containerStatus === 'all' || (state.containerStatus === 'running' ? health(c) === 3 : health(c) < 3));
      // The page's own order: problems first, then the busiest.
      rows = rows.sort((a, b) => health(a) - health(b) || (cpuShare(b, cores) || 0) - (cpuShare(a, cores) || 0));
      rows = sortRows('containers', rows, cols);
      count.textContent = ctrs ? plural(rows.length, 'container', 'containers') : '';
      put(wrap, h('table', { class: 'table containers' }, h('thead', null, sortHeader('containers', cols, draw)),
        h('tbody', null, rows.length ? rows.map((c) => h('tr', rowOpens(() => openProject(c.project), `Open ${c.project}`), cols.map((col) => col.cell(c))))
          : h('tr', null, h('td', { colspan: cols.length, class: 'empty' }, ctrs ? 'No containers match.' : 'Sonar can\'t be read.')))));
    };
    draw();
    const search = h('label', { class: 'search-box small-box' }, icon('search', 15),
      h('input', { type: 'search', placeholder: 'Search containers…', 'aria-label': 'Search containers', value: state.containerFilter,
        oninput: (e) => { state.containerFilter = e.target.value; draw(); } }));
    const status = h('select', { class: 'select', 'aria-label': 'Container status', onchange: (e) => { state.containerStatus = e.target.value; draw(); } },
      [['all', 'All statuses'], ['running', 'Running and healthy'], ['problem', 'Stopped or unhealthy']].map(([v, l]) => h('option', { value: v, selected: v === state.containerStatus }, l)));
    return h('article', { class: 'card panel grid' },
      panelHead('◇', h('span', null, 'Containers ', count), h('div', { class: 'panel-tools' }, search, status)), wrap);
  }

  // loadCard is the load average and each core's use.
  function loadCard(n) {
    return h('article', { class: 'card panel' }, panelHead('▣', 'System load'),
      n ? [
        h('div', { class: 'eyebrow' }, 'Load average'),
        h('div', { class: 'load-grid' }, [['1 min', n.load1], ['5 min', n.load5], ['15 min', n.load15]].map(([l, v]) => h('div', null,
          h('div', { class: `big ${n.core_pcts && v > n.core_pcts.length ? 'yellow' : ''}` }, v.toFixed(2)), h('div', { class: 'small' }, l)))),
        n.core_pcts && n.core_pcts.length ? [
          h('div', { class: 'eyebrow' }, `Each of the ${n.core_pcts.length} cores now`),
          h('div', { class: 'cores' }, n.core_pcts.map((c, i) => h('span', { class: 'core', title: `Core ${i + 1}: ${fmtPct(c, 1)}` },
            h('span', { style: { height: `${Math.max(3, Math.min(100, c))}%` } })))),
        ] : null,
        n.swap_total ? meter('Swap', n.swap_used / n.swap_total * 100, `${fmtBytes(n.swap_used)} / ${fmtBytes(n.swap_total)}`) : kv('Swap', 'None'),
      ] : h('div', { class: 'empty' }, 'Sonar hasn\'t read the host yet, or can\'t be read.'));
  }

  // errorsCard is the projects with the most error lines, and the repeated errors.
  function errorsCard(errors, range) {
    const head = panelHead('⚠', `Errors, ${rangeLabel(range).toLowerCase()}`, h('a', { href: hashFor('logs', { level: 'error', range }) }, 'Error lines in Logs'));
    if (!errors) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, 'Blackbox can\'t be read.'));
    const totals = errors.totals.filter((t) => t.error > 0).sort((a, b) => b.error - a.error).slice(0, 6);
    const max = totals.length ? totals[0].error : 1;
    return h('article', { class: 'card panel' }, head,
      totals.length ? h('div', { class: 'bars top-list' }, totals.map((t) => h('div', { class: 'top-row' },
        t.project ? h('button', { class: 'link-btn top-name', type: 'button', onclick: () => openProject(t.project) }, t.project) : h('span', { class: 'top-name muted' }, 'no project'),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill bad', style: { width: `${Math.max(2, t.error / max * 100)}%` } })),
        h('span', { class: 'bar-value' }, `${fmtCount(t.error)}${t.warn ? ` · ${fmtCount(t.warn)} warn` : ''}`))))
        : h('div', { class: 'all-clear' }, h('i', { class: 'dot healthy' }), 'No error lines in this range.'),
      errors.groups && errors.groups.length ? [
        h('div', { class: 'eyebrow section-gap' }, `Repeated errors${errors.total_groups > errors.groups.length ? `, the ${errors.groups.length} most frequent of ${fmtCount(errors.total_groups)}` : ''}`),
        errors.groups.slice(0, 5).map((g) => h('div', { class: 'attn' },
          h('span', { class: 'count-pill' }, `×${fmtCount(g.count)}`),
          h('div', { class: 'attn-body' }, h('a', { href: hashFor('logs', { around: g.newest_id }), class: 'attn-title mono-ish' }, g.fingerprint),
            h('div', { class: 'attn-detail' }, `${g.project || g.service} · first ${ago(g.first_seen)}`)),
          h('div', { class: 'attn-meta', title: fmtFull(g.last_seen) }, ago(g.last_seen)))),
      ] : null);
  }

  // progress is the projects by state, as a bar.
  function progress(t) {
    const bar = h('div', { class: 'progress', role: 'img', 'aria-label': `${t.healthy} of ${t.total} healthy` });
    if (!t.total) return bar;
    for (const [k, color] of [['healthy', '#20d58a'], ['updating', '#299dff'], ['degraded', '#ffbe45'], ['down', '#fc526b'], ['unknown', '#8397b0']]) {
      if (t[k]) bar.append(h('span', { style: { width: `${t[k] / t.total * 100}%`, background: color } }));
    }
    return bar;
  }

  // storageBar is Blackbox's storage against its cap.
  function storageBar(l) {
    const pct = Math.min(100, l.stored_bytes / l.max_bytes * 100);
    const fill = pct > 90 ? '#fc526b' : pct > 75 ? '#ffbe45' : '#20d58a';
    return h('div', { class: 'progress', title: `${pct.toFixed(0)}% of Blackbox's cap` }, h('span', { style: { width: `${pct}%`, background: fill } }));
  }

  // rangeLabel is a range's long label.
  const rangeLabel = (r) => ({ '1h': 'Last hour', '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' }[r] || r);

  // attnTitle links an attention item: a project's opens its panel in place.
  function attnTitle(a) {
    if (a.project && a.link && a.link.startsWith('#/projects/')) {
      return h('a', { href: hashFor(parseHash().page.id, { project: a.project }), onclick: (e) => { e.preventDefault(); openProject(a.project); } }, a.title);
    }
    return a.link ? h('a', { href: a.link }, a.title) : a.title;
  }

  // problemBanner names the projects that are down or degraded.
  function problemBanner(items) {
    const serious = items.filter((a) => a.level === 'down' || a.level === 'degraded');
    if (!serious.length) return null;
    const worst = serious.some((a) => a.level === 'down') ? 'down' : 'degraded';
    return h('div', { class: `banner ${worst}`, role: 'status' },
      h('span', { class: 'banner-ico' }, icon('alert', 18)),
      h('div', { class: 'banner-body' },
        h('strong', null, `${plural(serious.length, 'problem needs', 'problems need')} attention: `),
        serious.slice(0, 4).map((a, i) => [i ? ' · ' : '', attnTitle(a)]),
        serious.length > 4 ? ` and ${serious.length - 4} more` : ''),
      h('a', { class: 'banner-link', href: '#attention', onclick: (e) => {
        e.preventDefault();
        const el = document.getElementById('attention');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } }, 'Everything that needs attention'));
  }

  // attentionPanel is what needs attention, most serious first.
  function attentionPanel(items) {
    const body = items.length
      ? items.slice(0, 12).map((a) => h('div', { class: 'attn' },
        h('i', { class: `dot ${a.level}`, title: LABEL[a.level] || a.level }),
        h('div', { class: 'attn-body' },
          h('div', { class: 'attn-title' }, attnTitle(a)),
          a.detail ? h('div', { class: 'attn-detail' }, a.detail) : null),
        h('div', { class: 'attn-meta' }, a.source, a.at ? h('div', { title: fmtFull(a.at) }, ago(a.at)) : null)))
      : h('div', { class: 'all-clear' }, h('i', { class: 'dot healthy' }), 'Nothing needs attention. Every source is answering and every project is healthy.');
    return h('article', { class: 'card panel', id: 'attention' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('♧'), 'Needs attention'),
        items.length > 12 ? h('span', { class: 'muted' }, `${items.length - 12} more`) : null),
      body);
  }

  // deploysPanel is the range's newest deploys.
  function deploysPanel(host) {
    const list = host.deploys.slice().reverse().slice(0, 8);
    return h('article', { class: 'card panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('⇪'), 'Deploys'),
        h('a', { href: hashFor('activity', {}) }, 'Activity')),
      list.length ? list.map((d) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' },
          h('a', { href: `#/projects/${encodeURIComponent(d.project)}` }, d.project), ' ',
          h('span', { class: 'mono' }, d.to || 'unknown version'),
          h('small', null, d.from ? `from ${d.from} · ` : '', d.step ? `failed at ${d.step} · ` : '', `took ${fmtSeconds(d.seconds)}`)),
        h('div', { class: 'attn-meta' }, outcomeBadge(d.outcome),
          h('div', { title: fmtFull(d.started) }, fmtTime(d.started)))))
        : h('div', { class: 'empty' }, `No deploys in the ${rangeLabel(host.range).toLowerCase()}.`),
      h('p', { class: 'note' }, host.deploy_source === 'Lighthouse'
        ? 'Lighthouse\'s deploy records.'
        : 'Container swaps Sonar saw: Lighthouse can\'t be read, so deploys that failed before a swap aren\'t here. ',
      host.deploy_source === 'Lighthouse' ? null : h('a', { href: hashFor('logs', { project: 'lighthouse', q: 'deploy', range: '7d' }) }, 'Lighthouse\'s deploy log')));
  }

  // outcomeBadge is a deploy's outcome as a state.
  const outcomeBadge = (o) => badge(o === 'ok' ? 'healthy' : 'down', o === 'ok' ? 'OK' : o);

  // versionText is the running version from Sonar, else the one Lighthouse last deployed, marked as such.
  const versionText = (p, none = 'version unknown') => p.version
    || (p.lighthouse && p.lighthouse.version ? `${p.lighthouse.version} (deployed by Lighthouse)` : none);

  // Lighthouse's own word for a project, shown as a state.
  const LH_STATE = { ok: ['healthy', 'Deploying normally'], failing: ['degraded', 'Deploys failing'], broken: ['down', 'Broken'],
    stopped: ['unknown', 'Stopped'], not_deployed: ['unknown', 'Not deployed yet'] };
  // lhBadge is Lighthouse's state for a project.
  const lhBadge = (st) => badge(...(LH_STATE[st] || ['unknown', st]));

  // projectsTable is the projects table, filtered by state and sorted.
  function projectsTable(projects, { title, grouped, filter, id = 'projects' } = {}) {
    const cols = [
      { key: 'name', label: 'Project', sort: (p) => p.name,
        cell: (p) => h('td', { class: 'name-cell' }, p.name, h('div', { class: 'cov' }, p.monitoring)) },
      { key: 'state', label: 'Status', first: 'asc', sort: (p) => STATE_RANK[p.state] ?? 2, cell: (p) => h('td', null, projectBadge(p)) },
      { key: 'since', label: 'For', num: true, title: 'How long it has been in this state, as Sonar reports it',
        sort: (p) => (p.state_since ? Date.now() - Date.parse(p.state_since) : null),
        cell: (p) => h('td', { class: 'num', title: p.state_since ? `Since ${fmtFull(p.state_since)}${p.state_since_exact ? '' : ' at least: Sonar\'s history starts there'}` : 'Sonar doesn\'t say' },
          p.state_since ? `${p.state_since_exact ? '' : '> '}${fmtFor(p.state_since)}` : '—') },
      { key: 'version', label: 'Version', sort: (p) => p.version || (p.lighthouse && p.lighthouse.version) || null, cell: (p) => h('td', { class: 'mono' }, versionText(p, '—')) },
      { key: 'deploy', label: 'Deployed', num: true, title: 'Lighthouse\'s last successful deploy, or its state when it isn\'t deploying normally',
        sort: (p) => (p.lighthouse && p.lighthouse.deployed_at ? Date.parse(p.lighthouse.deployed_at) : null),
        cell: (p) => h('td', { class: 'num' }, !p.lighthouse ? h('span', { class: 'muted' }, '—')
          : p.lighthouse.state === 'ok' ? h('span', { title: p.lighthouse.deployed_at ? fmtFull(p.lighthouse.deployed_at) : '' }, p.lighthouse.deployed_at ? ago(p.lighthouse.deployed_at) : '—')
            : lhBadge(p.lighthouse.state)) },
      { key: 'response', label: 'Response', num: true, first: 'desc', sort: (p) => p.response_ms ?? null,
        cell: (p) => h('td', { class: 'num' }, isNum(p.response_ms) ? `${p.response_ms} ms` : '—') },
      { key: 'uptime', label: 'Uptime 30 d', num: true, first: 'asc', sort: (p) => (p.uptime_30d ? p.uptime_30d.pct : null),
        cell: (p) => h('td', { class: 'num' }, fmtUptime(p.uptime_30d), h('div', { class: 'cov' }, `${Math.round(p.uptime_30d.coverage_pct)}% observed`)) },
      { key: 'errors', label: `Errors ${shortRange(state.range)}`, num: true, title: `Error lines in the ${rangeLabel(state.range).toLowerCase()}, from Blackbox`,
        sort: (p) => (p.errors ? p.errors.error : null),
        cell: (p) => h('td', { class: `num ${p.errors && p.errors.error ? 'red' : ''}`, title: p.errors ? `${fmtCount(p.errors.warn)} warnings` : 'Blackbox can\'t be read' },
          p.errors ? fmtCount(p.errors.error) : '—') },
      { key: 'days', label: 'Last 30 days', cell: (p) => h('td', null, dayStrip(p.days.slice(-30))) },
    ];
    const wrap = h('div', { class: 'scroll-x' });
    const draw = () => {
      const rows = filter ? projects.filter(filter) : projects;
      const tr = (p) => h('tr', rowOpens(() => openProject(p.name), `Open ${p.name}`), cols.map((c) => c.cell(p)));
      let body;
      if (!rows.length) {
        body = [h('tr', null, h('td', { colspan: cols.length, class: 'empty' }, projects.length ? 'No projects match.' : 'No projects: Sonar can\'t be read.'))];
      } else if (grouped) {
        const apps = sortRows(id, rows.filter((p) => !p.infrastructure), cols), infra = sortRows(id, rows.filter((p) => p.infrastructure), cols);
        body = [
          apps.length ? h('tr', { class: 'group' }, h('td', { colspan: cols.length }, `Apps · ${apps.length}`)) : null, apps.map(tr),
          infra.length ? h('tr', { class: 'group' }, h('td', { colspan: cols.length }, `Infrastructure · ${infra.length}`)) : null, infra.map(tr),
        ];
      } else {
        body = sortRows(id, rows, cols).map(tr);
      }
      put(wrap, h('table', { class: 'table projects' }, h('thead', null, sortHeader(id, cols, draw)), h('tbody', null, body)));
    };
    draw();
    return h('article', { class: 'card panel' },
      title ? h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('◇'), title)) : null, wrap);
  }

  // ---------- Projects ----------

  // renderProjects is the Projects page.
  async function renderProjects({ page }) {
    const o = await loadOverview();
    const tableHost = h('div');
    const chipsHost = h('div', { class: 'chip-filter', role: 'group', 'aria-label': 'Show projects by state' });
    const draw = () => {
      const q = state.projectFilter.trim().toLowerCase();
      put(tableHost, projectsTable(o.projects, {
        grouped: true,
        filter: (p) => p.name.toLowerCase().includes(q) && (state.projectStatus === 'all' || p.state === state.projectStatus),
      }));
      const t = o.totals;
      put(chipsHost, ...[['all', 'All', t.total], ['down', 'Down', t.down], ['degraded', 'Degraded', t.degraded],
        ['updating', 'Updating', t.updating], ['unknown', 'Unknown', t.unknown], ['healthy', 'Healthy', t.healthy]]
        .filter(([k, , n]) => k === 'all' || n || state.projectStatus === k)
        .map(([k, label, n]) => h('button', { type: 'button', class: `fchip${state.projectStatus === k ? ' on' : ''}`, 'aria-pressed': String(state.projectStatus === k),
          onclick: () => { state.projectStatus = k; draw(); } }, k === 'all' ? null : h('i', { class: `dot ${k}` }), label, h('span', { class: 'fchip-n' }, String(n)))));
    };
    draw();
    const search = h('label', { class: 'search-box' }, icon('search', 15),
      h('input', { type: 'search', placeholder: 'Filter projects by name', 'aria-label': 'Filter projects', value: state.projectFilter,
        oninput: (e) => { state.projectFilter = e.target.value; draw(); } }));
    return [heading(page, sourcesPill(o.sources)), h('div', { class: 'filters' }, search, chipsHost), tableHost,
      h('p', { class: 'note' }, '“Outside check” means Sonar checks the project\'s public address; “containers only” means it only knows the containers are running. ',
        'Uptime leaves out time nobody observed; the share observed is shown under it. Select a heading to sort by it.')];
  }

  // setProjectParam puts the open project in the address without re-rendering the page.
  function setProjectParam(name) {
    const { page, arg, params } = parseHash();
    if (name) params.set('project', name);
    else params.delete('project');
    let base = location.hash ? location.hash.split('?')[0] : '#/overview';
    if (page.id === 'projects' && arg) base = '#/projects';
    const qs = params.toString();
    history.replaceState(null, '', `${base}${qs ? `?${qs}` : ''}`);
  }

  // openProject opens a project's panel with what's wrong and its detail.
  async function openProject(name, { fromRoute = false } = {}) {
    if (!fromRoute) setProjectParam(name);
    const back = $('#drawerBackdrop');
    if (back.hidden) state.drawerOpener = document.activeElement;
    $('#drawerName').textContent = name;
    const content = $('#drawerContent');
    put(content, h('div', { class: 'loading' }, 'Loading…'));
    back.hidden = false;
    $('#drawerClose').focus();
    let o = state.overview;
    try {
      if (!o) o = await loadOverview();
    } catch (err) {
      put(content, h('div', { class: 'error-box' }, err.message));
      return;
    }
    const p = o.projects.find((x) => x.name === name);
    if (!p) {
      put(content, h('div', { class: 'empty' }, `Sonar doesn't report a project called “${name}”.`));
      return;
    }
    const errorsHost = h('div', null, h('div', { class: 'loading' }, 'Loading errors…'));
    const usageHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
    const releasesHost = h('div', { class: 'section' });
    const visitsHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
    const days = p.days.filter((d) => d.state !== 'no_data');
    const downDays = p.days.filter((d) => d.down_minutes > 0).length;
    const range = rangeLabel(state.range).toLowerCase();
    // put leaves out sections that have nothing to show.
    put(content, [
      h('div', { class: 'card summary' },
        h('div', { class: 'list-row' },
          h('div', null, projectBadge(p),
            p.state_since ? h('span', { class: 'muted', title: `Since ${fmtFull(p.state_since)}` }, ` for ${p.state_since_exact ? '' : 'over '}${fmtFor(p.state_since)}`) : null,
            h('small', null, p.infrastructure ? 'Infrastructure' : 'App', ' · monitored by ', p.monitoring)),
          h('span', { class: 'pill mono', title: p.version ? 'The running version, from Sonar' : 'Sonar doesn\'t know the running version' }, versionText(p))),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: hashFor('logs', { project: name, range: '24h' }) }, icon('logs', 15), 'Logs'),
          h('a', { class: 'btn', href: hashFor('logs', { project: name, level: 'error', range: '24h' }) }, icon('errors', 15), 'Errors'),
          h('a', { class: 'btn', href: hashFor('activity', { project: name }) }, icon('pulse', 15), 'Activity'))),
      problemsSection(p, o.containers),
      section('Containers', containerList(o.containers, name, coreCount(o))),
      section(`Resources, ${range}`, usageHost),
      section('Availability',
        h('div', { class: 'card' },
          kv('Uptime, 30 days', `${fmtUptime(p.uptime_30d)} (${Math.round(p.uptime_30d.coverage_pct)}% observed)`),
          kv('Uptime, 90 days', `${fmtUptime(p.uptime_90d)} (${Math.round(p.uptime_90d.coverage_pct)}% observed)`),
          kv('Response time', isNum(p.response_ms) ? `${p.response_ms} ms, last hour`
            : p.monitoring === 'outside check' ? 'No successful check in the last hour' : 'No outside check'),
          kv('Days with downtime', `${downDays} of the ${days.length} observed`)),
        h('div', { class: 'section' }, dayStrip(p.days, true),
          p.days.length ? h('div', { class: 'strip-axis' }, h('span', null, p.days[0].date), h('span', null, 'Today (UTC)')) : null,
          h('div', { class: 'note' }, 'Hover a day for its minutes down and degraded.'))),
      section('Deploys', h('div', { class: 'card' },
        p.lighthouse
          ? [kv('Lighthouse', lhBadge(p.lighthouse.state)),
            kv('Deployed', p.lighthouse.version ? `${p.lighthouse.version}${p.lighthouse.deployed_at ? `, ${fmtFull(p.lighthouse.deployed_at)}` : ''}` : '—'),
            kv('Follows', p.lighthouse.mode === 'releases' ? 'Version tags' : 'Its branch'),
            p.lighthouse.last_error ? kv('Last problem', `${p.lighthouse.last_error}${p.lighthouse.last_error_at ? ` (${ago(p.lighthouse.last_error_at)})` : ''}`) : null]
          : kv('Lighthouse', h('span', { class: 'muted' }, 'Not reported')),
        p.last_deploy
          ? [kv('Last deploy, 24 hours', outcomeBadge(p.last_deploy.outcome)),
            kv('Version', `${p.last_deploy.from ? `${p.last_deploy.from} → ` : ''}${p.last_deploy.to || 'unknown'}${p.last_deploy.step ? `, failed at ${p.last_deploy.step}` : ''}`),
            kv('When', `${fmtFull(p.last_deploy.started)} (took ${fmtSeconds(p.last_deploy.seconds)}, from ${p.last_deploy.source})`)]
          : kv('Last deploy, 24 hours', 'None')),
        releasesHost),
      p.checks && p.checks.length ? section('Outside checks', h('div', { class: 'card' }, p.checks.map((c) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' }, h('span', { class: 'mono' }, c.url),
          h('small', null, c.last_at ? `${c.last_status ? `HTTP ${c.last_status}` : 'No answer'}${isNum(c.last_latency_ms) ? `, ${c.last_latency_ms} ms` : ''}, ${ago(c.last_at)}` : 'Not checked yet',
            c.consecutive_failures ? ` · ${plural(c.consecutive_failures, 'failure', 'failures')} in a row` : ''),
          c.last_error ? h('small', { class: 't-down' }, c.last_error) : null),
        badge(c.state === 'operational' ? 'healthy' : c.state))))) : null,
      storageSection(p),
      p.traffic && p.traffic.length && o.traffic ? section(`Traffic, ${rangeLabel(o.traffic.range).toLowerCase()}`, h('div', { class: 'card' }, p.traffic.map((t) =>
        kv(t.host, [t.edge ? `≈ ${fmtCount(t.edge.requests)} requests at the edge${t.edge.historical_requests ? ` (${fmtCount(t.edge.historical_requests)} imported from Sonar's history)` : ''}, `
          + `${fmtCount(t.edge.status_classes['5xx'])} server errors at the edge, ≈ ${fmtBytes(t.edge.bytes)} sent` : 'No edge figures',
          t.origin ? ` · ${fmtCount(t.origin.requests)} logged at the origin, ${fmtCount(t.origin.status_classes['5xx'])} with a server error` : ' · not logged at the origin'].join(''))),
        h('p', { class: 'note' }, 'Every request, from Tide. Edge and origin count different things and are never added.'))) : null,
      section(`Errors, ${range}`,
        p.errors ? h('div', { class: 'card' }, kv('Error lines', h('span', { class: p.errors.error ? 'red' : '' }, fmtCount(p.errors.error))), kv('Warnings', fmtCount(p.errors.warn))) : null,
        h('div', { class: 'eyebrow section-gap' }, 'Newest error lines, 24 hours'),
        errorsHost),
      section(`Visitors, ${range}`, visitsHost),
      h('p', { class: 'note' }, 'Read-only. Events close together are leads to investigate, not proof of cause.'),
    ]);
    loadVisits(name, visitsHost, o.traffic);
    loadReleases(name, releasesHost);
    loadUsage(name, usageHost, coreCount(o));
    try {
      const page = await api(`/api/v1/logs?${new URLSearchParams({ project: name, level: 'error', range: '24h', limit: '8' })}`);
      put(errorsHost, page.records.length
        ? [h('div', { class: 'logs' }, page.records.map((r) => logRow(r, { compact: true }))),
          h('div', { class: 'pager' }, h('a', { href: hashFor('logs', { project: name, level: 'error', range: '24h' }) }, 'All errors in Logs'))]
        : h('div', { class: 'card muted' }, 'No error lines in the last 24 hours.'));
    } catch (err) {
      put(errorsHost, h('div', { class: 'card muted' }, err.message));
    }
  }

  // problemsSection lists a project's failing checks, stopped or unhealthy containers and failing deploys.
  function problemsSection(p, containers) {
    const items = [];
    for (const c of p.checks || []) {
      if (c.state === 'operational') continue;
      items.push([c.state === 'down' ? 'down' : 'degraded', `Outside check of ${c.url} is ${c.state}`,
        [c.last_status ? `HTTP ${c.last_status}` : 'no answer', c.last_error, c.consecutive_failures ? `${plural(c.consecutive_failures, 'failure', 'failures')} in a row` : '',
          c.last_at ? `checked ${ago(c.last_at)}` : ''].filter(Boolean).join(' · ')]);
    }
    for (const c of (containers || []).filter((x) => x.project === p.name)) {
      if (c.state !== 'running') {
        const said = { exited: 'has exited', dead: 'is dead', restarting: 'keeps restarting', paused: 'is paused', created: "hasn't started", removing: 'is being removed' }[c.state];
        items.push([c.state === 'restarting' ? 'degraded' : 'down', `Container ${c.name || c.service} ${said || "isn't running"}`,
          [`exit code ${c.exit_code}`, c.finished_at ? `stopped ${ago(c.finished_at)}` : '', c.restart_count ? plural(c.restart_count, 'restart', 'restarts') : ''].filter(Boolean).join(' · ')]);
      } else if (c.health === 'unhealthy' || c.health === 'starting') {
        items.push([c.health === 'unhealthy' ? 'down' : 'degraded', `Container ${c.name || c.service} is ${c.health}`,
          c.restart_count ? plural(c.restart_count, 'restart', 'restarts') : 'Its Docker healthcheck is failing or hasn\'t passed yet.']);
      }
    }
    const lh = p.lighthouse;
    if (lh && (lh.state === 'failing' || lh.state === 'broken')) {
      items.push(['degraded', lh.state === 'broken' ? 'Lighthouse reports it broken' : 'Its deploys are failing',
        [lh.last_error, lh.last_error_at ? ago(lh.last_error_at) : ''].filter(Boolean).join(' · ')]);
    }
    if (!items.length && (p.state === 'healthy' || p.state === 'updating')) return null;
    return section('What\'s wrong', h('div', { class: 'card problems' },
      items.length ? items.map(([level, title, detail]) => h('div', { class: 'attn' }, h('i', { class: `dot ${level}` }),
        h('div', { class: 'attn-body' }, h('div', { class: 'attn-title' }, title), detail ? h('div', { class: 'attn-detail' }, detail) : null)))
        : h('div', { class: 'muted' }, `Sonar reports it ${LABEL[p.state] ? LABEL[p.state].toLowerCase() : p.state}, but no check or container explains it here. The newest error lines below may.`),
      p.errors && p.errors.error ? h('div', { class: 'attn' }, h('i', { class: 'dot warn' }),
        h('div', { class: 'attn-body' }, h('div', { class: 'attn-title' }, `${plural(p.errors.error, 'error line', 'error lines')} in the ${rangeLabel(state.range).toLowerCase()}`),
          h('div', { class: 'attn-detail' }, 'From Blackbox; the newest are under Errors.'))) : null));
  }

  // coreCount is the host's cores, or 0 when Sonar hasn't read them.
  const coreCount = (o) => (o.host.now && o.host.now.core_pcts ? o.host.now.core_pcts.length : 0);
  // coreScale says what a CPU share is of.
  const coreScale = (cores) => (cores ? `of all ${cores} cores` : 'of one core');

  // containerList is a project's containers with their state and use.
  function containerList(containers, project, cores) {
    if (!containers) return h('div', { class: 'card muted' }, 'Sonar can\'t be read.');
    const list = containers.filter((c) => c.project === project);
    if (!list.length) return h('div', { class: 'card muted' }, 'Sonar reports no containers for it.');
    return h('div', { class: 'card' }, list.map((c) => h('div', { class: 'list-row' },
      h('div', { class: 'list-main' }, h('strong', null, c.name || c.service), ' ', h('span', { class: 'muted mono' }, c.image),
        h('small', null, `Now: CPU ${fmtPct(cpuShare(c, cores), 1)} ${coreScale(cores)} · memory ${fmtBytes(c.usage.memory_bytes)}${c.memory_limit ? ` of ${fmtBytes(c.memory_limit)}` : ''}`,
          ` · network ${fmtBits(c.usage.net_rx_bytes_per_s)} in, ${fmtBits(c.usage.net_tx_bytes_per_s)} out`),
        h('small', null, c.state === 'running' ? `Up ${c.started_at ? ago(c.started_at).replace(' ago', '') : '—'}` : `Stopped ${c.finished_at ? ago(c.finished_at) : ''}, exit code ${c.exit_code}`,
          c.restart_count ? ` · ${plural(c.restart_count, 'restart', 'restarts')}` : '')),
      containerBadge(c))));
  }

  // containerBadge is a container's state and health.
  function containerBadge(c) {
    if (c.state !== 'running') return badge(c.state === 'restarting' ? 'degraded' : 'down', c.state ? c.state[0].toUpperCase() + c.state.slice(1) : 'Unknown');
    if (c.health === 'unhealthy') return badge('down', 'Unhealthy');
    if (c.health === 'starting') return badge('degraded', 'Starting');
    return badge('healthy', 'Running');
  }

  // storageSection is a project's data folder, databases and traffic.
  function storageSection(p) {
    const rows = [];
    if (p.disk) {
      rows.push(kv('Data folder', isNum(p.disk.data_bytes) ? `${fmtBytes(p.disk.data_bytes)} in ${fmtCount(p.disk.data_files)} files` : 'None'));
      rows.push(kv('Images', fmtBytes(p.disk.image_bytes)));
      rows.push(kv('Containers', h('span', { title: 'What its containers wrote outside their volumes' }, fmtBytes(p.disk.container_bytes))));
      if (p.disk.volume_bytes) rows.push(kv('Volumes', fmtBytes(p.disk.volume_bytes)));
    }
    for (const d of p.databases || []) rows.push(kv(`Database ${d.name}`, `${fmtBytes(d.size_bytes)}, ${plural(d.connections, 'connection', 'connections')}`));
    return rows.length ? section('Storage', h('div', { class: 'card' }, rows)) : null;
  }

  // loadUsage draws a project's resource use over the range into host.
  async function loadUsage(name, host, cores) {
    try {
      const u = await api(`/api/v1/projects/${encodeURIComponent(name)}/usage?range=${encodeURIComponent(state.range)}`);
      if (!u.services.length) { put(host, h('div', { class: 'card muted' }, 'Sonar has no measurements for it in this range.')); return; }
      const palette = ['#30a7ff', '#ae75fc', '#20d58a', '#ffbe45', '#fc526b', '#27d3d3'];
      const series = (fn) => u.services.map((sv, i) => ({ name: sv.service, color: palette[i % palette.length], points: sv.points.map((p) => ({ t: Date.parse(p.t), v: fn(p) })) }));
      const cpu = series((p) => (p.cpu_cores ? p.cpu_cores.avg / (cores || 1) * 100 : null));
      const mem = series((p) => (p.memory_bytes ? p.memory_bytes.avg : null));
      const peak = (ss) => Math.max(0, ...ss.flatMap((x) => x.points.map((p) => p.v || 0)));
      if (!peak(cpu) && !peak(mem)) {
        put(host, h('div', { class: 'card muted' }, "No CPU or memory use in this range: its containers weren't running, or Sonar couldn't measure them."));
        return;
      }
      const cpuTop = niceMax(Math.max(peak(cpu) * 1.15, 0.1)), memTop = niceMax(Math.max(peak(mem) * 1.15, 1 << 20));
      const opts = { height: 130, from: Date.parse(u.from), to: Date.parse(u.to) };
      const cpuAxis = (v) => fmtPct(v, cpuTop < 1 ? 2 : cpuTop < 10 ? 1 : 0);
      put(host, h('div', { class: 'card' },
        h('div', { class: 'eyebrow' }, `CPU, share ${coreScale(cores)}`),
        lineChart({ ...opts, series: cpu, yMax: cpuTop, label: `${name} CPU`, axis: cpuAxis, tipFmt: (v) => fmtPct(v, cpuTop < 1 ? 2 : 1) }),
        h('div', { class: 'eyebrow' }, 'Memory'),
        lineChart({ ...opts, series: mem, yMax: memTop, label: `${name} memory`, axis: fmtBytes, tipFmt: fmtBytes }),
        h('div', { class: 'legend' }, cpu.map((x) => h('span', null, h('i', { style: { background: x.color } }), x.name)))));
    } catch (err) {
      put(host, h('div', { class: 'card muted' }, err.message));
    }
  }

  // tideSites is what the traffic per site says about a project's sites in Tide: its Tide project,
  // and whether any was ever logged at the origin. Null when Tide attributes none of its sites to it.
  function tideSites(traffic, name) {
    const hosts = traffic.hosts.filter((x) => x.project === name && x.tide_project);
    if (!hosts.length) return null;
    return { id: hosts[0].tide_project, hosts: hosts.map((x) => x.host), logged: hosts.some((x) => x.origin) };
  }

  // loadVisits puts Tide's counts for a project over the range into host, asking Tide only when it counts the project.
  async function loadVisits(name, host, traffic) {
    let id = name;
    if (traffic) {
      const sites = tideSites(traffic, name);
      if (!sites) {
        put(host, h('div', { class: 'card muted' }, `Not instrumented: Tide attributes none of its sites to ${name}, so its visitors aren't counted. `,
          'A site is counted once Tide lists it and it logs its requests in the standard format.'));
        return;
      }
      if (!sites.logged) {
        put(host, h('div', { class: 'card muted' }, `Not logged at the origin: Tide has never read a request line for ${sites.hosts.join(', ')}, `,
          'so its requests, visitors and sessions at the origin are unknown, not zero. Cloudflare\'s estimate is under Traffic above.'));
        return;
      }
      id = sites.id;
    }
    // The same window as the traffic per site when it covers this range, so the two can be compared.
    let to = Math.ceil(Date.now() / 60000) * 60000, from = to - rangeMs(state.range);
    if (traffic && traffic.range === state.range) { from = Date.parse(traffic.from); to = Date.parse(traffic.to); }
    const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
    const qs = new URLSearchParams({ from: iso(from), to: iso(to) });
    const link = `#/analytics/projects/${encodeURIComponent(id)}`;
    try {
      const env = await api(`/api/v1/analytics/projects/${encodeURIComponent(id)}?${qs}`);
      const st = env.data.stats;
      put(host, h('div', { class: 'card' },
        kv('Requests at the origin', fmtCount(st.requests)), kv('Automated requests', fmtCount(st.automated_requests)),
        kv('Page views, browsers', fmtCount(st.page_views)), kv('Visitors, browsers', fmtCount(st.visitors)),
        kv('Sessions started, browsers', fmtCount(st.sessions_started)), kv('Server errors at the origin', h('span', { class: st.responses_5xx ? 'red' : '' }, fmtCount(st.responses_5xx))),
        env.coverage.state !== 'complete_within_observed_scope' ? kv('Coverage', h('span', { class: 't-degraded' }, env.coverage.state.replace(/_/g, ' '))) : null,
        h('p', { class: 'note' }, 'Audience figures: excluded requests, such as monitor checks, are left out, unlike the traffic per site above.'),
        h('div', { class: 'quick-links' }, h('a', { class: 'btn', href: link }, icon('chart', 15), 'Analytics'),
          h('a', { class: 'btn', href: `#/analytics/journeys?project=${encodeURIComponent(id)}` }, icon('pulse', 15), 'Journeys'))));
    } catch (err) {
      const text = err.status === 404 ? `Not instrumented: Tide doesn't count ${name}. A site is counted once it logs its requests through blackboxlog.`
        : err.code === 'not_connected' ? 'Tide isn\'t connected, so visitors aren\'t shown.' : err.message;
      put(host, h('div', { class: 'card muted' }, text));
    }
  }

  // loadReleases lists a project's releases into host.
  async function loadReleases(name, host) {
    try {
      const { releases } = await api(`/api/v1/projects/${encodeURIComponent(name)}/releases`);
      if (!releases.length) return;
      put(host, h('h3', null, 'Releases'), h('div', { class: 'card' }, releases.slice(0, 8).map((r) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' }, h('span', { class: 'mono' }, r.tag), r.note ? h('small', null, r.note) : null),
        h('div', { class: 'attn-meta' }, r.status, h('div', { title: fmtFull(r.published_at || r.created_at) }, ago(r.published_at || r.created_at)))))));
    } catch {
      // Lighthouse not connected or not answering: the Sources page says which.
    }
  }

  // closeDrawer closes the project panel and, unless told not to, drops it from the address.
  function closeDrawer(updateHash = true) {
    const back = $('#drawerBackdrop');
    if (back.hidden) return;
    back.hidden = true;
    if (updateHash) setProjectParam(null);
    // Closed by hand: back to what opened it, or to its replacement if a refresh redrew the page. A link that navigated leaves focus alone.
    const opener = state.drawerOpener;
    state.drawerOpener = null;
    if (!updateHash || !opener) return;
    if (opener.isConnected) opener.focus();
    else refocus({ tag: opener.tagName, key: opener.dataset.fk || opener.getAttribute('href') || opener.textContent.trim().slice(0, 80) });
  }

  // section is a titled part of the project panel.
  const section = (title, ...body) => h('section', { class: 'section' }, h('h3', null, title), body);
  // kv is a label and value row.
  const kv = (k, v) => h('div', { class: 'kv' }, h('span', null, k), h('span', null, v));

  // ---------- Spark ----------

  // renderSpark is the Spark page.
  async function renderSpark({ page }) {
    const [o, logs] = await Promise.all([loadOverview(), api('/api/v1/log-sources').then((r) => ({ list: r.sources, err: r.source && r.source.state !== 'ok' && !r.sources.length ? r.source.detail : null }), (e) => ({ list: [], err: e.message }))]);
    const infraProjects = o.projects.filter((p) => p.infrastructure);
    return [
      heading(page, sourcesPill(o.sources)),
      h('div', { class: 'grid grid-3' }, sparkHealthCard(o.spark), serverCard(o.host, o.containers), infraCard(o.infrastructure)),
      h('article', { class: 'card panel grid' },
        panelHead('〽', 'Host resources', h('span', { class: 'muted' }, `${rangeLabel(o.host.range)} · average, with the range of its one-minute averages shaded`)),
        hostChart(o.host, { height: 260, band: true })),
      h('div', { class: 'grid grid-3' }, diskCard(o.host, o.disk, o.logs), networkCard(o.host), databasesCard(o.databases)),
      h('div', { class: 'grid grid-1-1' }, diskByProjectCard(o.disk), logsCard(o.logs)),
      trafficCard(o.traffic, o.sources),
      logVolumeCard(logs.list, logs.err),
      projectsTable(infraProjects, { title: 'Infrastructure projects', id: 'infra' }),
    ];
  }

  // infraCard is each infrastructure project's state.
  function infraCard(infra) {
    return h('article', { class: 'card panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('◉'), 'Infrastructure')),
      infra.map((i) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' }, h('strong', null, i.name),
          h('small', null, i.reported ? (i.version ? `Version ${i.version}` : 'Version unknown') : 'Sonar doesn\'t report it yet')),
        i.reported ? badge(i.state) : badge('not_connected', 'Not reported'))),
      h('p', { class: 'note' }, 'As Sonar reports them. Vista runs no checks of its own.'));
  }

  // logsCard is Blackbox's collection state.
  function logsCard(l) {
    return h('article', { class: 'card panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('▤'), 'Log collection')),
      l ? [
        kv('Stored', `${fmtBytes(l.stored_bytes)} of ${fmtBytes(l.max_bytes)}`),
        l.max_bytes ? storageBar(l) : null,
        kv('Oldest line', l.oldest ? `${fmtFull(l.oldest)} (${ago(l.oldest)})` : '—'),
        kv('Collector lag', fmtSeconds(l.lag_seconds)),
        kv('Streams', `${l.streams_open} open${l.streams_refused ? `, ${l.streams_refused} refused` : ''}`),
        kv('Gaps, 24 hours', String(l.gaps_24h)),
        kv('Blackbox version', l.version || '—'),
      ] : h('div', { class: 'empty' }, 'Blackbox can\'t be read.'));
  }

  // ---------- Activity ----------

  // renderActivity is the Activity timeline, filtered by project and kind.
  async function renderActivity({ page, params }) {
    const range = params.get('range') || state.range;
    const a = await api(`/api/v1/activity?range=${encodeURIComponent(range)}`);
    setUpdated(a.generated_at);
    const project = params.get('project') || '';
    const kind = params.get('kind') || '';
    const events = a.events.filter((e) => (!project || e.project === project) && (!kind || e.kind === kind));
    const nav = (changes) => { location.hash = hashFor('activity', { range: params.get('range'), project, kind, ...changes }); };
    const kinds = { deploy: 'Deploy', deploy_failed: 'Failed deploy', state: 'Health change', log_gap: 'Log gap' };
    const projects = project && !a.projects.includes(project) ? [...a.projects, project] : a.projects;
    return [
      heading(page),
      h('div', { class: 'filters' },
        h('select', { class: 'select', 'aria-label': 'Project', onchange: (e) => nav({ project: e.target.value }) },
          h('option', { value: '' }, 'All projects'), projects.map((p) => h('option', { value: p, selected: p === project }, p))),
        h('select', { class: 'select', 'aria-label': 'Kind', onchange: (e) => nav({ kind: e.target.value }) },
          h('option', { value: '' }, 'Every kind'), Object.entries(kinds).map(([k, l]) => h('option', { value: k, selected: k === kind }, l))),
        h('span', { class: 'pill' }, rangeLabel(range)),
        h('a', { href: hashFor('logs', { project: 'lighthouse', q: 'deploy', range }) }, 'Lighthouse\'s deploy log')),
      sourceWarnings(a.sources),
      errorChartCard(a.errors, range, project),
      h('article', { class: 'card panel' },
        h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('⌁'), 'Timeline'),
          h('span', { class: 'muted' }, plural(events.length, 'event', 'events'))),
        events.length ? events.map((e) => h('div', { class: 'event' },
          h('div', { class: 'event-time', title: fmtFull(e.at) }, fmtTime(e.at)),
          h('div', null, h('span', { class: `kind ${e.kind}` }, kinds[e.kind] || e.kind)),
          h('div', null,
            h('div', { class: 'event-title' }, e.title),
            e.detail ? h('div', { class: 'event-detail' }, e.detail) : null,
            h('div', { class: 'log-actions' },
              e.link ? h('a', { href: e.link }, 'Logs around it') : null,
              e.deploy_id ? stepsToggle(e.deploy_id) : null)),
          h('div', { class: 'event-src' }, e.source)))
          : h('div', { class: 'empty' }, 'Nothing happened in this range, as far as the connected sources know.')),
      h('ul', { class: 'notes' }, a.notes.map((n) => h('li', null, n))),
    ];
  }

  // errorChartCard draws Blackbox's error and warn lines per bucket, stacked.
  function errorChartCard(errors, range, project) {
    const title = `Errors and warnings${project ? ` in ${project}` : ''}`;
    if (!errors) return h('article', { class: 'card panel grid' }, panelHead('▥', title), h('div', { class: 'empty' }, 'Blackbox can\'t be read.'));
    const span = rangeMs(range);
    const step = errors.bucket === 'day' ? 864e5 : 36e5;
    const end = Math.ceil(Date.now() / step) * step, start = end - Math.ceil(span / step) * step;
    const n = Math.round((end - start) / step);
    const err = new Array(n).fill(0), warn = new Array(n).fill(0);
    for (const b of errors.buckets) {
      if (project && b.project !== project) continue;
      const i = Math.floor((Date.parse(b.start) - start) / step);
      if (i >= 0 && i < n) { err[i] += b.error; warn[i] += b.warn; }
    }
    const totalErr = err.reduce((x, y) => x + y, 0), totalWarn = warn.reduce((x, y) => x + y, 0);
    return h('article', { class: 'card panel grid' },
      panelHead('▥', title, h('span', { class: 'muted' }, `${fmtCount(totalErr)} errors, ${fmtCount(totalWarn)} warnings · per ${errors.bucket}`)),
      barChart({ start, step, err, warn }),
      h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: COLORS.err } }), 'Errors'), h('span', null, h('i', { style: { background: COLORS.warn } }), 'Warnings')));
  }

  // barChart is error and warning lines per bucket, at its container's width.
  function barChart({ start, step, err, warn, height = 120 }) {
    const wrap = h('div', { class: 'chart-wrap' });
    const draw = (W) => {
      const pad = { l: 40, r: 8, t: 8, b: 20 }, H = height, n = err.length;
      let top = niceMax(Math.max(2, ...err.map((e, i) => e + warn[i])));
      if (top < 10) top = Math.ceil(top / 2) * 2; // the middle line stays a whole number
      const bw = (W - pad.l - pad.r) / n;
      const Y = (v) => H - pad.b - (H - pad.t - pad.b) * v / top;
      const svg = s('svg', { class: 'chart', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Error and warning lines per bucket' });
      for (const f of [0, 0.5, 1]) svg.append(s('line', { class: 'grid-line', x1: pad.l, x2: W - pad.r, y1: Y(f * top), y2: Y(f * top) }),
        s('text', { x: pad.l - 6, y: Y(f * top) + 3, 'text-anchor': 'end' }, fmtCount(Math.round(f * top))));
      for (let i = 0; i < n; i++) {
        const x = pad.l + i * bw + bw * 0.15, w = Math.max(1, bw * 0.7);
        const label = `${fmtFull(new Date(start + i * step).toISOString())}: ${err[i]} errors, ${warn[i]} warnings`;
        if (err[i]) svg.append(s('rect', { x, y: Y(err[i]), width: w, height: Y(0) - Y(err[i]), fill: COLORS.err, rx: 1 }, s('title', null, label)));
        if (warn[i]) svg.append(s('rect', { x, y: Y(err[i] + warn[i]), width: w, height: Y(0) - Y(warn[i]), fill: COLORS.warn, rx: 1 }, s('title', null, label)));
      }
      const ticks = W < 500 ? 3 : 6;
      for (let k = 0; k <= ticks; k++) {
        const t = start + (n * step) * k / ticks;
        svg.append(s('text', { x: pad.l + (W - pad.l - pad.r) * k / ticks, y: H - 5, 'text-anchor': k === 0 ? 'start' : k === ticks ? 'end' : 'middle' }, tickLabel(t, n * step)));
      }
      put(wrap, svg);
    };
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      if (!wrap.isConnected) { ro.disconnect(); return; }
      const w = Math.floor(wrap.clientWidth);
      if (w > 0 && w !== lastW) { lastW = w; draw(w); }
    });
    ro.observe(wrap);
    return wrap;
  }

  // rangeMs is a range in milliseconds.
  const rangeMs = (r) => ({ '1h': 36e5, '24h': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5 }[r] || 864e5);

  // stepsToggle shows a Lighthouse deploy's steps, loaded when first opened.
  function stepsToggle(id) {
    const box = h('div', { class: 'steps', hidden: true });
    const btn = h('button', { class: 'link-btn', type: 'button', 'aria-expanded': 'false', onclick: async () => {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', String(!box.hidden));
      if (box.hidden || box.childNodes.length) return;
      box.append(h('div', { class: 'loading' }, 'Loading steps…'));
      try {
        const d = await api(`/api/v1/deployments/${id}`);
        put(box, ...d.steps.map((st) => h('div', { class: 'step' },
          h('div', { class: 'list-row' }, h('span', { class: 'mono' }, st.step),
            h('span', null, badge(st.status === 'succeeded' ? 'healthy' : st.status === 'failed' ? 'down' : 'unknown', st.status), ' ',
              h('span', { class: 'muted' }, fmtSeconds((toDate(st.finished_at) - toDate(st.started_at)) / 1000)))),
          st.status === 'failed' && st.log ? h('pre', { class: 'step-log' }, st.log) : null)));
        if (!d.steps.length) put(box, h('div', { class: 'muted' }, 'Lighthouse recorded no steps for this deploy.'));
      } catch (err) {
        put(box, h('div', { class: 'muted' }, err.message));
      }
    } }, 'Steps');
    return [btn, box];
  }

  // sourceWarnings names the sources that can't be read.
  function sourceWarnings(sources) {
    const bad = sources.filter((x) => x.state === 'unavailable' || x.state === 'stale');
    if (!bad.length) return null;
    return h('div', { class: 'error-box grid' }, bad.map((x) => h('div', null, h('strong', null, `${x.name}: `), x.detail || LABEL[x.state])));
  }

  // ---------- Logs ----------
  const LOG_RANGES = ['1h', '24h', '7d', '30d'];

  // renderLogs is the Logs page: its filters, chart and results.
  async function renderLogs({ page, params }) {
    const filters = {
      range: params.get('range') || (params.get('from') ? '' : '1h'),
      from: params.get('from') || '', to: params.get('to') || '',
      project: params.get('project') || '', level: params.get('level') || '',
      q: params.get('q') || '', version: params.get('version') || '',
    };
    const around = params.get('around');
    let logSources = [];
    try { logSources = (await api('/api/v1/log-sources')).sources; } catch { /* the search below reports it */ }
    const projects = [...new Set(logSources.map((x) => x.project).filter(Boolean))].sort();
    if (filters.project && !projects.includes(filters.project)) projects.push(filters.project);

    const form = h('form', { class: 'filters', onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const next = {};
      for (const k of ['range', 'project', 'level', 'q', 'version']) next[k] = String(f.get(k) || '').trim();
      if (next.range === 'custom') { next.range = ''; next.from = filters.from; next.to = filters.to; }
      location.hash = hashFor('logs', next);
    } },
    h('input', { class: 'input', type: 'search', name: 'q', placeholder: 'Text in the message or fields…', 'aria-label': 'Search text', value: filters.q, maxlength: 200 }),
    h('select', { class: 'select', name: 'project', 'aria-label': 'Project' },
      h('option', { value: '' }, 'All projects'), projects.map((p) => h('option', { value: p, selected: p === filters.project }, p))),
    h('select', { class: 'select', name: 'level', 'aria-label': 'Level' },
      [['', 'Every level'], ['error', 'Errors'], ['warn', 'Warnings and up'], ['info', 'Info and up'], ['debug', 'Debug and up']]
        .map(([v, l]) => h('option', { value: v, selected: v === filters.level }, l))),
    h('select', { class: 'select', name: 'range', 'aria-label': 'Time range' },
      !filters.range ? h('option', { value: 'custom', selected: true }, 'Chosen window') : null,
      LOG_RANGES.map((r) => h('option', { value: r, selected: r === filters.range }, rangeLabel(r)))),
    h('input', { class: 'input short', name: 'version', placeholder: 'Version', 'aria-label': 'Version', value: filters.version, maxlength: 100 }),
    h('button', { class: 'btn', type: 'submit' }, 'Search'));

    const out = [heading(page), form];
    // How warnings and errors spread over the range, from Blackbox's counts.
    if (filters.range && !around) {
      try {
        const ec = await api(`/api/v1/error-counts?range=${encodeURIComponent(filters.range)}`);
        if (ec.errors) out.push(errorChartCard(ec.errors, filters.range, filters.project));
      } catch { /* the search below says what's wrong */ }
    }
    if (filters.from || filters.to) {
      out.push(h('p', { class: 'note' }, `Window: ${filters.from ? fmtFull(filters.from) : 'start'} to ${filters.to ? fmtFull(filters.to) : 'now'}.`));
    }
    if (around) out.push(await contextPanel(around));

    const results = h('div', { class: 'logs' });
    const footer = h('div', { class: 'pager' });
    const summary = h('span', { class: 'muted' });
    const query = { limit: '100' };
    for (const k of ['range', 'from', 'to', 'project', 'level', 'q', 'version']) if (filters[k]) query[k] = filters[k];
    let count = 0;
    const loadPage = async (cursor) => {
      const q = new URLSearchParams(query);
      if (cursor) q.set('cursor', cursor);
      const res = await api(`/api/v1/logs?${q}`);
      count += res.records.length;
      results.append(...res.records.map((r) => logRow(r)));
      summary.textContent = `${plural(count, 'line', 'lines')}, newest first${res.unknown_left_out ? ` · ${res.unknown_left_out} lines without a level left out` : ''}`;
      put(footer, res.next_cursor
        ? h('button', { class: 'btn', type: 'button', onclick: async (e) => {
          e.target.disabled = true;
          try { await loadPage(res.next_cursor); } catch (err) { put(footer, h('div', { class: 'error-box' }, err.message)); }
        } }, 'Load older lines')
        : (count ? h('span', { class: 'muted' }, 'End of the results.') : null));
      if (!count) put(results, h('div', { class: 'empty' }, 'No lines match.'));
    };
    try {
      await loadPage('');
    } catch (err) {
      return [...out, h('div', { class: 'error-box' }, err.message)];
    }
    out.push(h('article', { class: 'card panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('▤'), 'Lines'), summary),
      results, footer,
      h('p', { class: 'note' }, 'Select a line for its fields and the lines around it. Times are your local time.')));
    return out;
  }

  // contextPanel is the lines around one log line.
  async function contextPanel(id) {
    try {
      const c = await api(`/api/v1/logs/${encodeURIComponent(id)}/context?before=30&after=30`);
      return h('article', { class: 'card panel grid' },
        h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('⌖'), 'Line in context'),
          h('span', { class: 'muted' }, 'Same container, 30 lines either side')),
        h('div', { class: 'logs' }, c.records.map((r) => logRow(r, { target: r.id === c.target }))));
    } catch (err) {
      return h('div', { class: 'error-box grid' }, err.message);
    }
  }

  // logRow is one log line, opening to its fields.
  function logRow(r, { target = false, compact = false } = {}) {
    const lvl = r.level || 'unknown';
    const where = `${r.project || r.container}${r.service && r.service !== r.project ? `/${r.service}` : ''}`;
    const more = h('div', { class: 'log-more', hidden: true });
    const row = h('div', { class: `log row-${lvl}${target ? ' target' : ''}` },
      h('button', { class: 'log-line', type: 'button', 'aria-expanded': 'false', onclick: (e) => {
        const btn = e.currentTarget;
        const open = more.hidden;
        more.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open && !more.childNodes.length) fillDetails(more, r);
      } },
      h('span', { class: 'log-ts', title: fmtFull(r.ts) }, compact ? fmtTime(r.ts) : new Date(r.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })),
      h('span', null, h('span', { class: `lvl lvl-${lvl}` }, lvl === 'unknown' ? '—' : lvl.toUpperCase())),
      h('span', { class: 'log-src', title: where }, where),
      h('span', { class: 'log-msg' }, r.message, r.truncated ? h('span', { class: 'muted' }, ' [cut short]') : null)),
      more);
    return row;
  }

  // fillDetails puts a log line's fields and links into el.
  function fillDetails(el, r) {
    let attrs = '';
    if (r.attrs != null) {
      try { attrs = JSON.stringify(r.attrs, null, 2); } catch { attrs = String(r.attrs); }
    }
    const ctx = h('div', { class: 'context' });
    add(el, [
      kv('Container', `${r.container} (${r.stream})`),
      kv('Version', r.version || '—'),
      kv('Time', `${fmtFull(r.ts)} · ${r.ts} UTC`),
      r.redacted ? kv('Note', 'Blackbox hid a secret in this line.') : null,
      attrs ? h('pre', null, attrs) : null,
      h('div', { class: 'log-actions' },
        h('button', { class: 'link-btn', type: 'button', onclick: async (e) => {
          e.target.disabled = true;
          put(ctx, h('div', { class: 'loading' }, 'Loading…'));
          try {
            const c = await api(`/api/v1/logs/${r.id}/context?before=20&after=20`);
            put(ctx, h('div', { class: 'logs' }, c.records.map((x) => logRow(x, { target: x.id === c.target }))));
          } catch (err) {
            put(ctx, h('div', { class: 'error-box' }, err.message));
          }
        } }, 'Show the lines around it'),
        h('a', { href: hashFor('logs', { around: r.id }) }, 'Link to this line'),
        r.project ? h('a', { href: hashFor('activity', { project: r.project }) }, `${r.project}'s activity`) : null),
      ctx]);
  }

  // ---------- Incidents ----------

  // renderIncidents is the Incidents page.
  async function renderIncidents({ page }) {
    const inc = await api('/api/v1/incidents');
    setUpdated(inc.generated_at);
    return [
      heading(page, inc.overall ? h('span', { class: 'pill' }, `Public projects, 30 days: ${fmtUptime(inc.overall)} up`) : null),
      sourceWarnings(inc.sources),
      h('article', { class: 'card panel grid' },
        panelHead('⚠', 'Incidents, last 30 days', inc.incidents ? h('span', { class: 'muted' }, plural(inc.incidents.length, 'incident', 'incidents')) : null),
        !inc.incidents ? h('div', { class: 'empty' }, 'Sonar\'s state changes can\'t be read.')
          : !inc.incidents.length ? h('div', { class: 'empty' }, 'No project was down or degraded in the last 30 days.')
            : h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
              h('thead', null, h('tr', null, h('th', null, 'Began'), h('th', null, 'Project'), h('th', null, 'State'), h('th', { class: 'num' }, 'Lasted'), h('th', null, 'What wasn\'t up'))),
              h('tbody', null, inc.incidents.map((i) => h('tr', rowOpens(() => openProject(i.project), `Open ${i.project}`),
                h('td', { class: 'mono', title: `${fmtFull(i.start)} to ${fmtFull(i.end)}` }, fmtTime(i.start)),
                h('td', { class: 'name-cell' }, i.project), h('td', null, badge(i.state)),
                h('td', { class: 'num' }, fmtSeconds((Date.parse(i.end) - Date.parse(i.start)) / 1000)),
                h('td', { class: 'muted wrap' }, i.detail))))))),
      h('div', { class: 'grid grid-1-1' },
        h('article', { class: 'card panel' },
          h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('⚠'), 'Days with trouble'),
            h('span', { class: 'muted' }, `${inc.days.length} in 90 days`)),
          inc.days.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Day (UTC)'), h('th', null, 'Project'), h('th', null, 'Worst'),
              h('th', { class: 'num' }, 'Down'), h('th', { class: 'num' }, 'Degraded'), h('th', { class: 'num' }, 'Uptime'))),
            h('tbody', null, inc.days.map((d) => h('tr', rowOpens(() => openProject(d.project), `Open ${d.project}`),
              h('td', { class: 'mono' }, d.date), h('td', { class: 'name-cell' }, d.project), h('td', null, badge(d.state)),
              h('td', { class: 'num' }, d.down_minutes ? fmtMinutes(d.down_minutes) : '—'),
              h('td', { class: 'num' }, d.degraded_minutes ? fmtMinutes(d.degraded_minutes) : '—'),
              h('td', { class: 'num' }, isNum(d.uptime_pct) ? `${d.uptime_pct.toFixed(2)}%` : '—',
                h('div', { class: 'cov' }, `${Math.round(d.coverage_pct)}% observed`)))))))
            : h('div', { class: 'empty' }, inc.availability.length ? 'No project was down or degraded in the last 90 days.' : 'Sonar can\'t be read.')),
        h('article', { class: 'card panel' },
          h('div', { class: 'panel-head' }, h('div', { class: 'panel-title' }, iconFor('◇'), 'Availability')),
          h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Project'), h('th', null, 'Monitoring'), h('th', { class: 'num' }, '30 days'), h('th', { class: 'num' }, '90 days'))),
            h('tbody', null, inc.availability.map((a) => h('tr', rowOpens(() => openProject(a.project), `Open ${a.project}`),
              h('td', { class: 'name-cell' }, a.project), h('td', { class: 'muted' }, a.monitoring),
              h('td', { class: 'num' }, fmtUptime(a.uptime_30d), h('div', { class: 'cov' }, `${Math.round(a.uptime_30d.coverage_pct)}% observed`)),
              h('td', { class: 'num' }, fmtUptime(a.uptime_90d), h('div', { class: 'cov' }, `${Math.round(a.uptime_90d.coverage_pct)}% observed`))))))))),
      h('ul', { class: 'notes' }, inc.notes.map((n) => h('li', null, n))),
    ];
  }

  // ---------- Sources ----------
  const SOURCE_INFO = {
    sonar: { gives: 'Each project\'s state, version, uptime, history and state changes; the host\'s CPU, memory, swap, load, disk and network; '
      + 'every container with its use and restarts; outside checks; sparkdb\'s connections and sizes; and disk use per project.' },
    blackbox: { gives: 'Log search, the lines around a line, error counts per project, repeated errors, log sources, gaps and collection health.' },
    lighthouse: { gives: 'Deploy records with their steps, rollbacks, releases, and each project\'s deploy state.' },
    tide: { gives: 'Visitors, sessions, journeys, referrers, automated agents, cross-project moves and request statistics for the sites that log their requests, '
      + 'with how complete each answer is, read by the Analytics pages; and every site\'s traffic at the edge and the origin, on the Spark page.', link: '#/analytics/collection' },
  };

  // renderSources is the Sources page.
  async function renderSources({ page }) {
    const o = await loadOverview();
    const version = (name) => { const p = o.projects.find((x) => x.name === name); return p && p.version; };
    const extra = {
      sonar: () => [version('sonar') ? h('small', null, `Version ${version('sonar')}`) : null,
        o.spark.collectors.length ? h('div', { class: 'chips' }, o.spark.collectors.map((c) => h('span', {
          class: `chip ${c.state === 'available' ? 'ok' : c.state === 'unsupported' ? 'off' : 'warn'}`,
          title: c.error || (c.last_ok ? `Last reading ${fmtFull(c.last_ok)}` : c.state) }, `${c.name}: ${c.state}`))) : null],
      blackbox: () => [o.logs && o.logs.version ? h('small', null, `Version ${o.logs.version}`) : null,
        o.logs ? h('small', null, `Keeps ${fmtBytes(o.logs.stored_bytes)} of ${fmtBytes(o.logs.max_bytes)} · ${plural(o.logs.streams_open, 'stream', 'streams')} open · ${fmtSeconds(o.logs.lag_seconds)} behind`) : null],
      lighthouse: () => [version('lighthouse') ? h('small', null, `Version ${version('lighthouse')}`) : null],
    };
    return [
      heading(page),
      h('article', { class: 'card panel grid' }, o.sources.map((x) => {
        const info = SOURCE_INFO[x.id] || {};
        return h('div', { class: 'list-row source-row' },
          h('div', { class: 'list-main' },
            h('strong', null, x.name),
            h('small', null, info.gives || ''),
            extra[x.id] ? extra[x.id]() : null,
            info.link && x.state !== 'not_connected' ? h('small', null, h('a', { href: info.link }, 'Collection and storage')) : null,
            x.detail ? h('small', { class: x.state === 'ok' ? '' : `t-${x.state}` }, x.detail) : null,
            x.last_ok || x.checked_at ? h('small', null,
              x.checked_at ? `Checked ${ago(x.checked_at)}` : '', x.last_ok ? ` · last answer ${ago(x.last_ok)}` : ' · no answer yet') : null),
          badge(x.state));
      })),
      h('ul', { class: 'notes' },
        h('li', null, 'Vista only shows what these sources report. It collects nothing itself, and holds no credentials that can change a project, deploy, restart or read a secret.'),
        h('li', null, 'When a source stops answering, Vista keeps its last answer, marks it stale, and shows live states as unknown.')),
    ];
  }

  // ---------- Start ----------
  const USES_OVERVIEW = new Set(['overview', 'projects', 'spark', 'sources']);

  // start draws the page and wires up the controls.
  function start() {
    buildNav();
    $('#range').value = state.range;
    $('#range').addEventListener('change', (e) => {
      state.range = e.target.value;
      store.set('vista.range', state.range);
      const { page, params } = parseHash();
      if (params.has('range') && page.id === 'activity') {
        params.set('range', state.range);
        params.delete('from'); params.delete('to');
        location.hash = `#/${page.id}?${params}`;
      } else {
        route();
      }
    });
    $('#refresh').addEventListener('click', () => route({ quiet: true }));
    $('#reload').addEventListener('click', () => location.reload());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - (state.routedAt || 0) > 30000 && parseHash().page.auto && !userBusy()) route({ quiet: true });
    });
    $('#search').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = e.target.value.trim();
      location.hash = hashFor('logs', { q, range: state.range === '1h' ? '24h' : state.range });
    });
    $('#drawerClose').addEventListener('click', () => closeDrawer());
    $('#drawerBackdrop').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDrawer(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDrawer();
      if (e.key === 'Tab' && !$('#drawerBackdrop').hidden) trapFocus(e);
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.target.matches('input, select, textarea')) {
        e.preventDefault();
        $('#search').focus();
      }
    });
    window.addEventListener('hashchange', () => route());
    setInterval(() => {
      if (document.visibilityState !== 'visible' || !$('#drawerBackdrop').hidden || userBusy()) return;
      if (reloadIfIdle()) return; // Vista was updated: load the new page instead of refreshing the old one
      if ($('#refresh').classList.contains('busy')) return; // the last refresh is still loading
      if (parseHash().page.auto) route({ quiet: true });
    }, 30000);
    fetch('/healthz').then((r) => r.json()).then((b) => { $('#version').textContent = `Version ${b.version}`; }).catch(() => {});
    route();
    // Pages that don't read the Overview still keep the problem count current.
    const countOnly = () => { if (!USES_OVERVIEW.has(parseHash().page.id) && document.visibilityState === 'visible') loadOverview({ countOnly: true }).catch(() => {}); };
    countOnly();
    setInterval(countOnly, 60000);
  }
  // trapFocus keeps Tab inside the open drawer, which is modal.
  function trapFocus(e) {
    const drawer = $('#drawerBackdrop .drawer');
    const items = [...drawer.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]')].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!drawer.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---------- Other scripts' pages ----------

  // registerPage adds a page from another script, after the page named by after.
  function registerPage(p) {
    const i = PAGES.findIndex((x) => x.id === p.after);
    PAGES.splice(i < 0 ? PAGES.length : i + 1, 0, p);
  }
  // The helpers other scripts build their pages with.
  window.VistaUI = Object.freeze({
    h, s, add, put, icon, iconFor, api, badge, kv, section, panelHead, heading, tile, lineChart, sparkArea, niceMax, segments,
    sortRows, sortHeader, hashFor, parseHash, setUpdated, openProject, registerPage, plural, ago, fmtTime, fmtFull, fmtCount,
    fmtBytes, fmtSeconds, fmtDuration, fmtPct, isNum, COLORS, LABEL, state, store,
  });
  // Deferred scripts run before DOMContentLoaded, so every page is registered by then.
  document.addEventListener('DOMContentLoaded', start);
})();
