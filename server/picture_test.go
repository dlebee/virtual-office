package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDepartmentsHaveImages(t *testing.T) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg"/>`
	asked, answer := 0, svg
	site := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { asked++; _, _ = w.Write([]byte(answer)) }))
	defer site.Close()
	was := pictures.Transport
	pictures.Transport = site.Client().Transport
	defer func() { pictures.Transport = was }()

	folder := t.TempDir()
	write := func(name, text string) { ok(t, os.WriteFile(filepath.Join(folder, name), []byte(text), 0o600)) }
	load := func(image string) (*Config, error) {
		write("office.yaml", "company: X\nhallway_spots: [2]\nkeep_desks_days: 14\nchat_history: 100\nkeep_chats_days: 7\nshared_offices: { max: 0, desks: 4, spots: [] }\nteams:\n  - { name: Red, desks: 2, image: '"+image+"' }\n")
		return loadConfig(filepath.Join(folder, "office.yaml"))
	}
	write("red.svg", svg)
	write("page.png", "<html>")
	write("large.png", "\x89PNG\r\n\x1a\n"+strings.Repeat(" ", largestPicture))
	for _, bad := range []string{"missing.png", "page.png", "large.png", "../red.svg", "http://example.org/a.png", "file:///etc/passwd"} {
		if _, err := load(bad); err == nil {
			t.Errorf("%s should be refused", bad)
		}
	}
	get := func(config *Config) *httptest.ResponseRecorder {
		r, w := httptest.NewRequest("GET", config.Teams[0].Image, nil), httptest.NewRecorder()
		r.SetPathValue("id", "red")
		config.servePicture(w, r)
		return w
	}
	config, err := load("red.svg")
	ok(t, err)
	if w := get(config); w.Body.String() != svg || w.Header().Get("Content-Type") != "image/svg+xml" || !strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Errorf("the file: %d %v %s", w.Code, w.Header(), w.Body)
	}

	write("office.yaml", "company: X\nimage: red.svg\nkeep_desks_days: 14\nchat_history: 100\nkeep_chats_days: 7\n")
	config, err = loadConfig(filepath.Join(folder, "office.yaml"))
	ok(t, err)
	own := httptest.NewRecorder()
	config.picture.ServeHTTP(own, httptest.NewRequest("GET", config.Image, nil))
	if own.Body.String() != svg || !strings.HasPrefix(config.Image, "/api/image?") {
		t.Errorf("the office itself: %s %s", config.Image, own.Body)
	}

	config, err = load(site.URL + "/logo")
	ok(t, err)
	if strings.Contains(config.Teams[0].Image, site.URL) {
		t.Error("clients should ask the office, not the link")
	}
	answer = "<html>"
	if get(config).Code != http.StatusBadGateway || get(config).Code != http.StatusBadGateway || asked != 1 {
		t.Errorf("a page is no image, and it should not ask again at once: %d times", asked)
	}
	answer, config.Teams[0].picture.after = svg, time.Time{}
	if get(config).Body.String() != svg || get(config).Body.String() != svg || asked != 2 {
		t.Errorf("it should ask once more and keep it: %d times", asked)
	}
}
