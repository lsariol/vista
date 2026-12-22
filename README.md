# Vista

Vista is a private, read-only dashboard for Spark, the server Mobasity's projects run on, and for the projects themselves.

## Features

Pages are organized by what you want to find out, not by which service knows it.

**Monitor**

- **Overview** answers "is anything wrong?" on one screen: what needs attention now, what recovered in the last 24 hours, what changed, the server's resources, every project's state, and the errors that repeat most.
- **Projects** compares every project by state, version, uptime, response time, errors, memory and traffic, with sorting, a text filter and filters for type and health. Each project opens on a full page of its own: what's wrong with it, availability, incidents, containers and their use over time, storage, deploys with their steps, traffic, audience, errors and recent activity.
- **Infrastructure** covers the server every project shares: its conditions, CPU, memory, swap, load, disk and network over time, every container with its limits and restarts, databases, storage per project, and the services the others depend on.

**Investigate**

- **Activity** is one timeline of deploys, health changes and log gaps, with error and warning counts above it. Selecting a stretch of the chart opens the logs of that time.
- **Incidents** shows what's going on now, the history of the last 30 days, incidents that began together, and which projects were affected on which days.
- **Logs** searches what every container wrote, by text, project, service, level, version and time. A line opens to its fields and to the lines around it.

**Analyze**

- **Analytics** follows visitors and automated clients across the projects: traffic and failing endpoints, audience, journeys through the pages, single events, where sessions came from, including AI products, bots and AI agents with whether their identity was verified, sign-ins and security actions, and a comparison of the projects. What the services logged and Cloudflare's estimate at the edge are always shown apart and never added.
- Visitors' addresses appear only on a visitor's own page, never in a list, chart or link.

**Trust**

- **Data quality** says how far to believe the rest: whether Vista reaches each source, what each source reports about its own health, how fresh its data is, what's missing, and how full its storage is.

Throughout, a measured zero, a figure that's unknown, one that isn't collected, one left out by design, an estimate and an answer that's out of date each look different. Everything that can be looked into links to where that's done. Filters and time ranges are kept in the address, so any view can be bookmarked or shared and the browser's Back button works. Press / on any page to find a page, a project, a site or text in the logs.

Pages refresh by themselves, every 15 seconds for the server and projects, every 30 for Data quality and every 60 for Analytics, without moving the page or closing what you opened. The layout adapts to desktops, tablets and phones.

Vista collects and judges nothing itself: it shows what other services report. It reads [Sonar](https://github.com/lsariol/sonar) for states, uptime, the server and containers, [Blackbox](https://github.com/lsariol/blackbox) for logs and error counts, [Lighthouse](https://github.com/lsariol/lighthouse) for deploys and releases, and [Tide](https://github.com/lsariol/tide) for visitors, automated agents and traffic per site, through their read-only APIs, and only while a page is open. Without Lighthouse, it shows the container swaps Sonar saw instead; without Tide, the Analytics pages say it isn't connected. Data Tide doesn't collect, or didn't observe, is shown as not collected or unknown, never as zero. It has no controls: it can't deploy, restart, change settings or read secrets.

## Requirements

- Go 1.27.5
- Docker, to run the test stage or the container

## Getting started

Vista needs data to show. For a local run, `scripts/devsources` stands in for Sonar, Blackbox and Lighthouse on port 2599, and for Tide on port 2598, with made-up data. Start it in one terminal:

```bash
go run ./scripts/devsources
```

Then start Vista in another:

```bash
APP_ENV=dev \
VISTA_SONAR_URL=http://localhost:2599 VISTA_SONAR_TOKEN=dev \
VISTA_BLACKBOX_URL=http://localhost:2599 VISTA_BLACKBOX_TOKEN=dev \
VISTA_LIGHTHOUSE_URL=http://localhost:2599 VISTA_LIGHTHOUSE_TOKEN=dev \
VISTA_TIDE_URL=http://localhost:2598 VISTA_TIDE_TOKEN=dev \
go run ./cmd/vista serve
```

To see how Vista shows Tide in trouble, start the stand-in with `DEVSOURCES_TIDE` set to `partial` (a failing feed, a gap and a service label Tide couldn't use), `cloudflare` (Cloudflare's sources on, with sampled security events, and Sonar's project list failing), `noedge` (no edge estimates), `down` or `hold`.

Open <http://localhost:3010>. `go run ./cmd/vista health` exits 0 while it's up, and `go run ./cmd/vista help` lists the other commands.

With `APP_ENV=dev` and no Cloudflare Access settings, Vista lets every request through and logs a warning. With `APP_ENV=prod` it refuses to start without them. Without Access, Vista reads Tide only on the local machine (`localhost` or a loopback address), since Tide shows visitors' addresses.

## Configuration

Everything is read from the environment.

| Variable | Default | Meaning |
|---|---|---|
| `APP_ENV` | `prod` | `prod`, or `dev` for readable logs and an optional sign-in check |
| `VISTA_ADDR` | `:3010` | Address to listen on |
| `VISTA_VERSION` | `dev` | Version it reports |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `VISTA_ACCESS_TEAM` | | Cloudflare Access team name, the part before `.cloudflareaccess.com` |
| `VISTA_ACCESS_AUD` | | The Access application's audience tag |
| `VISTA_SONAR_URL` | | Sonar's API, such as `http://sonar-api:2500` |
| `VISTA_SONAR_TOKEN` | | Vista's bearer token for Sonar |
| `VISTA_BLACKBOX_URL` | | Blackbox's API, such as `http://blackbox-api:3190` |
| `VISTA_BLACKBOX_TOKEN` | | Vista's bearer token for Blackbox |
| `VISTA_LIGHTHOUSE_URL` | | Lighthouse's read-only API, such as `http://lighthouse-api:4000` |
| `VISTA_LIGHTHOUSE_TOKEN` | | Vista's bearer token for Lighthouse |
| `VISTA_TIDE_URL` | | Tide's API, such as `http://tide:4040` |
| `VISTA_TIDE_TOKEN` | | Vista's bearer token for Tide, with the `analytics:read`, `visitor:detail` and `status:read` scopes |

A source without its address and token is shown as not connected; Vista still starts. Vista reads Tide's schema version 2, which Tide v0.1.2 and later serve. With Tide v0.1.3 or later it also shows unverified agents on the Analytics overview, undeclared automation, what each site's request lines let Tide count, and what Tide's storage forecast rests on. With Tide v0.1.4 or later it shows the top failing endpoints, the 4xx and 5xx answers on every path, which sites are operational-only, and the project list Tide reads from Sonar, with the labels it couldn't use.

### Signing in

Vista is meant to sit behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/configure-apps/self-hosted-public-app/). Access signs the visitor in and forwards each request with a signed token. Vista checks that token's signature against the team's published keys, its issuer, its audience tag and its expiry on every request except `/healthz`, so a request that reaches it any other way is refused.

The Analytics pages show visitors' addresses, so the Access policy in front of Vista should admit administrators only. The browser never talks to Tide: Vista asks Tide for each view, sends only the parameters that view takes after checking them, and answers with `Cache-Control: no-store`.

### Analytics API

The pages read Tide through Vista's own read-only API. Each route takes the same query parameters as the Tide route it reads, checked before Tide is asked, and answers with Tide's envelope unchanged: `data`, `range`, `coverage` and `generated_at`.

| Vista | Tide | Parameters |
|---|---|---|
| `GET /api/v1/analytics/overview` | `/v1/overview` | `from`, `to`, `project`, `service`, `host`, `source`, `event`, `action`, `bucket` |
| `GET /api/v1/analytics/traffic` | `/v1/traffic` | overview's, plus `traffic`, `agent`, `category`, `verification` |
| `GET /api/v1/analytics/projects` | `/v1/projects` | `from`, `to` |
| `GET /api/v1/analytics/projects/{id}` | `/v1/projects/{id}` | `from`, `to`, `bucket` |
| `GET /api/v1/analytics/visitors` | `/v1/visitors` | overview's except `bucket`, plus `traffic`, `agent`, `category`, `verification`, `limit`, `cursor` |
| `GET /api/v1/analytics/visitors/{id}` | `/v1/visitors/{id}` | none; the only answer with addresses |
| `GET /api/v1/analytics/sessions` | `/v1/sessions` | `from`, `to`, `project`, `visitor`, `traffic`, `agent`, `limit`, `cursor` |
| `GET /api/v1/analytics/sessions/{id}` | `/v1/sessions/{id}` | none |
| `GET /api/v1/analytics/events` | `/v1/events` | visitors', plus `order`, `kind`, `visitor`, `session` |
| `GET /api/v1/analytics/referrals` | `/v1/referrals` | `from`, `to`, `project`, `host` |
| `GET /api/v1/analytics/transitions` | `/v1/transitions` | `from`, `to`, `project` |
| `GET /api/v1/analytics/security` | `/v1/security` | `from`, `to`, `project`, `host` |
| `GET /api/v1/analytics/agents` | `/v1/agents` | `from`, `to`, `project`, `host`, `category`, `verification`, `bucket` |
| `GET /api/v1/analytics/agents/{id}` | `/v1/agents/{id}` | `from`, `to`, `project`, `host`, `verification`, `bucket` |
| `GET /api/v1/analytics/hosts` | `/v1/hosts` | `from`, `to`, `project`, `host`, `bucket` |
| `GET /api/v1/analytics/catalog` | `/v1/catalog` | none |
| `GET /api/v1/analytics/status`, `sources`, `storage` | `/v1/status`, `/v1/sources`, `/v1/storage` | none |
| `GET /api/v1/analytics/health` | `/healthz`, `/readyz` | none |

`from` and `to` are RFC 3339 times at most 366 days apart; `bucket=hour` covers at most 31 days. `traffic` is `browser`, `automated`, `other` or `unknown`; `agent` is an agent ID from the catalog; `category` is a category ID or `ai`; `verification` is `verified`, `failed` or `unverified`. Errors are `{"error": "...", "code": "..."}`: `400` for a parameter Vista refuses, `404` when Tide has no such project, visitor or session, `503` with code `not_connected` when Tide isn't set up, `503` with `Retry-After` when Tide is busy or unavailable, and `502` when it can't be reached. A session's ID can change when a late event arrives: the page then looks for the visitor's session that covers the same time.

The Analytics pages use `hosts` to tell a project Tide has never read a request line for, whose origin figures are unknown rather than zero, from one whose sites are operational-only, whose audience figures are empty by design. Traffic per site, on each project's page and under Analytics › Traffic, doesn't go through this API: Vista reads Tide's `/v1/hosts` itself, one request for every host, kept for five minutes per range, and puts it in `GET /api/v1/overview`. It counts every request, including those the audience figures leave out, such as monitors, and it marks hours imported from earlier history.

## Development

```bash
go test -race ./...
docker build --target test .   # gofmt, vet and the tests, as before a deploy
```

The dashboard is plain HTML, CSS and JavaScript in `internal/web/static`, built into the binary; there is no build step. The files are served under `/assets/<build>/`, where the build is a hash of their content, and may be cached for a year; the page itself is never cached. Every answer carries the build in `X-Vista-Build`, so a page left open reloads itself after a deploy, or offers a reload button while it's being used. Every value from a source is put on the page as text, never as HTML, because log lines are untrusted.

The scripts in `internal/web/static` load in this order, each using the ones before it:

| File | What's in it |
|---|---|
| `ui.js` | Building blocks: elements, formats, tables, charts, addresses and reading the API |
| `app.js` | The frame: navigation, routing, refreshing, the time range and search |
| `analytics.js` | The Analytics pages, and the traffic and audience parts of a project's page |
| `pages.js` | Overview, Projects, Infrastructure, Activity, Incidents, Logs and Data quality |

| Folder | What's in it |
|---|---|
| `cmd/vista` | The binary: `serve`, `health`, `version`, `help` |
| `internal/access` | The Cloudflare Access check |
| `internal/config` | Settings, read once and checked |
| `internal/source` | Sonar, Blackbox, Lighthouse and Tide clients, and the cache that keeps a source's last answer |
| `internal/dashboard` | The sources' answers arranged for each page |
| `internal/web` | The HTTP server, Vista's JSON API and the pages |
| `scripts/devsources` | Made-up sources for local runs |

## Deployment

`docker-compose.yml` is written for [Lighthouse](https://github.com/lsariol/lighthouse), which deploys each version tag. It expects an external Docker network named `spark`, on which Sonar, Blackbox, Lighthouse and Tide answer, and reads its tokens and Access settings from the environment. The label `com.mobasity.analytics: operational-only` tells Tide that requests to Vista are its own use, not visitors, so they stay out of the audience figures. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

See [LICENSE](LICENSE).
