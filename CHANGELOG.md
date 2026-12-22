# Changelog

## v0.6.1 (2026-12-21)

### Changed

- Vista logs through blackboxlog v0.1.1. Its log lines are the same as before.

## v0.6.0 (2026-12-21)

A new design and a new structure. Pages are organized by what you want to find out instead of by the service that knows it, projects have full pages of their own, and nearly everything links to the next thing to look at.

### Breaking

- `GET /api/v1/overview` no longer has `recent_errors`. Newest error lines come from `GET /api/v1/logs?level=error`.
- Fields no page reads are gone: a project's `last_deploy`, `host.deploy_source` and a deploy's `trigger` from `GET /api/v1/overview`, and a day's `observed_minutes` from `GET /api/v1/incidents`.

### Added

- Each project has a full page at its own address, with its problems, availability, incidents, containers, storage, deploys, traffic, audience, errors and activity on it. It replaces the side panel and its tabs.
- The Overview fits what matters on one desktop screen: what needs attention, what recovered in the last 24 hours, what changed, the server's resources and every project's state.
- Infrastructure brings together the server's conditions, resources, containers, databases, storage and the services every project depends on.
- Incidents that began within two minutes of each other are shown together, and those still going on apart from those that ended.
- Data quality combines Sources and Analytics' Collection: whether each source is reached, what it reports about its own health, its freshness, gaps and storage, and what every page is missing because of it.
- Selecting a stretch of the error chart opens the logs of that time, and logs can be filtered by service and read oldest first.
- Events can be narrowed to client errors, server errors or both, and to a path or part of one. Tide has no such filters, so Vista looks through 500 events at a time and says how far back it got and whether there are more.
- Events marks the requests Tide leaves out of the audience figures, such as monitor checks, which its list includes.
- Every filter and time range is in the address, and Back restores the scroll position.
- `GET /api/v1/overview` lists each project's services with their addresses and analytics policy (`services`), the Tide project that counts it and the projects it shares that with (`tide`), and what recovered in the last 24 hours (`recovered`). Incidents carry `ongoing`, `over` and `group`.

### Fixed

- Filtering the Projects table no longer opens or keeps a project's panel over the results.
- A failed deploy needs attention only until a later one succeeds; after that it's listed as recovered. Failures in a row are one entry, not one each.
- Trouble counts as recovered only once Sonar reported the project operational again. A project that went from degraded to down, or that Sonar lost sight of, isn't listed as recovered.
- Incidents says which projects' current state is unknown instead of that none is down.
- Activity shows its counts of deploys, health changes and log gaps as unknown, not zero, when the sources that know can't be read.
- A request that's never answered no longer stops a page from refreshing: Vista gives up on it after 45 seconds and tries again.
- Analytics › Overview shows the visitors, sessions and page views of a project without client information as unknown, not zero.
- A site is attributed to a project by the labels of the project's own services. When Tide counts several projects as one and no label says which owns a site, all of them are named instead of the first.
- Choosing a project whose sites are all operational-only, or that Tide can't measure at the origin, shows the reason on every Analytics view instead of zeros.
- Traffic's totals are Tide's own counts for the range, so they agree with the other pages.
- An agent never seen shows "Never" instead of a date in year 1.
- A project's page says whether a source can't be read or knows nothing about the project, instead of offering both.
- Source calls cancelled because someone left the page are logged at `DEBUG`, not as failures.

### Changed

- The look is new: neutral dark colors, sections separated by space and thin lines instead of cards, and compact tables. States have a shape as well as a color.
- The sidebar has four groups: Monitor, Investigate, Analyze and Trust. Analytics' views open under it instead of as tabs.
- Spark is now Infrastructure, and Sources is now Data quality. The old addresses, Collection's and those of the Analytics project pages lead to the new ones.
- Analytics' project pages are part of each project's own page.
- Pages refresh in place every 15 seconds (Analytics every 60, Data quality every 30), replacing only what changed and leaving alone what's being used. The refresh button is gone; if Vista can't be reached the page says so, keeps its data and tries again.

## v0.5.1 (2026-12-21)

What Tide v0.1.4 adds: errors per path, hostnames kept out of the audience figures, and the project list Tide reads from Sonar.

### Added

- Analytics › Traffic and each project's Analytics page list the top failing endpoints: the paths with the most server errors, then client errors, with both counts and the requests beside each.
- Every list of paths shows how many of its requests were answered with a client error (4xx) or a server error (5xx). With a Tide older than v0.1.4 these counts show as unknown, not zero.
- A site whose project marks it operational-only is labelled so on the Spark page's traffic, in the project panel and on Analytics › Traffic › Operational. A project whose sites are all operational-only shows its audience figures as left out by design rather than as zero; a project with both kinds keeps its audience figures and names its operational-only sites.
- Collection lists the project list Tide reads from Sonar, with its state, any error and the service labels Tide couldn't use. Among what needs attention, those labels read as project metadata warnings.
- A project's Analytics page says whether Tide knows it from its settings, from Sonar's labels or from its log lines.

### Changed

- A source's error in Collection is shown whenever Tide reports one, since Tide clears it once the source answers again.
- Requests excluded because their site is operational-only are named so, instead of "configured hosts".
- A project's other names leave out its ID, which a project Tide made from Sonar's labels also has as its alias.
- Vista's own service carries `com.mobasity.analytics: operational-only`, so its use stays out of the audience figures.

## v0.5.0 (2026-12-21)

A redesign of every page around what needs attention, and the corrections Tide v0.1.3 makes to its analytics.

### Added

- A sidebar groups the pages into Operations (Overview, Projects, Spark, Activity, Incidents) and Investigation (Analytics, Logs, Sources), with Spark's state at its top. The top bar shows where you are, whether every source is answering, and a search that finds pages, Analytics views, projects and text in the logs.
- The Overview opens with one line on Spark's health, then six figures, the host's resources over the range, the containers using the most CPU, memory or network, the latest events, what needs attention and the most repeated errors. The containers table shows problems and the busiest first, eight at a time.
- A project's panel has tabs for its overview, resources, deployments, logs and traffic, each loaded when it's opened.
- Activity counts deploys, health changes, error lines and log gaps, and filters its timeline by kind as well as project, a page at a time.
- Incidents says which projects are down or degraded now, charts the projects in trouble each day over 90 days, ranks the most affected, and filters the history by project and state.
- Logs shows the error and warning counts, open streams and storage above the explorer, with the level as a single control and a link that clears the filters.
- Sources describes what each source gives Vista, its version and how fresh it is.
- Sources tells whether Vista can reach each source apart from what the source reports about its own health in its latest answer: Sonar's collectors and configuration warnings, and Blackbox's and Tide's own warnings. Lighthouse reports nothing about itself, and Sources says so. Tide's warnings now also appear among what needs attention.
- A card, figure or panel tab shown from a source's older answer is marked stale where it's shown, with the time of that answer.
- Analytics › Traffic shows the audience figures or every site's operational traffic, and the audience figures at the edge and the origin together or either alone.
- With Tide v0.1.3: unverified agents on the Analytics overview from Tide's own count, sessions and requests marked as undeclared automation (probed for files, or too fast for a person), a project whose request lines carry no client information shown with its browser figures unknown, a site that writes no lines Tide can count shown as not instrumented, and what Tide's storage forecast rests on.

### Fixed

- The previous period, when Tide has no figures for it, reads "not measured then" instead of "no prior period".
- A source's last error in Collection is shown as current only while it's failing, or failed after its last success.
- Cloudflare's sources are named by their label, such as the zone's name, instead of their ID.
- Acquisition counts sessions: other sites, Spark's own sites and direct or unknown add up to the sessions started. Audience lists say a visitor can count in more than one row.
- A project whose containers aren't running shows its memory as not measured, not as zero.
- The error chart keeps the hour the range starts in, and a chart built before its page was shown is drawn once it appears.
- Sources shows the version Tide reports in its own status.
- While Sonar isn't answering, Incidents says which projects are down or degraded now is unknown, instead of counting its last answer as current.
- The error chart's first bar says it counts from the start of the range, since only part of that hour or day is in it.
- When Vista can't read its own overview, the top bar and the sidebar say the sources' state is unknown instead of keeping the last one.
- Tide's message while it's on hold no longer names Tide twice.
- Charts that a refresh or another page replaced are freed, so a page left open no longer keeps growing in memory.
- Sources no longer says it shows the last answer of a source that hasn't answered yet.

### Changed

- Every page follows one layout: a heading with its controls, figures, then panels. States are shown as labelled badges, and problems, partial data and missing sources as banners.
- Chart colors were chosen so every chart's series stay distinct for color-blind readers, and each Analytics measure keeps its color on every chart.
- The server's load, disk, network and database cards moved from the Overview to the Spark page. The table of traffic per site moved to Analytics › Traffic, with a summary on the Spark page.
- Analytics' range and project menus sit beside its heading, with the views as tabs below it.
- The Analytics overview no longer reads Tide's agents a second time for the unverified count.
- Vista is built with Go 1.27.5, for its security fixes.
- Blackbox's own warnings are listed from its latest answer only; while it isn't answering, what needs attention says that instead.

## v0.4.1 (2026-12-18)

Vista no longer runs outdated scripts after an update, and says more plainly what each figure is: a reading now or over the range, at Cloudflare's edge or at the origin, unknown or zero.

### Fixed

- The page's scripts and style sheet are served under a hash of their content, so neither a browser nor Cloudflare can keep an old copy after an update. A page left open reloads itself once the new version answers, or shows a reload button while a form is being filled in or a project's panel is open.
- A project's panel lists its newest error lines again, instead of `[object HTMLDivElement]`, and an empty log search no longer shows `null`.
- Projects whose sites Tide has never logged at the origin show their origin figures as unknown in Analytics, not as zero, beside Cloudflare's estimate at the edge. A project's panel no longer asks Tide about a project Tide doesn't count, which failed on every opening, and its visitors cover the same window as its traffic.
- The Overview's automated summary lists all four verification results: verified, failed, unverified and unidentified.
- The latest server reading is the same whichever range is chosen.
- Chosen dates are checked as they're entered, and dates in the address that can't be used say so instead of quietly showing the last 7 days.
- The Kind and Order menus in Events and security apply at once, like every other menu.
- Time axes name months on long ranges instead of weekdays, the storage chart labels its days, and small charts step in whole numbers.
- Every row that opens a project can be reached and opened with the keyboard, the Tab key stays inside an open panel, and closing it returns to the row. The sidebar's links keep their names when their labels are hidden on a phone.

### Changed

- The Overview's tiles and network card say their large figure is the latest reading and their line covers the last hour.
- Errors and bytes on the Spark page's traffic per site are labelled as the edge's, and server errors in Analytics as the origin's. An edge card on a filtered view says which clients it covers, and a project's panel says how many edge requests were imported from earlier history.
- A project's panel gives CPU as a share of all the server's cores, like the containers table.
- Network and disk rates show their direction, a container without a memory limit says so, disk use per project includes its containers, and a project's storage lists images and containers apart.
- A version Sonar doesn't know shows the one Lighthouse deployed, marked as such.
- The top bar's range menu is hidden on Logs, Incidents and Sources, where it changed nothing.
- `GET /api/v1/analytics/hosts` passes on Tide's traffic per host, with the same checks as the other Analytics routes.

## v0.4.0 (2026-12-17)

Vista reads Tide v0.1.2, which tells browsers from automated agents and now provides every site's traffic. Tide is Vista's only source of HTTP traffic: Vista no longer reads traffic or application reports from Sonar.

### Added

- An Automated view: automated requests by agent, category and operator, such as AI crawlers, search engines and assistants, with how many came from the operator's published addresses (verified), how many claimed a name from elsewhere (failed verification), and bots Tide doesn't know. Each agent has a page with the paths it fetched, its answers, its trend and its recent requests, and the view lists what Tide recognizes.
- A Traffic view: requests at the origin over time, by client, method, status and route, how each request was classified, what was excluded from the audience figures, response times and bytes.
- Cloudflare's estimate at the edge, on the Overview, Traffic, Automated and project views: estimated requests, cached answers, bytes, clients, agents and paths, always shown apart from the origin's counts.
- Sessions that arrived from AI products such as ChatGPT or Perplexity, on the Overview and in Acquisition.
- Journeys, Audience, Traffic and Events filter by client, and Traffic and Events by agent and verification.
- Collection shows how late each source is apart from how long it has been quiet, sources catching up or reading their history, and the address lists verification checks against.

### Changed

- Page views, visitors and sessions count browsers only, and say so. Page views from clients Tide couldn't classify are counted apart, and the Audience view lists browser visitors unless another client is chosen.
- Traffic per site on the Spark page and in each project's panel comes from Tide: every request at Cloudflare's edge and at the origin, side by side and never added together, with excluded and imported requests marked. Hosts are matched to Vista's projects by Tide's project names, and hosts no project lists are shown too. Time without edge figures is a gap in the trend, not zero.
- Charts no longer draw the part of a bucket that starts before the range outside the plot.

### Breaking

- Vista reads Tide's schema version 2, served by Tide v0.1.2 and later, and refuses earlier versions.
- Vista no longer reads Sonar's `/v1/monitor/traffic` or `/v1/monitor/apps`. The counters and checks applications reported are no longer shown, and the Sources page no longer lists Applications.
- The Overview API's `traffic` is Tide's traffic per host, and `traffic_range` and `traffic_bucket_seconds` are gone. A project's `app` is gone.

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
