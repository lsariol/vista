'use strict';
// Vista's shell: the navigation, the address, the header's controls, search, and keeping the open page current.
(() => {
  const V = window.Vista;
  const { $, h, put, icon, mark, state, store, here, href, note, plural, fmtTime, fmtFull, tickTimes, settleCharts } = V;

  // ---------- Navigation ----------
  // NAV is the sidebar: a page's path, name and what it answers. carry keeps the project filter between pages of one group.
  const NAV = [
    { name: 'Monitor', pages: [
      ['overview', 'Overview', 'Whether everything works, and what needs a look'],
      ['projects', 'Projects', 'Every project, compared'],
      ['infrastructure', 'Infrastructure', 'The server: capacity, storage, network, databases and containers']] },
    { name: 'Investigate', carry: true, pages: [
      ['activity', 'Activity', 'Deploys, health changes and log gaps in order'],
      ['incidents', 'Incidents', 'Outages, degradation, availability and recovery'],
      ['logs', 'Logs', 'Search what every container wrote']] },
    { name: 'Analyze', carry: true, pages: [
      ['analytics', 'Analytics', 'Usage and its trends', [
        ['analytics', 'Overview', 'Usage and its trends'],
        ['analytics/traffic', 'Traffic', 'Requests, answers, latency and failing endpoints'],
        ['analytics/audience', 'Audience', 'Visitors, engagement and their clients'],
        ['analytics/journeys', 'Journeys', 'Sessions and the pages they went through'],
        ['analytics/acquisition', 'Acquisition', 'Referrers, landing pages and moves between projects'],
        ['analytics/agents', 'Automated', 'Bots, crawlers and AI agents, and whether they\'re verified'],
        ['analytics/security', 'Security & access', 'Sign-ins and security actions'],
        ['analytics/events', 'Events', 'Every request, sign-in and custom event'],
        ['analytics/projects', 'Compare projects', 'Usage and traffic side by side']]]] },
    { name: 'Trust', pages: [['sources', 'Data quality', 'Whether the sources answer, and how complete their data is']] },
  ];
  // MOVED sends earlier addresses to where their content lives now.
  const MOVED = [[/^spark$/, 'infrastructure'], [/^analytics\/collection$/, 'sources'], [/^analytics\/projects\/(.+)$/, 'projects/$1']];
  const allPages = NAV.flatMap((g) => g.pages.flatMap((p) => (p[3] ? p[3].map((x) => [...x.slice(0, 3), p[1]]) : [p])));

  // drawNav draws the sidebar with the open page marked; its links keep the range, and the project within a group.
  function drawNav() {
    const { path, segs, params } = here();
    const at = (p) => path === p || (path.startsWith(`${p}/`) && p !== 'analytics') || (p === 'analytics/audience' && path.startsWith('analytics/visitor/')) || (p === 'overview' && !path);
    const inside = segs[0] === 'analytics';
    const open = inside || store.get('vista.nav.analytics', '') === '1';
    const link = (p, label, project, child) => h('a', { href: href(p, project ? { project } : {}), 'aria-current': at(p) ? 'page' : null, 'data-fk': `nav-${p}-${child ? 1 : 0}`, class: child ? 'child' : '' },
      child ? null : icon(p, 16), h('span', null, label), child ? null : h('span', { class: 'nav-note', id: `note-${p}` }));
    put($('#nav'), NAV.map((g) => {
      const same = g.carry && g.pages.some(([p]) => p === segs[0]);
      const project = same ? params.get('project') : '';
      return h('div', { class: 'nav-group', role: 'group', 'aria-label': g.name }, h('div', { class: 'nav-name', 'aria-hidden': 'true' }, g.name), g.pages.map(([p, label, , kids]) => {
        if (!kids) return link(p, label, project);
        const toggle = h('button', { type: 'button', class: 'nav-toggle', 'aria-expanded': String(open), 'aria-controls': 'nav-kids', 'aria-label': `${label} pages`, 'data-fk': 'nav-toggle', onclick: () => {
          const now = toggle.getAttribute('aria-expanded') !== 'true';
          toggle.setAttribute('aria-expanded', String(now));
          $('#nav-kids').hidden = !now;
          store.set('vista.nav.analytics', now ? '1' : '');
        } }, icon('chevron', 14));
        const parent = link(p, label, project);
        parent.removeAttribute('aria-current');
        return [h('div', { class: `nav-parent${inside ? ' within' : ''}` }, parent, toggle), h('div', { class: 'nav-kids', id: 'nav-kids', hidden: !open }, kids.map(([kp, kl]) => link(kp, kl, project, true)))];
      }));
    }));
    navNotes();
  }
  // navNotes shows how many problems need a look, and which sources aren't answering, beside their pages.
  function navNotes() {
    const o = state.overview, set = (id, tone, text, tip) => { const el = document.getElementById(`note-${id}`); if (el) { put(el, text ? [mark(tone), text] : null); if (tip) el.dataset.tip = tip; else delete el.dataset.tip; } };
    if (!o) return;
    const serious = o.attention.filter((x) => x.level === 'down' || x.level === 'degraded');
    set('overview', serious.some((x) => x.level === 'down') ? 'down' : 'degraded', serious.length || '', serious.length ? `${plural(serious.length, 'problem')} to look at` : '');
    const host = o.spark.state;
    set('infrastructure', host, host === 'healthy' || host === 'updating' ? '' : ' ', `The server is ${(V.LABEL[host] || host).toLowerCase()}`);
    const bad = o.sources.filter((x) => x.state === 'stale' || x.state === 'unavailable');
    set('sources', 'stale', bad.length || '', bad.length ? `${bad.map((x) => x.name).join(', ')} not answering` : '');
    state.problems = serious.length;
    setTitle();
  }
  const setTitle = () => { document.title = `${state.problems ? `(${state.problems}) ` : ''}${state.title ? `${state.title} · ` : ''}Vista`; };

  // ---------- The Overview's answer ----------
  let shared = null;
  // overview reads the Overview's data once for everything that needs it within ten seconds.
  V.overview = (range = V.resolveRange(here().params, V.OPS).key) => {
    if (shared && shared.range === range && (shared.pending || Date.now() - shared.at < 10e3)) return shared.value;
    const mine = { range, at: Date.now(), pending: true };
    mine.value = V.api(V.query('/api/v1/overview', { range })).then((o) => {
      mine.pending = false; mine.at = Date.now();
      state.overview = o;
      navNotes();
      return o;
    }, (err) => { if (shared === mine) shared = null; throw err; });
    shared = mine;
    return mine.value;
  };

  // ---------- Keeping the page current ----------
  // PATIENCE is how long after typing or choosing a part of the page stays as it is.
  const PATIENCE = 30e3;
  let touched = 0;
  // inUse is true for a part someone is typing in, selecting text from, or has opened something in.
  function inUse(el) {
    const f = document.activeElement;
    if (f && el.contains(f) && f.matches('input, select, textarea') && Date.now() - touched < PATIENCE) return true;
    if (el.dataset.live === 'top' && el.getBoundingClientRect().top < 0) return true; // a list being read isn't pushed down
    if (el.matches('[data-hold]') || el.querySelector('[aria-expanded="true"], [data-hold], form.dirty')) return true;
    const sel = getSelection();
    return !!(sel && !sel.isCollapsed && el.contains(sel.anchorNode));
  }
  const signs = new WeakMap();
  // sign fingerprints a part as it was built, before charts and relative times fill in.
  const sign = (el) => V.hash(el.outerHTML);
  // patch puts new parts on the page, replacing only those that changed; with hold, parts in use keep what they show. It returns how many were kept back.
  function patch(box, parts, hold) {
    const old = new Map([...box.children].map((el, i) => [el.dataset.key || `#${i}`, el]));
    let kept = 0, next = box.firstElementChild;
    parts.forEach((el, i) => {
      const key = el.dataset.key || `#${i}`, was = old.get(key);
      old.delete(key);
      let use = el;
      if (was && was.classList.contains('cols') && el.classList.contains('cols')) {
        use = was;
        was.className = el.className;
        kept += patch(was, [...el.children], hold);
      } else {
        const sig = sign(el);
        if (was && signs.get(was) === sig) use = was;
        else if (was && hold && inUse(was)) { use = was; kept++; } else {
          signs.set(el, sig);
          if (el.classList.contains('cols')) for (const x of el.children) signs.set(x, sign(x));
          if (was) { carryOver(was, el); if (next === was) next = was.nextElementSibling; was.replaceWith(el); }
        }
      }
      if (use === next) next = use.nextElementSibling;
      else if (use.nextElementSibling !== next || use.parentNode !== box) box.insertBefore(use, next);
    });
    for (const el of old.values()) el.remove();
    return kept;
  }
  // carryOver gives a new part the sideways scrolling and opened details of the one it replaces.
  function carryOver(was, el) {
    const moved = [...was.querySelectorAll('[data-scroll]')].filter((x) => x.scrollLeft).map((x) => [x.dataset.scroll, x.scrollLeft]);
    for (const [id, left] of moved) { const x = [...el.querySelectorAll('[data-scroll]')].find((y) => y.dataset.scroll === id); if (x) queueMicrotask(() => { x.scrollLeft = left; }); }
    const open = new Set([...was.querySelectorAll('details[open]')].map((x) => x.dataset.fk));
    if (open.size) for (const x of el.querySelectorAll('details')) if (open.has(x.dataset.fk)) x.open = true;
  }
  // focusSpot remembers the focused control, to focus its replacement.
  function focusSpot() {
    const el = document.activeElement;
    if (!el || !el.dataset || !el.dataset.fk) return () => {};
    const key = el.dataset.fk, caret = el.matches('input[type=search], input[type=text]') ? [el.selectionStart, el.selectionEnd] : null;
    return () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const again = [...document.querySelectorAll('[data-fk]')].find((x) => x.dataset.fk === key);
      if (again) { again.focus({ preventScroll: true }); if (caret) again.setSelectionRange(...caret); }
    };
  }

  // ---------- The open page ----------
  const shown = { path: null, section: '', at: null, every: 15, loadedAt: 0, failed: '' };
  let turn = 0, abort = null, timer = 0, loading = false;
  let entry = '', wanted = null, scrolled = false;
  const scrolls = new Map(JSON.parse((() => { try { return sessionStorage.getItem('vista.scrolls') || '[]'; } catch { return '[]'; } })()));

  // locate finds the page the address names, following addresses that moved.
  function locate() {
    let loc = here();
    for (const [from, to] of MOVED) if (from.test(loc.path)) { history.replaceState(history.state, '', `#/${loc.path.replace(from, to)}${loc.params.size ? `?${loc.params}` : ''}`); loc = here(); break; }
    const segs = loc.segs.length ? loc.segs : ['overview'];
    for (const route of V.routes) {
      if (route.parts.length !== segs.length) continue;
      const args = {};
      if (route.parts.every((p, i) => (p.startsWith(':') ? (args[p.slice(1)] = segs[i]) : p === segs[i]))) return { ...loc, path: segs.join('/'), route, args };
    }
    return { ...loc, route: null, args: {} };
  }

  // load reads and draws the open page: fully after a navigation, only what changed on a refresh.
  async function load({ quiet = false } = {}) {
    const mine = ++turn;
    clearTimeout(timer);
    if (abort) abort.abort();
    abort = new AbortController();
    const { route, args, path } = locate();
    const fresh = path !== shown.path;
    if (!route) { missing(path); return; }
    // The range is always in the address, so a link, a bookmark and Back show the same window.
    if (route.ranges) {
      const p = here().params;
      if (V.RANGES[p.get('range')]) state.range = p.get('range');
      else if (!p.get('from') && !p.get('to')) note({ range: V.RANGES[state.range] ? state.range : '24h' });
    }
    const { params } = here();
    const range = route.ranges ? V.resolveRange(params, route.ranges, route.custom) : null;
    if (!quiet) { drawNav(); closeMenu(); V.hideTip(); }
    loading = true;
    shown.every = route.every;
    const ctx = { args, params, range, route, signal: abort.signal, quiet };
    let first = fresh;
    const present = (result, done) => {
      if (mine !== turn) return;
      clearTimeout(skeleton);
      const back = focusSpot();
      header(route, range, result, quiet);
      if (first) { put($('#page')); window.scrollTo(0, 0); }
      const kept = patch($('#page'), [result.body].flat(Infinity).filter(Boolean), quiet);
      $('#page').removeAttribute('aria-busy');
      tickTimes($('#page')); settleCharts(); back();
      if (first && !quiet && document.activeElement === document.body) $('#page').focus({ preventScroll: true });
      first = false;
      shown.path = path;
      if (!quiet) placeScroll(fresh, params.get('section') || '');
      if (done) { shown.section = params.get('section') || ''; shown.at = result.at || new Date().toISOString(); shown.loadedAt = Date.now(); shown.failed = ''; shown.kept = kept; wanted = null; live(); }
    };
    ctx.show = (result) => { if (!quiet && fresh) present(result, false); };
    // A page that answers at once never flashes an outline; a slow one shows it's on its way.
    const skeleton = setTimeout(() => {
      if (mine !== turn || quiet) return;
      if (!fresh) { $('#page').setAttribute('aria-busy', 'true'); return; }
      header(route, range, { title: route.title, sub: route.sub }, false);
      put($('#page'), h('div', { class: 'skeleton', role: 'status', 'aria-label': 'Loading' }, [1, 2, 3, 4].map(() => h('div'))));
      window.scrollTo(0, 0);
    }, 150);
    try {
      present(await route.render(ctx), true);
    } catch (err) {
      clearTimeout(skeleton);
      if (mine !== turn || (err && err.name === 'AbortError')) return;
      if (quiet) { shown.failed = err.message; live(); } else {
        present({ title: route.title, sub: route.sub, body: [V.notice('bad', 'This page couldn\'t be read.', err.message), err.code === 'not_connected' ? null
          : h('p', { class: 'hint', 'data-key': 'err-hint' }, 'Vista tries again by itself. ', V.a(href('sources'), 'Data quality'), ' shows which sources answer.')] }, false);
        shown.failed = err.message; shown.at = null; live();
      }
    }
    loading = false;
    plan();
  }
  // redraw reads and draws the open page again after a choice on it.
  V.redraw = () => load();
  // missing is the page for an address Vista doesn't have.
  function missing(path) {
    drawNav();
    shown.path = path; shown.every = 0;
    header({ title: 'No such page' }, null, { title: 'No such page' });
    put($('#page'), h('p', { class: 'empty' }, `Vista has no page at “${path}”. `, V.a('#/overview', 'Open the Overview')));
  }
  // plan sets the next refresh.
  function plan() {
    clearTimeout(timer);
    if (shown.every) timer = setTimeout(refresh, shown.every * 1000);
  }
  // refresh reads the page again, unless it's hidden or the search is open.
  function refresh() {
    if (document.visibilityState !== 'visible') return; // read again once it's visible
    if ($('#searchBox').open) { plan(); return; }
    if (!reloadIfIdle()) load({ quiet: true });
  }

  // placeScroll puts the page at a linked section, where Back left it, or at the top.
  function placeScroll(fresh, section) {
    if (scrolled) return;
    if (wanted != null) { window.scrollTo(0, wanted); return; }
    if (section && (fresh || section !== shown.section)) V.jump(section, true);
  }
  // jump scrolls to a section of the page.
  V.jump = (key, now) => {
    const el = document.getElementById(`s-${key}`);
    if (el) el.scrollIntoView({ block: 'start', behavior: now || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // jumps is the links to a long page's sections.
  V.jumps = (items) => h('nav', { class: 'jumps', 'aria-label': 'On this page', 'data-key': 'jumps' }, items.filter(Boolean).map(([key, label]) => h('a', { href: V.changed({ section: key }), 'data-fk': `jump-${key}`,
    onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); note({ section: key }); shown.section = key; V.jump(key); } }, label)));

  // moved handles a new address: a link, or Back and Forward.
  function moved() {
    if (entry) scrolls.set(entry, scrollY);
    const old = history.state && history.state.key;
    entry = old || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (!old) history.replaceState({ key: entry }, '');
    wanted = old && scrolls.has(old) ? scrolls.get(old) : null;
    scrolled = false;
    while (scrolls.size > 60) scrolls.delete(scrolls.keys().next().value);
    load();
  }

  // ---------- Header ----------
  // header draws the page's title, breadcrumb and controls, with the range last.
  function header(route, range, { title, sub, crumbs, tools }, hold) {
    state.title = title;
    setTitle();
    const crumb = $('#crumb');
    crumb.hidden = !crumbs || !crumbs.length;
    put(crumb, (crumbs || []).map(([label, to]) => [to ? V.a(to, label) : h('span', null, label), h('span', { 'aria-hidden': 'true' }, ' / ')]));
    const name = $('#title');
    if (name.textContent !== title) name.textContent = title;
    if ($('#sub').textContent !== (sub || '')) put($('#sub'), sub || null);
    const parts = [...[tools].flat(Infinity).filter(Boolean).map((el, i) => { el.dataset.key = el.dataset.key || `tool-${i}`; return el; }), range ? rangeTool(route, range) : null].filter(Boolean);
    patch($('#tools'), parts, hold);
  }
  // rangeTool is the range menu, with chosen dates where the page can answer them.
  function rangeTool(route, range) {
    const day = route.custom === 'day';
    const field = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString(); return day ? d.slice(0, 10) : d.slice(0, 16); };
    // read is the typed dates as a window, or what's wrong with them.
    const read = (form) => {
      const from = new Date(form.elements.from.value + (day ? 'T00:00' : '')), to = new Date(form.elements.to.value + (day ? 'T00:00' : ''));
      if (isNaN(from) || isNaN(to)) return { problem: 'Choose both dates.' };
      if (day) to.setDate(to.getDate() + 1); // the last day is included
      return to <= from ? { problem: day ? 'The first day must be on or before the last.' : 'The start must be before the end.' } : to - from > 366 * V.DAY ? { problem: 'At most 366 days at once.' } : { from, to };
    };
    const msg = h('span', { class: 'form-msg', role: 'alert' });
    const form = !route.custom ? null : h('form', { class: 'dates', hidden: true, novalidate: true, oninput: () => { form.classList.add('dirty'); msg.textContent = read(form).problem || ''; }, onsubmit: (e) => {
      e.preventDefault();
      const r = read(form);
      msg.textContent = r.problem || '';
      if (!r.problem) { form.classList.remove('dirty'); V.go({ range: '', from: V.iso(r.from), to: V.iso(r.to), cursor: '' }); }
    } }, h('label', null, h('span', null, 'From'), h('input', { type: day ? 'date' : 'datetime-local', name: 'from', value: field(range.from) })),
    h('label', null, h('span', null, 'To'), h('input', { type: day ? 'date' : 'datetime-local', name: 'to', value: field(day ? range.to - 1 : range.to) })), h('button', { type: 'submit', class: 'btn' }, 'Show'),
    h('button', { type: 'button', class: 'link', onclick: () => { form.hidden = true; form.classList.remove('dirty'); menu.value = range.key || 'custom'; } }, 'Cancel'), msg);
    const openDates = () => { form.hidden = false; form.classList.add('dirty'); form.elements.from.focus(); };
    const menu = h('select', { 'data-fk': 'range', onchange: (e) => {
      if (e.target.value === 'custom') { openDates(); return; }
      state.range = e.target.value;
      store.set('vista.range', state.range);
      V.go({ range: state.range, from: '', to: '', cursor: '' });
    } }, route.ranges.map((k) => h('option', { value: k, selected: k === range.key }, V.rangeLabel(k))), route.custom ? h('option', { value: 'custom', selected: !range.key }, range.key ? 'Choose dates…' : range.label) : null);
    return h('div', { class: 'range', 'data-key': 'range' }, h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Time range'), menu), !range.key ? h('button', { type: 'button', class: 'link', onclick: openDates }, 'Change dates') : null, form, range.note ? h('span', { class: 'range-note', role: 'note' }, range.note) : null);
  }

  // live says how current the page is, and only when a refresh fails offers to retry.
  function live() {
    const el = $('#live');
    const time = shown.at ? fmtTime(shown.at, true) : '';
    if (shown.failed) {
      el.className = 'live bad';
      put(el, mark('stale'), h('span', { role: 'status' }, shown.at ? `Reconnecting. Showing data from ${time}` : 'Reconnecting'), h('button', { type: 'button', class: 'link', onclick: () => load({ quiet: !!shown.at }) }, 'Retry now'));
      el.dataset.tip = shown.failed;
      return;
    }
    el.className = 'live';
    put(el, h('i', { 'aria-hidden': 'true' }), h('span', null, `Live, ${time}`));
    el.dataset.tip = `Read ${fmtFull(shown.at)}. This page refreshes every ${shown.every} seconds while it's open${shown.kept ? '; the part you\'re using keeps what it shows until you\'re done' : ''}.`;
  }

  // ---------- Vista's own updates ----------
  const BUILD = ($('meta[name="vista-build"]') || {}).content || '';
  let newBuild = '';
  V.watchBuild((build) => { if (build && build !== BUILD && build !== newBuild) { newBuild = build; reloadIfIdle(); } });
  // reloadIfIdle loads a new build once unless someone is busy, then offers a button instead.
  function reloadIfIdle() {
    if (!newBuild) return false;
    let tried = '';
    try { tried = sessionStorage.getItem('vista.reloadedFor') || ''; } catch { /* private window */ }
    if (tried !== newBuild && !inUse($('#page')) && !inUse($('#tools')) && !$('#searchBox').open) {
      try { sessionStorage.setItem('vista.reloadedFor', newBuild); } catch { /* private window */ }
      location.reload();
      return true;
    }
    $('#reload').hidden = false;
    return false;
  }

  // ---------- Search ----------
  let found = [], pick = 0;
  // results is what the search offers: pages, projects, sites, and a search of the logs.
  function results(q) {
    const t = q.trim().toLowerCase(), has = (x) => x.toLowerCase().includes(t);
    const out = [];
    const o = state.overview;
    if (t && o) for (const p of o.projects) if (has(p.name)) out.push({ group: 'Projects', label: p.name, hint: V.LABEL[p.state], href: V.projectHref(p.name) });
    if (t && o && o.traffic) for (const x of o.traffic.hosts) if (has(x.host)) out.push({ group: 'Sites', label: x.host, hint: 'Its requests', href: href('analytics/events', { host: x.host, kind: 'http' }) });
    for (const [path, label, about, parent] of allPages) if (!t || has(`${parent || ''} ${label} ${about}`)) out.push({ group: 'Pages', label: parent ? `${parent}: ${label}` : label, hint: about, href: href(path) });
    if (t) out.unshift({ group: 'Logs', label: `Find “${q.trim()}” in the logs`, hint: 'Messages and fields', href: href('logs', { q: q.trim() }) });
    const order = ['Projects', 'Pages', 'Sites', 'Logs'];
    return out.sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group)).slice(0, 24);
  }
  // drawResults lists them, the chosen one marked.
  function drawResults() {
    found = results($('#search').value);
    pick = Math.min(pick, Math.max(0, found.length - 1));
    let group = '';
    put($('#results'), found.map((x, i) => {
      const head = x.group === group ? null : h('div', { class: 'res-group', role: 'presentation' }, x.group);
      group = x.group;
      return [head, h('a', { class: 'res', role: 'option', id: `res-${i}`, 'aria-selected': String(i === pick), tabindex: -1, href: x.href, onclick: () => $('#searchBox').close() }, h('span', null, x.label), x.hint ? h('small', null, x.hint) : null)];
    }));
    if (found.length) $('#search').setAttribute('aria-activedescendant', `res-${pick}`); else $('#search').removeAttribute('aria-activedescendant');
  }
  function openSearch() {
    if ($('#searchBox').open) return;
    closeMenu();
    $('#search').value = '';
    pick = 0;
    drawResults();
    $('#searchBox').showModal();
    $('#search').focus();
  }

  // closeMenu closes the narrow screen's menu.
  function closeMenu() {
    $('#sidebar').classList.remove('open');
    $('#menu').setAttribute('aria-expanded', 'false');
  }

  // ---------- Start ----------
  // start wires the controls and opens the page in the address.
  function start() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    state.range = store.get('vista.range', '24h');
    V.startTips();
    put($('#menu'), icon('menu', 18));
    put($('#searchOpen'), icon('search', 15), h('span', null, 'Search'), h('kbd', null, '/'));
    $('#searchOpen').addEventListener('click', openSearch);
    put($('#searchOpen2'), icon('search', 18));
    $('#searchOpen2').addEventListener('click', openSearch);
    $('#searchBox').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $('#search').addEventListener('input', () => { pick = 0; drawResults(); });
    $('#search').addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) {
        e.preventDefault();
        pick = (pick + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
        drawResults();
        document.getElementById(`res-${pick}`).scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && found[pick]) {
        e.preventDefault();
        $('#searchBox').close();
        location.hash = found[pick].href;
      }
    });
    $('#menu').addEventListener('click', (e) => {
      e.stopPropagation();
      const open = $('#sidebar').classList.toggle('open');
      $('#menu').setAttribute('aria-expanded', String(open));
      if (open) $('#nav a').focus();
    });
    $('#reload').addEventListener('click', () => location.reload());
    $('#skip').addEventListener('click', () => $('#page').focus());
    document.addEventListener('click', (e) => { if ($('#sidebar').classList.contains('open') && !$('#sidebar').contains(e.target)) closeMenu(); });
    document.addEventListener('keydown', (e) => {
      touched = Date.now();
      if (e.key === 'Escape' && $('#sidebar').classList.contains('open')) { closeMenu(); $('#menu').focus(); }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, select, textarea')) { e.preventDefault(); openSearch(); }
    });
    for (const ev of ['pointerdown', 'input', 'change']) document.addEventListener(ev, () => { touched = Date.now(); }, true);
    for (const ev of ['wheel', 'touchmove', 'keydown']) window.addEventListener(ev, () => { scrolled = true; }, { passive: true });
    window.addEventListener('hashchange', moved);
    // Links to a section and the section bar stop under the header, whatever its height.
    new ResizeObserver(() => document.documentElement.style.setProperty('--head', `${$('.head').offsetHeight}px`)).observe($('.head'));
    window.addEventListener('pagehide', () => { scrolls.set(entry, scrollY); try { sessionStorage.setItem('vista.scrolls', JSON.stringify([...scrolls])); } catch { /* private window */ } });
    window.addEventListener('online', () => { if (!loading) load({ quiet: true }); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || loading || !shown.every) return;
      if (Date.now() - shown.loadedAt >= shown.every * 1000) refresh(); else plan();
    });
    setInterval(() => { if (document.visibilityState === 'visible') tickTimes(); }, 30e3);
    // Pages that don't read the Overview still keep the sidebar's counts current.
    const counts = () => { if (document.visibilityState === 'visible' && (!shared || Date.now() - shared.at > 55e3)) V.overview().catch(() => {}); };
    setInterval(counts, 60e3);
    fetch('/healthz').then((r) => r.json()).then((b) => { $('#version').textContent = `Vista ${b.version}`; }).catch(() => { /* the version is only a label */ });
    moved();
    counts();
  }
  // Deferred scripts run before DOMContentLoaded, so every page is registered by then.
  document.addEventListener('DOMContentLoaded', start);
})();
