'use strict';
// Vista's shared pieces: elements, formats, addresses, the API, tables and charts. Every source value goes on the page as text, never HTML.
window.Vista = (() => {
  // ---------- Elements ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const $ = (sel, root = document) => root.querySelector(sel);

  // Only links inside Vista are made from data.
  const safeHref = (v) => (String(v).startsWith('#/') ? String(v) : '#/');
  // setAttrs sets attributes, listeners, classes, safe links, styles and hover notes.
  function setAttrs(el, attrs) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false || v === '') continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'href') el.setAttribute('href', safeHref(v));
      else if (k === 'style') Object.assign(el.style, v);
      else if (k === 'tip') { el.dataset.tip = String(v); el.setAttribute('aria-description', String(v)); }
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  // add appends children: values as text, nested lists flattened, null and false left out.
  function add(el, kids) {
    for (const k of [kids].flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }
  // h makes an HTML element.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    setAttrs(el, attrs);
    return add(el, kids);
  }
  // s makes an SVG element.
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
    return add(el, kids);
  }
  // put replaces an element's children.
  function put(el, ...kids) {
    el.replaceChildren();
    return add(el, kids);
  }

  // Line icons on a 24-unit grid, in the text color.
  const ICONS = {
    overview: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
    projects: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
    infrastructure: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
    activity: 'M3 12h4l3-8 4 16 3-8h4',
    incidents: 'M12 3 2 20h20zM12 10v4M12 17h.01',
    logs: 'M4 6h16M4 10h16M4 14h10M4 18h7',
    analytics: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    sources: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    chevron: 'M9 6l6 6-6 6',
    menu: 'M4 7h16M4 12h16M4 17h16',
    close: 'M6 6l12 12M18 6 6 18',
    host: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  };
  // icon is a line icon by name.
  const icon = (name, size = 16) => s('svg', { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] || ICONS.logs }));

  // ---------- States ----------
  const LABEL = { healthy: 'Healthy', updating: 'Updating', degraded: 'Degraded', down: 'Down', unknown: 'Unknown', ok: 'Answering', stale: 'Stale',
    unavailable: 'Unavailable', not_connected: 'Not connected', warn: 'Warning', info: 'Note', off: 'Off', recovered: 'Recovered' };
  // TONE is the meaning each state's mark is drawn with.
  const TONE = { healthy: 'good', ok: 'good', operational: 'good', available: 'good', recovered: 'good', updating: 'busy', degraded: 'warn', warn: 'warn', stale: 'warn', down: 'bad', unavailable: 'bad' };
  // Each tone has its own shape, so a state never rests on color alone.
  const SHAPE = {
    good: ['circle', { cx: 6, cy: 6, r: 4 }], warn: ['path', { d: 'M6 1.2 11.2 10.6H.8z' }], bad: ['path', { d: 'M1.6 1.6h8.8v8.8H1.6z' }],
    busy: ['path', { d: 'M6 2a4 4 0 0 1 0 8z' }], none: ['circle', { cx: 6, cy: 6, r: 3.4 }],
  };
  // mark is a state's colored shape.
  function mark(state, size = 9) {
    const tone = TONE[state] || 'none';
    const [tag, at] = SHAPE[tone];
    return s('svg', { class: `mark ${tone}`, width: size, height: size, viewBox: '0 0 12 12', 'aria-hidden': 'true' },
      tone === 'busy' ? s('circle', { cx: 6, cy: 6, r: 4, class: 'ring' }) : null, s(tag, at));
  }
  // status is a state's mark with its word.
  const status = (state, text, tip) => h('span', { class: `status ${TONE[state] || 'none'}`, tip }, mark(state), h('span', null, text || LABEL[state] || cap(state)));
  // projectStatus is a project's state, with the last one known while Sonar is stale.
  const projectStatus = (p) => (p.state === 'unknown' && p.last_known
    ? status('unknown', `Unknown (was ${(LABEL[p.last_known] || p.last_known).toLowerCase()})`, 'Sonar isn\'t answering; this was its last report.') : status(p.state));

  // ---------- Formats ----------
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  // date is a time from a source, or null when it's missing or a zero value.
  const date = (v) => { const d = v == null ? null : new Date(v); return d && d.getTime() > 0 ? d : null; };
  const plural = (n, one, many = `${one}s`) => `${typeof n === 'number' ? n.toLocaleString() : n} ${n === 1 ? one : many}`;
  const fmtCount = (n) => (isNum(n) ? n.toLocaleString() : '—');
  const fmtPct = (v, d) => (isNum(v) ? `${v.toFixed(d ?? (v !== 0 && Math.abs(v) < 10 ? 1 : 0))}%` : '—');
  const fmtMs = (v) => (isNum(v) ? (v >= 10e3 ? `${(v / 1e3).toFixed(1)} s` : `${Math.round(v).toLocaleString()} ms`) : '—');
  // fmtUptime is an uptime percentage, never rounded up to 100.
  const fmtUptime = (u) => (u && isNum(u.pct) ? (u.pct === 100 ? '100%' : `${(Math.floor(u.pct * 100) / 100).toFixed(u.pct >= 99 ? 2 : 1)}%`) : '—');
  // fmtBytes is a size in its largest fitting unit.
  function fmtBytes(n) {
    if (!isNum(n)) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (Math.abs(n) >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n >= 100 || i === 0 || Number.isInteger(n) ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
  }
  const fmtRate = (n) => (isNum(n) ? `${fmtBytes(n)}/s` : '—');
  // fmtBits is a network rate, from bytes a second, in bits as links are sold.
  function fmtBits(bytes) {
    if (!isNum(bytes)) return '—';
    const b = bytes * 8;
    for (const [size, unit] of [[1e9, 'Gbps'], [1e6, 'Mbps'], [1e3, 'kbps']]) {
      if (b >= size) { const v = b / size; return `${v >= 100 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)} ${unit}`; }
    }
    return `${Math.round(b)} bps`;
  }
  // fmtSpan is a duration in its two largest units.
  function fmtSpan(sec) {
    if (!isNum(sec)) return '—';
    if (sec < 1) return sec > 0 ? '< 1 s' : '0 s';
    if (sec < 90) return `${Math.round(sec)} s`;
    const m = Math.round(sec / 60);
    if (m < 60) return `${m} min`;
    if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
    const hours = Math.round(m / 60);
    return `${Math.floor(hours / 24)} d${hours % 24 && hours < 24 * 14 ? ` ${hours % 24} h` : ''}`;
  }
  // fmtTime is a time of day, with the date when it isn't today and the year when it isn't this one.
  function fmtTime(v, seconds) {
    const d = date(v), now = new Date();
    if (!d) return '—';
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: seconds ? '2-digit' : undefined });
    if (d.toDateString() === now.toDateString()) return time;
    return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}, ${time}`;
  }
  // fmtFull is a full local date and time.
  const fmtFull = (v) => { const d = date(v); return d ? d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' }) : '—'; };
  // fmtDay is a date; utc for a UTC day's bucket, which local time would name a day early or late.
  const fmtDay = (v, utc) => { const d = date(v); return d ? d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: utc ? 'UTC' : undefined }) : '—'; };
  // agoText is how long ago a moment was.
  function agoText(v) {
    const d = date(v);
    if (!d) return 'never';
    const sec = (Date.now() - d.getTime()) / 1000;
    if (sec < 45) return 'just now';
    if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
    if (sec < 172800) return `${Math.round(sec / 3600)} h ago`;
    return `${Math.round(sec / 86400)} days ago`;
  }
  // ago is how long ago a moment was, kept current while it's on the page.
  const ago = (v) => (date(v) ? h('time', { datetime: date(v).toISOString(), 'data-ago': 'ago', tip: fmtFull(v) }) : h('span', { class: 'dim' }, 'never'));
  // since is how long something has lasted, kept current while it's on the page.
  const since = (v) => (date(v) ? h('time', { datetime: date(v).toISOString(), 'data-ago': 'for', tip: `Since ${fmtFull(v)}` }) : h('span', { class: 'dim' }, '—'));
  // at is a moment, its full date and time on hover.
  const at = (v, seconds) => (date(v) ? h('time', { datetime: date(v).toISOString(), tip: fmtFull(v) }, fmtTime(v, seconds)) : h('span', { class: 'dim' }, '—'));
  // tickTimes writes the relative times under root; they're left out of a section's signature, so a passing minute redraws nothing.
  function tickTimes(root = document) {
    for (const el of root.querySelectorAll('time[data-ago]')) {
      const text = el.dataset.ago === 'for' ? fmtSpan((Date.now() - Date.parse(el.dateTime)) / 1000) : agoText(el.dateTime);
      if (el.textContent !== text) el.textContent = text;
    }
  }
  // NAMES are words whose capitals aren't a sentence's.
  const NAMES = { ios: 'iOS', macos: 'macOS', ipados: 'iPadOS', chromeos: 'ChromeOS', ai: 'AI', seo: 'SEO', http: 'HTTP', api: 'API', chatgpt: 'ChatGPT', openai: 'OpenAI' };
  // cap is an ID as a readable label: underscores as spaces and a capital first.
  function cap(v) {
    const t = String(v ?? '').replace(/_/g, ' ');
    if (NAMES[t.toLowerCase()]) return NAMES[t.toLowerCase()];
    return t.replace(/\b(ai|seo|http|api)\b/g, (x) => NAMES[x]).replace(/^./, (c) => c.toUpperCase());
  }
  // share is a part of a whole as a percentage.
  const share = (part, whole) => (whole ? fmtPct(part / whole * 100) : '—');
  // dim is secondary text with an optional hover note.
  const dim = (text, tip) => h('span', { class: 'dim', tip }, text);
  // unknown is a dash saying why there is no figure: unknown is never shown as zero.
  const unknown = (why, text = '—') => h('span', { class: 'dim', tip: why }, text);
  // list joins items with commas.
  const list = (items) => items.map((x, i) => [i ? ', ' : '', x]);

  // ---------- Saved choices ----------
  const store = {
    get(k, def) { try { return localStorage.getItem(k) ?? def; } catch { return def; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
  };
  // state is what the viewer chose on this visit: sorting, rows shown, hidden series and the range.
  const state = { sorts: {}, shown: {}, hidden: {}, overview: null };

  // ---------- Ranges ----------
  const HOUR = 36e5, DAY = 864e5;
  const RANGES = { '1h': ['Last hour', HOUR], '24h': ['Last 24 hours', DAY], '7d': ['Last 7 days', 7 * DAY], '30d': ['Last 30 days', 30 * DAY],
    '90d': ['Last 90 days', 90 * DAY], '12m': ['Last 12 months', 365 * DAY] };
  const OPS = ['1h', '24h', '7d', '30d'];
  const rangeLabel = (k) => (RANGES[k] ? RANGES[k][0] : k);
  // inRange is a range as the end of a sentence.
  const inRange = (r) => (r.key ? `in the ${rangeLabel(r.key).toLowerCase()}` : 'in the chosen dates');
  // iso is a time as RFC 3339 without milliseconds.
  const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

  // resolveRange is the range a page shows: the address's or the last one used, or the nearest the page can answer, saying so.
  function resolveRange(params, keys, custom) {
    const asked = params.get('range'), a = params.get('from'), b = params.get('to');
    let key = RANGES[asked] ? asked : '', from = NaN, to = NaN, note = '';
    if (!key && (a || b)) {
      from = Date.parse(a || ''); to = b ? Date.parse(b) : Date.now();
      if (!isNum(from) || !isNum(to)) note = 'The address\'s dates can\'t be read, so another range is shown.';
      else if (from >= to) note = 'The address\'s first date isn\'t before its last, so another range is shown.';
      else if (to - from > 366 * DAY) note = 'The address\'s dates span more than 366 days, so another range is shown.';
      else if (custom) return { key: '', from, to, span: to - from, note: '', label: customLabel(from, to), bucket: bucketFor(to - from) };
      else { key = nearest(keys, to - from); note = `This page has no custom dates, so it shows the ${rangeLabel(key).toLowerCase()}.`; }
    }
    if (!key) key = RANGES[state.range] ? state.range : '24h';
    if (!keys.includes(key)) {
      const near = nearest(keys, RANGES[key][1]);
      if (asked) note = `This page has no ${rangeLabel(key).toLowerCase().replace('last ', '')} range, so it shows the ${rangeLabel(near).toLowerCase()}.`;
      key = near;
    }
    to = Math.ceil(Date.now() / 60000) * 60000;
    from = to - RANGES[key][1];
    return { key, from, to, span: to - from, note, label: rangeLabel(key), bucket: bucketFor(to - from) };
  }
  const nearest = (keys, span) => keys.reduce((best, k) => (Math.abs(Math.log(RANGES[k][1] / span)) < Math.abs(Math.log(RANGES[best][1] / span)) ? k : best));
  const bucketFor = (span) => (span <= 2 * DAY ? 'hour' : span <= 120 * DAY ? 'day' : 'month');
  // customLabel names a chosen window, by day when it's whole days.
  function customLabel(from, to) {
    const midnight = (t) => { const d = new Date(t); return !d.getHours() && !d.getMinutes() && !d.getSeconds(); };
    if (midnight(from) && midnight(to)) return to - from <= 25 * HOUR ? fmtDay(from) : `${fmtDay(from)} to ${fmtDay(to - 1)}`;
    return `${fmtTime(from)} to ${fmtTime(to)}`;
  }

  // ---------- Addresses ----------
  // here is the address: its path, segments and parameters.
  function here() {
    const [path, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
    const segs = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    return { path: segs.map(encodeURIComponent).join('/'), segs, params: new URLSearchParams(qs) };
  }
  // href is an address in Vista; it keeps the range on the page unless it names its own.
  function href(path, params = {}) {
    const all = { ...params };
    if (!('range' in all) && !('from' in all)) {
      const p = here().params;
      if (p.get('range')) all.range = p.get('range');
      else if (p.get('from')) { all.from = p.get('from'); all.to = p.get('to'); }
    }
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(all)) for (const x of [v].flat()) if (x != null && x !== '') qs.append(k, x);
    return `#/${path}${qs.size ? `?${qs}` : ''}`;
  }
  // changed is this page's address with some parameters changed; an empty value removes one.
  function changed(changes) {
    const { path, params } = here();
    for (const [k, v] of Object.entries(changes)) {
      params.delete(k);
      for (const x of [v].flat()) if (x != null && x !== '') params.append(k, x);
    }
    return `#/${path}${params.size ? `?${params}` : ''}`;
  }
  // go opens this page with some parameters changed, as a step Back returns from.
  const go = (changes) => { location.hash = changed(changes); };
  // note records a choice the page already shows in its address, without redrawing.
  const note = (changes) => history.replaceState(history.state, '', changed(changes));
  // a is a link inside Vista.
  const a = (to, ...kids) => h('a', { href: to, 'data-fk': to.split('?')[0] + String(kids.flat(Infinity).find((x) => typeof x === 'string') || '') }, kids);
  // projectHref is a project's own page.
  const projectHref = (name, params) => href(`projects/${encodeURIComponent(name)}`, params);
  // project links a project's name to its page.
  const project = (name, text) => a(projectHref(name), text || name);

  // ---------- API ----------
  let onBuild = () => {};
  // watchBuild is told the server's build with every answer.
  const watchBuild = (fn) => { onBuild = fn; };
  // api reads Vista's JSON API, throwing its error message on failure.
  // Vista answers within 30 seconds: past PATIENCE an answer is lost, and waiting on would stop the page from refreshing.
  const PATIENCE = 45e3;
  async function api(path, { signal } = {}) {
    const late = AbortSignal.timeout(PATIENCE);
    let res;
    try {
      res = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin', signal: signal ? AbortSignal.any([signal, late]) : late });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      if (err && err.name === 'TimeoutError') throw new Error('Vista took too long to answer.');
      throw new Error('Vista can\'t be reached. If your sign-in has expired, reload the page.');
    }
    onBuild(res.headers.get('X-Vista-Build'));
    let body = null;
    try { body = await res.json(); } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      if (err && err.name === 'TimeoutError') throw new Error('Vista took too long to answer.');
    }
    if (!res.ok) throw Object.assign(new Error(body && body.error ? body.error : `Vista answered ${res.status}.`), { status: res.status, code: body && body.code });
    if (body === null) throw new Error('Vista sent an unreadable answer. If your sign-in has expired, reload the page.');
    return body;
  }
  // soft turns a failed read into its error, so one part of a page can fail alone.
  const soft = (p) => p.then((value) => ({ value }), (err) => { if (err && err.name === 'AbortError') throw err; return { err }; });
  const kept = new Map();
  // cached reuses an answer for some seconds, and a read already on its way, for parts that change slowly.
  function cached(path, seconds) {
    const old = kept.get(path);
    if (old && (old.pending || Date.now() - old.at < seconds * 1000)) return old.value;
    const entry = { at: Date.now(), pending: true, value: api(path) };
    kept.set(path, entry);
    entry.value.then(() => { entry.pending = false; entry.at = Date.now(); }, () => kept.delete(path));
    if (kept.size > 40) for (const [k, e] of kept) if (!e.pending && Date.now() - e.at > 60e3) kept.delete(k);
    return entry.value;
  }
  // query is a path with its parameters, the empty ones left out.
  function query(path, params) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) for (const x of [v].flat()) if (x != null && x !== '') qs.append(k, x);
    return qs.size ? `${path}?${qs}` : path;
  }

  // ---------- Page pieces ----------
  // section is a titled part of a page; its key keeps it in place across refreshes.
  const section = (title, { key, sub, end, stale, cls = '' } = {}, ...body) => h('section', { class: `sec ${cls}`, 'data-key': key || title, id: `s-${(key || title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}` },
    h('header', { class: 'sec-head' }, h('h2', null, title), sub ? h('span', { class: 'sec-sub' }, sub) : null, staleTag(stale), end ? h('div', { class: 'sec-end' }, end) : null), body);
  // part is a smaller titled piece inside a section.
  const part = (title, ...body) => h('div', { class: 'part' }, h('h3', null, title), body);
  // cols lays sections side by side; each still refreshes on its own.
  const cols = (kind, ...kids) => h('div', { class: `cols ${kind}`, 'data-key': `cols-${kids.flat().filter(Boolean).map((k) => k.dataset.key || '').join('+')}` }, kids);
  // figure is one number with its label and a line under it; the number is a link when it leads somewhere.
  const figure = (label, value, under, to) => h('div', { class: 'fig' }, h('dt', null, label),
    h('dd', { class: 'fig-val' }, to ? h('a', { href: to, 'data-fk': `fig-${label}` }, value) : value), under ? h('dd', { class: 'fig-sub' }, under) : null);
  // figures is a row of numbers, separated by space and hairlines rather than boxes.
  const figures = (...figs) => h('dl', { class: 'figs', 'data-key': 'figures' }, figs);
  // facts is a list of labels with their values.
  const facts = (...rows) => h('dl', { class: 'facts' }, rows.flatMap((r) => (r && r.every((x) => !x || Array.isArray(x)) ? r : [r])).filter(Boolean).map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))));
  const empty = (...text) => h('p', { class: 'empty' }, text);
  const hint = (...text) => h('p', { class: 'hint' }, text);
  // notice is one line that needs reading: a limit, a warning or a failure.
  const notice = (kind, title, ...text) => h('div', { class: `notice ${kind}`, role: kind === 'bad' ? 'alert' : 'note', 'data-key': `notice-${title}` }, mark({ bad: 'down', warn: 'warn', good: 'healthy' }[kind] || 'unknown', 11),
    h('div', null, h('strong', null, title), text.length ? [' ', text] : null));
  const failed = (err) => h('p', { class: 'empty err', role: 'alert' }, err.message);
  // tag is a short label for a property, never clickable.
  const tag = (text, tip, tone = '') => h('span', { class: `tag ${tone}`, tip }, text);
  // more is a closed detail that stays open across refreshes.
  const more = (key, label, fill) => {
    const body = h('div', { class: 'more-body' });
    return h('details', { class: 'more', 'data-fk': key, ontoggle: (e) => { if (e.target.open && !body.childNodes.length) { add(body, fill()); tickTimes(body); } } }, h('summary', null, label), body);
  };
  // choice is a row of buttons picking one view.
  const choice = (label, options, value, pick) => h('div', { class: 'choice', role: 'group', 'aria-label': label }, options.map(([v, text]) => h('button', {
    type: 'button', 'aria-pressed': String(v === value), 'data-fk': `${label}-${v}`, onclick: () => pick(v) }, text)));
  // select is a labelled menu; a value it doesn't list is added, so a linked filter always shows.
  const select = (label, options, value, pick, { name, show } = {}) => h('label', { class: 'field' }, h('span', { class: show ? '' : 'sr' }, label),
    h('select', { name, 'data-fk': `sel-${label}`, onchange: (e) => pick && pick(e.target.value, e) }, options.map(([v, text]) => h('option', { value: v || undefined, selected: v === value }, text)),
      value && !options.some(([v]) => v === value) ? h('option', { value, selected: true }, value) : null));

  // staleTag says that what's shown is a source's older answer, and from when.
  function staleTag(answers) {
    if (!answers || !answers.length) return null;
    const oldest = answers.reduce((x, y) => (Date.parse(y.since) < Date.parse(x.since) ? y : x));
    const names = [...new Set(answers.map((x) => x.source))].join(' and ');
    return h('a', { class: 'stale', href: href('sources'), tip: `${names} isn't answering, so this is its answer from ${fmtFull(oldest.since)}. Vista keeps trying.` }, mark('stale'), `${names}: from ${fmtTime(oldest.since)}`);
  }
  // staleOf is the older answers behind the Overview's fields, if any.
  const staleOf = (o, ...fields) => fields.map((f) => o && o.stale && o.stale[f]).filter(Boolean);
  // staleSources is the older answers among an answer's own source states.
  const staleSources = (sources) => (sources || []).filter((x) => x && x.state === 'stale' && x.last_ok).map((x) => ({ source: x.name, since: x.last_ok }));

  // ranking is labelled amounts as horizontal bars, longest first as given.
  function ranking(id, items, { fmt = fmtCount, limit = 8, none = 'None in this range.', max } = {}) {
    if (!items || !items.length) return empty(none);
    const box = h('div');
    const top = max || Math.max(...items.map((x) => x.value), 1e-9);
    const draw = () => {
      const all = state.shown[id];
      put(box, h('ol', { class: 'rank' }, (all ? items : items.slice(0, limit)).map((x) => h('li', null,
        h('span', { class: 'rank-name' }, x.href ? h('a', { href: x.href, 'data-fk': `${id}-${x.name}`, tip: x.tip }, x.name) : h('span', { tip: x.tip }, x.name), x.tag || null),
        h('span', { class: 'rank-bar', 'aria-hidden': 'true' }, h('i', { class: x.tone || '', style: { width: `${Math.max(1, x.value / top * 100)}%` } })),
        h('span', { class: 'rank-val' }, x.to ? h('a', { href: x.to, 'data-fk': `${id}-v-${x.name}` }, fmt(x.value, x)) : fmt(x.value, x))))),
      items.length > limit ? h('button', { type: 'button', class: 'link', 'data-fk': `${id}-all`, onclick: () => { state.shown[id] = !all; draw(); } }, all ? 'Show fewer' : `Show all ${items.length}`) : null);
    };
    draw();
    return box;
  }

  // meter is a share of a capacity, colored only once it's nearly used up.
  const meter = (label, pct, value, { tip } = {}) => h('div', { class: 'meter', tip }, h('span', { class: 'meter-name' }, label),
    h('span', { class: 'meter-bar', 'aria-hidden': 'true' }, h('i', { class: pct > 90 ? 'bad' : pct > 75 ? 'warn' : '', style: { width: `${Math.min(100, Math.max(0, pct || 0))}%` } })), h('span', { class: 'meter-val' }, value));

  // ---------- Tables ----------
  // sortRows orders rows by a column, unknown values last.
  function sortRows(rows, col, dir) {
    const d = dir === 'asc' ? 1 : -1;
    return rows.slice().sort((x, y) => {
      const p = col.sort(x), q = col.sort(y);
      if (p == null || q == null) return p == null ? (q == null ? 0 : 1) : -1;
      return (typeof p === 'string' ? p.localeCompare(q) : p - q) * d;
    });
  }
  // table draws rows under sortable headings. A column is {key, label, cell, sort, num, tip, cls, hide}; hide drops it on narrow screens.
  function table(id, columns, rows, { none = 'None in this range.', limit = 50, groups, rowClass } = {}) {
    const box = h('div', { class: 'table-box', tabindex: 0, role: 'region', 'aria-label': 'Table, scrolls sideways when narrow', 'data-scroll': id });
    const wrap = h('div', { class: 'table-wrap' }, box);
    const foot = h('div', { class: 'table-foot' });
    const defs = columns.filter(Boolean);
    const cls = (c, row) => [c.num ? 'num' : '', c.hide ? `hide-${c.hide}` : '', typeof c.cls === 'function' ? (row ? c.cls(row) : '') : c.cls].filter(Boolean).join(' ');
    const heading = (c) => {
      const sort = state.sorts[id] || {}, active = sort.key === c.key, first = c.first || (c.num ? 'desc' : 'asc');
      if (!c.sort) return h('th', { class: cls(c), scope: 'col', tip: c.tip }, c.label);
      return h('th', { class: cls(c), scope: 'col', 'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
        h('button', { type: 'button', class: 'sort', tip: c.tip, 'data-fk': `${id}-sort-${c.key}`, onclick: () => {
          if (!active) state.sorts[id] = { key: c.key, dir: first };
          else if (sort.dir === first) state.sorts[id] = { key: c.key, dir: first === 'asc' ? 'desc' : 'asc' };
          else delete state.sorts[id];
          redraw();
        } }, c.label, h('i', { 'aria-hidden': 'true' }, active ? (sort.dir === 'asc' ? '↑' : '↓') : '')));
    };
    const line = (row) => h('tr', { class: rowClass ? rowClass(row) : '' }, defs.map((c, i) => h(i ? 'td' : 'th', { class: cls(c, row), scope: i ? null : 'row' }, c.cell(row))));
    const draw = () => {
      const sort = state.sorts[id], col = sort && defs.find((c) => c.key === sort.key);
      const order = (list) => (col ? sortRows(list, col, sort.dir) : list);
      let body, shown = rows.length;
      if (groups) {
        body = groups.map(([name, keep]) => { const part = order(rows.filter(keep)); return part.length ? [h('tr', { class: 'group' }, h('th', { colspan: defs.length, scope: 'colgroup' }, name, ' ', dim(fmtCount(part.length)))), part.map(line)] : null; });
      } else {
        shown = Math.min(rows.length, state.shown[id] || limit);
        body = order(rows).slice(0, shown).map(line);
      }
      put(box, h('table', null, h('thead', null, h('tr', null, defs.map(heading))), h('tbody', null, body)));
      put(foot, rows.length > shown ? [h('button', { type: 'button', class: 'link', 'data-fk': `${id}-more`, onclick: () => { state.shown[id] = shown + Math.max(limit, 50); redraw(); } },
        `Show ${Math.min(rows.length - shown, Math.max(limit, 50))} more`), dim(` ${fmtCount(shown)} of ${fmtCount(rows.length)}`)] : null);
    };
    // redraw keeps the keyboard's place on the control that caused it.
    const redraw = () => {
      const key = document.activeElement && document.activeElement.dataset.fk;
      draw();
      tickTimes(wrap);
      const again = key && [...wrap.querySelectorAll('[data-fk]')].find((x) => x.dataset.fk === key);
      if (again) again.focus({ preventScroll: true });
    };
    if (!rows.length) return empty(none);
    draw();
    wrap.append(foot);
    return wrap;
  }

  // ---------- Hover notes ----------
  const tipBox = h('div', { id: 'tip', role: 'tooltip', hidden: true });
  // showTip puts the one hover note beside a point, inside the window.
  function showTip(x, y, ...kids) {
    put(tipBox, kids);
    tipBox.hidden = false;
    const w = tipBox.offsetWidth, ht = tipBox.offsetHeight;
    tipBox.style.left = `${Math.max(6, x + 14 + w > innerWidth ? x - w - 14 : x + 14)}px`;
    tipBox.style.top = `${Math.max(6, Math.min(y + 12, innerHeight - ht - 6))}px`;
  }
  const hideTip = () => { tipBox.hidden = true; };
  // startTips shows any element's note on hover and on keyboard focus.
  function startTips() {
    document.body.append(tipBox);
    const find = (e) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);
    let on = null;
    document.addEventListener('pointerover', (e) => { const el = find(e); if (el) { on = el; showTip(e.clientX, e.clientY, el.dataset.tip); } else if (on) { on = null; hideTip(); } });
    document.addEventListener('focusin', (e) => { const el = find(e); if (el && el.matches(':focus-visible')) { const r = el.getBoundingClientRect(); on = el; showTip(r.left, r.bottom, el.dataset.tip); } });
    document.addEventListener('focusout', () => { if (on) { on = null; hideTip(); } });
    document.addEventListener('scroll', () => { if (!tipBox.hidden) hideTip(); }, { passive: true, capture: true });
  }

  // ---------- Charts ----------
  // SERIES is the chart palette, checked on this background for color-blind separation; charts draw only sets checked together.
  const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const ERR = '#dc3c3d', WARN = '#d28e05';

  // charts maps each chart on the page to its drawing; one observer redraws a chart when its width changes.
  const charts = new Map();
  const widths = new ResizeObserver((entries) => { for (const e of entries) { const c = charts.get(e.target); if (c) c.draw(); } });
  // watchChart draws wrap at its width once it's on the page, and whenever that changes.
  function watchChart(wrap, draw) {
    const c = { width: 0, born: Date.now(), draw: (force) => {
      const w = wrap.isConnected ? Math.floor(wrap.clientWidth) : 0;
      if (w > 0 && (force || w !== c.width)) { c.width = w; draw(w); }
    } };
    charts.set(wrap, c);
    widths.observe(wrap);
    return c;
  }
  // settleCharts draws the charts just put on the page, before it's painted, and forgets the ones that left it so they can be freed.
  function settleCharts() {
    for (const [wrap, c] of charts) {
      if (wrap.isConnected) { if (!c.width) c.draw(); continue; }
      if (!c.width && Date.now() - c.born < 60e3) continue;
      widths.unobserve(wrap);
      charts.delete(wrap);
    }
  }

  // ticks is a scale's round steps from zero to just past max.
  function ticks(max, scale, count = 4) {
    const unit = scale === 'bits' ? 1 / 8 : 1;
    const least = scale === 'count' || scale === 'ms' ? 1 : scale === 'pct' ? 0.01 : unit;
    const want = Math.max(max, least * 2) / count / unit;
    let step;
    if (scale === 'bytes') {
      const base = 1024 ** Math.max(0, Math.floor(Math.log(want) / Math.log(1024)));
      step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1024].find((m) => m * base >= want) * base;
    } else {
      const base = 10 ** Math.floor(Math.log10(want));
      step = [1, 2, 5, 10].find((m) => m * base >= want * 0.999) * base;
    }
    step = Math.max(step * unit, least);
    const out = [];
    for (let i = 0; i <= Math.ceil(max / step - 1e-9) || i < 2; i++) out.push(i * step);
    return out;
  }
  const MIN = 60e3;
  // timeTicks is round moments between two times, in local time or in UTC for days and months that are UTC.
  function timeTicks(from, to, room, unit) {
    const span = to - from, utc = unit !== 'time';
    const steps = utc ? [DAY, 2 * DAY, 7 * DAY, 14 * DAY] : [MIN * 5, MIN * 10, MIN * 15, MIN * 30, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
    const step = unit === 'month' || span / steps[steps.length - 1] > room ? 0 : steps.find((x) => span / x <= room);
    const out = [], d = new Date(from);
    if (!step) {
      const skip = Math.ceil(span / (30 * DAY) / room) || 1;
      if (utc) { d.setUTCHours(0, 0, 0, 0); d.setUTCDate(1); } else { d.setHours(0, 0, 0, 0); d.setDate(1); }
      for (; d <= to; utc ? d.setUTCMonth(d.getUTCMonth() + skip) : d.setMonth(d.getMonth() + skip)) if (+d >= from) out.push(+d);
      return [out, 'month'];
    }
    if (step >= DAY) {
      const n = step / DAY;
      if (utc) d.setUTCHours(0, 0, 0, 0); else d.setHours(0, 0, 0, 0);
      for (; d <= to; utc ? d.setUTCDate(d.getUTCDate() + n) : d.setDate(d.getDate() + n)) if (+d >= from) out.push(+d);
      return [out, 'day'];
    }
    d.setHours(0, 0, 0, 0);
    for (let t = +d; t <= to; t += step) if (t >= from) out.push(t);
    return [out, span > 1.5 * DAY ? 'hour' : 'time'];
  }
  // tickText is a time axis label.
  function tickText(t, kind, utc) {
    const d = new Date(t), tz = utc ? 'UTC' : undefined;
    if (kind === 'month') return d.toLocaleDateString([], { month: 'short', year: (utc ? d.getUTCMonth() : d.getMonth()) ? undefined : 'numeric', timeZone: tz });
    if (kind === 'day') return d.toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: tz });
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return kind === 'hour' && !d.getHours() ? d.toLocaleDateString([], { day: 'numeric', month: 'short' }) : time;
  }
  const FMT = { count: fmtCount, bytes: fmtBytes, bits: fmtBits, pct: fmtPct, ms: fmtMs };
  // axisText is a value on an axis whose steps are step.
  const axisText = (v, scale, step) => (scale === 'pct' ? `${v.toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}%` : scale === 'count' && v >= 1e4 ? `${(v / 1e3).toLocaleString()}k` : FMT[scale](v));
  // hash is a short fingerprint of a text.
  function hash(text) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  // chart draws series over time as lines, or as stacked columns with kind 'columns'.
  // series are {name, color, points: [{t, v, min, max}], dash, band}; a null v is a gap. unit is the buckets' own: time, day or month (both UTC).
  // bucket is a column's or point's length; marks are moments, shades spans; pick(from, to) opens a window the viewer selects.
  function chart(id, opts) {
    const { series, height = 180, label, kind = 'line', unit = 'time', scale = 'count', bucket = 0, marks = [], shades = [], pick, pickText, max } = opts;
    const points = series.flatMap((x) => x.points);
    if (!points.some((p) => isNum(p.v))) return empty(opts.none || 'Nothing measured in this range.');
    const from = opts.from ?? Math.min(...points.map((p) => p.t)), to = opts.to ?? Math.max(...points.map((p) => p.t)) + bucket;
    const fmt = opts.fmt || FMT[scale];
    const hidden = state.hidden[id] || (state.hidden[id] = {});
    const wrap = h('div', { class: 'plot', style: { height: `${height}px` } });
    const visible = () => { const v = series.filter((x) => !hidden[x.name]); return v.length ? v : series; };
    const when = (t) => (unit === 'day' ? `${fmtDay(t, true)} (UTC day)` : unit === 'month' ? new Date(t).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' })
      : bucket >= DAY ? fmtDay(t) : bucket >= HOUR ? `${fmtTime(t)} to ${fmtTime(t + bucket)}` : fmtTime(t));

    const draw = (W) => {
      const shown = visible(), H = height, cols = kind === 'columns';
      const base = shown.reduce((x, y) => (y.points.length > x.points.length ? y : x)).points;
      const peak = Math.max(0, ...(cols ? base.map((_, i) => shown.reduce((n, x) => n + (x.points[i] ? x.points[i].v || 0 : 0), 0)) : shown.flatMap((x) => x.points.map((p) => Math.max(p.v || 0, x.band ? p.max || 0 : 0)))));
      const ys = max ? [0, 0.25, 0.5, 0.75, 1].map((f) => f * max) : ticks(peak, scale, H < 110 ? 2 : 4);
      const top = ys[ys.length - 1], names = ys.map((v) => axisText(v, scale, ys[1]));
      const L = Math.max(...names.map((n) => n.length)) * 6.4 + 10, R = 8, T = 8, B = 20, x1 = W - R, y1 = H - B;
      const X = (t) => L + (x1 - L) * (t - from) / Math.max(1, to - from), Y = (v) => y1 - (y1 - T) * Math.min(v, top) / top;
      const back = (x) => from + (x - L) / (x1 - L) * (to - from);
      const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
      ys.forEach((v, i) => svg.append(s('line', { class: i ? 'grid' : 'grid base', x1: L, x2: x1, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 3.5, 'text-anchor': 'end' }, names[i])));
      const [ts, how] = timeTicks(from, to, Math.max(2, Math.floor((x1 - L) / 74)), unit);
      const half = cols && bucket ? (X(from + bucket) - X(from)) / 2 : 0;
      for (const t of ts) {
        const x = X(t) + (unit === 'time' ? 0 : half);
        svg.append(s('text', { x: Math.min(Math.max(x, L + 14), x1 - 14), y: H - 5, 'text-anchor': 'middle' }, tickText(t, how, unit !== 'time')));
      }
      const plot = s('svg', { x: L, y: 0, width: Math.max(0, x1 - L), height: y1 + 1, viewBox: `${L} 0 ${Math.max(1, x1 - L)} ${y1 + 1}` });
      svg.append(plot);
      for (const sh of shades) if (sh.to > from && sh.from < to) plot.append(s('rect', { class: `shade ${sh.kind || ''}`, x: X(Math.max(sh.from, from)), y: T, width: Math.max(1.5, X(Math.min(sh.to, to)) - X(Math.max(sh.from, from))), height: y1 - T }));
      if (cols) {
        const w = X(from + bucket) - X(from), bar = Math.max(1, Math.min(24, w - Math.min(2, w * 0.25)));
        base.forEach((p, i) => {
          let y = y1;
          const parts = shown.filter((x) => x.points[i] && x.points[i].v > 0);
          parts.forEach((x, k) => {
            const ht = Math.max(1, (y1 - T) * x.points[i].v / top), left = X(p.t) + (w - bar) / 2, last = k === parts.length - 1;
            const gap = k ? Math.min(2, ht / 2) : 0, r = last ? Math.min(4, bar / 2, ht - gap) : 0, yt = y - ht, yb = y - gap;
            plot.append(s('path', { fill: x.color, d: `M${left},${yb} V${yt + r} Q${left},${yt} ${left + r},${yt} H${left + bar - r} Q${left + bar},${yt} ${left + bar},${yt + r} V${yb} Z` }));
            y = yt;
          });
        });
      } else {
        for (const x of shown) for (const run of runs(x.points)) {
          const xy = (p, v) => `${X(p.t).toFixed(1)},${Y(v).toFixed(1)}`;
          if (x.band && run.every((p) => isNum(p.min) && isNum(p.max))) plot.append(s('polygon', { points: [...run.map((p) => xy(p, p.max)), ...run.slice().reverse().map((p) => xy(p, p.min))].join(' '), fill: x.color, opacity: 0.13 }));
          if (run.length === 1) plot.append(s('circle', { cx: X(run[0].t), cy: Y(run[0].v), r: 2.5, fill: x.color }));
          else plot.append(s('path', { d: `M${run.map((p) => xy(p, p.v)).join('L')}`, fill: 'none', stroke: x.color, 'stroke-width': x.dash ? 1.5 : 2, 'stroke-linejoin': 'round', 'stroke-dasharray': x.dash ? '4 4' : null }));
        }
      }
      for (const m of marks) if (m.t >= from && m.t <= to) plot.append(s('path', { d: `M${X(m.t)},${y1 - 7} l4,7 h-8 z`, class: m.bad ? 'dep bad' : 'dep' }));

      // Pointing shows the values at the nearest bucket; dragging, or choosing a column, opens that window.
      const cross = s('line', { class: 'cross', y1: T, y2: y1, visibility: 'hidden' }), box = s('rect', { class: 'pick', y: T, height: y1 - T, visibility: 'hidden' });
      const hit = s('rect', { x: L, y: T, width: Math.max(0, x1 - L), height: Math.max(0, y1 - T), fill: 'transparent', class: pick ? 'hit can' : 'hit' });
      svg.append(box, cross, hit);
      const nearestTo = (list, t) => { let k = 0; for (let i = 1; i < list.length; i++) if (Math.abs(list[i].t + (cols ? bucket / 2 : 0) - t) < Math.abs(list[k].t + (cols ? bucket / 2 : 0) - t)) k = i; return list[k]; };
      const px = (e) => e.clientX - svg.getBoundingClientRect().left;
      let start = null;
      hit.addEventListener('pointermove', (e) => {
        const p = nearestTo(base, back(px(e))), x = X(p.t) + half;
        cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
        if (start != null) { const now = Math.min(Math.max(px(e), L), x1); box.setAttribute('x', Math.min(start, now)); box.setAttribute('width', Math.abs(now - start)); box.setAttribute('visibility', 'visible'); }
        const rows = shown.map((sr) => {
          const q = nearestTo(sr.points, p.t + (cols ? bucket / 2 : 0));
          const v = q && Math.abs(q.t - p.t) <= Math.max(bucket / 2, 1) ? q.v : null;
          return h('div', { class: 'tip-row' }, h('i', { class: sr.dash ? 'dash' : '', style: { background: sr.color } }), h('span', null, sr.name), h('b', null, isNum(v) ? fmt(v) : 'no data'),
            sr.band && isNum(v) && isNum(q.min) ? h('small', null, `${fmt(q.min)} to ${fmt(q.max)}`) : null);
        });
        const partial = bucket && p.t + bucket > Date.now() && p.t < Date.now(), late = isNum(opts.since) && p.t < opts.since;
        const near = marks.filter((m) => Math.abs(X(m.t) - x) < 6), under = shades.filter((sh) => p.t >= sh.from && p.t < sh.to);
        showTip(e.clientX, e.clientY, h('div', { class: 'tip-head' }, when(p.t), late ? `, counted from ${fmtTime(opts.since)}` : '', partial ? ', so far' : ''), rows, near.slice(0, 5).map((m) => h('div', { class: 'tip-note' }, m.label)), under.slice(0, 1).map((x) => h('div', { class: 'tip-note' }, x.label)),
          pick ? h('div', { class: 'tip-note' }, pickText || (cols ? 'Click or drag to open this time' : 'Drag to choose a time')) : null);
      });
      hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); if (start == null) hideTip(); });
      if (pick) {
        hit.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) { start = Math.min(Math.max(px(e), L), x1); hit.setPointerCapture(e.pointerId); e.preventDefault(); } });
        hit.addEventListener('pointerup', (e) => {
          const end = Math.min(Math.max(px(e), L), x1), was = start;
          start = null; box.setAttribute('visibility', 'hidden');
          if (e.pointerType !== 'mouse' && !cols) return;
          if (was != null && Math.abs(end - was) > 5) { hideTip(); pick(Math.round(back(Math.min(was, end)) / MIN) * MIN, Math.max(Math.round(back(Math.max(was, end)) / MIN) * MIN, Math.round(back(Math.min(was, end)) / MIN) * MIN + MIN)); }
          else if (cols && e.pointerType === 'mouse') { hideTip(); const p = nearestTo(base, back(end)); pick(p.t, p.t + bucket); }
        });
        hit.addEventListener('pointercancel', () => { start = null; box.setAttribute('visibility', 'hidden'); });
      }
      put(wrap, svg);
    };
    const watched = watchChart(wrap, draw);

    // The legend turns series on and off, so a small one can be read on its own scale.
    const keys = h('div', { class: 'legend' });
    const legend = () => put(keys, series.length > 1 ? series.map((x) => h('button', { type: 'button', 'aria-pressed': String(!hidden[x.name]), 'data-fk': `${id}-key-${x.name}`, tip: hidden[x.name] ? 'Show this line' : 'Hide this line', onclick: (e) => {
      hidden[x.name] = !hidden[x.name];
      if (series.every((y) => hidden[y.name])) for (const y of series) hidden[y.name] = false;
      watched.draw(true);
      const key = e.currentTarget.dataset.fk;
      legend();
      const b = [...keys.querySelectorAll('button')].find((y) => y.dataset.fk === key);
      if (b) b.focus({ preventScroll: true });
    } }, h('i', { class: x.dash ? 'dash' : '', style: { background: x.color } }), x.name)) : null,
    marks.some((m) => !m.bad) ? h('span', null, h('i', { class: 'tri' }), 'Deploy') : null, marks.some((m) => m.bad) ? h('span', null, h('i', { class: 'tri bad' }), 'Failed deploy') : null,
    [...new Map(shades.filter((x) => x.to > from && x.from < to).map((x) => [x.kind, x])).values()].map((x) => h('span', null, h('i', { class: `shade-key ${x.kind || ''}` }), x.name || 'Not observed')),
    more(`${id}-table`, 'Table', () => table(`${id}-t`, [{ key: 't', label: 'From', cell: (r) => when(r.t) }, ...series.map((x, i) => ({ key: `v${i}`, label: x.name, num: true, cell: (r) => { const q = x.points.find((p) => p.t === r.t); return q && isNum(q.v) ? fmt(q.v) : '—'; } }))],
      series.reduce((x, y) => (y.points.length > x.points.length ? y : x)).points.slice().reverse(), { limit: 24 })));
    legend();
    const fig = h('figure', { class: 'chart' }, wrap, keys);
    fig.dataset.sig = hash(JSON.stringify([from, to, unit, bucket, series.map((x) => [x.name, x.points]), marks, shades]));
    return fig;
  }
  // runs splits points into stretches without gaps.
  function runs(points) {
    const out = [];
    let cur = [];
    for (const p of points) if (isNum(p.v)) cur.push(p); else if (cur.length) { out.push(cur); cur = []; }
    if (cur.length) out.push(cur);
    return out;
  }

  // spark is a small trend line on its own scale, for a number that has a chart elsewhere.
  function spark(values, { color = SERIES[0], label = '', max } = {}) {
    const nums = values.filter(isNum);
    if (nums.length < 2) return null;
    let lo = 0, hi = max || Math.max(...nums);
    if (!max) { lo = Math.min(...nums); const room = Math.max((hi - lo) * 0.2, Math.abs(hi) * 0.02, 1e-9); lo -= room; hi += room; }
    const svg = s('svg', { class: 'spark', viewBox: '0 0 100 24', preserveAspectRatio: 'none', role: 'img', 'aria-label': label });
    for (const run of runs(values.map((v, i) => ({ t: i / (values.length - 1) * 100, v })))) {
      svg.append(s('path', { d: `M${run.map((p) => `${p.t.toFixed(1)},${(23 - (p.v - lo) / (hi - lo) * 22).toFixed(1)}`).join('L')}${run.length === 1 ? 'h.1' : ''}`, fill: 'none', stroke: color, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
    }
    return svg;
  }

  // dayStrip is a project's daily history, one mark a day; a day nobody observed stays empty rather than green.
  function dayStrip(days, { large } = {}) {
    if (!days || !days.length) return dim('—', 'Sonar has no daily history for it');
    const seen = days.filter((d) => d.state !== 'no_data'), bad = seen.filter((d) => d.down_minutes || d.degraded_minutes).length;
    return h('div', { class: `days${large ? ' large' : ''}`, role: 'img', 'aria-label': `${plural(seen.length, 'day')} observed of ${days.length}, ${bad} with trouble` },
      days.map((d) => h('i', { class: d.state, 'data-tip': dayText(d) })));
  }
  // dayText describes one day of a project's history.
  const dayText = (d) => (d.state === 'no_data' ? `${d.date} (UTC): not observed` : [`${d.date} (UTC): ${isNum(d.uptime_pct) ? `${d.uptime_pct.toFixed(2)}% up` : 'too little observed'}`,
    d.down_minutes ? `${fmtSpan(d.down_minutes * 60)} down` : '', d.degraded_minutes ? `${fmtSpan(d.degraded_minutes * 60)} degraded` : '', d.updates ? plural(d.updates, 'deploy') : '', `${Math.round(d.coverage_pct)}% observed`].filter(Boolean).join(', '));

  // ---------- Pages ----------
  const routes = [];
  // page adds a page at a path such as 'projects/:name'. ranges are what it can answer, custom allows chosen dates, every is its refresh in seconds,
  // and render reads its data and returns {title, sub, crumbs, tools, body, at}, or shows parts early with ctx.show.
  const page = (path, def) => routes.push({ path, parts: path.split('/'), every: 15, ...def });

  return { $, h, s, add, put, icon, mark, status, projectStatus, LABEL, TONE, isNum, date, plural, fmtCount, fmtPct, fmtMs, fmtUptime, fmtBytes, fmtRate, fmtBits, fmtSpan, fmtTime, fmtFull, fmtDay,
    agoText, ago, since, at, tickTimes, cap, share, dim, unknown, list, store, state, HOUR, DAY, RANGES, OPS, rangeLabel, inRange, iso, resolveRange, here, href, changed, go, note, a, projectHref, project,
    watchBuild, api, soft, cached, query, section, part, cols, figure, figures, facts, empty, hint, notice, failed, tag, more, choice, select, staleTag, staleOf, staleSources, ranking, meter, table,
    startTips, hideTip, SERIES, ERR, WARN, chart, settleCharts, hash, spark, dayStrip, routes, page };
})();
