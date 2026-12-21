# Vista

Vista is a private, read-only dashboard for Spark, the server Mobasity's projects run on, and for the projects themselves.

## Features

- See what needs attention first, in a banner and the browser tab's title: projects that are down or degraded, the server's own conditions such as a filling disk, failed deploys, projects whose deploys keep failing, log gaps, and sources that stopped answering or report problems of their own.
- Follow Spark apart from the projects: its state and conditions, CPU, memory, swap, load, disk and network over time, sparkdb's connections and database sizes, disk use per project, a summary of every site's traffic at Cloudflare's edge and at the origin, log volume per service, and the state of the services every project relies on.
- See every container with its state, health, restarts, CPU, memory against its limit, and network and disk traffic.
- Open any project in a panel with its own address, starting with what's wrong: failing checks, stopped or unhealthy containers, failing deploys and error lines.
- Sort and filter projects by state, how long they've been in it, version, last deploy, response time, uptime and errors.
- Check each project's outside checks, 30- and 90-day uptime with coverage, daily history, resource use over time, storage, traffic per site and error counts.
- Read deploys, health changes and log gaps on one timeline, with error and warning counts per hour, filtered by project, and open each deploy's steps and the output of the one that failed.
- See each project's deploy state, the version it runs and its releases.
- See error counts per project, repeated errors grouped together, and the newest error lines.
- Search the logs every container wrote, see warnings and errors charted over the range, open a line's fields, and read the lines around it. Press / on any page to find a page, a view, a project or text in the logs.
- Review availability, every incident in the last 30 days with when it began and ended and, for slow outside checks, where the slowest answer's time went, and the days each project was down or degraded.
- Follow visitors across the projects in the Analytics pages: requests by client (browsers, automated agents, other and unknown), and browser page views, visitors and sessions over time with the previous period for comparison, each session's path through the pages and its events in order, where visitors came from, including AI products, and how they move between projects, events and sign-in decisions with filters, the paths answering the most errors, and how complete and fresh the collected data is. Traffic shows the audience figures, or every site's operational traffic at the edge and at the origin with its trend; a site whose project keeps it out of the audience figures is marked operational. Each project's panel shows its visitors for the chosen range.
- See automated traffic by agent, category and operator, such as AI crawlers, search engines and assistants, with whether each agent's requests came from its operator's published addresses, and open any agent for the paths it fetched and its recent requests.
- Compare requests at the origin with Cloudflare's estimate at the edge, always shown apart: what each served, how requests were classified, and what was left out of the audience figures.
- Open any visitor from a list or session to see the addresses they were seen from, when, on which projects, and their sessions. Addresses appear only there, never in a list, chart or link.
- See where each piece of information comes from, its version, how fresh it is, and what each source reports about its own health. Pages refresh every 30 seconds, but never while you're typing or reading something you opened. A source that can't be read is shown as unknown, never as zero or healthy, and anything shown from a source's older answer is marked stale where it appears.

Vista collects and judges nothing itself: it shows what other services report. It reads [Sonar](https://github.com/lsariol/sonar) for states, uptime, the server and containers, [Blackbox](https://github.com/lsariol/blackbox) for logs and error counts, [Lighthouse](https://github.com/lsariol/lighthouse) for deploys and releases, and [Tide](https://github.com/lsariol/tide) for visitors, automated agents and traffic per site, through their read-only APIs, and only while a page is open. Without Lighthouse, it shows the container swaps Sonar saw instead; without Tide, the Analytics pages and the Spark page's traffic say it isn't connected. Data Tide doesn't collect, or didn't observe, is shown as not collected or unknown, never as zero. It has no controls: it can't deploy, restart, change settings or read secrets.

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

The Analytics pages read `hosts` to tell a project Tide has never read a request line for, whose origin figures are unknown rather than zero, and a project whose sites are operational-only, whose audience figures are empty by design. Operational traffic per site, under Analytics › Traffic and summarized on the Spark page, doesn't go through this API: Vista reads Tide's `/v1/hosts` itself, one request for every host, kept for five minutes per range, and puts it in `GET /api/v1/overview`. It counts every request, including those the audience figures leave out, such as monitors, and it marks hours imported from earlier history.

## Development

```bash
go test -race ./...
docker build --target test .   # gofmt, vet and the tests, as before a deploy
```

The dashboard is plain HTML, CSS and JavaScript in `internal/web/static`, built into the binary; there is no build step. The files are served under `/assets/<build>/`, where the build is a hash of their content, and may be cached for a year; the page itself is never cached. Every answer carries the build in `X-Vista-Build`, so a page left open reloads itself after a deploy, or offers a reload button while a form is being filled in or a panel is open. Every value from a source is put on the page as text, never as HTML, because log lines are untrusted.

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
