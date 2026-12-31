package main

import (
	"crypto/sha256"
	"encoding/base64"
	"html"
	"io"
	"net/http"
	"strings"
)

// appScheme starts the links that open the app. The desktop app registers the same one.
const appScheme = "office"

// The only page of the server itself, for the browser. It uses nothing from elsewhere.

const pageStyle = `body{font:17px/1.5 system-ui,sans-serif;background:#faf7f0;color:#1b2a41;max-width:480px;margin:12vh auto;padding:0 20px}
h1{font-size:26px}a.gold{display:inline-block;padding:10px 20px;border-radius:99px;background:#e0a93b;color:inherit;text-decoration:none;font-weight:600}`

// The secret of an invitation is behind the #, which browsers do not send to us. This only passes it on to the app.
const joinScript = `const [, server, id] = /^(.*)\/join\/([\w-]+)$/.exec(location.href.split(/[?#]/)[0]) ?? []
const secret = location.hash.slice(1)
document.getElementById('where').textContent = location.host
if (id && /^[\w-]{20,}$/.test(secret)) document.getElementById('open').href = '` + appScheme + `://join/' + id + '?server=' + encodeURIComponent(server) + '#' + secret
else document.getElementById('all').textContent = 'This link is not complete. Copy all of it, or ask for a new one.'`

func hashSource(text string) string {
	hash := sha256.Sum256([]byte(text))
	return "'sha256-" + base64.StdEncoding.EncodeToString(hash[:]) + "'"
}

// serveJoin is the same for every invitation, also for those that do not exist.
func serveJoin(download string) http.HandlerFunc {
	get := "You need the app for it. Whoever invited you can tell you where to get it."
	if strings.HasPrefix(download, "https://") {
		get = `No app yet? <a href="` + html.EscapeString(download) + `">Get it here</a>, then come back to this page.`
	}
	page := `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>You are invited</title><style>` + pageStyle + `</style>
<h1>You are invited to an office</h1><div id="all"><p>The office is at <b id="where"></b>. You also need the code that you were told.</p>
<p><a id="open" class="gold">Open the app</a></p><p>` + get + `</p><p>Or copy the address of this page into the app, where it asks for the server.</p></div>
<script>` + joinScript + `</script></html>`
	policy := "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src " + hashSource(pageStyle) + "; script-src " + hashSource(joinScript)
	return func(w http.ResponseWriter, _ *http.Request) {
		header := w.Header()
		header.Set("Content-Security-Policy", policy)
		header.Set("Content-Type", "text/html; charset=utf-8")
		header.Set("Referrer-Policy", "no-referrer")
		header.Set("X-Content-Type-Options", "nosniff")
		_, _ = io.WriteString(w, page)
	}
}
