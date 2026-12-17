# Changelog

## v0.3.0 (2026-12-16)

Vista shows visitors and traffic across the projects, read from Tide.

### Added

- An Analytics section with seven views: an overview of requests, page views, visitors and sessions with the top projects, referrers and failures; journeys, each session's path through the pages and its events in order; the audience and its coarse client details; each project's traffic, with another project or the previous period to compare; acquisition, with landing pages, referrers and how visitors move between projects; events and sign-in decisions with filters; and how complete and fresh Tide's data is.
- Every visitor label links to that visitor's page, with the addresses they were seen from, when, on which projects, and their recent sessions. Addresses appear nowhere else.
- Ranges of the last 24 hours to 12 months, or chosen dates. Time Tide didn't observe and its known gaps are shaded on the charts, and data it doesn't collect, such as Cloudflare's while that feed is off, is shown as not collected rather than zero.
- A link to a session whose ID changed after a late event opens the session that now covers the same time.
- Each project's panel shows its visitors for the chosen range, or says the project isn't counted.
- `VISTA_TIDE_URL` and `VISTA_TIDE_TOKEN` connect Tide. Without them, everything else works as before.

### Fixed

- A project's panel no longer shows the word "null" when the project has nothing wrong.

## v0.2.0 (2026-12-03)

Vista is easier to work in: it keeps what you're doing through refreshes, opens each project with what's wrong, and sorts, filters and links everything.

### Added

- Each project's panel has its own address, so it can be shared or reloaded, and opens with how long the project has been in its state, links to its logs, errors and activity, and what's wrong: failing outside checks, stopped or unhealthy containers, failing deploys and error lines.
- The Overview starts with a banner when a project is down or degraded, and the browser tab shows how many problems need attention, on every page.
- The Projects table shows how long each project has been in its state and when Lighthouse last deployed it, filters by state with a count on each, and sorts by any column. The container, traffic and log tables sort too.
- The Spark page shows each site's requests over the range, the share of server errors, and how many log lines Blackbox keeps for each service.
- The Logs page charts warning and error lines over the chosen range, and marks each line's level.
- The Sources page shows each source's version, which of Sonar's measurements work, and Blackbox's storage and lag.
- Pressing / jumps to the log search. Pages show their shape while they load.

### Fixed

- A refresh no longer wipes what you're typing, closes a log line or deploy you opened, or loses your place on the page; while you're doing any of those it waits.
- A refresh that fails keeps the page as it was and says when it was last updated, instead of replacing it with an error.
- The Sources page shows when each source last answered, not its slowest answer's time.
- A project's resource charts say when nothing was measured instead of drawing empty axes, and small values get readable steps.
- Cards fill their rows at every width, and the container table fits narrower screens.
- A link to the Overview, Projects, Spark or Sources page with a range, such as `#/spark?range=7d`, shows that range; before, the range picker showed it while the page showed the previous one.
- `vista health` works when `VISTA_ADDR` names a host, such as `127.0.0.1:3010`, and the server warns at startup when Lighthouse isn't connected, as it does for Sonar and Blackbox.
- `vista version`, `vista health` and `vista help` refuse arguments they don't take and show their usage, and `vista health` says what to check when nothing answers.

## v0.1.1 (2026-11-19)

### Added

- When a project was degraded by slow outside checks, Activity and Incidents say how long the slowest answer took and which part took longest: looking up the address, connecting, the TLS handshake, waiting for the site or reading the answer.

### Fixed

- The shaded band on the Spark page's host chart runs from the lowest to the highest one-minute average in each bucket, so a few seconds of a build no longer show as a nearly full CPU. Without those averages from Sonar, no band is drawn.

## v0.1.0 (2026-11-19)

Vista shows everything Sonar and Blackbox now serve, and the Overview is laid out as a server dashboard.

### Added

- The Overview has tiles for Spark's health and uptime, containers running, CPU, memory, disk and network with their trends; a CPU, memory and disk chart with deploys marked; the five containers using the most CPU, memory or network; server information, disk usage and network traffic; every container with its state, use against its limits, restarts and uptime; the load average and each core's use; and error counts per project with repeated errors grouped.
- Spark's state is Sonar's own, from its conditions, and each condition, such as a filling disk, is listed under what needs attention.
- The Spark page shows swap, load, disk and network over time, which of Sonar's measurements work, sparkdb's connections and database sizes, disk use per project, and traffic per site from Cloudflare.
- Each project shows since when it has been in its state, its outside checks, its containers, its CPU and memory over time, its data folder and databases, its traffic, its error counts, and the counters and checks the app itself reports.
- Activity lists each time a project was down or degraded, with the services and checks that weren't up, and charts error and warning lines per hour.
- Incidents lists every stretch a project was down or degraded in the last 30 days, with when it began and ended.
- The Projects table shows each project's error lines in the chosen range.
- A search box at the top of every page searches the logs.

### Changed

- Host measurements come from Sonar's detailed host answer instead of its public history.
- A project is shown as infrastructure when Sonar's group label says so; the built-in list covers projects without the label.
- The pages use line icons, and the Sources page no longer lists measurements as not served.

## v0.0.0 (2026-11-19)

The first version: a read-only dashboard over Sonar, Blackbox and Lighthouse, behind Cloudflare Access.

### Added

- The Overview shows what needs attention, project states, host CPU and memory with deploy markers, recent deploys, the newest error lines and log storage.
- The Projects page lists every project with its state, version, monitoring method, response time, uptime with coverage and 30-day history, and opens each project's details, recent errors and links to its logs and activity.
- The Spark page shows the server apart from the projects: its measurements, the infrastructure projects' states, log collection, and which measurements aren't collected yet.
- The Activity page puts deploys and log gaps on one timeline, filtered by project and kind, and opens each deploy's steps and the output of the step that failed.
- Deploys come from Lighthouse's records when Lighthouse is connected, and from the container swaps Sonar saw when it isn't. Each project shows its deploy state, version and releases, and a project whose deploys keep failing needs attention.
- The Logs page searches Blackbox by text, project, level, version and time, shows a line's fields and the lines around it, and links to any line.
- The Incidents page lists availability and the days each project was down or degraded.
- The Sources page shows where each piece of information comes from and how fresh it is.
- Vista shows only what its sources report, asking them only while a page is open. A source that stops answering keeps its last answer on screen marked stale, and live states become unknown instead of healthy.
- Every request except the health check needs a valid Cloudflare Access token; in production Vista won't start without the Access settings.
