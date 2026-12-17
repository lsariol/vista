package source

import (
	"context"
	"time"
)

// HostsRange is the range operational traffic covers for a page range: a day at least, since the edge counts by the hour.
func HostsRange(r string) string {
	if r == "1h" {
		return "24h"
	}
	return r
}

// HostsQuery is what Vista asks Tide's /v1/hosts for a page range at now: whole buckets, the current one last.
func HostsQuery(r string, now time.Time) TideQuery {
	d, ok := RangeDuration(HostsRange(r))
	if !ok {
		d = 24 * time.Hour
	}
	q := TideQuery{Bucket: "hour"}
	q.To = now.UTC().Truncate(time.Hour).Add(time.Hour)
	if d > 7*24*time.Hour {
		q.Bucket = "day"
		y, m, day := now.UTC().Date()
		q.To = time.Date(y, m, day+1, 0, 0, 0, 0, time.UTC)
	}
	q.From = q.To.Add(-d)
	return q
}

// tideHosts reads every host's operational traffic for a page range in one request.
func tideHosts(s *Set, r string) func(context.Context) (TideEnvelope[TideHosts], error) {
	return func(ctx context.Context) (TideEnvelope[TideHosts], error) {
		return TideGet[TideHosts](ctx, s, "/v1/hosts", HostsQuery(r, time.Now()))
	}
}
