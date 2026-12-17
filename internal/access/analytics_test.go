package access

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/lsariol/vista/internal/config"
	"github.com/lsariol/vista/internal/source"
	"github.com/lsariol/vista/internal/web"
)

// TestVisitorDetailNeedsSignIn puts the sign-in check in front of Vista's real handler: a visitor's
// address is served only with a valid token, and Tide isn't even asked without one.
func TestVisitorDetailNeedsSignIn(t *testing.T) {
	raw, err := os.ReadFile("../source/testdata/tide/v1/visitor.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Body json.RawMessage `json:"body"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	asked := 0
	tide := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		w.Write(fx.Body)
	}))
	defer tide.Close()

	f := newFixture(t)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	cfg := config.Config{Env: "prod", TideURL: tide.URL, TideToken: "tide-token-for-tests-0123456789abcdef"}
	h := f.v.Middleware(log, map[string]bool{"/healthz": true}, web.New(source.NewSet(cfg, log), log, "v"))
	const path = "/api/v1/analytics/visitors/307e7f1b1c824354f6883bd4bb2feded"
	do := func(token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if token != "" {
			req.Header.Set(HeaderName, token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	expired := f.claims()
	expired["exp"] = f.now.Add(-time.Hour).Unix()
	otherApp := f.claims()
	otherApp["aud"] = "another-app"
	for name, token := range map[string]string{
		"no token":  "",
		"not a JWT": "x.y.z",
		"expired":   f.token(t, goodHeader, expired),
		"other app": f.token(t, goodHeader, otherApp),
	} {
		rec := do(token)
		if rec.Code != http.StatusForbidden || strings.Contains(rec.Body.String(), "203.0.113.7") || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s: %d %s", name, rec.Code, rec.Body)
		}
	}
	if asked != 0 {
		t.Errorf("Tide was asked %d times without a valid sign-in", asked)
	}

	rec := do(f.token(t, goodHeader, f.claims()))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ip":"203.0.113.7"`) || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("signed in: %d %v %s", rec.Code, rec.Header(), rec.Body)
	}
}
