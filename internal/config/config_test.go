package config

import (
	"strings"
	"testing"
)

// env is getenv over a map.
func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

// TestProdNeedsAccess refuses prod without the Access settings.
func TestProdNeedsAccess(t *testing.T) {
	_, err := Load(env(map[string]string{"APP_ENV": "prod"}))
	if err == nil || !strings.Contains(err.Error(), "VISTA_ACCESS_TEAM and VISTA_ACCESS_AUD are required") {
		t.Fatalf("got %v", err)
	}
	// An unset APP_ENV is prod.
	if _, err := Load(env(nil)); err == nil {
		t.Fatal("an empty environment was accepted")
	}
}

// TestDevMayRunWithoutAccess allows dev without the Access settings.
func TestDevMayRunWithoutAccess(t *testing.T) {
	c, err := Load(env(map[string]string{"APP_ENV": "dev"}))
	if err != nil {
		t.Fatal(err)
	}
	if c.AccessEnabled() || c.Addr != ":3010" || c.Version != "dev" {
		t.Errorf("%+v", c)
	}
}

// TestFullConfig reads every setting.
func TestFullConfig(t *testing.T) {
	c, err := Load(env(map[string]string{
		"APP_ENV": "prod", "VISTA_ACCESS_TEAM": "Mobasity", "VISTA_ACCESS_AUD": "abc",
		"VISTA_SONAR_URL": "http://sonar-api:2500/", "VISTA_SONAR_TOKEN": "t",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !c.AccessEnabled() || c.AccessTeam != "mobasity" || c.SonarURL != "http://sonar-api:2500" {
		t.Errorf("%+v", c)
	}
}

// TestRefusals refuses each kind of unusable setting.
func TestRefusals(t *testing.T) {
	cases := map[string]map[string]string{
		"half access":    {"APP_ENV": "dev", "VISTA_ACCESS_TEAM": "team"},
		"team as domain": {"APP_ENV": "dev", "VISTA_ACCESS_TEAM": "team.cloudflareaccess.com", "VISTA_ACCESS_AUD": "a"},
		"bad env":        {"APP_ENV": "staging"},
		"bad url":        {"APP_ENV": "dev", "VISTA_SONAR_URL": "sonar-api:2500"},
		"token, no url":  {"APP_ENV": "dev", "VISTA_BLACKBOX_TOKEN": "t"},
	}
	for name, m := range cases {
		if _, err := Load(env(m)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

// TestTide reads Tide's settings, and without Access accepts only a local stand-in.
func TestTide(t *testing.T) {
	c, err := Load(env(map[string]string{
		"APP_ENV": "prod", "VISTA_ACCESS_TEAM": "team", "VISTA_ACCESS_AUD": "a",
		"VISTA_TIDE_URL": "http://tide:4040/", "VISTA_TIDE_TOKEN": "t",
	}))
	if err != nil || c.TideURL != "http://tide:4040" || c.TideToken != "t" {
		t.Fatalf("%+v %v", c, err)
	}
	for _, local := range []string{"http://localhost:2598", "http://127.0.0.1:2598", "http://[::1]:2598"} {
		if _, err := Load(env(map[string]string{"APP_ENV": "dev", "VISTA_TIDE_URL": local, "VISTA_TIDE_TOKEN": "t"})); err != nil {
			t.Errorf("%s refused without Access: %v", local, err)
		}
	}
	for name, m := range map[string]map[string]string{
		"live tide without access": {"APP_ENV": "dev", "VISTA_TIDE_URL": "http://tide:4040", "VISTA_TIDE_TOKEN": "t"},
		"lookalike host":           {"APP_ENV": "dev", "VISTA_TIDE_URL": "http://localhost.example.com:4040"},
		"token, no url":            {"APP_ENV": "dev", "VISTA_TIDE_TOKEN": "t"},
		"bad url":                  {"APP_ENV": "dev", "VISTA_TIDE_URL": "tide:4040"},
	} {
		if _, err := Load(env(m)); err == nil {
			t.Errorf("%s: accepted", name)
		} else if strings.Contains(err.Error(), "\"t\"") {
			t.Errorf("%s: the error shows the token: %v", name, err)
		}
	}
}
