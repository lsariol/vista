// Package config reads Vista's settings from the environment once and checks them.
package config

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"strings"
)

// Config is every setting Vista reads.
type Config struct {
	Env     string // "prod" or "dev"
	Addr    string // listen address
	Version string // the deployed release

	// Cloudflare Access team name and audience tag; both empty turns the check off, in dev only.
	AccessTeam string
	AccessAUD  string

	SonarURL        string
	SonarToken      string
	BlackboxURL     string
	BlackboxToken   string
	LighthouseURL   string
	LighthouseToken string

	// Tide's analytics API; without Access it may only be a local stand-in, since it shows visitors' addresses.
	TideURL   string
	TideToken string
}

// AccessEnabled reports whether requests must carry a Cloudflare Access token.
func (c Config) AccessEnabled() bool { return c.AccessTeam != "" || c.AccessAUD != "" }

var teamName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)

// Load reads the settings through getenv and refuses ones it can't use.
func Load(getenv func(string) string) (Config, error) {
	get := func(key, def string) string {
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return def
	}
	c := Config{
		Env:             get("APP_ENV", "prod"),
		Addr:            get("VISTA_ADDR", ":3010"),
		Version:         get("VISTA_VERSION", "dev"),
		AccessTeam:      strings.ToLower(get("VISTA_ACCESS_TEAM", "")),
		AccessAUD:       get("VISTA_ACCESS_AUD", ""),
		SonarURL:        strings.TrimRight(get("VISTA_SONAR_URL", ""), "/"),
		SonarToken:      get("VISTA_SONAR_TOKEN", ""),
		BlackboxURL:     strings.TrimRight(get("VISTA_BLACKBOX_URL", ""), "/"),
		BlackboxToken:   get("VISTA_BLACKBOX_TOKEN", ""),
		LighthouseURL:   strings.TrimRight(get("VISTA_LIGHTHOUSE_URL", ""), "/"),
		LighthouseToken: get("VISTA_LIGHTHOUSE_TOKEN", ""),
		TideURL:         strings.TrimRight(get("VISTA_TIDE_URL", ""), "/"),
		TideToken:       get("VISTA_TIDE_TOKEN", ""),
	}

	var problems []error
	if c.Env != "prod" && c.Env != "dev" {
		problems = append(problems, fmt.Errorf("APP_ENV is %q: set it to prod or dev", c.Env))
	}
	switch {
	case c.AccessTeam == "" && c.AccessAUD == "":
		if c.Env == "prod" {
			problems = append(problems, errors.New("Cloudflare Access isn't set: VISTA_ACCESS_TEAM and VISTA_ACCESS_AUD are required when APP_ENV=prod"))
		}
	case c.AccessTeam == "" || c.AccessAUD == "":
		problems = append(problems, errors.New("Cloudflare Access is half set: give both VISTA_ACCESS_TEAM and VISTA_ACCESS_AUD, or neither (dev only)"))
	case !teamName.MatchString(c.AccessTeam):
		problems = append(problems, fmt.Errorf("VISTA_ACCESS_TEAM is %q: give only the team name, the part before .cloudflareaccess.com", c.AccessTeam))
	}
	for _, u := range []struct{ key, value string }{
		{"VISTA_SONAR_URL", c.SonarURL},
		{"VISTA_BLACKBOX_URL", c.BlackboxURL},
		{"VISTA_LIGHTHOUSE_URL", c.LighthouseURL},
		{"VISTA_TIDE_URL", c.TideURL},
	} {
		if u.value == "" {
			continue
		}
		parsed, err := url.Parse(u.value)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			problems = append(problems, fmt.Errorf("%s is %q: give an address such as http://sonar-api:2500", u.key, u.value))
		}
	}
	if c.SonarToken != "" && c.SonarURL == "" {
		problems = append(problems, errors.New("VISTA_SONAR_TOKEN is set without VISTA_SONAR_URL"))
	}
	if c.BlackboxToken != "" && c.BlackboxURL == "" {
		problems = append(problems, errors.New("VISTA_BLACKBOX_TOKEN is set without VISTA_BLACKBOX_URL"))
	}
	if c.LighthouseToken != "" && c.LighthouseURL == "" {
		problems = append(problems, errors.New("VISTA_LIGHTHOUSE_TOKEN is set without VISTA_LIGHTHOUSE_URL"))
	}
	if c.TideToken != "" && c.TideURL == "" {
		problems = append(problems, errors.New("VISTA_TIDE_TOKEN is set without VISTA_TIDE_URL"))
	}
	if c.TideURL != "" && !c.AccessEnabled() && !isLoopback(c.TideURL) {
		problems = append(problems, fmt.Errorf("VISTA_TIDE_URL is %q while Cloudflare Access is off: without sign-in Vista only reads a local stand-in such as http://localhost:2598, since Tide shows visitors' addresses", c.TideURL))
	}
	if err := errors.Join(problems...); err != nil {
		return Config{}, fmt.Errorf("config: %w", err)
	}
	return c, nil
}

// isLoopback reports whether an address's host is this machine.
func isLoopback(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := u.Hostname()
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
