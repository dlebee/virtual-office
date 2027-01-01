package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSite(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "site")
	if err := os.Mkdir(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{"site/index.html": "home", "site/privacy.html": "privacy", "site/google12ab.html": "mine", "secret.html": "secret", "site/.env": "secret"} {
		if err := os.WriteFile(filepath.Join(folder, "..", name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("OFFICE_SITE", folder)
	mux := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"gluwa.com"}, nil).site.Config.Handler // with every other route
	for path, want := range map[string]string{"/": "home", "/privacy": "privacy", "/google12ab.html": "mine", "/nothing": "", "/%2e%2e%2fsecret": "", "/%2e%2e%2fsecret.html": "", "/.env": "", "/a/b": ""} {
		answer := httptest.NewRecorder()
		mux.ServeHTTP(answer, httptest.NewRequest("GET", path, nil))
		if want == "" && answer.Code == http.StatusOK || want != "" && answer.Body.String() != want {
			t.Errorf("%s: %d %q, want %q", path, answer.Code, answer.Body, want)
		}
	}
}
