package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestProviderConfig(t *testing.T) {
	c, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	if len(c.Providers) != 1 || c.Providers[0] != "livekit" {
		t.Fatal(c.Providers)
	}
	for _, list := range [][]string{{}, {"meet", "meet"}, {"other"}} {
		c.Providers = list
		if c.check() == nil {
			t.Fatal(list)
		}
	}
}

func TestSpotProviders(t *testing.T) {
	o := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"gluwa.com"}, nil)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/spaces" {
			respond(w, map[string]string{"name": "spaces/test", "meetingCode": "abc-defg-hij"})
			return
		}
		respond(w, struct{}{})
	}))
	defer api.Close()
	o.meetAPI = api.URL + "/"
	o.config.Providers = []string{"meet", "livekit"}
	admin := o.signInAs(boss, "").Token
	o.allowMeet(admin, boss)
	a, err := o.connect(admin, "Boss", "PC")
	ok(t, err)
	b, err := o.connect(o.signInAs(alex, "").Token, "Alex", "PC")
	ok(t, err)
	const place = "hall/spot-1"
	enter := map[string]string{"type": "spot", "place": place}
	switchTo := map[string]string{"type": "provider", "place": place, "provider": "livekit"}
	a.say(enter)
	first := a.next("call", nil)
	if first["provider"] != "meet" || first["room"] != "" || first["token"] != "" {
		t.Fatal(first)
	}
	first = a.next("call", nil)
	if first["meet"] != "abc-defg-hij" {
		t.Fatal(first)
	}
	b.say(switchTo)
	b.next("error", nil)
	b.say(enter)
	if b.next("call", nil)["meet"] != first["meet"] {
		t.Fatal("different links")
	}
	a.say(switchTo)
	for _, c := range []*client{a, b} {
		m := c.next("call", nil)
		if m["meet"] != nil || m["token"] != "" || m["place"] != place {
			t.Fatal(m)
		}
	}
	b.say(map[string]string{"type": "join-livekit", "place": place})
	token := b.next("call", nil)["token"].(string)
	if !o.inCall(token) {
		t.Fatal("no access")
	}
	switchTo["provider"] = "meet"
	a.say(switchTo)
	if a.next("call", nil)["starting"] != true || o.inCall(token) {
		t.Fatal("previous call still active")
	}
	b.next("call", nil)
	for _, c := range []*client{a, b} {
		c.next("call", func(m map[string]any) bool { return m["meet"] != nil })
	}
	switchTo["provider"] = "livekit"
	a.say(switchTo)
	for _, c := range []*client{a, b} {
		c.next("call", nil)
		c.say(map[string]string{"type": "back"})
		c.next("call", nil)
	}
	a.say(enter)
	if a.next("call", func(m map[string]any) bool { return m["meet"] != nil })["provider"] != "meet" {
		t.Fatal("default did not reset")
	}
}

func TestMeetWalkIn(t *testing.T) {
	o := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"gluwa.com", "alex@gmail.com"}, []string{"boss@gluwa.com"})
	o.config.Providers = []string{"meet"}
	admin := o.signInAs(boss, "").Token
	o.allowMeet(admin, boss)
	added := make(chan string, 3)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer x" {
			t.Error("wrong authorization")
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/spaces":
			respond(w, map[string]string{"name": "spaces/one", "meetingCode": "abc-defg-hij"})
		case "/spaces/one/members":
			var body map[string]string
			if json.NewDecoder(r.Body).Decode(&body) != nil || len(body) != 1 {
				t.Error("bad member")
			}
			added <- body["email"]
			respond(w, body)
		default:
			t.Error(r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer api.Close()
	o.meetAPI = api.URL + "/"
	a, err := o.connect(admin, "Boss", "PC")
	ok(t, err)
	const place = "hall/spot-1"
	enter := map[string]string{"type": "spot", "place": place}
	a.say(enter)
	a.next("call", nil)
	ready := func(m map[string]any) bool { return m["meet"] == "abc-defg-hij" }
	a.next("call", ready)
	b, err := o.connect(o.signInAs(map[string]any{"email": "alex@gmail.com", "sub": "7", "name": "Alex"}, "").Token, "Alex", "PC")
	ok(t, err)
	b.say(enter)
	b.next("call", ready)
	select {
	case email := <-added:
		if email != "alex@gmail.com" {
			t.Fatal(email)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("nobody invited")
	}
	b.say(map[string]string{"type": "back"})
	b.next("call", nil)
	guest := o.invite(admin, "Sam", 7)
	c, err := o.connect(o.post("/api/login", guest.use()).Token, "Sam", "PC")
	ok(t, err)
	c.say(enter)
	c.next("call", ready)
	c.say(map[string]string{"type": "join-livekit", "place": place})
	c.next("error", nil)
	o.mu.Lock()
	defer o.mu.Unlock()
	if len(o.meetings[place].invited) != 2 {
		t.Fatal("guest added as a Google account")
	}
}

// allowMeet is what the app does when somebody chooses Google Meet at a spot.
func (o *testOffice) allowMeet(token string, is map[string]any) {
	o.t.Helper()
	login := o.login(o.site.URL, is)
	login.Token = token
	if a := o.post("/api/meet", login); a.Status != http.StatusOK {
		o.t.Fatal(a.Status, a.Text)
	}
}

func TestMeetKeepsNobodyOut(t *testing.T) {
	o := openOffice(t, fakeGoogleWithScope(t, "openid email profile"), memoryStore{}, []string{"gluwa.com"}, nil)
	o.config.Providers = []string{"meet", "livekit"}
	in := o.signInAs(boss, "")
	if in.Status != http.StatusOK {
		t.Fatal(in.Text)
	}
	if a := o.post("/api/renew", map[string]any{"token": in.Token, "protocol": protocol}); a.Status != http.StatusOK {
		t.Fatal(a.Text)
	}
	c, err := o.connect(in.Token, "Boss", "PC")
	ok(t, err)
	const place = "hall/spot-1"
	c.say(map[string]string{"type": "spot", "place": place})
	call := c.next("call", nil)["token"].(string) // Meet is first, but nobody here has it
	if !o.inCall(call) {
		t.Fatal("no call")
	}
	c.say(map[string]string{"type": "provider", "place": place, "provider": "meet"})
	c.next("error", nil)
	login := o.login(o.site.URL, boss)
	login.Token = in.Token
	if a := o.post("/api/meet", login); a.Status != http.StatusForbidden {
		t.Fatal("Google did not allow it", a.Status)
	}
	if !o.inCall(call) {
		t.Fatal("a no from Google ended the call")
	}
}

func TestMeetIsOfTheSamePerson(t *testing.T) {
	o := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"gluwa.com"}, nil)
	o.config.Providers = []string{"livekit", "meet"}
	login := o.login(o.site.URL, alex)
	login.Token = o.signInAs(boss, "").Token
	if a := o.post("/api/meet", login); a.Status != http.StatusForbidden {
		t.Fatal("took the permission of somebody else", a.Status)
	}
	login = o.login(o.site.URL, alex)
	if a := o.post("/api/meet", login); a.Status != http.StatusUnauthorized {
		t.Fatal("took a permission from outside", a.Status)
	}
}

func TestCallWhenGoogleFails(t *testing.T) {
	o := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"gluwa.com"}, nil)
	api := httptest.NewServer(http.NotFoundHandler())
	defer api.Close()
	o.meetAPI = api.URL + "/"
	o.config.Providers = []string{"meet", "livekit"}
	token := o.signInAs(boss, "").Token
	o.allowMeet(token, boss)
	c, err := o.connect(token, "Boss", "PC")
	ok(t, err)
	c.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
	c.next("call", func(m map[string]any) bool { return m["provider"] == "livekit" })
}
