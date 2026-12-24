// Package upstream tells the instance admin how far this fork is behind usememos/memos (fork).
//
//   - GET /api/x/upstream returns the upstream releases newer than the release this fork is
//     based on (Base), and the published GitHub security advisories since then. Admins only.
//     Add ?refresh=1 to check again now instead of using the copy from the last few hours.
//
// When the fork is updated to a newer upstream release, change Base (and BaseDate) to it.
package upstream

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

const (
	// Base is the upstream release this fork's code is based on.
	Base = "26.11.1"
	// BaseDate is when Base was published; advisories published after it may apply.
	BaseDate = "2026-11-16T01:01:17Z"

	repo           = "usememos/memos"
	cacheFor       = 6 * time.Hour
	refreshEvery   = time.Minute
	maxBody        = 4 << 20
	requestTimeout = 15 * time.Second
)

// Release is an upstream release newer than Base.
type Release struct {
	Tag         string    `json:"tag"`
	Name        string    `json:"name"`
	PublishedAt time.Time `json:"publishedAt"`
	Prerelease  bool      `json:"prerelease"`
	URL         string    `json:"url"`
	// SecurityNotes are the lines of the release notes that look security related.
	SecurityNotes []string `json:"securityNotes"`
}

// Advisory is a published GitHub security advisory of the upstream repository.
type Advisory struct {
	ID          string    `json:"id"`
	CVE         string    `json:"cve"`
	Summary     string    `json:"summary"`
	Severity    string    `json:"severity"`
	PublishedAt time.Time `json:"publishedAt"`
	URL         string    `json:"url"`
	Patched     string    `json:"patched"`
}

// Report is what the admin sees.
type Report struct {
	Base       string     `json:"base"`
	Current    string     `json:"current"`
	CompareURL string     `json:"compareUrl"`
	Releases   []Release  `json:"releases"`
	Advisories []Advisory `json:"advisories"`
	CheckedAt  time.Time  `json:"checkedAt"`
	// Error is set when GitHub could not be reached; the rest is then the last good report.
	Error string `json:"error,omitempty"`
}

// Service serves the upstream report.
type Service struct {
	authenticator *auth.Authenticator
	version       string
	client        *http.Client
	api           string

	mu          sync.Mutex
	cached      *Report
	lastRefresh time.Time
}

// New returns the service; version is this build's version, shown next to Base.
func New(s *store.Store, secret, version string) *Service {
	return &Service{
		authenticator: auth.NewAuthenticator(s, secret),
		version:       version,
		client:        &http.Client{Timeout: requestTimeout},
		api:           "https://api.github.com",
	}
}

// WithAPI points the service at another GitHub API base URL; for tests.
func (s *Service) WithAPI(url string, client *http.Client) *Service {
	s.api = url
	s.client = client
	return s
}

// RegisterRoutes serves the report.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/x/upstream", httphandler.Func(s.get))
}

func (s *Service) get(w http.ResponseWriter, r *http.Request) error {
	// Bearer token only, like every fork endpoint (see server/protection).
	user, err := s.authenticator.AuthenticateToUser(r.Context(), r.Header.Get("Authorization"), "")
	if err != nil || user == nil {
		return &httphandler.Error{Code: http.StatusUnauthorized, Message: "authentication required"}
	}
	if user.Role != store.RoleAdmin {
		return &httphandler.Error{Code: http.StatusForbidden, Message: "only the admin can see upstream updates"}
	}
	report := s.report(r.Context(), r.URL.Query().Get("refresh") == "1")
	w.Header().Set("Cache-Control", "private, no-store")
	return httphandler.JSON(w, http.StatusOK, report)
}

func (s *Service) report(ctx context.Context, refresh bool) Report {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	fresh := s.cached != nil && now.Sub(s.cached.CheckedAt) < cacheFor
	// A forced refresh is allowed once a minute, so the button cannot hammer GitHub.
	if fresh && (!refresh || now.Sub(s.lastRefresh) < refreshEvery) {
		return *s.cached
	}
	s.lastRefresh = now
	report, err := s.fetch(ctx)
	if err != nil {
		if s.cached != nil {
			stale := *s.cached
			stale.Error = err.Error()
			return stale
		}
		return Report{Base: Base, Current: s.version, CompareURL: compareURL(""), Releases: []Release{}, Advisories: []Advisory{}, CheckedAt: now, Error: err.Error()}
	}
	report.Current = s.version
	s.cached = &report
	return report
}

var securityLine = regexp.MustCompile(`(?i)\b(security|vulnerab|cve-\d|ghsa-|xss|ssrf|csrf|injection|traversal|bypass|harden|privilege|leak|unauthori[sz]ed|auth\)|fix\(auth|fix\(oauth|rate ?limit|dos\b)`)

func (s *Service) fetch(ctx context.Context) (Report, error) {
	var releases []struct {
		TagName     string    `json:"tag_name"`
		Name        string    `json:"name"`
		PublishedAt time.Time `json:"published_at"`
		Prerelease  bool      `json:"prerelease"`
		Draft       bool      `json:"draft"`
		HTMLURL     string    `json:"html_url"`
		Body        string    `json:"body"`
	}
	if err := s.getJSON(ctx, fmt.Sprintf("%s/repos/%s/releases?per_page=30", s.api, repo), &releases); err != nil {
		return Report{}, err
	}
	since, _ := time.Parse(time.RFC3339, BaseDate)
	newer := []Release{}
	latestStable := ""
	for _, release := range releases {
		if release.Draft || release.TagName == "" || !newerThan(release.TagName, Base) {
			continue
		}
		notes := []string{}
		for _, line := range strings.Split(release.Body, "\n") {
			line = strings.TrimSpace(strings.TrimLeft(strings.TrimSpace(line), "-*"))
			if line != "" && securityLine.MatchString(line) && len(notes) < 20 {
				notes = append(notes, truncate(line, 240))
			}
		}
		newer = append(newer, Release{
			Tag: release.TagName, Name: release.Name, PublishedAt: release.PublishedAt,
			Prerelease: release.Prerelease, URL: release.HTMLURL, SecurityNotes: notes,
		})
		if !release.Prerelease && (latestStable == "" || newerThan(release.TagName, latestStable)) {
			latestStable = release.TagName
		}
	}
	sort.Slice(newer, func(i, j int) bool { return newer[i].PublishedAt.After(newer[j].PublishedAt) })

	var advisories []struct {
		GHSAID          string    `json:"ghsa_id"`
		CVEID           string    `json:"cve_id"`
		Summary         string    `json:"summary"`
		Severity        string    `json:"severity"`
		PublishedAt     time.Time `json:"published_at"`
		HTMLURL         string    `json:"html_url"`
		Vulnerabilities []struct {
			PatchedVersions string `json:"patched_versions"`
		} `json:"vulnerabilities"`
	}
	if err := s.getJSON(ctx, fmt.Sprintf("%s/repos/%s/security-advisories?state=published&per_page=50", s.api, repo), &advisories); err != nil {
		return Report{}, err
	}
	found := []Advisory{}
	for _, advisory := range advisories {
		if advisory.PublishedAt.Before(since) {
			continue
		}
		patched := []string{}
		for _, v := range advisory.Vulnerabilities {
			if v.PatchedVersions != "" {
				patched = append(patched, v.PatchedVersions)
			}
		}
		found = append(found, Advisory{
			ID: advisory.GHSAID, CVE: advisory.CVEID, Summary: truncate(advisory.Summary, 300), Severity: advisory.Severity,
			PublishedAt: advisory.PublishedAt, URL: advisory.HTMLURL, Patched: strings.Join(patched, ", "),
		})
	}
	return Report{
		Base: Base, CompareURL: compareURL(latestStable), Releases: newer, Advisories: found, CheckedAt: time.Now(),
	}, nil
}

func (s *Service) getJSON(ctx context.Context, url string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "memos-upstream-check")
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("GitHub could not be reached")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("GitHub answered %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, maxBody)).Decode(out)
}

func compareURL(to string) string {
	if to == "" {
		to = "main"
	}
	return fmt.Sprintf("https://github.com/%s/compare/%s...%s", repo, Base, to)
}

func truncate(text string, n int) string {
	runes := []rune(text)
	if len(runes) <= n {
		return text
	}
	return string(runes[:n]) + "…"
}

// newerThan compares calendar versions like 26.12.0 or 26.12.0-rc.2: numbers first, and a
// release before its own pre-releases.
func newerThan(a, b string) bool {
	pa, preA := splitVersion(a)
	pb, preB := splitVersion(b)
	for i := 0; i < 3; i++ {
		if pa[i] != pb[i] {
			return pa[i] > pb[i]
		}
	}
	switch {
	case preA == preB:
		return false
	case preA == "":
		return true
	case preB == "":
		return false
	default:
		return preA > preB
	}
}

func splitVersion(version string) ([3]int, string) {
	version = strings.TrimPrefix(version, "v")
	core, pre, _ := strings.Cut(version, "-")
	var parts [3]int
	for i, part := range strings.SplitN(core, ".", 3) {
		fmt.Sscanf(part, "%d", &parts[i])
	}
	return parts, pre
}
