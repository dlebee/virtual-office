//go:build drive && !linux

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Only in the app of the tests: runs their code in a page, and keeps notifications instead of showing them.
const driver = `
(async () => {
  for (;;) {
    try {
      const { id, code } = await (await fetch('/drive/next')).json();
      new Function('return (async () => {' + code + '})()')()
        .then((value) => ({ value: value ?? null }), (error) => ({ error: String(error) }))
        .then((answer) => fetch('/drive/answer?id=' + id, { method: 'POST', body: JSON.stringify(answer) }));
    } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
})();
`

type job struct {
	ID     int    `json:"id"`
	Code   string `json:"code"`
	answer chan []byte
}

var jobs struct {
	sync.Mutex
	all   []*job
	pages map[string]chan *job
}

func jobsOf(host string) chan *job {
	jobs.Lock()
	defer jobs.Unlock()
	if jobs.pages == nil {
		jobs.pages = map[string]chan *job{}
	}
	if jobs.pages[host] == nil {
		jobs.pages[host] = make(chan *job, 100)
	}
	return jobs.pages[host]
}

func driven(w http.ResponseWriter, r *http.Request) bool {
	switch r.URL.Path {
	case "/drive/next":
		select {
		case j := <-jobsOf(r.Host):
			_ = json.NewEncoder(w).Encode(j)
		case <-r.Context().Done():
		}
	case "/drive/answer":
		answer, _ := io.ReadAll(r.Body)
		id, _ := strconv.Atoi(r.URL.Query().Get("id"))
		jobs.Lock()
		jobs.all[id].answer <- answer
		jobs.Unlock()
	default:
		return false
	}
	return true
}

type notifier struct {
	sync.Mutex
	shown   []map[string]any
	clicked func(office int, channel string)
}

// browser keeps the address instead of opening it.
var opened atomic.Value

func browser(*application.App) func(string) error {
	return func(address string) error { opened.Store(address); return nil }
}

func showMeet(app *application.App, _ *application.WebviewWindow) (func(string, string, func()) error, func(), func(string)) {
	open := browser(app)
	return func(address, _ string, _ func()) error { return open(address) }, nil, func(string) {}
}

// The rail does not run code from outside, but for the tests it has to.
func init() {
	evalInRail = " 'unsafe-eval'"
	opened.Store("")
}

func newNotifier(clicked func(office int, channel string)) *notifier {
	return &notifier{clicked: clicked, shown: []map[string]any{}}
}

func (n *notifier) services() []application.Service { return nil }

func (n *notifier) notify(o *office, title, body, channel string) {
	n.Lock()
	defer n.Unlock()
	n.shown = append(n.shown, map[string]any{"office": o.ID, "title": title, "body": body, "channel": channel})
}

func drive(s *offices, n *notifier, window *application.WebviewWindow) {
	http.HandleFunc("/run", func(w http.ResponseWriter, r *http.Request) {
		code, _ := io.ReadAll(r.Body)
		host := pageHost
		if id := r.URL.Query().Get("office"); id != "" {
			host += ":" + id
		}
		j := &job{Code: string(code), answer: make(chan []byte, 1)}
		jobs.Lock()
		j.ID = len(jobs.all)
		jobs.all = append(jobs.all, j)
		jobs.Unlock()
		jobsOf(host) <- j
		select {
		case answer := <-j.answer:
			_, _ = w.Write(answer)
		case <-r.Context().Done():
		}
	})
	http.HandleFunc("/notifications", func(w http.ResponseWriter, r *http.Request) {
		n.Lock()
		defer n.Unlock()
		_ = json.NewEncoder(w).Encode(n.shown)
	})
	http.HandleFunc("/opened", func(w http.ResponseWriter, _ *http.Request) { _, _ = fmt.Fprint(w, opened.Swap("")) })
	http.HandleFunc("/click", func(_ http.ResponseWriter, r *http.Request) {
		id, _ := strconv.Atoi(r.URL.Query().Get("office"))
		n.clicked(id, r.URL.Query().Get("channel"))
	})
	http.HandleFunc("/hide", func(http.ResponseWriter, *http.Request) { window.Hide() })
	http.HandleFunc("/close", func(http.ResponseWriter, *http.Request) { window.Close() })
	http.HandleFunc("/quit", func(http.ResponseWriter, *http.Request) { application.Get().Quit() })
	http.HandleFunc("/show", func(http.ResponseWriter, *http.Request) { window.Show() })
	http.HandleFunc("/front", func(_ http.ResponseWriter, r *http.Request) { front(window, r.URL.Query().Get("on") == "yes") })
	http.HandleFunc("/focus", func(_ http.ResponseWriter, r *http.Request) {
		s.update(func() { s.focused = r.URL.Query().Get("on") == "yes" })
	})
	go func() { log.Println(http.ListenAndServe(os.Getenv("OFFICE_DRIVE"), nil)) }()
}

// googleForMeet is only on a Mac: elsewhere Meet is in a browser that shows its own sign-in.
func googleForMeet(func() *application.WebviewWindow) (func(profile string) bool, func(profile, email string) bool) {
	return nil, nil
}

// googleInApp is only on a Mac so far: elsewhere people sign in with their browser.
func googleInApp(*application.App, func() *application.WebviewWindow) (func(address, profile string, stop func()) error, func()) {
	return nil, nil
}
