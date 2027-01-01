package main

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var validPage = regexp.MustCompile(`^[a-z0-9-]+$`)

// serveSite shows the web pages of an office, such as what it is and its privacy policy, which Google wants to see. The
// folder has index.html for /, and privacy.html for /privacy. There is no client among them: that is an app.
func serveSite(folder string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page := r.PathValue("page")
		if page == "" {
			page = "index"
		} else if name, ok := strings.CutSuffix(page, ".html"); ok { // Google looks for a file of this name to see whose address it is
			page = name
		}
		if !validPage.MatchString(page) {
			http.NotFound(w, r)
			return
		}
		data, err := os.ReadFile(filepath.Join(folder, page+".html"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		_, _ = w.Write(data)
	}
}
