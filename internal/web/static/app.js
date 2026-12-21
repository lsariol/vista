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
    check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l2.5 2.5L16 9.5',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
    arrow: 'M5 12h14M13 6l6 6-6 6',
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
  // TONE is the color each state's badge wears.
  const TONE = { healthy: 'green', ok: 'green', operational: 'green', available: 'green', updating: 'blue', degraded: 'amber', warn: 'amber', stale: 'amber',
    down: 'red', unavailable: 'red' };
  // badge is a state's dot and label.
  function badge(state, text) {
    return h('span', { class: `badge ${TONE[state] || 'gray'}` }, h('i', { class: 'bdot', 'aria-hidden': 'true' }), text || LABEL[state] || state);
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
  // soft turns a failed read into its error, so one part of a page can fail alone.
  const soft = (p) => p.then((value) => ({ value }), (err) => {
    if (err && err.name === 'AbortError') throw err;
    return { err };
  });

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
    if (tried !== newBuild && !userBusy() && $('#drawerBackdrop').hidden && $('#searchOverlay').hidden) {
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
    projectType: 'all',
    containerFilter: '',
    containerStatus: 'all',
    containersAll: false,
    topBy: 'cpu',
    sorts: {},
    pages: {},
    drawerTab: 'overview',
    token: 0,
  };
  // rangeSel is the range menu; each page that uses it puts it in its heading.
  const rangeSel = $('#range');

  // ---------- Pages and routing ----------
  // GROUPS names the sidebar's groups of pages.
  const GROUPS = { ops: 'Operations', inv: 'Investigation' };
  // PAGES are Vista's own pages; ownRange marks one the shared range menu doesn't apply to.
  const PAGES = [
    { id: 'overview', label: 'Overview', icon: 'home', group: 'ops', render: renderOverview, auto: true, sub: 'What needs attention on Spark and its projects' },
    { id: 'projects', label: 'Projects', icon: 'box', group: 'ops', render: renderProjects, auto: true, sub: 'Every project Sonar watches: health, version, availability and errors' },
    { id: 'spark', label: 'Spark', icon: 'server', group: 'ops', render: renderSpark, auto: true, sub: 'The server itself: its resources and the infrastructure every project relies on' },
    { id: 'activity', label: 'Activity', icon: 'pulse', group: 'ops', render: renderActivity, auto: true, sub: 'Deploys, health changes, errors and log gaps on one timeline' },
    { id: 'incidents', label: 'Incidents', icon: 'bell', group: 'ops', render: renderIncidents, auto: true, ownRange: true, sub: 'When projects were down or degraded, and their availability' },
    { id: 'logs', label: 'Logs', icon: 'logs', group: 'inv', render: renderLogs, auto: false, ownRange: true, sub: 'Search what every container wrote, kept by Blackbox for 30 days' },
    { id: 'sources', label: 'Sources', icon: 'layers', group: 'inv', render: renderSources, auto: true, ownRange: true, sub: 'Where Vista\'s information comes from, and how fresh it is' },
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

  // buildNav draws the page links in their groups.
  function buildNav() {
    const out = [];
    let group = '';
    for (const p of PAGES) {
      if (p.group !== group) { group = p.group; out.push(h('div', { class: 'nav-group' }, GROUPS[group] || '')); }
      out.push(h('a', { href: `#/${p.id}`, 'data-page': p.id, title: p.label },
        h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, icon(p.icon)),
        h('span', { class: 'nav-label' }, p.label),
        p.id === 'overview' ? h('span', { class: 'nav-count', id: 'navCount', hidden: true }) : null));
    }
    put($('#nav'), ...out);
  }

  // setCrumb shows where the page is: Spark, the page, and any view inside it.
  function setCrumb(...parts) {
    const { page } = parseHash();
    const all = [[page.label, parts.length ? `#/${page.id}` : null], ...parts];
    const out = [h('span', { class: 'crumb-root' }, 'Spark')];
    all.forEach(([label, href], i) => {
      out.push(h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›'));
      out.push(i === all.length - 1 ? h('strong', { 'aria-current': 'page' }, label) : href ? h('a', { href }, label) : h('span', null, label));
    });
    put($('#crumb'), ...out);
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
    closeMenu();
    const linkedRange = ['1h', '24h', '7d', '30d'].includes(params.get('range')) ? params.get('range') : '';
    // Activity and Logs keep their own range; on the other pages a linked range becomes state.range.
    if (linkedRange && page.id !== 'activity' && page.id !== 'logs') state.range = linkedRange;
    rangeSel.value = linkedRange || state.range;
    state.pageTitle = page.id === 'overview' ? 'Vista' : `${page.label} · Vista`;
    setTitle();
    if (!quiet) setCrumb();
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
      nodes = [heading(page), h('div', { class: 'error-box', role: 'alert' }, err.message)];
    }
    if (token !== state.token) return; // a newer navigation won
    $('#refresh').classList.remove('busy');
    state.routedAt = Date.now();
    const y = window.scrollY;
    const focused = quiet ? focusKey(document.activeElement) : null;
    put(target, ...[nodes].flat(Infinity).filter(Boolean));
    forgetCharts();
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
      h('div', { class: 'grid g6' }, [1, 2, 3, 4, 5, 6].map(() => box('skel-tile'))),
      h('div', { class: 'grid split' }, box('skel-panel'), box('skel-panel')),
      h('div', { class: 'grid g3' }, box('skel-panel short'), box('skel-panel short'), box('skel-panel short')));
  }

  // heading is a page's title and subtitle, its controls, and the range menu where the range applies.
  function heading(page, extra, { title, sub } = {}) {
    const tools = [extra || null];
    if (!page.ownRange) {
      rangeSel.hidden = false;
      tools.push(rangeSel);
    }
    return h('div', { class: 'page-head heading' },
      h('div', null, h('h1', null, title || page.label), h('p', null, sub || page.sub)),
      h('div', { class: 'page-tools' }, tools));
  }

  // setUpdated shows when the page's data was generated.
  function setUpdated(iso) {
    const el = $('#updated');
    state.updatedText = iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    el.textContent = iso ? `Updated ${state.updatedText}` : '';
    el.title = iso ? `${fmtFull(iso)}. Vista refreshes every 30 seconds while you aren't typing or reading something you opened.` : '';
  }

  // loadOverview reads the Overview's data and updates the problem count, Spark's state and the sources' status.
  async function loadOverview({ countOnly = false, signal } = {}) {
    let o;
    try {
      o = await api(`/api/v1/overview?range=${encodeURIComponent(state.range)}`, { signal });
    } catch (err) {
      if (!err || err.name !== 'AbortError') showShellUnknown(err);
      throw err;
    }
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
    showShellStatus(o);
    return o;
  }

  // showShellStatus puts Spark's state in the sidebar and the sources' state in the top bar.
  function showShellStatus(o) {
    const sp = o.spark.state;
    $('#wsIco').className = `ws-ico ${sp}`;
    put($('#wsIco'), icon('server', 16));
    $('#wsState').textContent = { healthy: 'Operational', degraded: 'Degraded', down: 'Down', updating: 'Updating' }[sp] || 'State unknown';
    const st = sourcesState(o.sources);
    const el = $('#topStatus');
    el.className = `top-status ${st.bad.some((x) => x.state === 'unavailable') ? 'bad' : st.bad.length ? 'warn' : ''}`;
    put(el, h('i', { class: 'sdot', 'aria-hidden': 'true' }), st.text);
    el.title = st.title;
  }

  // showShellUnknown marks the sidebar and top bar as not current when the Overview can't be read.
  function showShellUnknown(err) {
    $('#wsIco').className = 'ws-ico unknown';
    $('#wsState').textContent = 'State unknown';
    const el = $('#topStatus');
    el.className = 'top-status warn';
    put(el, h('i', { class: 'sdot', 'aria-hidden': 'true' }), 'Sources\' state unknown');
    el.title = `${err.message} Vista tries again shortly.`;
  }

  // sourcesState says how many sources answer, which don't, and how many aren't connected.
  function sourcesState(sources) {
    const bad = sources.filter((x) => x.state === 'unavailable' || x.state === 'stale');
    const off = sources.filter((x) => x.state === 'not_connected').length;
    const on = sources.length - off;
    return {
      bad, off, on, ok: on - bad.length,
      text: bad.length ? `${bad.map((x) => x.name).join(', ')} not answering` : `${on} of ${on} sources answering`,
      title: [bad.length ? `${on - bad.length} of ${on} connected sources answering.` : 'Every connected source is answering.',
        off ? `${plural(off, 'source isn\'t', 'sources aren\'t')} connected.` : ''].filter(Boolean).join(' '),
    };
  }

  // ---------- Search ----------

  // searchItems is what the search dialog offers for a query: pages, views, projects and a log search.
  function searchItems(q) {
    const t = q.trim().toLowerCase();
    const match = (s) => !t || s.toLowerCase().includes(t);
    const items = [];
    for (const p of PAGES) {
      if (match(p.label) || match(p.sub)) items.push({ group: 'Pages', label: p.label, hint: p.sub, href: `#/${p.id}`, icon: p.icon });
      for (const [label, href] of p.links || []) if (t && match(`${p.label} ${label}`)) items.push({ group: 'Pages', label: `${p.label} › ${label}`, href, icon: p.icon });
    }
    const projects = state.overview ? state.overview.projects : [];
    for (const p of projects) {
      if (t && match(p.name)) items.push({ group: 'Projects', label: p.name, hint: LABEL[p.state] || p.state, icon: 'box', run: () => openProject(p.name) });
    }
    if (t) items.push({ group: 'Logs', label: `Find “${q.trim()}” in the logs`, hint: 'Last 24 hours', icon: 'search', href: hashFor('logs', { q: q.trim(), range: '24h' }) });
    return items.slice(0, 14);
  }

  // drawSearch lists the results, the chosen one marked.
  function drawSearch() {
    const items = searchItems($('#search').value);
    state.searchItems = items;
    state.searchPick = Math.min(state.searchPick || 0, Math.max(0, items.length - 1));
    const out = [];
    let group = '';
    items.forEach((x, i) => {
      if (x.group !== group) { group = x.group; out.push(h('div', { class: 'modal-group', role: 'presentation' }, group)); }
      out.push(h('button', { type: 'button', class: 'modal-item', role: 'option', id: `sr-${i}`, 'aria-selected': String(i === state.searchPick), tabindex: -1,
        onclick: () => pickSearch(i), onmousemove: () => { if (state.searchPick !== i) { state.searchPick = i; drawSearch(); } } },
      icon(x.icon, 15), x.label, x.hint ? h('span', { class: 'muted' }, x.hint) : null));
    });
    if (!items.length) out.push(h('div', { class: 'empty' }, 'Type a page, a project, or text to find in the logs.'));
    put($('#searchResults'), ...out);
    $('#search').setAttribute('aria-activedescendant', items.length ? `sr-${state.searchPick}` : '');
  }
  // pickSearch opens a result.
  function pickSearch(i) {
    const x = state.searchItems[i];
    if (!x) return;
    closeSearch(false);
    if (x.run) x.run();
    else location.hash = x.href;
  }
  // openSearch opens the search dialog.
  function openSearch() {
    if (!$('#drawerBackdrop').hidden) closeDrawer();
    state.searchOpener = document.activeElement;
    $('#searchOverlay').hidden = false;
    $('#search').value = '';
    state.searchPick = 0;
    drawSearch();
    $('#search').focus();
  }
  // closeSearch closes it, focusing what opened it unless a result took over.
  function closeSearch(refocusOpener = true) {
    if ($('#searchOverlay').hidden) return;
    $('#searchOverlay').hidden = true;
    if (!refocusOpener) return;
    // Opened from the keyboard shortcut, nothing had focus: the search button stands in.
    const o = state.searchOpener;
    if (o && o !== document.body && o.isConnected) o.focus();
    else $('#searchOpen').focus();
  }

  // closeMenu closes the small screen's menu.
  function closeMenu() {
    $('#sidebar').classList.remove('open');
    $('#menuBtn').setAttribute('aria-expanded', 'false');
  }

  // ---------- Shared pieces ----------

  // tile is a stat tile: a label with its icon, a value, a line under it and an optional trend or bar.
  function tile(title, ico, big, small, extra, link) {
    const spark = [extra].flat(Infinity).some((x) => x instanceof SVGElement && x.classList.contains('spark-area'));
    return h('article', { class: `card kpi${spark ? ' has-spark' : ''}` },
      h('div', { class: 'kpi-label' }, link ? h('a', { href: link }, title) : h('span', null, title), h('span', { class: 'kpi-icon' }, icon(ico, 16))),
      h('div', { class: 'kpi-val' }, big),
      h('div', { class: 'kpi-sub' }, small || ''),
      extra || null);
  }

  // banner is a page's one-line summary: all clear, a warning or a problem.
  function banner(kind, ico, title, sub, end) {
    return h('div', { class: `banner ${kind}`, role: 'status' },
      h('span', { class: 'banner-ico' }, icon(ico, 17)),
      h('div', { class: 'banner-body' }, h('strong', null, title), sub ? h('div', { class: 'banner-sub' }, sub) : null),
      end || null);
  }

  // segment is a row of buttons choosing one of a few views.
  function segment(label, options, value, choose) {
    return h('div', { class: 'segment', role: 'group', 'aria-label': label }, options.map(([v, text]) => h('button', {
      type: 'button', class: 'seg', 'aria-pressed': String(v === value), 'data-fk': `${label}-${v}`, onclick: () => choose(v) }, text)));
  }

  // paged shows one page of rows with Previous and Next, remembering the page per list.
  function paged(id, rows, size, drawRows) {
    const pages = Math.max(1, Math.ceil(rows.length / size));
    const i = Math.min(state.pages[id] || 0, pages - 1);
    const body = drawRows(rows.slice(i * size, (i + 1) * size));
    if (rows.length <= size) return { body, foot: null };
    const go = (n) => { state.pages[id] = n; route({ quiet: true }); };
    return {
      body,
      foot: h('div', { class: 'table-footer' },
        h('span', null, `${fmtCount(i * size + 1)}–${fmtCount(Math.min(rows.length, (i + 1) * size))} of ${fmtCount(rows.length)}`),
        h('div', { class: 'pages' },
          h('button', { class: 'btn small', type: 'button', disabled: i === 0, 'data-fk': `${id}-prev`, onclick: () => go(i - 1) }, 'Previous'),
          h('span', null, `Page ${i + 1} of ${pages}`),
          h('button', { class: 'btn small', type: 'button', disabled: i >= pages - 1, 'data-fk': `${id}-next`, onclick: () => go(i + 1) }, 'Next'))),
    };
  }

  let sparkId = 0;
  // sparkArea is a small filled trend, scaled to its own range so movement shows.
  function sparkArea(values, color, label) {
    const W = 120, H = 34;
    const nums = values.filter(isNum);
    let lo = Math.min(...nums), hi = Math.max(...nums);
    const pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.02, 1e-9);
    lo -= pad; hi += pad;
    const pts = values.map((v, i) => (isNum(v) ? [i / Math.max(1, values.length - 1) * W, H - 1 - (v - lo) / (hi - lo) * (H - 3)] : null));
    const svg = s('svg', { class: 'spark-area', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    if (label) svg.append(s('title', null, label));
    const id = `sg${++sparkId}`;
    svg.append(s('defs', null, s('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.3 }), s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }))));
    for (const seg of segments(pts.map((p) => (p ? { x: p[0], y: p[1], v: 1 } : { v: null })))) {
      const line = seg.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      svg.append(s('path', { d: `${line} L${seg[seg.length - 1].x.toFixed(1)},${H} L${seg[0].x.toFixed(1)},${H} Z`, fill: `url(#${id})` }),
        s('path', { d: line, fill: 'none', stroke: color, 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke' }));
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

  // charts maps each chart on the page to its redraw; one observer redraws a chart when its width changes.
  const charts = new Map();
  const chartObserver = new ResizeObserver((entries) => { for (const e of entries) { const c = charts.get(e.target); if (c) c.redraw(); } });
  // watchChart draws wrap at its width now and whenever that changes, once it's on the page.
  function watchChart(wrap, draw) {
    const c = { lastW: 0, born: Date.now(), redraw: () => {
      if (!wrap.isConnected) return;
      const w = Math.floor(wrap.clientWidth);
      if (w > 0 && w !== c.lastW) { c.lastW = w; draw(w); }
    } };
    charts.set(wrap, c);
    chartObserver.observe(wrap);
    return wrap;
  }
  // forgetCharts stops watching charts a redraw removed, so they and their data can be freed; one built but not yet shown is kept a while.
  function forgetCharts() {
    for (const [wrap, c] of charts) {
      if (wrap.isConnected || (!c.lastW && Date.now() - c.born < 60e3)) continue;
      chartObserver.unobserve(wrap);
      charts.delete(wrap);
    }
  }

  // lineChart draws a time chart at its container's width; nulls are gaps.
  function lineChart(opts) {
    const wrap = h('div', { class: 'chart-wrap' });
    return watchChart(wrap, (w) => drawChart(wrap, w, opts));
  }

  let chartSeq = 0;
  // drawChart draws a time chart's grid, lines, deploy markers and tooltip at width W.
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

  // tickLabel is a time axis label by the axis's length, or a date whatever the length when unit is 'day'.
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

  // SERIES is the chart palette, checked for color-blind separation on the panel color; a chart's series take its slots in order.
  const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  // STATUS colors mean a state, never a series.
  const STATUS = { good: '#0aac23', warning: '#fbb315', critical: '#dc3c3d' };
  const COLORS = { cpu: SERIES[0], mem: SERIES[1], disk: SERIES[2], rx: SERIES[0], tx: SERIES[1], err: STATUS.critical, warn: SERIES[3] };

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
  // ---------- Cards ----------
  const panelHead = (ico, title, extra) => h('div', { class: 'panel-head' },
    h('div', { class: 'panel-title' }, iconFor(ico), title), extra || null);

  // staleOf is the older answers the Overview's fields come from, if any.
  const staleOf = (o, ...fields) => fields.map((f) => o.stale && o.stale[f]).filter(Boolean);
  // staleSources is the older answers among an answer's own source states.
  const staleSources = (sources) => (sources || []).filter((x) => x && x.state === 'stale' && x.last_ok).map((x) => ({ source: x.name, since: x.last_ok }));
  // staleTag says what's shown is a source's older answer, and from when; null when nothing is.
  function staleTag(answers) {
    if (!answers.length) return null;
    const oldest = answers.reduce((a, b) => (Date.parse(b.since) < Date.parse(a.since) ? b : a));
    const names = [...new Set(answers.map((x) => x.source))];
    return h('span', { class: 'stale-tag', title: `${names.join(' and ')} ${names.length === 1 ? 'isn\'t' : 'aren\'t'} answering, so this is from ${fmtFull(oldest.since)}. Vista tries again shortly.` },
      badge('stale', `Stale, from ${fmtTime(oldest.since)}`));
  }
  // marked adds a stale tag to a card's heading, or under a tile's figure.
  function marked(card, answers) {
    const tag = staleTag(answers);
    if (tag && card) (card.querySelector('.panel-head, .kpi-sub') || card).append(tag);
    return card;
  }
  // markTiles marks each tile in a row by the Overview field it shows, in order.
  function markTiles(grid, o, fields) {
    fields.forEach((f, i) => marked(grid.children[i], staleOf(o, f)));
    return grid;
  }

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
      if (isNum(t.data_bytes)) rows.push(meter('Data folders', share(t.data_bytes), fmtBytes(t.data_bytes), SERIES[1]));
      rows.push(meter('Images', share(t.image_bytes), fmtBytes(t.image_bytes), SERIES[0]));
      rows.push(meter('Volumes', share(t.volume_bytes), fmtBytes(t.volume_bytes), SERIES[2]));
      rows.push(meter('Build cache', share(t.build_cache_bytes), fmtBytes(t.build_cache_bytes), SERIES[3]));
    }
    if (logs && logs.max_bytes) rows.push(meter('Logs (cap)', logs.stored_bytes / logs.max_bytes * 100, `${fmtBytes(logs.stored_bytes)} / ${fmtBytes(logs.max_bytes)}`, SERIES[4]));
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
    path: 'configured paths', host: 'operational-only hosts', unknown: 'stored before reasons were kept' };
  // OPERATIONAL explains a hostname whose project marks it operational-only.
  const OPERATIONAL = 'Operational only: its project\'s label keeps its requests out of the audience figures; they\'re counted here, as excluded';
  // exclusionText lists what was left out and how much.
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
      { key: 'host', label: 'Site', sort: (x) => x.host, cell: (x) => h('td', { class: 'mono' }, x.host,
        x.analytics === 'operational-only' ? h('div', { class: 'cov' }, h('span', { class: 'chip tiny', title: OPERATIONAL }, 'operational')) : null) },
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
      hours && edgeHours < hours ? `${plural(hours - edgeHours, 'hour', 'hours')} of this range ${hours - edgeHours === 1 ? 'has' : 'have'} no edge figures: unknown, not zero. ${t.bucket === 'hour' ? 'An' : 'A'} ${t.bucket} with none is a gap in the trend.` : '',
      imported ? `${plural(imported, 'hour', 'hours')} in this range ${imported === 1 ? 'is' : 'are'} imported.` : '',
      t.coverage.state !== 'complete_within_observed_scope' ? (t.coverage.notes || []).join('; ') : '',
    ].filter(Boolean);
    return h('article', { class: 'card panel' }, head,
      !t.hosts.length ? h('div', { class: 'empty' }, 'No traffic recorded in this range.') : wrap,
      h('ul', { class: 'notes' }, notes.map((n) => h('li', null, n))),
      h('p', { class: 'note' }, 'Operational traffic: every request, monitors and excluded ones included. The edge figures are Cloudflare\'s estimates, cached answers included; ',
        'the origin counts are the request lines the services logged. They count different things and are never added together. ',
        'Audience figures, with monitors, private traffic and operational hosts left out, are under ', h('a', { href: '#/analytics/traffic' }, 'Analytics'), '.'));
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
  // ---------- Overview ----------

  // renderOverview is the Overview page: health, resources, what changed, and what needs attention.
  async function renderOverview({ page, signal }) {
    const [o, act] = await Promise.all([loadOverview({ signal }), soft(api(`/api/v1/activity?range=${encodeURIComponent(state.range)}`, { signal }))]);
    const host = o.host, n = host.now;
    const cores = coreCount(o);
    const pts = host.points;
    const net = mainInterface(host);
    const disk = n && n.disk;
    const rx = net.now ? net.now.rx_bytes_per_s : null, tx = net.now ? net.now.tx_bytes_per_s : null;
    const t = o.totals;
    const line = `Line: ${rangeLabel(host.range).toLowerCase()}`;
    const errs = o.errors ? o.errors.totals.reduce((a, x) => ({ error: a.error + x.error, warn: a.warn + x.warn }), { error: 0, warn: 0 }) : null;
    const others = ['degraded', 'down', 'unknown', 'updating'].filter((k) => t[k]).map((k) => `${t[k]} ${LABEL[k].toLowerCase()}`);
    const tiles = h('div', { class: 'grid g6' },
      tile('Project health', 'box', t.total ? h('span', null, `${t.healthy}`, h('span', { class: 'muted' }, ` / ${t.total}`)) : '—',
        t.total ? (others.length ? others.join(' · ') : 'Every project healthy') : 'Sonar can\'t be read', t.total ? progress(t) : null, '#/projects'),
      tile('CPU', 'cpu', n ? fmtPct(n.cpu_pct) : '—', n ? (cores ? `Now, of all ${cores} cores` : 'Now') : 'Sonar can\'t be read',
        sparkArea(pts.map((p) => (p.cpu_pct ? p.cpu_pct.avg : null)), COLORS.cpu, line), '#/spark'),
      tile('Memory', 'memory', n && n.memory_total ? fmtPct(n.memory_used_pct) : '—', n && n.memory_total ? `${fmtBytes(n.memory_used)} of ${fmtBytes(n.memory_total)}` : '',
        sparkArea(pts.map((p) => (p.mem_used_pct ? p.mem_used_pct.avg : null)), COLORS.cpu, line), '#/spark'),
      tile('Disk', 'disk', disk ? fmtPct(disk.used_pct) : '—', disk ? `${fmtBytes(disk.used)} of ${fmtBytes(disk.total)}` : '',
        sparkArea(pts.map((p) => (isNum(p.disk_used_bytes) && p.disk_total_bytes ? p.disk_used_bytes / p.disk_total_bytes * 100 : null)), COLORS.cpu, line), '#/spark'),
      tile('Network I/O', 'network', isNum(rx) && isNum(tx) ? fmtBits(rx + tx) : '—', isNum(rx) ? `↓ ${fmtBits(rx)} · ↑ ${fmtBits(tx)}` : '',
        sparkArea(net.series ? net.series.points.map((p) => (p.minutes ? (p.rx_bytes + p.tx_bytes) / (p.minutes * 60) : null)) : [], COLORS.cpu, line), '#/spark'),
      tile(`Errors, ${shortRange(state.range)}`, 'errors', errs ? h('span', { class: errs.error ? 'red' : '' }, fmtCount(errs.error)) : '—',
        errs ? `${plural(errs.warn, 'warning', 'warnings')}, from Blackbox` : 'Blackbox can\'t be read', null, hashFor('logs', { level: 'error', range: state.range })));
    markTiles(tiles, o, ['projects', 'host', 'host', 'host', 'host', 'errors']);

    return [
      heading(page),
      healthBanner(o),
      tiles,
      h('div', { class: 'grid split' },
        marked(h('article', { class: 'card panel' }, panelHead('〽', h('span', null, 'Host resources ', h('span', { class: 'sub' }, rangeLabel(host.range))), h('a', { href: '#/spark' }, 'Spark')),
          hostChart(host, { height: 230 })), staleOf(o, 'host')),
        marked(topContainersCard(o.containers, cores), staleOf(o, 'containers'))),
      h('div', { class: 'grid split' }, marked(recentActivityCard(act, o), staleSources(act.value && act.value.sources)), attentionCard(o)),
      marked(containersCard(o.containers, cores), staleOf(o, 'containers')),
      h('div', { class: 'footer-note' },
        h('span', null, 'States, the server and containers come from Sonar; errors and logs from Blackbox; deploys from Lighthouse. Anything a source can\'t say is shown as unknown or “—”, never as zero or healthy.'),
        h('a', { href: '#/sources' }, 'Sources')),
    ];
  }

  // healthBanner sums up Spark in one line: all clear, a problem, a source not answering, or unknown.
  function healthBanner(o) {
    const serious = o.attention.filter((a) => a.level === 'down' || a.level === 'degraded');
    if (serious.length) return problemBanner(o.attention);
    const t = o.totals;
    const st = sourcesState(o.sources);
    const running = o.containers ? o.containers.filter((c) => c.state === 'running').length : null;
    const facts = [t.total ? `${plural(t.healthy, 'project', 'projects')} healthy` : '', running != null ? `${plural(running, 'container', 'containers')} running` : '',
      `${st.ok} of ${st.on} sources answering`].filter(Boolean).join(' · ');
    const view = h('a', { class: 'banner-link', href: '#/sources' }, 'View sources');
    if (st.bad.length) {
      return banner('warn', 'alert', `${st.bad.map((x) => x.name).join(' and ')} ${st.bad.length === 1 ? 'isn\'t' : 'aren\'t'} answering`,
        `What ${st.bad.length === 1 ? 'it reports' : 'they report'} is its last answer or unknown, never healthy. ${facts}`, view);
    }
    if (o.spark.state === 'healthy' && t.total && t.healthy + t.updating === t.total) return banner('', 'check', 'All systems operational', facts, view);
    return banner('neutral', 'info', o.spark.state === 'unknown' ? 'Spark\'s state is unknown' : 'Some states are unknown', `${o.spark.reasons[0] || 'Sonar hasn\'t reported every project.'} ${facts}`, view);
  }

  // cpuShare is a container's CPU as a share of the whole host, or of one core when the core count isn't known.
  const cpuShare = (c, cores) => (isNum(c.usage.cpu_cores) ? c.usage.cpu_cores / (cores || 1) * 100 : null);
  // netRate is a container's network traffic in and out together.
  const netRate = (c) => (isNum(c.usage.net_rx_bytes_per_s) ? c.usage.net_rx_bytes_per_s + (c.usage.net_tx_bytes_per_s || 0) : null);

  // topContainersCard is the five containers using the most CPU, memory or network now.
  function topContainersCard(ctrs, cores) {
    const body = h('div', { class: 'bars top-list' });
    const by = {
      cpu: { label: 'CPU', value: (c) => cpuShare(c, cores), fmt: (v) => fmtPct(v, 1) },
      memory: { label: 'Memory', value: (c) => c.usage.memory_bytes, fmt: fmtBytes },
      network: { label: 'Network', value: netRate, fmt: fmtBits },
    };
    const note = h('p', { class: 'note' });
    const seg = h('div');
    const draw = () => {
      const m = by[state.topBy];
      note.textContent = { cpu: cores ? `Now. CPU is a share of all ${cores} cores.` : 'Now. CPU is a share of one core.',
        memory: 'Memory in use now.', network: 'Traffic in and out now.' }[state.topBy];
      put(seg, segment('Measure', Object.entries(by).map(([k, x]) => [k, x.label]), state.topBy, (v) => { state.topBy = v; draw(); }));
      const list = (ctrs || []).map((c) => ({ c, v: m.value(c) })).filter((x) => isNum(x.v)).sort((a, b) => b.v - a.v).slice(0, 5);
      const max = list.length ? list[0].v : 1;
      put(body, ...(list.length ? list.map(({ c, v }) => h('div', { class: 'top-row', title: `${c.project}/${c.service}` },
        h('button', { class: 'link-btn top-name', type: 'button', onclick: () => openProject(c.project) }, c.name || c.service),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: `${Math.max(2, v / max * 100)}%` } })),
        h('span', { class: 'bar-value' }, m.fmt(v))))
        : [h('div', { class: 'empty' }, ctrs ? 'Sonar has no measurements yet.' : 'Sonar can\'t be read.')]));
    };
    draw();
    return h('article', { class: 'card panel' }, panelHead('▥', 'Top resource consumers', seg), body, note);
  }

  // eventTone is the color of an event's mark.
  function eventTone(e) {
    if (e.kind === 'deploy') return 'green';
    if (e.kind === 'deploy_failed') return 'red';
    if (e.kind === 'log_gap') return 'amber';
    if (e.kind === 'state') return /down$/.test(e.title) ? 'red' : /degraded$/.test(e.title) ? 'amber' : 'purple';
    return '';
  }
  const KINDS = { deploy: 'Deploy', deploy_failed: 'Failed deploy', state: 'Health change', log_gap: 'Log gap' };

  // eventItem is one timeline event with its links: logs around it, its project and a deploy's steps.
  function eventItem(e, { compact = false } = {}) {
    return h('div', { class: 'event' },
      h('span', { class: `event-mark ${eventTone(e)}`, 'aria-hidden': 'true' }),
      h('div', { class: 'event-main' },
        h('div', { class: 'event-title' }, e.title),
        h('div', { class: 'event-detail' }, [KINDS[e.kind] || e.kind, e.detail, compact ? '' : e.source].filter(Boolean).join(' · ')),
        h('div', { class: 'event-actions' },
          e.deploy_id ? stepsToggle(e.deploy_id) : null,
          e.link ? h('a', { href: e.link }, 'Logs around it') : null,
          e.project ? h('button', { type: 'button', class: 'link-btn', onclick: () => openProject(e.project) }, 'Project') : null)),
      h('time', { class: 'event-time', datetime: e.at, title: fmtFull(e.at) }, compact ? ago(e.at) : fmtTime(e.at)));
  }

  // recentActivityCard is the newest events on the Activity timeline.
  function recentActivityCard(act) {
    const head = panelHead('⌁', 'Recent activity', h('a', { href: hashFor('activity', {}) }, 'All activity'));
    if (act.err) return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, act.err.message));
    const list = act.value.events.slice(0, 6);
    return h('article', { class: 'card panel' }, head,
      list.length ? h('div', { class: 'timeline-list' }, list.map((e) => eventItem(e, { compact: true })))
        : h('div', { class: 'empty' }, `Nothing happened in the ${rangeLabel(state.range).toLowerCase()}, as far as the connected sources know.`));
  }

  // attentionCard is what needs attention, then the most repeated errors.
  function attentionCard(o) {
    const items = o.attention, errors = o.errors;
    return h('article', { class: 'card panel', id: 'attention' },
      panelHead('♧', 'Attention and recent errors', h('a', { href: hashFor('logs', { level: 'error', range: state.range }) }, 'Error lines')),
      items.length ? items.slice(0, 8).map(attnRow)
        : h('div', { class: 'all-clear' }, icon('check', 16), 'Nothing needs attention: every source is answering and every project is healthy.'),
      items.length > 8 ? h('div', { class: 'muted small' }, `and ${items.length - 8} more`) : null,
      errors && errors.groups && errors.groups.length ? [
        h('div', { class: 'eyebrow section-gap' }, `Repeated errors, ${rangeLabel(state.range).toLowerCase()}`),
        errors.groups.slice(0, 4).map((g) => h('div', { class: 'attn' },
          h('span', { class: 'count-pill' }, `×${fmtCount(g.count)}`),
          h('div', { class: 'attn-body' }, h('a', { href: hashFor('logs', { around: g.newest_id }), class: 'attn-title mono-ish' }, g.fingerprint),
            h('div', { class: 'attn-detail' }, `${g.project || g.service} · first ${ago(g.first_seen)}`)),
          h('div', { class: 'attn-meta', title: fmtFull(g.last_seen) }, ago(g.last_seen)))),
      ] : !errors ? h('p', { class: 'note' }, 'Blackbox can\'t be read, so errors aren\'t shown.') : null);
  }
  // attnRow is one thing that needs attention.
  const attnRow = (a) => h('div', { class: 'attn' },
    h('i', { class: `dot ${a.level}`, title: LABEL[a.level] || a.level }),
    h('div', { class: 'attn-body' }, h('div', { class: 'attn-title' }, attnTitle(a)), a.detail ? h('div', { class: 'attn-detail' }, a.detail) : null),
    h('div', { class: 'attn-meta' }, a.source, a.at ? h('div', { title: fmtFull(a.at) }, ago(a.at)) : null));

  // containersCard is the containers with their state and use: problems and the busiest first, eight until asked for all.
  function containersCard(ctrs, cores) {
    const wrap = h('div', { class: 'scroll-x' });
    const count = h('span', { class: 'sub' });
    const foot = h('div');
    const uptime = (c) => (c.state === 'running' && c.started_at ? Date.now() - Date.parse(c.started_at) : null);
    const health = (c) => (c.state !== 'running' ? 0 : c.health === 'unhealthy' ? 1 : c.health === 'starting' ? 2 : 3);
    const cols = [
      { key: 'name', label: 'Container', sort: (c) => c.name || c.service, cell: (c) => h('td', { class: 'name-cell' }, c.name || c.service, h('div', { class: 'cov' }, c.project)) },
      { key: 'status', label: 'Status', sort: health, cell: (c) => h('td', null, containerBadge(c)) },
      { key: 'cpu', label: 'CPU', num: true, title: cores ? `Share of all ${cores} cores, now` : 'Share of one core, now', sort: (c) => cpuShare(c, cores),
        cell: (c) => h('td', { class: 'num' }, fmtPct(cpuShare(c, cores), 1)) },
      { key: 'image', label: 'Image', sort: (c) => c.image, cell: (c) => h('td', { class: 'mono muted clip', title: c.image }, c.image) },
      { key: 'memory', label: 'Memory', num: true, title: 'In use, of its limit', sort: (c) => c.usage.memory_bytes ?? null,
        cell: (c) => h('td', { class: 'num' }, fmtBytes(c.usage.memory_bytes), h('div', { class: 'cov' }, c.memory_limit ? `of ${fmtBytes(c.memory_limit)}` : 'no limit')) },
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
      rows = rows.sort((a, b) => health(a) - health(b) || (cpuShare(b, cores) || 0) - (cpuShare(a, cores) || 0));
      rows = sortRows('containers', rows, cols);
      const shown = state.containersAll || q ? rows : rows.slice(0, 8);
      count.textContent = ctrs ? `${plural(rows.length, 'container', 'containers')}${ctrs.length !== rows.length ? ` of ${ctrs.length}` : ''}` : '';
      put(wrap, h('table', { class: 'table containers' }, h('thead', null, sortHeader('containers', cols, draw)),
        h('tbody', null, shown.length ? shown.map((c) => h('tr', rowOpens(() => openProject(c.project), `Open ${c.project}`), cols.map((col) => col.cell(c))))
          : h('tr', null, h('td', { colspan: cols.length, class: 'empty' }, ctrs ? 'No containers match.' : 'Sonar can\'t be read.')))));
      put(foot, rows.length > 8 && !q ? h('div', { class: 'table-footer' },
        h('span', null, state.containersAll ? `All ${rows.length} shown` : `8 of ${rows.length} shown: problems first, then the busiest`),
        h('button', { class: 'btn small', type: 'button', 'data-fk': 'containers-all', onclick: () => { state.containersAll = !state.containersAll; draw(); } },
          state.containersAll ? 'Show fewer' : `Show all ${rows.length} containers`)) : null);
    };
    draw();
    const search = h('label', { class: 'search-box' }, icon('search', 14),
      h('input', { type: 'search', placeholder: 'Find a container…', 'aria-label': 'Find a container', value: state.containerFilter,
        oninput: (e) => { state.containerFilter = e.target.value; draw(); } }));
    const status = h('select', { class: 'select', 'aria-label': 'Container status', onchange: (e) => { state.containerStatus = e.target.value; draw(); } },
      [['all', 'All statuses'], ['running', 'Running and healthy'], ['problem', 'Stopped or unhealthy']].map(([v, l]) => h('option', { value: v, selected: v === state.containerStatus }, l)));
    return h('article', { class: 'card panel grid' },
      panelHead('◇', h('span', null, 'Containers ', count), h('div', { class: 'panel-tools' }, search, status)), wrap, foot);
  }

  // progress is the projects by state, as a bar.
  function progress(t) {
    const bar = h('div', { class: 'progress', role: 'img', 'aria-label': `${t.healthy} of ${t.total} healthy` });
    if (!t.total) return bar;
    for (const [k, color] of [['healthy', 'var(--green)'], ['updating', 'var(--accent)'], ['degraded', 'var(--amber)'], ['down', 'var(--red)'], ['unknown', 'var(--grey)']]) {
      if (t[k]) bar.append(h('span', { style: { width: `${t[k] / t.total * 100}%`, background: color } }));
    }
    return bar;
  }

  // storageBar is Blackbox's storage against its cap.
  function storageBar(l) {
    const pct = Math.min(100, l.stored_bytes / l.max_bytes * 100);
    const fill = pct > 90 ? STATUS.critical : pct > 75 ? STATUS.warning : SERIES[0];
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
    return banner(worst, 'alert', `${plural(serious.length, 'problem needs', 'problems need')} attention`,
      [serious.slice(0, 4).map((a, i) => [i ? ' · ' : '', attnTitle(a)]), serious.length > 4 ? ` and ${serious.length - 4} more` : ''],
      // The list is on the Overview: scroll to it there, go to it elsewhere.
      h('a', { class: 'banner-link', href: '#/overview', onclick: (e) => {
        const el = document.getElementById('attention');
        if (!el) return;
        e.preventDefault();
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } }, 'What needs attention'));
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
  // monitoringBadge says whether Sonar checks a project from outside or only knows its containers run.
  const monitoringBadge = (m) => (m === 'outside check' ? h('span', { class: 'badge blue', title: 'Sonar checks its public address' }, 'Public check')
    : h('span', { class: 'badge gray', title: 'Sonar only knows its containers are running' }, 'Containers only'));

  // projectsTable is the projects table, grouped into applications and infrastructure, filtered and sorted.
  function projectsTable(projects, { title, grouped, filter, id = 'projects', foot } = {}) {
    const cols = [
      { key: 'name', label: 'Project', sort: (p) => p.name, cell: (p) => h('td', { class: 'name-cell' }, p.name) },
      { key: 'state', label: 'Health', first: 'asc', sort: (p) => STATE_RANK[p.state] ?? 2, cell: (p) => h('td', null, projectBadge(p),
        h('div', { class: 'cov', title: p.state_since ? `Since ${fmtFull(p.state_since)}${p.state_since_exact ? '' : ' at least: Sonar\'s history starts there'}` : 'Sonar doesn\'t say' },
          p.state_since ? `for ${p.state_since_exact ? '' : 'over '}${fmtFor(p.state_since)}` : '')) },
      { key: 'version', label: 'Deployed', sort: (p) => (p.lighthouse && p.lighthouse.deployed_at ? Date.parse(p.lighthouse.deployed_at) : null),
        title: 'The running version, and Lighthouse\'s last successful deploy or its state when it isn\'t deploying normally',
        cell: (p) => h('td', null, h('span', { class: 'mono' }, versionText(p, '—')), h('div', { class: 'cov' }, !p.lighthouse ? 'not deployed by Lighthouse'
          : p.lighthouse.state === 'ok' ? h('span', { title: p.lighthouse.deployed_at ? fmtFull(p.lighthouse.deployed_at) : '' }, p.lighthouse.deployed_at ? ago(p.lighthouse.deployed_at) : '—')
            : lhBadge(p.lighthouse.state))) },
      { key: 'monitoring', label: 'Monitoring', sort: (p) => p.monitoring, cell: (p) => h('td', null, monitoringBadge(p.monitoring)) },
      { key: 'response', label: 'Response', num: true, first: 'desc', sort: (p) => p.response_ms ?? null,
        cell: (p) => h('td', { class: 'num' }, isNum(p.response_ms) ? `${p.response_ms} ms` : h('span', { class: 'muted', title: p.monitoring === 'outside check' ? 'No successful check in the last hour' : 'No outside check' }, '—')) },
      { key: 'uptime', label: 'Uptime 30 d', num: true, first: 'asc', sort: (p) => (p.uptime_30d ? p.uptime_30d.pct : null),
        cell: (p) => h('td', { class: 'num' }, fmtUptime(p.uptime_30d), h('div', { class: 'cov' }, `${Math.round(p.uptime_30d.coverage_pct)}% observed`)) },
      { key: 'errors', label: `Errors / warnings, ${shortRange(state.range)}`, num: true, title: `Error and warning lines in the ${rangeLabel(state.range).toLowerCase()}, from Blackbox`,
        sort: (p) => (p.errors ? p.errors.error : null),
        cell: (p) => h('td', { class: 'num', title: p.errors ? '' : 'Blackbox can\'t be read' }, p.errors
          ? [h('span', { class: p.errors.error ? 'red' : '' }, fmtCount(p.errors.error)), h('span', { class: 'muted' }, ` / ${fmtCount(p.errors.warn)}`)] : '—') },
      { key: 'days', label: '30-day history', cell: (p) => h('td', null, dayStrip(p.days.slice(-30))) },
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
          apps.length ? h('tr', { class: 'group' }, h('td', { colspan: cols.length }, `Applications · ${apps.length}`)) : null, apps.map(tr),
          infra.length ? h('tr', { class: 'group' }, h('td', { colspan: cols.length }, `Infrastructure · ${infra.length}`)) : null, infra.map(tr),
        ];
      } else {
        body = sortRows(id, rows, cols).map(tr);
      }
      put(wrap, h('table', { class: 'table projects' }, h('thead', null, sortHeader(id, cols, draw)), h('tbody', null, body)));
    };
    draw();
    if (!title) return wrap;
    return h('article', { class: 'card panel grid' }, panelHead('◇', title), wrap, foot || null);
  }

  // ---------- Projects ----------

  // renderProjects is the Projects page.
  async function renderProjects({ page, signal }) {
    const o = await loadOverview({ signal });
    const t = o.totals;
    const apps = o.projects.filter((p) => !p.infrastructure).length;
    const checked = o.projects.filter((p) => p.monitoring === 'outside check').length;
    const withErrors = o.projects.filter((p) => p.errors && p.errors.error > 0);
    const errorLines = withErrors.reduce((n, p) => n + p.errors.error, 0);
    const blackbox = o.projects.some((p) => p.errors);
    const tableHost = h('div');
    const count = h('span', { class: 'sub' });
    const draw = () => {
      const q = state.projectFilter.trim().toLowerCase();
      const filter = (p) => p.name.toLowerCase().includes(q) && (state.projectStatus === 'all' || p.state === state.projectStatus)
        && (state.projectType === 'all' || (state.projectType === 'infra') === !!p.infrastructure);
      const n = o.projects.filter(filter).length;
      count.textContent = n === o.projects.length ? plural(n, 'project', 'projects') : `${n} of ${o.projects.length}`;
      put(tableHost, projectsTable(o.projects, { grouped: true, filter }));
    };
    draw();
    const others = ['degraded', 'down', 'unknown', 'updating'].filter((k) => t[k]).map((k) => `${t[k]} ${LABEL[k].toLowerCase()}`);
    const search = h('label', { class: 'search-box' }, icon('search', 14),
      h('input', { type: 'search', placeholder: 'Find a project…', 'aria-label': 'Find a project', value: state.projectFilter,
        oninput: (e) => { state.projectFilter = e.target.value; draw(); } }));
    const typeSel = h('select', { class: 'select', 'aria-label': 'Type', onchange: (e) => { state.projectType = e.target.value; draw(); } },
      [['all', 'All types'], ['apps', 'Applications'], ['infra', 'Infrastructure']].map(([v, l]) => h('option', { value: v, selected: v === state.projectType }, l)));
    const statusSel = h('select', { class: 'select', 'aria-label': 'Health', onchange: (e) => { state.projectStatus = e.target.value; draw(); } },
      [['all', 'All health', t.total], ['down', 'Down', t.down], ['degraded', 'Degraded', t.degraded], ['updating', 'Updating', t.updating], ['unknown', 'Unknown', t.unknown], ['healthy', 'Healthy', t.healthy]]
        .filter(([k, , n]) => k === 'all' || n || state.projectStatus === k)
        .map(([v, l, n]) => h('option', { value: v, selected: v === state.projectStatus }, `${l} (${n})`)));
    return [
      heading(page),
      problemBanner(o.attention),
      markTiles(h('div', { class: 'grid g4' },
        tile('Projects', 'box', fmtCount(t.total), `${plural(apps, 'application', 'applications')} · ${t.total - apps} infrastructure`),
        tile('Healthy', 'check', t.total ? h('span', null, fmtCount(t.healthy), h('span', { class: 'muted' }, ` / ${t.total}`)) : '—',
          t.total ? (others.length ? others.join(' · ') : 'Every project healthy') : 'Sonar can\'t be read', t.total ? progress(t) : null),
        tile('Publicly checked', 'globe', fmtCount(checked), `${o.projects.length - checked} known by their containers only`),
        tile(`Projects with errors, ${shortRange(state.range)}`, 'errors', blackbox ? h('span', { class: withErrors.length ? 'red' : '' }, fmtCount(withErrors.length)) : '—',
          blackbox ? `${plural(errorLines, 'error line', 'error lines')} in all` : 'Blackbox can\'t be read', null, hashFor('logs', { level: 'error', range: state.range }))),
        o, ['projects', 'projects', 'projects', 'errors']),
      marked(h('article', { class: 'card panel grid' },
        panelHead('◇', h('span', null, 'All projects ', count)),
        h('div', { class: 'toolbar' }, search, typeSel, statusSel),
        tableHost,
        h('div', { class: 'panel-foot' }, 'Public check means Sonar checks the project\'s public address; containers only means it only knows the containers are running. ',
          'Uptime leaves out time nobody observed; the share observed is under it. Select a heading to sort, or a project for its detail.')),
        staleOf(o, 'projects', 'errors', 'deploys')),
    ];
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

  // ---------- Project panel ----------
  const DRAWER_TABS = [['overview', 'Overview'], ['resources', 'Resources'], ['deploys', 'Deployments'], ['logs', 'Logs'], ['traffic', 'Traffic']];

  // openProject opens a project's panel at its last tab: what's wrong, resources, deploys, logs and traffic.
  async function openProject(name, { fromRoute = false } = {}) {
    if (!fromRoute) setProjectParam(name);
    const back = $('#drawerBackdrop');
    if (back.hidden) {
      state.drawerOpener = document.activeElement;
      if (state.drawerName !== name) state.drawerTab = 'overview';
    }
    state.drawerName = name;
    $('#drawerName').textContent = name;
    $('#drawerType').textContent = 'Project';
    put($('#drawerMeta'));
    put($('#drawerTabs'));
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
    $('#drawerType').textContent = p.infrastructure ? 'Infrastructure' : 'Application';
    put($('#drawerMeta'), h('span', { class: 'mono', title: p.version ? 'The running version, from Sonar' : 'Sonar doesn\'t know the running version' }, versionText(p)),
      projectBadge(p), monitoringBadge(p.monitoring));
    const show = (id) => {
      state.drawerTab = id;
      for (const b of $('#drawerTabs').querySelectorAll('button')) {
        const on = b.dataset.tab === id;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
      }
      const fields = { overview: ['projects', 'containers', 'errors'], resources: ['containers'], deploys: ['deploys'], logs: ['errors'], traffic: ['traffic'] }[id] || [];
      const tag = staleTag(staleOf(o, ...fields));
      put(content, tag ? h('div', { class: 'stale-line' }, tag, ' Some of this is a source\'s last answer.') : null, drawerTab(id, p, o));
      forgetCharts();
    };
    put($('#drawerTabs'), ...DRAWER_TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', id: `dtab-${id}`, 'data-tab': id, 'aria-controls': 'drawerContent',
      onclick: () => show(id),
      onkeydown: (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = DRAWER_TABS.findIndex(([x]) => x === id);
        const next = DRAWER_TABS[(i + (e.key === 'ArrowRight' ? 1 : DRAWER_TABS.length - 1)) % DRAWER_TABS.length][0];
        show(next);
        $(`#dtab-${next}`).focus();
      } }, label)));
    content.setAttribute('role', 'tabpanel');
    show(state.drawerTab);
  }

  // drawerTab is one tab of the project panel; its slower parts load when it opens.
  function drawerTab(id, p, o) {
    const name = p.name;
    const range = rangeLabel(state.range).toLowerCase();
    const cores = coreCount(o);
    if (id === 'resources') {
      const usageHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
      loadUsage(name, usageHost, cores);
      return [section('Containers', containerList(o.containers, name, cores)), section(`CPU and memory, ${range}`, usageHost), storageSection(p)];
    }
    if (id === 'deploys') {
      const releasesHost = h('div');
      const activityHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
      loadReleases(name, releasesHost);
      loadProjectActivity(name, activityHost, (e) => e.kind === 'deploy' || e.kind === 'deploy_failed', 'No deploys in the last 7 days.');
      return [
        section('Lighthouse', h('div', { class: 'card' },
          p.lighthouse
            ? [kv('State', lhBadge(p.lighthouse.state)),
              kv('Deployed', p.lighthouse.version ? `${p.lighthouse.version}${p.lighthouse.deployed_at ? `, ${fmtFull(p.lighthouse.deployed_at)}` : ''}` : '—'),
              kv('Follows', p.lighthouse.mode === 'releases' ? 'Version tags' : 'Its branch'),
              p.lighthouse.last_error ? kv('Last problem', `${p.lighthouse.last_error}${p.lighthouse.last_error_at ? ` (${ago(p.lighthouse.last_error_at)})` : ''}`) : null]
            : kv('Lighthouse', h('span', { class: 'muted' }, 'Doesn\'t deploy it, or can\'t be read')),
          p.last_deploy
            ? [kv('Last deploy, 24 hours', outcomeBadge(p.last_deploy.outcome)),
              kv('Version', `${p.last_deploy.from ? `${p.last_deploy.from} → ` : ''}${p.last_deploy.to || 'unknown'}${p.last_deploy.step ? `, failed at ${p.last_deploy.step}` : ''}`),
              kv('When', `${fmtFull(p.last_deploy.started)} (took ${fmtSeconds(p.last_deploy.seconds)}, from ${p.last_deploy.source})`)]
            : kv('Last deploy, 24 hours', 'None'))),
        section('Deploys, 7 days', activityHost),
        releasesHost,
      ];
    }
    if (id === 'logs') {
      const errorsHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
      loadProjectErrors(name, errorsHost);
      return [
        h('div', { class: 'grid g2' },
          tile(`Error lines, ${shortRange(state.range)}`, 'errors', p.errors ? h('span', { class: p.errors.error ? 'red' : '' }, fmtCount(p.errors.error)) : '—', p.errors ? 'From Blackbox' : 'Blackbox can\'t be read'),
          tile(`Warnings, ${shortRange(state.range)}`, 'alert', p.errors ? fmtCount(p.errors.warn) : '—', p.errors ? 'From Blackbox' : '')),
        section('Newest error lines, 24 hours', errorsHost),
        h('div', { class: 'quick-links' },
          h('a', { class: 'btn', href: hashFor('logs', { project: name, range: '24h' }) }, icon('logs', 15), 'All its logs'),
          h('a', { class: 'btn', href: hashFor('logs', { project: name, level: 'error', range: '24h' }) }, icon('errors', 15), 'Its errors')),
      ];
    }
    if (id === 'traffic') {
      const visitsHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
      loadVisits(name, visitsHost, o.traffic);
      return [
        p.traffic && p.traffic.length && o.traffic ? section(`Every request, ${rangeLabel(o.traffic.range).toLowerCase()}`, h('div', { class: 'card' }, p.traffic.map((t) => h('div', { class: 'list-row' },
          h('div', { class: 'list-main' }, h('strong', { class: 'mono' }, t.host),
            h('small', null, t.edge ? `≈ ${fmtCount(t.edge.requests)} at the edge, estimated · ${fmtCount(t.edge.status_classes['5xx'])} edge server errors · ≈ ${fmtBytes(t.edge.bytes)} sent${t.edge.historical_requests ? ` · ${fmtCount(t.edge.historical_requests)} imported` : ''}` : 'No edge figures for this range'),
            h('small', null, t.origin ? `${fmtCount(t.origin.requests)} logged at the origin · ${fmtCount(t.origin.status_classes['5xx'])} origin server errors` : 'Not logged at the origin: unknown, not zero'),
            t.analytics === 'operational-only' ? h('small', { title: OPERATIONAL }, 'Operational: not in the audience figures') : null),
          t.origin ? h('span', { class: 'badge green' }, 'Measured') : h('span', { class: 'badge gray' }, 'Not logged')))),
        h('p', { class: 'note' }, 'From Tide. The edge is Cloudflare\'s estimate, cached answers included; the origin is what the services logged. They count different things and are never added.'))
          : section('Every request', h('div', { class: 'card muted' }, o.traffic ? 'Tide attributes none of its hosts to it.' : 'Tide can\'t be read or isn\'t connected.')),
        section(`Visitors, ${range}`, visitsHost),
      ];
    }
    // Overview: the figures that matter, what's wrong, availability and the latest events.
    const activityHost = h('div', null, h('div', { class: 'loading' }, 'Loading…'));
    loadProjectActivity(name, activityHost, () => true, 'Nothing happened in the last 7 days, as far as the connected sources know.');
    const mine = (o.containers || []).filter((c) => c.project === name);
    const measured = mine.filter((c) => isNum(c.usage.memory_bytes));
    const mem = measured.reduce((n, c) => n + c.usage.memory_bytes, 0);
    const limit = mine.every((c) => c.memory_limit) ? mine.reduce((n, c) => n + c.memory_limit, 0) : 0;
    const days = p.days.filter((d) => d.state !== 'no_data');
    const downDays = p.days.filter((d) => d.down_minutes > 0).length;
    return [
      h('div', { class: 'grid g2' },
        tile('Uptime, 30 days', 'pulse', fmtUptime(p.uptime_30d), `${Math.round(p.uptime_30d.coverage_pct)}% of the time observed`),
        tile('Response', 'gauge', isNum(p.response_ms) ? `${p.response_ms} ms` : '—', isNum(p.response_ms) ? 'Outside check, last hour'
          : p.monitoring === 'outside check' ? 'No successful check in the last hour' : 'No outside check'),
        tile('Memory now', 'memory', measured.length ? fmtBytes(mem) : '—', !o.containers ? 'Sonar can\'t be read' : !mine.length ? 'No containers'
          : !measured.length ? 'Not running, so not measured' : limit ? `of ${fmtBytes(limit)} limit` : 'No limit on every container'),
        tile(`Errors, ${shortRange(state.range)}`, 'errors', p.errors ? h('span', { class: p.errors.error ? 'red' : '' }, fmtCount(p.errors.error)) : '—',
          p.errors ? plural(p.errors.warn, 'warning', 'warnings') : 'Blackbox can\'t be read')),
      problemsSection(p, o.containers),
      section('Availability',
        h('div', { class: 'card' },
          kv('Uptime, 30 days', `${fmtUptime(p.uptime_30d)} (${Math.round(p.uptime_30d.coverage_pct)}% observed)`),
          kv('Uptime, 90 days', `${fmtUptime(p.uptime_90d)} (${Math.round(p.uptime_90d.coverage_pct)}% observed)`),
          kv('Days with downtime', `${downDays} of the ${days.length} observed`),
          h('div', { class: 'section' }, dayStrip(p.days, true),
            p.days.length ? h('div', { class: 'strip-axis' }, h('span', null, p.days[0].date), h('span', null, 'Today (UTC)')) : null))),
      p.checks && p.checks.length ? section('Outside checks', h('div', { class: 'card' }, p.checks.map((c) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' }, h('span', { class: 'mono' }, c.url),
          h('small', null, c.last_at ? `${c.last_status ? `HTTP ${c.last_status}` : 'No answer'}${isNum(c.last_latency_ms) ? `, ${c.last_latency_ms} ms` : ''}, ${ago(c.last_at)}` : 'Not checked yet',
            c.consecutive_failures ? ` · ${plural(c.consecutive_failures, 'failure', 'failures')} in a row` : ''),
          c.last_error ? h('small', { class: 't-down' }, c.last_error) : null),
        badge(c.state === 'operational' ? 'healthy' : c.state))))) : null,
      section('Latest activity, 7 days', activityHost),
      h('div', { class: 'quick-links' },
        h('a', { class: 'btn', href: hashFor('logs', { project: name, range: '24h' }) }, icon('logs', 15), 'Logs'),
        h('a', { class: 'btn', href: hashFor('logs', { project: name, level: 'error', range: '24h' }) }, icon('errors', 15), 'Errors'),
        h('a', { class: 'btn', href: hashFor('activity', { project: name }) }, icon('pulse', 15), 'Activity')),
      h('p', { class: 'note' }, 'Read-only. Events close together are leads to investigate, not proof of cause.'),
    ];
  }

  // loadProjectActivity puts a project's events from the last 7 days into host.
  async function loadProjectActivity(name, host, keep, none) {
    try {
      const a = await api('/api/v1/activity?range=7d');
      const list = a.events.filter((e) => e.project === name && keep(e)).slice(0, 6);
      put(host, list.length ? h('div', { class: 'card timeline-list' }, list.map((e) => eventItem(e, { compact: true }))) : h('div', { class: 'card muted' }, none));
    } catch (err) {
      put(host, h('div', { class: 'card muted' }, err.message));
    }
  }

  // loadProjectErrors puts a project's newest error lines into host.
  async function loadProjectErrors(name, host) {
    try {
      const page = await api(`/api/v1/logs?${new URLSearchParams({ project: name, level: 'error', range: '24h', limit: '8' })}`);
      put(host, page.records.length ? h('div', { class: 'logs' }, page.records.map((r) => logRow(r, { compact: true })))
        : h('div', { class: 'card muted' }, 'No error lines in the last 24 hours.'));
    } catch (err) {
      put(host, h('div', { class: 'card muted' }, err.message));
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
        : h('div', { class: 'muted' }, `Sonar reports it ${LABEL[p.state] ? LABEL[p.state].toLowerCase() : p.state}, but no check or container explains it here. Its newest error lines, under Logs, may.`),
      p.errors && p.errors.error ? h('div', { class: 'attn' }, h('i', { class: 'dot warn' }),
        h('div', { class: 'attn-body' }, h('div', { class: 'attn-title' }, `${plural(p.errors.error, 'error line', 'error lines')} in the ${rangeLabel(state.range).toLowerCase()}`),
          h('div', { class: 'attn-detail' }, 'From Blackbox; the newest are under Logs.'))) : null));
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

  // storageSection is a project's data folder, images, containers and databases on disk.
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
      const series = (fn) => u.services.map((sv, i) => ({ name: sv.service, color: SERIES[i % SERIES.length], points: sv.points.map((p) => ({ t: Date.parse(p.t), v: fn(p) })) }));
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
        h('div', { class: 'eyebrow section-gap' }, 'Memory'),
        lineChart({ ...opts, series: mem, yMax: memTop, label: `${name} memory`, axis: fmtBytes, tipFmt: fmtBytes }),
        cpu.length > 1 ? h('div', { class: 'legend' }, cpu.map((x) => h('span', null, h('i', { style: { background: x.color } }), x.name))) : null));
    } catch (err) {
      put(host, h('div', { class: 'card muted' }, err.message));
    }
  }

  // tideSites is a project's Tide project, whether any of its sites was ever logged at the origin, and its operational-only sites; null when Tide has none.
  function tideSites(traffic, name) {
    const hosts = traffic.hosts.filter((x) => x.project === name && x.tide_project);
    if (!hosts.length) return null;
    return { id: hosts[0].tide_project, hosts: hosts.map((x) => x.host), logged: hosts.some((x) => x.origin),
      ops: hosts.filter((x) => x.analytics === 'operational-only').map((x) => x.host) };
  }
  // opsText says which sites are kept out of the audience figures.
  const opsText = (ops) => (ops.length ? `${ops.join(', ')} ${ops.length === 1 ? 'is' : 'are'} operational-only, so ${ops.length === 1 ? 'its' : 'their'} requests aren't in the audience figures. ` : '');

  // loadVisits puts Tide's counts for a project over the range into host, asking Tide only when it counts the project.
  async function loadVisits(name, host, traffic) {
    let id = name, ops = [];
    if (traffic) {
      const sites = tideSites(traffic, name);
      if (!sites) {
        put(host, h('div', { class: 'card muted' }, `Not instrumented: Tide attributes none of its sites to ${name}, so its visitors aren't counted. `,
          'A site is counted once Tide lists it and it logs its requests in the standard format.'));
        return;
      }
      if (!sites.logged) {
        put(host, h('div', { class: 'card muted' }, `Not logged at the origin: Tide has never read a request line for ${sites.hosts.join(', ')}, `,
          'so its requests, visitors and sessions at the origin are unknown, not zero. Cloudflare\'s estimate is above. ', opsText(sites.ops)));
        return;
      }
      id = sites.id;
      ops = sites.ops;
    }
    // The same window as the traffic per site when it covers this range, so the two can be compared.
    let to = Math.ceil(Date.now() / 60000) * 60000, from = to - rangeMs(state.range);
    if (traffic && traffic.range === state.range) { from = Date.parse(traffic.from); to = Date.parse(traffic.to); }
    const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
    const qs = new URLSearchParams({ from: iso(from), to: iso(to) });
    try {
      const env = await api(`/api/v1/analytics/projects/${encodeURIComponent(id)}?${qs}`);
      const st = env.data.stats;
      const ins = env.data.project.instrumentation;
      // Operational only when every hostname it owns is; the traffic lists only sites with requests in the range.
      if (ops.length && env.data.project.hosts.every((x) => ops.includes(x))) {
        put(host, h('div', { class: 'card muted' }, `Operational only: ${name}'s labels keep ${ops.join(', ')} out of the audience figures, `,
          'so Tide counts no visitors or sessions for it. Every request is in the rows above, as excluded.'));
        return;
      }
      // A legacy site logs requests without client information, so Tide can't tell browsers apart: engagement is unknown.
      const legacy = ins && ins.state === 'legacy';
      const browsers = (v) => (legacy ? h('span', { class: 'muted', title: 'Its request lines carry no client information' }, 'unknown') : fmtCount(v));
      put(host, h('div', { class: 'card' },
        kv('Requests at the origin', fmtCount(st.requests)), kv('Automated requests', browsers(st.automated_requests)),
        kv('Page views, browsers', browsers(st.page_views)), kv('Visitors, browsers', browsers(st.visitors)),
        kv('Sessions started, browsers', browsers(st.sessions_started)), kv('Server errors at the origin', h('span', { class: st.responses_5xx ? 'red' : '' }, fmtCount(st.responses_5xx))),
        env.coverage.state !== 'complete_within_observed_scope' ? kv('Coverage', h('span', { class: 't-degraded' }, env.coverage.state.replace(/_/g, ' '))) : null,
        h('p', { class: 'note' }, legacy ? 'Its request lines carry no client information, so Tide can\'t tell browsers from bots: engagement is unknown, not zero. '
          : '', 'Audience figures: excluded requests, such as monitor checks, are left out, unlike the requests per host above. ', opsText(ops)),
        h('div', { class: 'quick-links' }, h('a', { class: 'btn', href: `#/analytics/projects/${encodeURIComponent(id)}` }, icon('chart', 15), 'Analytics'),
          h('a', { class: 'btn', href: `#/analytics/journeys?project=${encodeURIComponent(id)}` }, icon('pulse', 15), 'Journeys'))));
    } catch (err) {
      const text = err.status === 404 ? `Not instrumented: Tide doesn't count ${name}. A site is counted once it logs its requests in the standard format.`
        : err.code === 'not_connected' ? 'Tide isn\'t connected, so visitors aren\'t shown.' : err.message;
      put(host, h('div', { class: 'card muted' }, text));
    }
  }

  // loadReleases lists a project's releases into host.
  async function loadReleases(name, host) {
    try {
      const { releases } = await api(`/api/v1/projects/${encodeURIComponent(name)}/releases`);
      if (!releases.length) return;
      put(host, section('Releases', h('div', { class: 'card' }, releases.slice(0, 8).map((r) => h('div', { class: 'list-row' },
        h('div', { class: 'list-main' }, h('span', { class: 'mono' }, r.tag), r.note ? h('small', null, r.note) : null),
        h('div', { class: 'attn-meta' }, r.status, h('div', { title: fmtFull(r.published_at || r.created_at) }, ago(r.published_at || r.created_at))))))));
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
  async function renderSpark({ page, signal }) {
    const [o, logs] = await Promise.all([loadOverview({ signal }), api('/api/v1/log-sources', { signal })
      .then((r) => ({ list: r.sources, err: r.source && r.source.state !== 'ok' && !r.sources.length ? r.source.detail : null, stale: staleSources([r.source]) }), (e) => ({ list: [], err: e.message, stale: [] }))]);
    const n = o.host.now, cores = coreCount(o), pts = o.host.points, db = o.databases;
    const line = `Line: ${rangeLabel(o.host.range).toLowerCase()}`;
    const infraProjects = o.projects.filter((p) => p.infrastructure);
    const unreported = o.infrastructure.filter((i) => !i.reported);
    return [
      heading(page),
      sparkBanner(o.spark, n),
      markTiles(h('div', { class: 'grid g5' },
        tile('CPU', 'cpu', n ? fmtPct(n.cpu_pct) : '—', n && cores && isNum(n.cpu_pct) ? `${(n.cpu_pct / 100 * cores).toFixed(1)} of ${cores} cores busy` : '',
          sparkArea(pts.map((p) => (p.cpu_pct ? p.cpu_pct.avg : null)), COLORS.cpu, line)),
        tile('Memory', 'memory', n && n.memory_total ? fmtPct(n.memory_used_pct) : '—', n && n.memory_total ? `${fmtBytes(n.memory_used)} of ${fmtBytes(n.memory_total)}` : '',
          sparkArea(pts.map((p) => (p.mem_used_pct ? p.mem_used_pct.avg : null)), COLORS.cpu, line)),
        tile('Disk used', 'disk', n && n.disk ? fmtPct(n.disk.used_pct) : '—', n && n.disk ? `${fmtBytes(n.disk.available)} free of ${fmtBytes(n.disk.total)}` : ''),
        tile('Load average', 'gauge', n ? h('span', { class: cores && n.load1 > cores ? 'yellow' : '' }, n.load1.toFixed(2)) : '—',
          n ? `1 min · 5 min ${n.load5.toFixed(2)} · 15 min ${n.load15.toFixed(2)}` : ''),
        tile('Database connections', 'disk', db ? h('span', null, fmtCount(db.connections), h('span', { class: 'muted' }, ` / ${db.max_connections}`)) : '—',
          db ? `${plural(db.databases.length, 'database', 'databases')} on sparkdb` : 'Sonar hasn\'t read sparkdb')),
        o, ['host', 'host', 'host', 'host', 'databases']),
      h('div', { class: 'grid split' },
        marked(h('article', { class: 'card panel' },
          panelHead('〽', h('span', null, 'CPU, memory and disk ', h('span', { class: 'sub' }, `${rangeLabel(o.host.range)} · the shading is the range of one-minute averages`))),
          hostChart(o.host, { height: 250, band: true })), staleOf(o, 'host')),
        marked(serverCard(o.host, o.containers, o.spark), staleOf(o, 'host', 'containers'))),
      h('div', { class: 'grid split' }, marked(networkCard(o.host), staleOf(o, 'host')), marked(diskCard(o.host, o.disk, o.logs), staleOf(o, 'host', 'disk', 'logs'))),
      h('div', { class: 'grid split-reverse' }, marked(databasesCard(db), staleOf(o, 'databases')), marked(diskByProjectCard(o.disk), staleOf(o, 'disk'))),
      marked(projectsTable(infraProjects, { title: 'Infrastructure services', id: 'infra',
        foot: unreported.length ? h('div', { class: 'panel-foot' }, `Not reported by Sonar yet: ${unreported.map((i) => i.name).join(', ')}. As Sonar reports them; Vista runs no checks of its own.`)
          : h('div', { class: 'panel-foot' }, 'As Sonar reports them. Vista runs no checks of its own.') }), staleOf(o, 'projects')),
      h('div', { class: 'grid split-reverse' }, marked(trafficSummaryCard(o.traffic, o.sources), staleOf(o, 'traffic')), marked(logsCard(o.logs), staleOf(o, 'logs'))),
      marked(logVolumeCard(logs.list, logs.err), logs.stale),
    ];
  }

  // sparkBanner is the server's state from Sonar's conditions.
  function sparkBanner(spark, n) {
    const up = n ? `Up ${fmtDuration(n.uptime_seconds)}` : '';
    if (spark.state === 'healthy') {
      return banner('', 'check', 'Host healthy', [up, spark.conditions.length ? '' : 'Sonar reports no conditions on the server'].filter(Boolean).join(' · '));
    }
    const kind = spark.state === 'down' ? 'down' : spark.state === 'degraded' ? 'warn' : 'neutral';
    const said = spark.conditions.map((c) => `${c.message} (since ${ago(c.since)})`);
    return banner(kind, kind === 'neutral' ? 'info' : 'alert', `Host ${(LABEL[spark.state] || spark.state).toLowerCase()}`,
      [...said, ...spark.reasons].join(' · ') || up);
  }

  // trafficSummaryCard is every site's requests in brief: the edge's estimate and the origin's count side by side, never added.
  function trafficSummaryCard(t, sources) {
    const preset = { '1h': '24h', '24h': '24h', '7d': '7d', '30d': '30d' }[state.range];
    const head = panelHead('◎', 'HTTP traffic, every request', h('a', { href: `#/analytics/traffic?view=operational&p=${preset}` }, 'Traffic per host'));
    if (!t) {
      const tide = (sources || []).find((x) => x.id === 'tide');
      return h('article', { class: 'card panel' }, head, h('div', { class: 'empty' }, tide && tide.state === 'not_connected'
        ? 'Tide isn\'t connected, so traffic isn\'t shown.' : `Tide can't be read${tide && tide.detail ? `: ${tide.detail}` : '.'}`));
    }
    const edge = t.hosts.filter((x) => x.edge), logged = t.hosts.filter((x) => x.origin);
    const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
    return h('article', { class: 'card panel' }, head,
      h('div', { class: 'summary-grid' },
        h('div', { class: 'summary-item' }, h('small', null, 'At the edge, estimated'), h('b', null, edge.length ? `≈ ${fmtCount(sum(edge, (x) => x.edge.requests))}` : '—'),
          h('small', null, `${plural(edge.length, 'host', 'hosts')} with figures`)),
        h('div', { class: 'summary-item' }, h('small', null, 'At the origin, logged'), h('b', null, logged.length ? fmtCount(sum(logged, (x) => x.origin.requests)) : '—'),
          h('small', null, `${logged.length} of ${plural(t.hosts.length, 'host', 'hosts')} logged`)),
        h('div', { class: 'summary-item' }, h('small', null, 'Edge server errors'), h('b', null, edge.length ? fmtCount(sum(edge, (x) => x.edge.status_classes['5xx'])) : '—'),
          h('small', null, 'Estimated'))),
      h('p', { class: 'note' }, `${rangeLabel(t.range)}, monitors and excluded requests included. The edge counts what Cloudflare estimates it served, cached answers included; the origin counts what the services logged. They count different things and are never added. `,
        t.hosts.length > logged.length ? `${plural(t.hosts.length - logged.length, 'host isn\'t', 'hosts aren\'t')} logged at the origin: unknown there, not zero.` : ''));
  }

  // logsCard is Blackbox's collection state.
  function logsCard(l) {
    return h('article', { class: 'card panel' }, panelHead('▤', 'Log collection', h('a', { href: '#/logs' }, 'Logs')),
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
  async function renderActivity({ page, params, signal }) {
    const range = params.get('range') || state.range;
    const a = await api(`/api/v1/activity?range=${encodeURIComponent(range)}`, { signal });
    setUpdated(a.generated_at);
    const project = params.get('project') || '';
    const kind = params.get('kind') || '';
    const inKind = (e) => !kind || e.kind === kind || (kind === 'deploy' && e.kind === 'deploy_failed');
    const mine = a.events.filter((e) => !project || e.project === project);
    const events = mine.filter(inKind);
    const nav = (changes) => { state.pages.activity = 0; location.hash = hashFor('activity', { range: params.get('range'), project, kind, ...changes }); };
    const projects = project && !a.projects.includes(project) ? [...a.projects, project] : a.projects;
    const count = (k) => mine.filter((e) => e.kind === k).length;
    let errs = null;
    if (a.errors) {
      errs = { error: 0, warn: 0 };
      for (const b of a.errors.buckets) if (!project || b.project === project) { errs.error += b.error; errs.warn += b.warn; }
    }
    const list = paged('activity', events, 30, (rows) => h('div', { class: 'timeline-list' }, rows.map((e) => eventItem(e))));
    return [
      heading(page, h('a', { class: 'btn', href: hashFor('logs', { project: 'lighthouse', q: 'deploy', range }) }, icon('logs', 15), 'Lighthouse\'s deploy log')),
      sourceWarnings(a.sources),
      h('div', { class: 'grid g4' },
        tile('Deploys', 'deploy', fmtCount(count('deploy') + count('deploy_failed')), count('deploy_failed') ? h('span', { class: 'red' }, `${count('deploy_failed')} failed`) : 'None failed'),
        tile('Health changes', 'pulse', fmtCount(count('state')), 'Down or degraded spells, from Sonar'),
        tile('Error lines', 'errors', errs ? h('span', { class: errs.error ? 'red' : '' }, fmtCount(errs.error)) : '—', errs ? plural(errs.warn, 'warning', 'warnings') : 'Blackbox can\'t be read',
          null, hashFor('logs', { level: 'error', range, project })),
        tile('Log gaps', 'alert', fmtCount(count('log_gap')), 'Times Blackbox may have missed lines')),
      errorChartCard(a.errors, range, project),
      h('article', { class: 'card panel grid' },
        panelHead('⌁', h('span', null, 'Timeline ', h('span', { class: 'sub' }, `${plural(events.length, 'event', 'events')}, newest first`))),
        h('div', { class: 'toolbar' },
          h('select', { class: 'select', 'aria-label': 'Project', onchange: (e) => nav({ project: e.target.value }) },
            h('option', { value: '' }, 'All projects'), projects.map((p) => h('option', { value: p, selected: p === project }, p))),
          segment('Kind', [['', 'All events'], ['deploy', 'Deploys'], ['deploy_failed', 'Failed deploys'], ['state', 'Health'], ['log_gap', 'Log gaps']], kind, (v) => nav({ kind: v }))),
        events.length ? list.body : h('div', { class: 'empty' }, 'Nothing matches in this range, as far as the connected sources know.'),
        list.foot),
      h('ul', { class: 'notes' }, a.notes.map((x) => h('li', null, x))),
    ];
  }

  // errorChartCard draws Blackbox's error and warn lines per bucket, stacked.
  function errorChartCard(errors, range, project) {
    const title = `Errors and warnings${project ? ` in ${project}` : ''}`;
    if (!errors) return h('article', { class: 'card panel grid' }, panelHead('▥', title), h('div', { class: 'empty' }, 'Blackbox can\'t be read.'));
    const span = rangeMs(range);
    const step = errors.bucket === 'day' ? 864e5 : 36e5;
    // Whole buckets covering the range, so the bucket the range starts in is kept.
    const end = Math.ceil(Date.now() / step) * step, start = Math.floor((Date.now() - span) / step) * step;
    const n = Math.round((end - start) / step);
    const err = new Array(n).fill(0), warn = new Array(n).fill(0);
    for (const b of errors.buckets) {
      if (project && b.project !== project) continue;
      const i = Math.floor((Date.parse(b.start) - start) / step);
      if (i >= 0 && i < n) { err[i] += b.error; warn[i] += b.warn; }
    }
    const totalErr = err.reduce((x, y) => x + y, 0), totalWarn = warn.reduce((x, y) => x + y, 0);
    return h('article', { class: 'card panel grid' },
      panelHead('▥', h('span', null, `${title} `, h('span', { class: 'sub' }, `${rangeLabel(range)} · per ${errors.bucket}`)),
        h('span', { class: 'muted' }, `${fmtCount(totalErr)} errors · ${fmtCount(totalWarn)} warnings`)),
      barChart({ start, step, err, warn, since: Date.now() - span }),
      h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: COLORS.err } }), 'Errors'), h('span', null, h('i', { style: { background: COLORS.warn } }), 'Warnings')));
  }

  // barChart is two counts per bucket, stacked, at its container's width; since is when counting began, if mid-bucket.
  function barChart({ start, step, err, warn, since, height = 130, names = ['errors', 'warnings'], label = 'Error and warning lines per bucket', day = false }) {
    const wrap = h('div', { class: 'chart-wrap' });
    const draw = (W) => {
      const pad = { l: 40, r: 8, t: 8, b: 20 }, H = height, n = err.length;
      let top = niceMax(Math.max(2, ...err.map((e, i) => e + warn[i])));
      if (top < 10) top = Math.ceil(top / 2) * 2; // the middle line stays a whole number
      const bw = (W - pad.l - pad.r) / n;
      const Y = (v) => H - pad.b - (H - pad.t - pad.b) * v / top;
      const svg = s('svg', { class: 'chart', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
      for (const f of [0, 0.5, 1]) svg.append(s('line', { class: 'grid-line', x1: pad.l, x2: W - pad.r, y1: Y(f * top), y2: Y(f * top) }),
        s('text', { x: pad.l - 6, y: Y(f * top) + 3, 'text-anchor': 'end' }, fmtCount(Math.round(f * top))));
      for (let i = 0; i < n; i++) {
        const x = pad.l + i * bw + bw * 0.15, w = Math.max(1, bw * 0.7);
        const at = new Date(start + i * step);
        const when = i === 0 && since > start ? `Since ${fmtFull(new Date(since).toISOString())}`
          : day ? at.toLocaleDateString([], { dateStyle: 'medium' }) : fmtFull(at.toISOString());
        const tip = `${when}: ${err[i]} ${names[0]}, ${warn[i]} ${names[1]}`;
        // A hit area as tall as the plot, so a small bar is easy to point at.
        svg.append(s('rect', { x: pad.l + i * bw, y: pad.t, width: bw, height: H - pad.t - pad.b, fill: 'transparent' }, s('title', null, tip)));
        if (err[i]) svg.append(s('rect', { x, y: Y(err[i]), width: w, height: Y(0) - Y(err[i]), fill: COLORS.err, rx: 1.5 }, s('title', null, tip)));
        if (warn[i]) svg.append(s('rect', { x, y: Y(err[i] + warn[i]), width: w, height: Math.max(0, Y(0) - Y(warn[i]) - (err[i] ? 1 : 0)), fill: COLORS.warn, rx: 1.5 }, s('title', null, tip)));
      }
      const ticks = W < 500 ? 3 : 6;
      for (let k = 0; k <= ticks; k++) {
        const t = start + (n * step) * k / ticks;
        svg.append(s('text', { x: pad.l + (W - pad.l - pad.r) * k / ticks, y: H - 5, 'text-anchor': k === 0 ? 'start' : k === ticks ? 'end' : 'middle' }, tickLabel(t, n * step, day ? 'day' : undefined)));
      }
      put(wrap, svg);
    };
    return watchChart(wrap, draw);
  }

  // rangeMs is a range in milliseconds.
  const rangeMs = (r) => ({ '1h': 36e5, '24h': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5 }[r] || 864e5);

  // stepsToggle shows a Lighthouse deploy's steps, loaded when first opened.
  function stepsToggle(id) {
    const box = h('div', { class: 'steps', hidden: true });
    const btn = h('button', { class: 'link-btn', type: 'button', 'aria-expanded': 'false', 'data-fk': `steps-${id}`, onclick: async () => {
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
    } }, 'Deploy steps');
    return [btn, box];
  }

  // sourceWarnings names the sources that can't be read.
  function sourceWarnings(sources) {
    const bad = sources.filter((x) => x.state === 'unavailable' || x.state === 'stale');
    if (!bad.length) return null;
    return h('div', { class: 'callout bad', role: 'status' }, bad.map((x) => h('div', null, h('strong', null, `${x.name}: `), x.detail || LABEL[x.state])));
  }

  // ---------- Logs ----------
  const LOG_RANGES = ['1h', '24h', '7d', '30d'];

  // renderLogs is the Logs page: its figures, chart and the explorer.
  async function renderLogs({ page, params, signal }) {
    const filters = {
      range: params.get('range') || (params.get('from') ? '' : '1h'),
      from: params.get('from') || '', to: params.get('to') || '',
      project: params.get('project') || '', level: params.get('level') || '',
      q: params.get('q') || '', version: params.get('version') || '',
    };
    const around = params.get('around');
    const [srcs, ec] = await Promise.all([soft(api('/api/v1/log-sources', { signal })),
      filters.range && !around ? soft(api(`/api/v1/error-counts?range=${encodeURIComponent(filters.range)}`, { signal })) : Promise.resolve(null),
      state.overview || around ? null : soft(loadOverview({ countOnly: true, signal }))]);
    const logSources = srcs.value ? srcs.value.sources : [];
    const projects = [...new Set(logSources.map((x) => x.project).filter(Boolean))].sort();
    if (filters.project && !projects.includes(filters.project)) projects.push(filters.project);

    const level = h('input', { type: 'hidden', name: 'level', value: filters.level });
    const form = h('form', { class: 'toolbar', role: 'search', onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const next = {};
      for (const k of ['range', 'project', 'level', 'q', 'version']) next[k] = String(f.get(k) || '').trim();
      if (next.range === 'custom') { next.range = ''; next.from = filters.from; next.to = filters.to; }
      location.hash = hashFor('logs', next);
    } },
    h('label', { class: 'search-box' }, icon('search', 14), h('input', { type: 'search', name: 'q', placeholder: 'Text in the message or fields…', 'aria-label': 'Search text', value: filters.q, maxlength: 200 })),
    h('select', { class: 'select', name: 'project', 'aria-label': 'Project', onchange: (e) => e.target.form.requestSubmit() },
      h('option', { value: '' }, 'All projects'), projects.map((p) => h('option', { value: p, selected: p === filters.project }, p))),
    level,
    segment('Level', [['', 'All levels'], ['error', 'Errors'], ['warn', 'Warnings +'], ['info', 'Info +']], filters.level, (v) => { level.value = v; form.requestSubmit(); }),
    h('select', { class: 'select', name: 'range', 'aria-label': 'Time range', onchange: (e) => e.target.form.requestSubmit() },
      !filters.range ? h('option', { value: 'custom', selected: true }, 'Chosen window') : null,
      LOG_RANGES.map((r) => h('option', { value: r, selected: r === filters.range }, rangeLabel(r)))),
    h('input', { class: 'input short', name: 'version', placeholder: 'Version', 'aria-label': 'Version', value: filters.version, maxlength: 100, style: { width: '110px' } }),
    h('button', { class: 'btn', type: 'submit' }, 'Search'));

    const errs = ec && ec.value && ec.value.errors ? ec.value.errors.buckets.reduce((a, b) => (!filters.project || b.project === filters.project
      ? { error: a.error + b.error, warn: a.warn + b.warn } : a), { error: 0, warn: 0 }) : null;
    const scope = filters.project ? ` in ${filters.project}` : '';
    const mine = logSources.filter((x) => !filters.project || x.project === filters.project);
    const l = state.overview && state.overview.logs;
    const ecStale = staleSources([ec && ec.value && ec.value.source]), srcStale = staleSources([srcs.value && srcs.value.source]);
    const out = [heading(page),
      filters.range && !around ? h('div', { class: 'grid g4' },
        marked(tile(`Errors, ${shortRange(filters.range)}`, 'errors', errs ? h('span', { class: errs.error ? 'red' : '' }, fmtCount(errs.error)) : '—', errs ? `Error lines${scope}` : 'Blackbox can\'t be read'), ecStale),
        marked(tile(`Warnings, ${shortRange(filters.range)}`, 'alert', errs ? fmtCount(errs.warn) : '—', errs ? `Warning lines${scope}` : ''), ecStale),
        marked(tile('Log streams', 'layers', srcs.value ? fmtCount(mine.reduce((n, x) => n + x.open_streams, 0)) : '—', srcs.value ? `Open now, from ${plural(mine.length, 'service', 'services')}` : 'Blackbox can\'t be read'), srcStale),
        marked(tile('Stored', 'disk', l ? fmtBytes(l.stored_bytes) : '—', l ? `of Blackbox's ${fmtBytes(l.max_bytes)} cap` : 'Not read yet', l && l.max_bytes ? storageBar(l) : null), staleOf(state.overview || {}, 'logs'))) : null];
    if (ec && ec.value && ec.value.errors) out.push(marked(errorChartCard(ec.value.errors, filters.range, filters.project), ecStale));
    if (around) out.push(await contextPanel(around));

    const results = h('div', { class: 'logs flush-logs' });
    const footer = h('div', { class: 'pager' });
    const summary = h('span', { class: 'sub' });
    const query = { limit: '100' };
    for (const k of ['range', 'from', 'to', 'project', 'level', 'q', 'version']) if (filters[k]) query[k] = filters[k];
    let count = 0;
    const loadPage = async (cursor) => {
      const q = new URLSearchParams(query);
      if (cursor) q.set('cursor', cursor);
      const res = await api(`/api/v1/logs?${q}`, cursor ? {} : { signal });
      count += res.records.length;
      results.append(...res.records.map((r) => logRow(r)));
      summary.textContent = `${plural(count, 'line', 'lines')}, newest first${res.unknown_left_out ? ` · ${res.unknown_left_out} without a level left out` : ''}`;
      put(footer, res.next_cursor
        ? h('button', { class: 'btn', type: 'button', onclick: async (e) => {
          e.target.disabled = true;
          try { await loadPage(res.next_cursor); } catch (err) { put(footer, h('div', { class: 'error-box' }, err.message)); }
        } }, 'Load older lines')
        : (count ? h('span', { class: 'muted' }, 'End of the results.') : null));
      if (!count) put(results, h('div', { class: 'empty' }, 'No lines match.'));
    };
    const window = filters.from || filters.to ? `Window: ${filters.from ? fmtFull(filters.from) : 'start'} to ${filters.to ? fmtFull(filters.to) : 'now'}. ` : '';
    const filtered = ['project', 'level', 'q', 'version'].some((k) => filters[k]);
    const panel = (body) => h('article', { class: 'card panel grid' },
      panelHead('▤', h('span', null, 'Log explorer ', summary)), form, body,
      h('div', { class: 'panel-foot' }, window, 'Select a line for its fields and the lines around it. Times are your local time. ',
        filtered ? h('a', { href: hashFor('logs', { range: filters.range }) }, 'Clear filters') : null));
    try {
      await loadPage('');
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      return [...out, panel(h('div', { class: 'error-box' }, err.message))];
    }
    out.push(panel([results, footer]));
    return out;
  }

  // contextPanel is the lines around one log line.
  async function contextPanel(id) {
    try {
      const c = await api(`/api/v1/logs/${encodeURIComponent(id)}/context?before=30&after=30`);
      return h('article', { class: 'card panel grid' },
        panelHead('⌖', h('span', null, 'Line in context ', h('span', { class: 'sub' }, 'Same container, 30 lines either side'))),
        h('div', { class: 'logs flush-logs' }, c.records.map((r) => logRow(r, { target: r.id === c.target }))));
    } catch (err) {
      return h('div', { class: 'error-box' }, err.message);
    }
  }

  // logRow is one log line, opening to its fields.
  function logRow(r, { target = false, compact = false } = {}) {
    const lvl = r.level || 'unknown';
    const where = `${r.project || r.container}${r.service && r.service !== r.project ? `/${r.service}` : ''}`;
    const more = h('div', { class: 'log-more', hidden: true });
    return h('div', { class: `log row-${lvl}${target ? ' target' : ''}` },
      h('button', { class: 'log-line', type: 'button', 'aria-expanded': 'false', 'data-fk': `log-${r.id}`, onclick: (e) => {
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
  async function renderIncidents({ page, params, signal }) {
    // Current states are read with the page, so what's active now is as fresh as the history beside it.
    const [inc, ov] = await Promise.all([api('/api/v1/incidents', { signal }), soft(loadOverview({ countOnly: true, signal }))]);
    setUpdated(inc.generated_at);
    const o = ov.value;
    // Only Sonar's latest answer says what's active: an old one, or none, leaves it unknown rather than zero.
    const current = !!(o && o.projects.length && !o.projects.some((p) => p.last_known));
    const active = current ? o.projects.filter((p) => p.state === 'down' || p.state === 'degraded') : null;
    const unknownNow = current ? o.projects.filter((p) => p.state === 'unknown').length : 0;
    const project = params.get('project') || '', which = params.get('state') || '';
    const nav = (changes) => { state.pages.incidents = 0; location.hash = hashFor('incidents', { project, state: which, ...changes }); };
    const rows = (inc.incidents || []).filter((i) => (!project || i.project === project) && (!which || i.state === which));
    const projects = [...new Set((inc.incidents || []).map((i) => i.project))].sort();
    const cov = inc.availability.filter((a) => isNum(a.uptime_30d.coverage_pct));
    const avgCov = cov.length ? cov.reduce((n, a) => n + a.uptime_30d.coverage_pct, 0) / cov.length : null;
    const list = paged('incidents', rows, 12, (part) => h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Began'), h('th', null, 'Project'), h('th', null, 'State'), h('th', { class: 'num' }, 'Lasted'), h('th', null, 'What wasn\'t up'))),
      h('tbody', null, part.map((i) => h('tr', rowOpens(() => openProject(i.project), `Open ${i.project}`),
        h('td', { class: 'mono', title: `${fmtFull(i.start)} to ${fmtFull(i.end)}` }, fmtTime(i.start)),
        h('td', { class: 'name-cell' }, i.project), h('td', null, badge(i.state)),
        h('td', { class: 'num' }, fmtSeconds((Date.parse(i.end) - Date.parse(i.start)) / 1000)),
        h('td', { class: 'muted wrap' }, i.detail)))))));
    // Down and degraded projects per day, over 90 days.
    const step = 864e5, end = Math.floor(Date.now() / step) * step + step, start = end - 90 * step;
    const down = new Array(90).fill(0), degraded = new Array(90).fill(0);
    const perProject = new Map();
    for (const d of inc.days) {
      const i = Math.floor((Date.parse(`${d.date}T00:00:00Z`) - start) / step);
      if (i >= 0 && i < 90) (d.state === 'down' ? down : degraded)[i]++;
      perProject.set(d.project, (perProject.get(d.project) || 0) + 1);
    }
    const ranked = [...perProject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const days = new Map(o ? o.projects.map((p) => [p.name, p.days]) : []);
    const mon = new Map(o ? o.projects.map((p) => [p.name, p.monitoring]) : []);
    return [
      heading(page, inc.overall ? h('span', { class: 'pill', title: 'Public projects, last 30 days' }, `Public projects: ${fmtUptime(inc.overall)} up, 30 days`) : null),
      sourceWarnings(inc.sources),
      !active ? banner('neutral', 'info', 'Current states are unknown', o && o.projects.length
        ? 'Sonar isn\'t answering, so what\'s active now isn\'t known. The history below is its last answer.' : 'Sonar\'s current states couldn\'t be read.')
        : active.length ? banner(active.some((p) => p.state === 'down') ? 'down' : 'warn', 'alert', `${plural(active.length, 'project is', 'projects are')} down or degraded now`,
          active.map((p, i) => [i ? ' · ' : '', h('button', { type: 'button', class: 'link-btn', onclick: () => openProject(p.name) }, `${p.name} ${LABEL[p.state].toLowerCase()}`)]))
          : unknownNow ? banner('neutral', 'info', 'No project is down or degraded now', `${plural(unknownNow, 'project\'s state is', 'projects\' states are')} unknown.`)
            : banner('', 'check', 'No active incidents', 'Every project Sonar reports is up now.'),
      h('div', { class: 'grid g4' },
        tile('Active now', 'alert', active ? h('span', { class: active.length ? 'red' : '' }, fmtCount(active.length)) : '—', active ? 'Down or degraded now' : 'Unknown while Sonar isn\'t answering'),
        tile('Incidents, 30 days', 'bell', inc.incidents ? fmtCount(inc.incidents.length) : '—', inc.incidents ? 'Down or degraded spells' : 'Sonar\'s state changes can\'t be read'),
        tile('Affected project-days, 90 days', 'chart', fmtCount(inc.days.length), `${plural(perProject.size, 'project', 'projects')} affected`),
        tile('Observed, 30 days', 'gauge', isNum(avgCov) ? fmtPct(avgCov, avgCov >= 99.5 ? 1 : 0) : '—', 'Average share of time Sonar observed')),
      h('div', { class: 'grid split' },
        h('article', { class: 'card panel' }, panelHead('▥', h('span', null, 'Incident activity ', h('span', { class: 'sub' }, 'Projects down or degraded each day, 90 days'))),
          barChart({ start, step, err: down, warn: degraded, names: ['down', 'degraded'], label: 'Projects down or degraded each day', day: true }),
          h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: COLORS.err } }), 'Down'), h('span', null, h('i', { style: { background: COLORS.warn } }), 'Degraded'))),
        h('article', { class: 'card panel' }, panelHead('◇', h('span', null, 'Most affected ', h('span', { class: 'sub' }, 'Days with trouble, 90 days'))),
          ranked.length ? h('div', { class: 'bars top-list' }, ranked.map(([name, nDays]) => h('div', { class: 'top-row' },
            h('button', { class: 'link-btn top-name', type: 'button', onclick: () => openProject(name) }, name),
            h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill bad', style: { width: `${Math.max(2, nDays / ranked[0][1] * 100)}%` } })),
            h('span', { class: 'bar-value' }, plural(nDays, 'day', 'days')))))
            : h('div', { class: 'empty' }, inc.availability.length ? 'No project was down or degraded in the last 90 days.' : 'Sonar can\'t be read.'))),
      h('article', { class: 'card panel grid' },
        panelHead('⚠', h('span', null, 'Incident history ', h('span', { class: 'sub' }, `${plural(rows.length, 'incident', 'incidents')}, last 30 days`))),
        inc.incidents && inc.incidents.length ? h('div', { class: 'toolbar' },
          h('select', { class: 'select', 'aria-label': 'Project', onchange: (e) => nav({ project: e.target.value }) },
            h('option', { value: '' }, 'All projects'), projects.map((p) => h('option', { value: p, selected: p === project }, p))),
          segment('State', [['', 'All'], ['down', 'Down'], ['degraded', 'Degraded']], which, (v) => nav({ state: v }))) : null,
        !inc.incidents ? h('div', { class: 'empty' }, 'Sonar\'s state changes can\'t be read.')
          : !rows.length ? h('div', { class: 'empty' }, inc.incidents.length ? 'No incident matches.' : 'No project was down or degraded in the last 30 days.')
            : [list.body, list.foot]),
      h('article', { class: 'card panel grid' }, panelHead('◇', 'Availability by project'),
        h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, h('th', null, 'Project'), h('th', null, 'Monitoring'), h('th', { class: 'num' }, '30 days'), h('th', { class: 'num' }, '90 days'), h('th', null, '30-day history'))),
          h('tbody', null, inc.availability.length ? inc.availability.map((a) => h('tr', rowOpens(() => openProject(a.project), `Open ${a.project}`),
            h('td', { class: 'name-cell' }, a.project), h('td', null, monitoringBadge(mon.get(a.project) || a.monitoring)),
            h('td', { class: 'num' }, fmtUptime(a.uptime_30d), h('div', { class: 'cov' }, `${Math.round(a.uptime_30d.coverage_pct)}% observed`)),
            h('td', { class: 'num' }, fmtUptime(a.uptime_90d), h('div', { class: 'cov' }, `${Math.round(a.uptime_90d.coverage_pct)}% observed`)),
            h('td', null, dayStrip((days.get(a.project) || []).slice(-30)))))
            : h('tr', null, h('td', { colspan: 5, class: 'empty' }, 'Sonar can\'t be read.')))))),
      h('ul', { class: 'notes' }, inc.notes.map((x) => h('li', null, x))),
    ];
  }

  // ---------- Sources ----------
  const SOURCE_INFO = {
    sonar: { icon: 'pulse', gives: 'Project states, versions, uptime and history; the host\'s CPU, memory, disk and network; containers; outside checks; sparkdb.' },
    blackbox: { icon: 'logs', gives: 'Log search and context, error counts, repeated errors, log sources, gaps and collection health.' },
    lighthouse: { icon: 'deploy', gives: 'Deploy records with their steps, rollbacks, releases, and each project\'s deploy state.' },
    tide: { icon: 'chart', gives: 'Visitors, sessions, journeys, referrers, automated agents and request statistics, and every site\'s traffic at the edge and the origin.', link: ['#/analytics/collection', 'Collection and storage'] },
  };

  // REPORTED labels what a source says about its own health, apart from whether Vista reaches it.
  const REPORTED = {
    ok: ['ok', 'No problems', 'Its latest answer reports no problems.'],
    problems: ['warn', 'Problems', 'Its latest answer reports the problems listed.'],
    unknown: ['unknown', 'Unknown', 'Vista has no current answer to judge by.'],
    none: ['', 'Not reported', 'It reports nothing about its own health; Vista only knows whether it answers.'],
  };
  // reportedBadge is what a source reports about itself; nothing for one that isn't connected.
  function reportedBadge(x) {
    if (x.state === 'not_connected') return h('span', { class: 'muted' }, '—');
    const [tone, text, title] = REPORTED[x.reported] || REPORTED.unknown;
    const label = x.reported === 'problems' ? plural(x.warnings.length, 'problem', 'problems') : text;
    return h('span', { title }, tone ? badge(tone, label) : h('span', { class: 'muted' }, label));
  }

  // renderSources is the Sources page.
  async function renderSources({ page, signal }) {
    const o = await loadOverview({ signal });
    const version = (name) => { const p = o.projects.find((x) => x.name === name); return p && p.version; };
    // Blackbox and Tide report their own version; Sonar knows the others' from their containers.
    const versions = { sonar: version('sonar'), blackbox: o.logs && o.logs.version, lighthouse: version('lighthouse'), tide: o.tide_version || version('tide') };
    const st = sourcesState(o.sources);
    const troubled = o.sources.filter((x) => x.reported === 'problems');
    const extra = {
      sonar: () => [o.spark.collectors.length ? h('div', { class: 'chips' }, o.spark.collectors.map((c) => h('span', {
        class: `chip ${c.state === 'available' ? 'ok' : c.state === 'unsupported' ? '' : 'warn'}`,
        title: c.error || (c.last_ok ? `Last reading ${fmtFull(c.last_ok)}` : c.state) }, `${c.name}: ${c.state}`))) : null],
      blackbox: () => (o.logs ? [kv('Collector lag', fmtSeconds(o.logs.lag_seconds)), kv('Stored', `${fmtBytes(o.logs.stored_bytes)} of ${fmtBytes(o.logs.max_bytes)}`)] : null),
    };
    return [
      heading(page),
      st.bad.length ? banner('warn', 'alert', `${st.ok} of ${st.on} connected sources answering`, [
        ['stale', () => 'Vista shows the last answer, marked stale where it\'s shown, and live states as unknown.'],
        ['unavailable', (n) => `no answer yet, so what ${n === 1 ? 'it gives' : 'they give'} is shown as unavailable.`],
      ].map(([k, text]) => { const names = st.bad.filter((x) => x.state === k).map((x) => x.name); return names.length ? `${names.join(', ')}: ${text(names.length)}` : ''; }).filter(Boolean).join(' '))
        : troubled.length ? banner('warn', 'alert', `${troubled.map((x) => x.name).join(', ')} ${troubled.length === 1 ? 'reports' : 'report'} problems`,
          `Every connected source is answering, but ${troubled.length === 1 ? 'this one reports' : 'these report'} problems of ${troubled.length === 1 ? 'its' : 'their'} own, listed on ${troubled.length === 1 ? 'its card' : 'their cards'}.`)
        : banner('', 'check', `${st.on} of ${st.on} connected sources answering`, st.off ? `${plural(st.off, 'source isn\'t', 'sources aren\'t')} connected, so ${st.off === 1 ? 'its' : 'their'} pages say so instead of showing figures.` : 'Every source Vista reads is answering.'),
      h('div', { class: 'grid g4 align-start' }, o.sources.map((x) => {
        const info = SOURCE_INFO[x.id] || {};
        return h('article', { class: 'card panel source-card' },
          h('div', { class: 'source-head' }, h('span', { class: 'source-ico' }, icon(info.icon || 'layers', 18)),
            h('div', null, h('h2', null, x.name), h('div', { class: 'small' }, versions[x.id] ? `Version ${versions[x.id]}` : 'Version not reported')),
            badge(x.state)),
          h('p', null, info.gives || ''),
          kv('Connection', x.detail || LABEL[x.state] || x.state),
          kv('Reports', reportedBadge(x)),
          x.warnings.length ? h('div', { class: 'section' }, x.warnings.map(attnRow)) : null,
          kv('Last answer', x.last_ok ? h('span', { title: fmtFull(x.last_ok) }, ago(x.last_ok)) : x.state === 'not_connected' ? 'Not connected' : 'No answer yet'),
          kv('Checked', x.checked_at ? h('span', { title: fmtFull(x.checked_at) }, ago(x.checked_at)) : '—'),
          extra[x.id] ? extra[x.id]() : null,
          info.link && x.state !== 'not_connected' ? h('a', { class: 'card-end', href: info.link[0] }, `${info.link[1]} →`) : null);
      })),
      h('article', { class: 'card panel grid' }, panelHead('◉', 'Collection details'),
        h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, h('th', null, 'Source'), h('th', null, 'Connection'), h('th', null, 'Reports'), h('th', { class: 'num' }, 'Last answer'), h('th', { class: 'num' }, 'Checked'), h('th', null, 'Details'))),
          h('tbody', null, o.sources.map((x) => h('tr', null,
            h('td', { class: 'name-cell' }, x.name), h('td', null, badge(x.state)), h('td', null, reportedBadge(x)),
            h('td', { class: 'num', title: x.last_ok ? fmtFull(x.last_ok) : '' }, x.last_ok ? ago(x.last_ok) : '—'),
            h('td', { class: 'num', title: x.checked_at ? fmtFull(x.checked_at) : '' }, x.checked_at ? ago(x.checked_at) : '—'),
            h('td', { class: 'muted wrap' }, x.detail || '—'))))))),
      h('ul', { class: 'notes' },
        h('li', null, 'Vista only shows what these sources report. It collects nothing itself, and holds no credentials that can change a project, deploy, restart or read a secret.'),
        h('li', null, 'Connection is whether Vista can read a source. Reports is what the source says about its own health in its latest answer: a source can answer and still report problems.'),
        h('li', null, 'When a source stops answering, Vista keeps its last answer, marks it stale where it\'s shown, and shows live states as unknown.')),
    ];
  }

  // ---------- Start ----------
  const USES_OVERVIEW = new Set(['overview', 'projects', 'spark', 'sources', 'incidents']);

  // start draws the page and wires up the controls.
  function start() {
    buildNav();
    rangeSel.value = state.range;
    rangeSel.addEventListener('change', (e) => {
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
    $('#searchOpen').addEventListener('click', openSearch);
    $('#searchClose').addEventListener('click', () => closeSearch());
    $('#searchOverlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSearch(); });
    $('#search').addEventListener('input', () => { state.searchPick = 0; drawSearch(); });
    $('#search').addEventListener('keydown', (e) => {
      const n = (state.searchItems || []).length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!n) return;
        state.searchPick = (state.searchPick + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        drawSearch();
        const el = $(`#sr-${state.searchPick}`);
        if (el) el.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pickSearch(state.searchPick || 0);
      }
    });
    $('#menuBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !$('#sidebar').classList.contains('open');
      $('#sidebar').classList.toggle('open', open);
      $('#menuBtn').setAttribute('aria-expanded', String(open));
      if (open) $('#nav a').focus();
    });
    document.addEventListener('click', (e) => {
      if ($('#sidebar').classList.contains('open') && !$('#sidebar').contains(e.target)) closeMenu();
    });
    $('#drawerClose').addEventListener('click', () => closeDrawer());
    $('#drawerBackdrop').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDrawer(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#searchOverlay').hidden) closeSearch();
        else if ($('#sidebar').classList.contains('open')) { closeMenu(); $('#menuBtn').focus(); } else closeDrawer();
      }
      if (e.key === 'Tab') {
        if (!$('#searchOverlay').hidden) trapFocus(e, $('#searchOverlay .modal'));
        else if (!$('#drawerBackdrop').hidden) trapFocus(e, $('#drawerBackdrop .drawer'));
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.target.matches('input, select, textarea') && $('#searchOverlay').hidden) {
        e.preventDefault();
        openSearch();
      }
    });
    window.addEventListener('hashchange', () => route());
    setInterval(() => {
      if (document.visibilityState !== 'visible' || !$('#drawerBackdrop').hidden || !$('#searchOverlay').hidden || userBusy()) return;
      if (reloadIfIdle()) return; // Vista was updated: load the new page instead of refreshing the old one
      if ($('#refresh').classList.contains('busy')) return; // the last refresh is still loading
      if (parseHash().page.auto) route({ quiet: true });
    }, 30000);
    fetch('/healthz').then((r) => r.json()).then((b) => { $('#version').textContent = `Version ${b.version}`; }).catch(() => {});
    route();
    // Pages that don't read the Overview still keep the problem count, Spark's state and the sources' status current.
    const countOnly = () => { if (!USES_OVERVIEW.has(parseHash().page.id) && document.visibilityState === 'visible') loadOverview({ countOnly: true }).catch(() => {}); };
    countOnly();
    setInterval(countOnly, 60000);
  }
  // trapFocus keeps Tab inside an open dialog, which is modal.
  function trapFocus(e, box) {
    const items = [...box.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]')].filter((x) => x.offsetParent !== null && x.tabIndex !== -1);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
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
    h, s, add, put, icon, iconFor, api, soft, badge, kv, section, panelHead, heading, tile, banner, segment, paged, lineChart, sparkArea, niceMax, segments,
    sortRows, sortHeader, hashFor, parseHash, setUpdated, setCrumb, openProject, registerPage, plural, ago, fmtTime, fmtFull, fmtCount,
    fmtBytes, fmtSeconds, fmtDuration, fmtPct, isNum, COLORS, SERIES, STATUS, LABEL, state, store, trafficCard, monitoringBadge,
  });
  // Deferred scripts run before DOMContentLoaded, so every page is registered by then.
  document.addEventListener('DOMContentLoaded', start);
})();
