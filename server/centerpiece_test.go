package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAnOfficeHasItsOwnCenterpiece(t *testing.T) {
	folder := t.TempDir()
	write := func(name, text string) { ok(t, os.WriteFile(filepath.Join(folder, name), []byte(text), 0o600)) }
	base, err := os.ReadFile("testdata/office.yaml")
	ok(t, err)
	load := func(models string) (*Config, error) {
		write("office.yaml", string(base)+"centerpiece: { hologram: true, models: ["+models+"] }\n")
		return loadConfig(filepath.Join(folder, "office.yaml"))
	}
	write("logo.glb", "glTF and so on")
	write("other.glb", "<html>")
	write("large.glb", "glTF"+strings.Repeat(" ", largestCenterpiece))
	for _, bad := range []string{"missing.glb", "other.glb", "large.glb", "../logo.glb", "office.yaml", "logo.glb, logo.glb, logo.glb, logo.glb, logo.glb"} {
		if _, err := load(bad); err == nil {
			t.Errorf("%s should be refused", bad)
		}
	}
	config, err := load("logo.glb")
	ok(t, err)
	var told struct {
		Centerpiece struct {
			Models   []string
			Hologram bool
		}
	}
	said, err := json.Marshal(config)
	ok(t, err)
	ok(t, json.Unmarshal(said, &told))
	if len(told.Centerpiece.Models) != 1 || !told.Centerpiece.Hologram || strings.Contains(string(said), "logo.glb") {
		t.Fatalf("clients are told %s", said)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/centerpiece/{n}", config.Centerpiece.serve)
	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}
	if w := get(told.Centerpiece.Models[0]); w.Code != 200 || w.Body.String() != "glTF and so on" {
		t.Errorf("got %d %q", w.Code, w.Body)
	}
	for _, path := range []string{"/api/centerpiece/1", "/api/centerpiece/-1", "/api/centerpiece/logo.glb"} {
		if w := get(path); w.Code != 404 {
			t.Errorf("%s gives %d", path, w.Code)
		}
	}
	(*Centerpiece)(nil).serve(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil)) // most offices have none
}
