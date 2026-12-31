package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/livekit/protocol/auth"
)

type invitation struct{ id, link, proof string }

func (o *testOffice) invite(admin, name string, days int) invitation {
	o.t.Helper()
	i := invitation{"guest-" + hashOf(name + o.t.Name())[:32], hashOf("secret of " + name), hashOf("secret and code of " + name)}
	got := o.guests(admin, "add", i.id, days, map[string]any{"name": name, "link": i.link, "proof": i.proof, "key": strings.Repeat("a", 60)})
	if got.Status != 200 {
		o.t.Fatal(got.Text)
	}
	return i
}

func (o *testOffice) guests(token, do, id string, days int, more map[string]any) answer {
	body := map[string]any{"token": token, "do": do, "id": id, "days": days}
	for key, value := range more {
		body[key] = value
	}
	return o.post("/api/guests", body)
}

func (o *testOffice) line(admin, id string) *guestLine {
	var list []guestLine
	ok(o.t, json.Unmarshal([]byte(o.guests(admin, "list", "", 0, nil).Text), &list))
	for _, line := range list {
		if line.ID == id {
			return &line
		}
	}
	return nil
}

func (i invitation) use() Login {
	return Login{Invitation: i.id, Link: i.link, Proof: i.proof, Name: " Sam  Miller "}
}

func guestOffice(t *testing.T, store Store) (*testOffice, string) {
	o := openOffice(t, newFakeGoogle(t), store, []string{"gluwa.com"}, []string{"boss@gluwa.com"})
	return o, o.signInAs(boss, "").Token
}

func TestOnlyAdminsInvite(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	sam := o.invite(admin, "Sam", 7)
	for _, name := range []string{"", "Sam", " Sam \n "} { // does not use up the invitation
		login := sam.use()
		login.Name = name
		if got := o.post("/api/login", login); got.Status != 401 || got.Text != errFullName.Error() || o.line(admin, sam.id).State != "invited" {
			t.Fatalf("%q: %+v", name, got)
		}
	}
	guest := o.post("/api/login", sam.use())
	if guest.Status != 200 || !guest.You.Guest || guest.You.Admin || guest.You.Name != "Sam Miller" || guest.Key != strings.Repeat("a", 60) {
		t.Fatalf("%+v", guest)
	}
	for name, token := range map[string]string{"guest": guest.Token, "colleague": o.signInAs(alex, "").Token, "nobody": "", "forged": admin + "x"} {
		for _, do := range []string{"list", "add", "extend", "remove"} {
			if got := o.guests(token, do, sam.id, 7, nil); got.Status != 401 && got.Status != 403 {
				t.Errorf("%s can %s: %+v", name, do, got)
			}
		}
	}
	line := o.line(admin, sam.id)
	if line == nil || line.By != "boss@gluwa.com" || line.Name != "Sam" || line.Full != "Sam Miller" || line.State != "joined" || time.Until(time.UnixMilli(line.Until)).Round(time.Hour) != 7*24*time.Hour {
		t.Fatalf("%+v", line)
	}
	if o.guests(admin, "extend", sam.id, 1, nil).Status != 200 || time.Until(time.UnixMilli(o.line(admin, sam.id).Until)).Round(time.Hour) != 8*24*time.Hour {
		t.Fatal("not extended")
	}
	if o.guests(admin, "extend", sam.id, 0, nil).Status != 200 || o.line(admin, sam.id).Until != 0 {
		t.Fatal("not until removed")
	}
	if o.guests(admin, "extend", sam.id, 9999, nil).Status == 200 {
		t.Fatal("any time goes")
	}
}

func TestPasswordModeHasNoAdmins(t *testing.T) {
	config, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	config.Admins = []string{"boss@gluwa.com"}
	tokens, err := newTokens("0123456789abcdef0123456789abcdef", "S")
	ok(t, err)
	b, err := openBuilding(config, memoryStore{}, "S")
	ok(t, err)
	password := &passwordAuth{"S", nil}
	password.hash = make([]byte, 32)
	s := &Server{config: config, auth: password, tokens: tokens, building: b, links: map[string]*link{}, guesses: newLimiter(limitTries)}
	token, err := tokens.issue(tokens.signedIn(claims{}, Account{}))
	ok(t, err)
	w := httptest.NewRecorder()
	routes(s, 1).ServeHTTP(w, httptest.NewRequest("POST", "/api/guests", strings.NewReader(`{"do": "list", "token": "`+token+`"}`)))
	if w.Code != http.StatusForbidden {
		t.Fatal(w.Code)
	}
}

func TestInvitationsWorkOnce(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	sam := o.invite(admin, "Sam", 7)
	var group sync.WaitGroup
	var mu sync.Mutex
	in := 0
	for n := range 8 {
		group.Go(func() {
			got := o.post("/api/login", sam.use(), fmt.Sprintf("203.0.113.%d", n))
			mu.Lock()
			defer mu.Unlock()
			if got.Status == 200 {
				in++
			} else if got.Text != errUsed.Error() {
				t.Error(got.Text)
			}
		})
	}
	group.Wait()
	if in != 1 {
		t.Fatalf("%d got in", in)
	}

	// Without the secret, all that do not work look the same.
	cancelled, over := o.invite(admin, "Cancelled", 1), o.invite(admin, "Over", 1)
	o.guests(admin, "remove", cancelled.id, 0, nil)
	o.mu.Lock()
	o.building.guests[over.id].Open = time.Now().Add(-time.Second)
	o.mu.Unlock()
	open := o.invite(admin, "Open", 1)
	for name, login := range map[string]Login{
		"unknown": {Invitation: "guest-1"}, "used": {Invitation: sam.id, Proof: sam.proof}, "cancelled": cancelled.use(), "over": over.use(),
		"open": {Invitation: open.id, Link: "guess", Proof: open.proof},
	} {
		if got := o.post("/api/login", login, "203.0.113.77"); got.Status != 401 || got.Text != errNoInvitation.Error() {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

func TestWrongCodesLockAnInvitation(t *testing.T) {
	store := fileStore{filepath.Join(t.TempDir(), "state.json")}
	o, admin := guestOffice(t, store)
	sam := o.invite(admin, "Sam", 7)
	for n := range 3 * wrongCodes { // somebody who only knows the id
		_ = o.post("/api/login", Login{Invitation: sam.id, Link: "guess", Proof: "guess"}, fmt.Sprintf("203.0.113.%d", n))
	}
	if o.line(admin, sam.id).State != "invited" {
		t.Fatal("a stranger locked it")
	}
	wrongCode := sam.use()
	wrongCode.Proof = "guess"
	for n := range wrongCodes {
		if n == 3 { // a restart does not give new tries
			o, admin = guestOffice(t, store)
		}
		if got := o.post("/api/login", wrongCode, fmt.Sprintf("198.51.100.%d", n)); got.Status != 401 {
			t.Fatalf("%+v", got)
		}
	}
	if o.line(admin, sam.id).State != "locked" {
		t.Fatalf("%+v", o.line(admin, sam.id))
	}
	if got := o.post("/api/login", sam.use(), "198.51.100.99"); got.Text != errLocked.Error() {
		t.Fatalf("%+v", got)
	}
}

func TestGuestsLeaveAtOnce(t *testing.T) {
	for _, how := range []string{"time", "removed"} {
		t.Run(how, func(t *testing.T) {
			o, admin := guestOffice(t, memoryStore{})
			sam := o.invite(admin, "Sam", 1)
			token := o.post("/api/login", sam.use()).Token
			guest, err := o.connect(token, "The boss", "")
			ok(t, err)
			if got := names(guest.next("state", nil)); got != "Sam Miller (guest)" {
				t.Fatal("shown as " + got)
			}
			guest.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
			call := guest.next("call", nil)["token"].(string)
			if !o.inCall(call) {
				t.Fatal("not let into the call")
			}
			if how == "removed" {
				o.guests(admin, "remove", sam.id, 0, nil)
			} else {
				o.mu.Lock()
				o.building.guests[sam.id].Until = time.Now()
				o.dismissOver(time.Now())
				o.mu.Unlock()
			}
			if websocket.CloseStatus(guest.ended()) != websocket.StatusPolicyViolation {
				t.Fatal("still connected")
			}
			select {
			case got := <-o.hungUp:
				if got != "hall/spot-1 "+guest.id {
					t.Fatal(got)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("still in the call")
			}
			if o.inCall(call) {
				t.Fatal("could go back into the call")
			}
			if _, err := o.connect(token, "Sam", ""); err == nil {
				t.Fatal("came back")
			}
			if o.post("/api/renew", map[string]string{"token": token}).Status != 401 || o.post("/api/login", sam.use()).Status != 401 {
				t.Fatal("the token or the invitation still works")
			}
			o.mu.Lock()
			defer o.mu.Unlock()
			if len(o.building.desks) != 0 || len(o.building.people) != 0 {
				t.Fatal("left something behind")
			}
		})
	}
}

func TestCallsAreForWhoIsThere(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	boss, err := o.connect(admin, "Boss", "PC")
	ok(t, err)
	boss.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
	call := boss.next("call", nil)["token"].(string)
	forged, err := auth.NewAccessToken("office", "another secret").SetIdentity(boss.id).SetVideoGrant(&auth.VideoGrant{RoomJoin: true, Room: "hall/spot-1"}).ToJWT()
	ok(t, err)
	if !o.inCall(call) || o.inCall(forged) || o.inCall("") {
		t.Fatal("the wrong people get in")
	}
	boss.say(map[string]string{"type": "back"})
	boss.next("call", nil)
	if o.inCall(call) {
		t.Fatal("still in after leaving")
	}
}

func TestGuestsOutliveARestart(t *testing.T) {
	store := fileStore{filepath.Join(t.TempDir(), "state.json")}
	ok(t, os.WriteFile(store.path, []byte(`{"desks": {}, "chats": {}, "grant": "google:SALT"}`), 0o600)) // from before there were guests
	o, admin := guestOffice(t, store)
	sam, eve := o.invite(admin, "Sam", 30), o.invite(admin, "Eve", 0)
	token := o.post("/api/login", sam.use()).Token
	data, err := os.ReadFile(store.path)
	ok(t, err)
	if strings.Contains(string(data), sam.link) || strings.Contains(string(data), eve.proof) {
		t.Fatal("the proofs are in the file")
	}
	o, admin = guestOffice(t, store)
	if o.post("/api/renew", map[string]string{"token": token}).Status != 200 || o.post("/api/login", eve.use()).Status != 200 {
		t.Fatal("forgot the guests")
	}
	if o.line(admin, sam.id).By != "boss@gluwa.com" {
		t.Fatal("forgot who invited them")
	}
	b, err := openBuilding(o.config, store, "google:another passphrase")
	ok(t, err)
	if len(b.guests) != 0 {
		t.Fatal("guests of another passphrase, whose key is no good now")
	}
}

func TestLimits(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	guess := func(from, token string) answer {
		return o.post("/api/login", Login{Invitation: "guest-1", Token: token}, from)
	}
	for range limitTries {
		if got := guess("203.0.113.1", ""); got.Status != 401 {
			t.Fatalf("%+v", got)
		}
	}
	got := guess("203.0.113.1", admin)
	if got.Status != 429 || !strings.Contains(got.Text, "wait 10 minutes") {
		t.Fatalf("%+v", got)
	}
	// The same for all ways, also with what is right; and only the part that our proxy added counts.
	sam := o.invite(admin, "Sam", 7)
	if o.post("/api/login", sam.use(), "203.0.113.1").Status != 429 || o.post("/api/login", sam.use(), "8.8.8.8, 203.0.113.1").Status != 429 {
		t.Fatal("got around the limit")
	}
	if o.post("/api/renew", map[string]string{"token": admin}, "203.0.113.1").Status != 200 {
		t.Fatal("people who are signed in are locked out")
	}
	for n := range limitTries {
		_ = guess(fmt.Sprintf("2001:db8:1:2::%x", n), "")
	}
	if guess("2001:db8:1:2:ffff::1", "").Status != 429 || guess("2001:db8:1:3::1", "").Status != 401 {
		t.Fatal("IPv6 is not taken by /64")
	}

	// Many addresses together: fewer tries for each, but nobody is locked out.
	for n := range limitTotal {
		_ = guess(fmt.Sprintf("198.18.%d.1", n), "")
	}
	for range limitStrangers {
		if guess("192.0.2.1", "").Status != 401 {
			t.Fatal("a stranger has no tries at all")
		}
	}
	if guess("192.0.2.1", "").Status != 429 || guess("192.0.2.1", admin).Status != 401 {
		t.Fatal("the limit for all")
	}
	if o.post("/api/login", sam.use(), "192.0.2.2").Status != 200 {
		t.Fatal("others keep Sam out")
	}
}

func TestLimiterForgets(t *testing.T) {
	l := newLimiter(2)
	home := addressOf(&http.Request{RemoteAddr: "192.0.2.7:1"}, nil)
	fail := func() bool { return true }
	ok(t, l.try(home, false, fail))
	ok(t, l.try(home, false, fail))
	refused(t, l.try(home, false, fail))
	l.seen[home][0] = l.seen[home][0].Add(-limitWindow)
	ok(t, l.try(home, false, fail))
	for n := range limitAddresses + 50 {
		l.total = nil
		ok(t, l.try(addressOf(&http.Request{RemoteAddr: fmt.Sprintf("10.%d.%d.1:1", n/256, n%256)}, nil), false, fail))
	}
	if len(l.seen) > limitAddresses {
		t.Fatal("remembers without end")
	}
}

func TestAddressOf(t *testing.T) {
	proxies, err := parseProxies("127.0.0.0/8, ::1/128, 10.0.0.0/8")
	ok(t, err)
	for _, c := range [][3]string{
		{"203.0.113.5:9", "1.2.3.4", "203.0.113.5/32"}, // not our proxy
		{"127.0.0.1:9", "1.2.3.4", "1.2.3.4/32"},
		{"127.0.0.1:9", "6.6.6.6, 1.2.3.4, 10.0.0.9", "1.2.3.4/32"},
		{"127.0.0.1:9", "6.6.6.6, nonsense", "127.0.0.1/32"},
		{"[::1]:9", "2001:db8:1:2:3::4", "2001:db8:1:2::/64"},
		{"127.0.0.1:9", "::ffff:1.2.3.4", "1.2.3.4/32"},
		{"127.0.0.1:9", "", "127.0.0.1/32"},
	} {
		if got := addressOf(&http.Request{RemoteAddr: c[0], Header: http.Header{"X-Forwarded-For": {c[1]}}}, proxies); got.String() != c[2] {
			t.Errorf("%v: %v", c, got)
		}
	}
	if _, err := parseProxies("everybody"); err == nil {
		t.Fatal("took nonsense")
	}
}

func TestJoinPage(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	sam := o.invite(admin, "Sam", 7)
	page := func(id string) (string, http.Header) {
		response, err := http.Get(o.site.URL + "/join/" + id)
		ok(t, err)
		defer response.Body.Close()
		text, _ := io.ReadAll(response.Body)
		return string(text), response.Header
	}
	real, header := page(sam.id)
	if other, _ := page("guest-nobody"); other != real {
		t.Fatal("tells which invitations exist")
	}
	policy := header.Get("Content-Security-Policy")
	if !strings.Contains(policy, "default-src 'none'") || strings.Contains(policy, "unsafe") || header.Get("Referrer-Policy") != "no-referrer" || header.Get("Cache-Control") != "no-store" {
		t.Fatal(header)
	}
	if strings.Contains(real, "http://") || strings.Contains(real, "https://") {
		t.Fatal("loads something from elsewhere")
	}
}
