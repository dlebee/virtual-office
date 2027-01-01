package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	firstID     = 20001 // ids are ports in page addresses, see pages.go
	endCallTime = 5 * time.Second
)

// An office is one page with the client in it. All of them keep running, and one is in front.
type office struct {
	ID     int    `json:"id"`
	Name   string `json:"name"` // empty until somebody signed in
	Server string `json:"server"`
	Image  string `json:"image,omitempty"` // a small PNG as a data address, for the rail
	// Where the browser for Google Meet keeps its sign-in. Every office has its own, so two can have different accounts.
	Profile string `json:"profile,omitempty"`

	Email string `json:"email,omitempty"` // who is signed in, for the settings

	page      *page
	loaded    bool
	connected bool
	unread    int
	inCall    bool
	ended     chan struct{} // closed when its call ends, for who waits for that
	link      string        // an invitation, until the page is there; it has a secret in it
}

type computer struct {
	Idle   bool `json:"idle"`
	Locked bool `json:"locked"`
}

type here struct {
	Shown      bool `json:"shown"`
	Looking    bool `json:"looking"`
	SideBySide bool `json:"sideBySide"`
}

type offices struct {
	folder  string
	changed func()               // called after every change, without the lock
	forget  func(profile string) // of an office that is gone, or is another one now

	calls sync.Mutex // one office at a time gets the microphone

	mu       sync.Mutex
	list     []*office
	active   *office
	together bool // all offices where somebody is signed in are next to each other
	rail     *page
	focused  bool
	computer computer
	saved    string
	devices  devices
	last     int // the highest id so far
}

type saved struct {
	Active  int       `json:"active"`
	Offices []*office `json:"offices"`
}

func openOffices(folder string) (*offices, error) {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return nil, err
	}
	s := &offices{folder: folder, rail: newPage(), changed: func() {}, forget: func(string) {}}
	var was saved
	if data, err := os.ReadFile(s.file("offices")); err == nil {
		if err := json.Unmarshal(data, &was); err != nil {
			return nil, fmt.Errorf("%s: %w", s.file("offices"), err)
		}
	}
	for _, o := range was.Offices {
		o.page = newPage()
		s.list = append(s.list, o)
	}
	s.devices = readDevices(s.file("devices"))
	if len(s.list) == 0 {
		s.newOffice()
	}
	if s.active = s.find(was.Active); s.active == nil {
		s.active = s.list[0]
	}
	return s, nil
}

func (s *offices) file(name any) string { return filepath.Join(s.folder, fmt.Sprint(name)+".json") }

// writeFile leaves the old file as it was if something goes wrong. Sign-ins are in there, so only this person may read it.
func writeFile(name string, data []byte) error {
	if err := os.WriteFile(name+".new", data, 0o600); err != nil {
		return err
	}
	return os.Rename(name+".new", name)
}

// update changes something, and tells the pages what is different.
func (s *offices) update(change func()) {
	s.mu.Lock()
	change()
	s.tell()
	s.mu.Unlock()
	s.changed()
}

func (s *offices) tell() {
	type row struct {
		ID        int    `json:"id"`
		Name      string `json:"name"`
		Server    string `json:"server"`
		Image     string `json:"image"`
		Email     string `json:"email"`
		Connected bool   `json:"connected"`
		Unread    int    `json:"unread"`
		InCall    bool   `json:"inCall"`
		Active    bool   `json:"active"`
		Shown     bool   `json:"shown"`
	}
	s.together = s.together && s.active.Name != "" && s.several()
	rows := []row{}
	keep := saved{Active: s.active.ID, Offices: []*office{}}
	for _, o := range s.list {
		shown := o == s.active || s.together && o.Name != ""
		rows = append(rows, row{o.ID, o.Name, o.Server, o.Image, o.Email, o.connected, o.unread, o.inCall, o == s.active, shown})
		o.page.set("here", here{shown, o == s.active && s.focused, shown && s.together})
		o.page.set("idle", s.computer)
		o.page.set("devices", s.devices)
		if o.Name != "" {
			keep.Offices = append(keep.Offices, o)
		}
	}
	s.rail.set("offices", rows)
	s.rail.set("devices", s.devices)
	if data, _ := json.Marshal(keep); string(data) != s.saved {
		s.saved = string(data)
		if err := writeFile(s.file("offices"), data); err != nil {
			fmt.Fprintln(os.Stderr, "offices:", err)
		}
	}
}

func (s *offices) find(id int) *office {
	for _, o := range s.list {
		if o.ID == id {
			return o
		}
	}
	return nil
}

func (s *offices) newOffice() *office {
	id := max(firstID, s.last+1) // never one of an office that is gone: its page would stay, and is not trusted any more
	for _, o := range s.list {
		id = max(id, o.ID+1)
	}
	s.last = id
	_ = os.Remove(s.file(id)) // of somebody who left before
	o := &office{ID: id, page: newPage()}
	s.list = append(s.list, o)
	return o
}

// several says whether there is anything to put next to each other.
func (s *offices) several() bool {
	n := 0
	for _, o := range s.list {
		if o.Name != "" {
			n++
		}
	}
	return n > 1
}

// show lets an office fill the window.
func (s *offices) show(id int) {
	s.update(func() {
		if o := s.find(id); o != nil {
			s.active, s.together = o, false
		}
	})
}

// sideBySide shows the offices next to each other, or only the active one. Nobody is signed in at a new page, so it gives way.
func (s *offices) sideBySide(on bool) {
	s.update(func() {
		s.together = on
		if i := slices.IndexFunc(s.list, func(o *office) bool { return o.Name != "" }); on && s.active.Name == "" && s.several() {
			s.active = s.list[i]
		}
	})
}

// touch is for a click in an office next to others.
func (s *offices) touch(o *office) {
	s.update(func() {
		if s.together && s.find(o.ID) == o && o.Name != "" {
			s.active = o
		}
	})
}

// add shows a page where nobody signed in yet, with an invitation if there is one. One such page is enough.
func (s *offices) add(link string) {
	s.update(func() {
		s.together = false
		i := slices.IndexFunc(s.list, func(o *office) bool { return o.Name == "" })
		if i >= 0 {
			s.active = s.list[i]
		} else {
			s.active = s.newOffice()
		}
		if link == "" {
			return
		}
		if s.active.loaded {
			s.active.page.send("join", link)
		} else {
			s.active.link = link
		}
	})
}

// signOut keeps the office in the list, and lets somebody else sign in there. Who was signed in to Google for its Meet
// is signed out of that as well: the next person gets a profile of their own.
func (s *offices) signOut(id int) {
	profile := ""
	defer func() { s.forgetProfile(profile) }()
	s.update(func() {
		if o := s.find(id); o != nil {
			o.page.send("signOut", nil)
			profile, o.Profile = o.Profile, ""
		}
	})
}

func (s *offices) remove(id int) {
	profile := ""
	defer func() { s.forgetProfile(profile) }()
	s.update(func() {
		i := slices.IndexFunc(s.list, func(o *office) bool { return o.ID == id })
		if i < 0 {
			return
		}
		o := s.list[i]
		o.callEnded()
		o.page.gone()
		profile = o.Profile
		s.list = slices.Delete(s.list, i, i+1)
		_ = os.Remove(s.file(id))
		if len(s.list) == 0 {
			s.newOffice()
		}
		if o == s.active {
			s.active = s.list[min(i, len(s.list)-1)]
		}
	})
}

// load is for when a page starts, also when it starts again. Without an office it is the rail.
func (s *offices) load(o *office, p *page) {
	s.update(func() {
		if o == nil {
			s.rail = p
			return
		}
		o.page.gone()
		o.page, o.loaded, o.connected = p, true, false
		o.callEnded()
		if o.link != "" {
			o.page.send("join", o.link)
			o.link = ""
		}
	})
}

type report struct {
	Name      *string `json:"name"`  // nil while the page does not know
	Image     *string `json:"image"` // the same
	Email     *string `json:"email"` // the same
	Server    string  `json:"server"`
	Connected bool    `json:"connected"`
	Unread    int     `json:"unread"`
}

func (s *offices) report(o *office, r report) {
	profile := ""
	defer func() { s.forgetProfile(profile) }()
	s.update(func() {
		if r.Name != nil {
			if o.Server != "" && r.Server != "" && r.Server != o.Server {
				profile, o.Profile = o.Profile, ""
			}
			o.Name, o.Server = *r.Name, r.Server
		}
		if r.Image != nil && isPicture(*r.Image) {
			o.Image = *r.Image
		}
		if r.Email != nil && len(*r.Email) < 300 {
			o.Email = *r.Email
		}
		o.connected, o.unread = r.Connected, r.Unread
	})
}

// profileOf makes one the first time.
func (s *offices) profileOf(o *office) (profile string) {
	s.update(func() {
		if o.Profile == "" {
			id := make([]byte, 16)
			_, _ = rand.Read(id)                            // never fails
			id[6], id[8] = id[6]&0x0f|0x40, id[8]&0x3f|0x80 // a UUID, as macOS wants
			o.Profile = fmt.Sprintf("%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])
		}
		profile = o.Profile
	})
	return profile
}

func (s *offices) forgetProfile(profile string) {
	if profile != "" {
		s.forget(profile)
	}
}

func (o *office) callEnded() {
	o.inCall = false
	if o.ended != nil {
		close(o.ended)
		o.ended = nil
	}
}

// startCall gives an office the microphone and the camera, after the other offices let go of them. It says which did.
func (s *offices) startCall(o *office) []string {
	s.calls.Lock()
	defer s.calls.Unlock()
	s.mu.Lock()
	page := o.page
	s.mu.Unlock()
	names := []string{}
	for {
		s.mu.Lock()
		i := slices.IndexFunc(s.list, func(other *office) bool { return other != o && other.inCall })
		if i < 0 {
			s.mu.Unlock()
			break
		}
		other := s.list[i]
		names = append(names, other.Name)
		ended := make(chan struct{})
		other.ended = ended
		other.page.send("endCall", "you joined one in "+o.Name)
		s.mu.Unlock()
		if !within(endCallTime, ended) {
			s.reload(other.ID) // it does not answer, and a page that starts again has no call
			<-ended
		}
	}
	s.update(func() { o.inCall = o.page == page }) // unless it started again meanwhile
	return names
}

func within(patience time.Duration, done <-chan struct{}) bool {
	select {
	case <-done:
		return true
	case <-time.After(patience):
		return false
	}
}

func (s *offices) endCalls(because string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, o := range s.list {
		if o.inCall {
			o.page.send("endCall", because)
		}
	}
}

func (s *offices) reload(id int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rail.send("reload", id)
}

// watch notes whether somebody is at the computer.
func (s *offices) watch(now computer) {
	s.mu.Lock()
	same := now == s.computer
	s.mu.Unlock()
	if !same {
		s.update(func() { s.computer = now })
	}
}

// send tells the rail something.
func (s *offices) send(what string, value any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rail.send(what, value)
}

// open is for a click on a notification.
func (s *offices) open(id int, channel string) {
	s.update(func() {
		if o := s.find(id); o != nil {
			s.active, s.together = o, false
			o.page.send("open", channel)
		}
	})
}

// isInvitation says whether a link may go to a page. That page only shows it: anybody can make such a link.
func isInvitation(link string) bool {
	return strings.HasPrefix(link, scheme+"://join/") && len(link) <= 2000 &&
		!strings.ContainsFunc(link, func(r rune) bool { return r < ' ' || r == 0x7f })
}

// isPicture says whether the rail may show it. None is fine as well.
func isPicture(image string) bool {
	return image == "" || strings.HasPrefix(image, "data:image/png;base64,") && len(image) < 100_000
}
