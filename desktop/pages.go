package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"office/desktop/google"
)

//go:embed all:client
var clientFiles embed.FS

//go:embed rail
var railFiles embed.FS

//go:embed page.js
var pageScript string

var evalInRail string // see drive.go

// A page asks what is new for it, again and again. Its key is only in its own document, which no other origin can read, so
// nobody else can ask in its name.
type page struct {
	key    string
	ctx    context.Context // until the page goes away
	gone   context.CancelFunc
	mu     sync.Mutex
	events []event
	last   map[string]string
	wake   chan struct{}
}

type event struct {
	What  string `json:"what"`
	Value any    `json:"value"`
}

func newPage() *page {
	ctx, gone := context.WithCancel(context.Background())
	return &page{key: rand.Text(), ctx: ctx, gone: gone, last: map[string]string{}, wake: make(chan struct{}, 1)}
}

func (p *page) send(what string, value any) {
	p.mu.Lock()
	p.events = append(p.events, event{what, value})
	p.mu.Unlock()
	select {
	case p.wake <- struct{}{}:
	default:
	}
}

// set sends it only if it changed.
func (p *page) set(what string, value any) {
	data, _ := json.Marshal(value)
	if p.last[what] != string(data) {
		p.last[what] = string(data)
		p.send(what, value)
	}
}

func (p *page) next(ctx context.Context) []event {
	timeout := time.After(25 * time.Second)
	for {
		p.mu.Lock()
		events := p.events
		p.events = nil
		p.mu.Unlock()
		if len(events) > 0 {
			return events
		}
		select {
		case <-p.wake:
		case <-timeout:
			return []event{}
		case <-ctx.Done():
			return []event{}
		}
	}
}

// The site is everything the window can load: the rail, and the offices. Each has an address of its own; see officeOf. That
// makes it another origin, which cannot reach the others or their storage.
type site struct {
	*offices
	coming    map[*office]*page // the nil office is the rail
	notify    func(o *office, title, body, channel string)
	openMeet  func(address, profile string, left func()) error // left is for who leaves it there
	openLink  func(address string) error                       // in the browser of the person
	closeMeet func()                                           // nil if it is not in our window
	// Whether an office is signed in to Google in its own browser, and the sign-in there. Nil where Meet is not in our window.
	googleReady  func(profile string) bool
	googleSignIn func(profile, email string) bool
	meetOf       *office
	google       func(ctx context.Context, ask google.Ask, open func(address string) error) (google.Answer, error) // open is nil for the browser
	showGoogle   func(address, profile string, stop func()) error                                                  // Google inside the app; nil where that cannot be
	hideGoogle   func()
	stopGoogle   context.CancelFunc // of the last one that asked
	railPage     http.Handler
	clientPage   http.Handler
}

func newSite(s *offices) *site {
	rail, _ := fs.Sub(railFiles, "rail")
	client, _ := fs.Sub(clientFiles, "client")
	return &site{offices: s, coming: map[*office]*page{}, railPage: http.FileServerFS(rail), clientPage: http.FileServerFS(client)}
}

// from tells which office asks; nil is the rail.
func (s *site) from(r *http.Request) (o *office, ok bool) {
	number, ok := officeOf(r.Host)
	if !ok || number == "" {
		return nil, ok
	}
	id, _ := strconv.Atoi(number)
	s.mu.Lock()
	defer s.mu.Unlock()
	o = s.find(id)
	return o, o != nil
}

func (s *site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	o, ok := s.from(r)
	if !ok || strings.HasPrefix(r.URL.Path, "/wails/") { // Wails' own calls can do much more than the pages need
		http.NotFound(w, r)
		return
	}
	if driven(w, r) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	what, isCall := strings.CutPrefix(r.URL.Path, "/shell/")
	switch {
	case isCall:
		if !s.isPageOf(o, r.Header.Get("X-Office")) {
			http.Error(w, "this page is from before; restart the app", http.StatusForbidden)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 5<<20))
		var answer any
		if err == nil && o == nil {
			answer, err = s.railCall(r.Context(), what, body)
		} else if err == nil {
			answer, err = s.officeCall(r.Context(), o, what, body)
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(answer)
	case r.URL.Path == "/" || r.URL.Path == "":
		s.start(w, o)
	case o == nil:
		s.railPage.ServeHTTP(w, r)
	default:
		s.clientPage.ServeHTTP(w, r)
	}
}

// isPageOf checks the key. A page takes over from the one before with its first call, as only then it is really there:
// anybody can ask for a document.
func (s *site) isPageOf(o *office, key string) bool {
	if s.pageOf(o).key == key {
		return true
	}
	s.mu.Lock()
	next := s.coming[o]
	isNext := next != nil && next.key == key
	if isNext {
		delete(s.coming, o)
	}
	s.mu.Unlock()
	if isNext {
		s.load(o, next)
	}
	return isNext
}

func (s *site) pageOf(o *office) *page {
	s.mu.Lock()
	defer s.mu.Unlock()
	if o == nil {
		return s.rail
	}
	return o.page
}

// start gives a page its document, with how to talk to us and what was in its storage: WebKit forgets the storage of frames.
func (s *site) start(w http.ResponseWriter, o *office) {
	id, stored := 0, new(bytes.Buffer)
	document, _ := railFiles.ReadFile("rail/index.html")
	next := newPage()
	s.mu.Lock()
	s.coming[o] = next
	s.mu.Unlock()
	if o != nil {
		document, _ = clientFiles.ReadFile("client/index.html")
		id = o.ID
		if data, err := os.ReadFile(s.file(id)); err == nil && json.Valid(data) {
			json.HTMLEscape(stored, data)
		}
	}
	if stored.Len() == 0 {
		stored.WriteString("{}")
	}
	nonce := rand.Text()
	script := strings.NewReplacer("OFFICE_ID", strconv.Itoa(id), "OFFICE_KEY", next.key, "STORED", stored.String(), "IN_BROWSER", strconv.FormatBool(inBrowser), "PAGE_ADDRESS", pageAddress, "APP_VERSION", strconv.Quote(versionName())).Replace(pageScript)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = strings.NewReplacer(
		"'nonce-NONCE'", "'nonce-"+nonce+"'"+evalInRail,
		"<head>", `<head><script nonce="`+nonce+`">`+script+driver+"</script>",
	).WriteString(w, string(document))
}

// Where the source is: the license wants people to find it.
const sourceCode = "https://github.com/dlebee/virtual-office"

func (s *site) railCall(ctx context.Context, what string, body []byte) (any, error) {
	if inBrowser {
		if done, err := s.browserCall(what, body); done || err != nil {
			return nil, err
		}
	}
	if what == "devices" {
		return nil, s.setDevices(body)
	}
	var id int
	if err := json.Unmarshal(body, &id); err != nil {
		return nil, err
	}
	switch what {
	case "next":
		return s.pageOf(nil).next(ctx), nil
	case "add":
		s.add("")
	case "show":
		s.show(id)
	case "sideBySide":
		s.sideBySide(id != 0)
	case "signOut":
		s.mu.Lock()
		o := s.find(id)
		s.mu.Unlock()
		if o != nil {
			s.endMeet(o) // before its Google profile goes
		}
		s.signOut(id)
	case "remove":
		s.remove(id)
	case "source":
		if s.openLink == nil {
			return nil, errors.New("no browser")
		}
		return nil, s.openLink(sourceCode)
	default:
		return nil, errors.New("no such call: " + what)
	}
	return nil, nil
}

// browserCall is for what the window tells us on macOS and Windows.
func (s *site) browserCall(what string, body []byte) (done bool, err error) {
	switch what {
	case "focused":
		var is bool
		if err = json.Unmarshal(body, &is); err == nil {
			s.update(func() { s.focused = is })
		}
	case "clicked":
		var on struct {
			Office  int
			Channel string
		}
		if err = json.Unmarshal(body, &on); err == nil {
			s.open(on.Office, on.Channel)
		}
	case "showNumber":
		var number int
		if err = json.Unmarshal(body, &number); err == nil {
			s.update(func() {
				if number >= 1 && number <= len(s.list) {
					s.active, s.together = s.list[number-1], false
				}
			})
		}
	default:
		return false, nil
	}
	return true, err
}

var meetName = regexp.MustCompile(`^[a-z]{3}-[a-z]{4}-[a-z]{3}$`)

func (s *site) officeCall(ctx context.Context, o *office, what string, body []byte) (any, error) {
	if inBrowser && what == "showNumber" { // the keys go to the page that has the focus
		_, err := s.browserCall(what, body)
		return nil, err
	}
	switch what {
	case "next":
		return s.pageOf(o).next(ctx), nil
	case "farther":
		s.sideBySide(true)
	case "closer":
		s.show(o.ID)
	case "touched":
		s.touch(o)
	case "devices":
		return nil, s.setDevices(body)
	case "startCall":
		return s.startCall(o), nil
	case "callEnded":
		s.update(o.callEnded)
	case "report":
		var status report
		if err := json.Unmarshal(body, &status); err != nil {
			return nil, err
		}
		s.report(o, status)
	case "store":
		var stored map[string]string
		if err := json.Unmarshal(body, &stored); err != nil {
			return nil, err
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.find(o.ID) == o { // and not one that was just removed
			return nil, writeFile(s.file(o.ID), body)
		}
	case "notify":
		var message struct{ Title, Body, Channel string }
		if err := json.Unmarshal(body, &message); err != nil {
			return nil, err
		}
		s.notify(o, message.Title, message.Body, message.Channel)
	case "openMeet":
		var name string
		if json.Unmarshal(body, &name) != nil || !meetName.MatchString(name) {
			return nil, errors.New("invalid Meet code")
		}
		s.mu.Lock()
		page := o.page
		s.meetOf = o
		address := "https://meet.google.com/" + name
		if o.Email != "" { // the account of this office, also for who has several in their browser
			address += "?authuser=" + url.QueryEscape(o.Email)
		}
		s.mu.Unlock()
		context.AfterFunc(page.ctx, func() { s.endMeet(o) })
		return nil, s.openMeet(address, s.profileOf(o), func() { page.send("endCall", "you closed Google Meet") })
	case "closeMeet":
		s.endMeet(o)
	case "googleReady":
		return s.googleReady == nil || s.googleReady(s.profileOf(o)), nil
	case "googleSignIn":
		if s.googleSignIn == nil {
			return true, nil
		}
		s.mu.Lock()
		email := o.Email
		s.mu.Unlock()
		return s.googleSignIn(s.profileOf(o), email), nil
	case "signOut": // from the office itself; the same as in its settings
		s.endMeet(o)
		s.signOut(o.ID)
	case "signInWithGoogle":
		var ask struct {
			Client, Nonce string
			Link, Meet    bool
			InApp         bool // the office wants the sign-in inside the app
		}
		if err := json.Unmarshal(body, &ask); err != nil {
			return nil, err
		}
		return s.signInWithGoogle(o, google.Ask{Client: ask.Client, Nonce: ask.Nonce, Link: ask.Link, Meet: ask.Meet}, ask.InApp)
	default:
		return nil, errors.New("no such call: " + what)
	}
	return nil, nil
}

// endMeet closes the Meet of this office, and of no other.
func (s *site) endMeet(o *office) {
	s.mu.Lock()
	its := s.meetOf == o
	if its {
		s.meetOf = nil
	}
	s.mu.Unlock()
	if its && s.closeMeet != nil {
		s.closeMeet()
	}
}

// signInWithGoogle waits for the person in the browser. It stops when anybody asks again, or when the page goes away.
func (s *site) signInWithGoogle(o *office, ask google.Ask, inApp bool) (google.Answer, error) {
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	s.mu.Lock()
	if s.stopGoogle != nil {
		s.stopGoogle()
	}
	s.stopGoogle = stop
	page := o.page
	s.mu.Unlock()
	defer context.AfterFunc(page.ctx, stop)()
	if !inApp || s.showGoogle == nil {
		return s.google(ctx, ask, nil)
	}
	profile := s.profileOf(o)
	defer s.hideGoogle()
	return s.google(ctx, ask, func(address string) error { return s.showGoogle(address, profile, stop) })
}
