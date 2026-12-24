package upstream

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNewerThan(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"26.12.0", "26.11.1", true},
		{"26.11.1", "26.11.1", false},
		{"26.12.0-rc.2", "26.11.1", true},
		{"26.12.0", "26.12.0-rc.2", true},
		{"26.12.0-rc.1", "26.12.0", false},
		{"26.11.0", "26.11.1", false},
	}
	for _, c := range cases {
		if got := newerThan(c.a, c.b); got != c.want {
			t.Errorf("newerThan(%q, %q) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}

func TestFetchReport(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/usememos/memos/releases":
			_, _ = w.Write([]byte(`[
			  {"tag_name":"26.12.0-rc.2","published_at":"2026-12-20T00:00:00Z","prerelease":true,"body":"- fix(web): harden getSafeRedirectPath\n- feat: x"},
			  {"tag_name":"26.11.3","published_at":"2026-12-01T00:00:00Z","body":"- fix(auth): extract refresh token\n- fix(ui): spacing"},
			  {"tag_name":"26.11.1","published_at":"2026-11-16T00:00:00Z","body":"old"}
			]`))
		case "/repos/usememos/memos/security-advisories":
			_, _ = w.Write([]byte(`[
			  {"ghsa_id":"GHSA-new","cve_id":"CVE-2026-1","summary":"XSS","severity":"high","published_at":"2026-12-02T00:00:00Z","vulnerabilities":[{"patched_versions":">= 26.11.3"}]},
			  {"ghsa_id":"GHSA-old","summary":"old","severity":"low","published_at":"2025-01-01T00:00:00Z"}
			]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	s := (&Service{}).WithAPI(server.URL, server.Client())
	report, err := s.fetch(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(report.Releases) != 2 || report.Releases[0].Tag != "26.12.0-rc.2" {
		t.Fatalf("releases: %+v", report.Releases)
	}
	if len(report.Releases[1].SecurityNotes) != 1 || report.Releases[1].SecurityNotes[0] != "fix(auth): extract refresh token" {
		t.Fatalf("security notes: %+v", report.Releases[1].SecurityNotes)
	}
	if len(report.Advisories) != 1 || report.Advisories[0].ID != "GHSA-new" || report.Advisories[0].Patched != ">= 26.11.3" {
		t.Fatalf("advisories: %+v", report.Advisories)
	}
	if report.CompareURL != "https://github.com/usememos/memos/compare/26.11.1...26.11.3" {
		t.Fatalf("compare: %s", report.CompareURL)
	}
}
