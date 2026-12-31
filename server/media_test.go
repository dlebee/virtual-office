package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
)

// fakeLiveKit only says which calls it has, and notes who comes to one.
type fakeLiveKit struct {
	livekit.RoomService
	*mediaServer
	rooms atomic.Pointer[[]*livekit.Room]
	off   atomic.Bool
	came  atomic.Int32
}

func (f *fakeLiveKit) ListRooms(context.Context, *livekit.ListRoomsRequest) (*livekit.ListRoomsResponse, error) {
	return &livekit.ListRoomsResponse{Rooms: *f.rooms.Load()}, nil
}

func (f *fakeLiveKit) has(calls map[string]uint32) {
	rooms := []*livekit.Room{}
	for name, people := range calls {
		rooms = append(rooms, &livekit.Room{Name: name, NumParticipants: people})
	}
	f.rooms.Store(&rooms)
}

func newFakeLiveKit(t *testing.T, name string) *fakeLiveKit {
	f := &fakeLiveKit{}
	f.has(nil)
	api := livekit.NewRoomServiceServer(f)
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case f.off.Load():
			http.Error(w, "off", http.StatusBadGateway)
		case strings.HasPrefix(r.URL.Path, "/rtc"):
			f.came.Add(1)
		default:
			token, err := auth.ParseAPIToken(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
			if err == nil {
				_, _, err = token.Verify("secret of " + name)
			}
			if err != nil {
				http.Error(w, "who are you", http.StatusUnauthorized)
				return
			}
			api.ServeHTTP(w, r)
		}
	}))
	t.Cleanup(site.Close)
	var err error
	f.mediaServer, err = newMediaServer(name, site.URL, "office", "secret of "+name)
	ok(t, err)
	return f
}

func TestMediaServers(t *testing.T) {
	o, _ := guestOffice(t, memoryStore{})
	one, two := newFakeLiveKit(t, "one"), newFakeLiveKit(t, "two")
	o.media = []*mediaServer{one.mediaServer, two.mediaServer}
	look := func() { o.lookAtMedia(t.Context()) }
	person := func(who map[string]any, name string) *client {
		c, err := o.connect(o.signInAs(who, "").Token, name, name)
		ok(t, err)
		return c
	}
	goTo := func(c *client, place string) (token, on string) {
		t.Helper()
		c.say(map[string]string{"type": "spot", "place": place})
		return c.inCallAt(o, place)
	}

	// Another office has a large call on the first one, and two small ones are less than that.
	one.has(map[string]uint32{"another/hall/spot-1": 5})
	two.has(map[string]uint32{"another/hall/spot-2": 2, "another/hall/spot-3": 2})
	look()
	a, b, c := person(boss, "A"), person(alex, "B"), person(boss, "C")
	callA, on := goTo(a, "hall/spot-1")
	if on != "two" {
		t.Fatal("started on the busy one")
	}
	if _, on := goTo(b, "hall/spot-1"); on != "two" {
		t.Fatal("one meeting on two servers")
	}
	// What is ours counts at once, and not twice when the server says it, too.
	one.has(nil)
	two.has(map[string]uint32{"test/hall/spot-1": 2})
	look()
	if two.others != 0 {
		t.Fatal("counted our own call as one of others")
	}
	if _, on := goTo(c, "red/spot-1"); on != "one" {
		t.Fatal("the second meeting went to the same one")
	}
	reach := func(token string) int {
		r, err := http.Get(o.site.URL + "/media/rtc?access_token=" + token)
		ok(t, err)
		r.Body.Close()
		return r.StatusCode
	}
	if reach(callA) != http.StatusOK || two.came.Load() != 1 || one.came.Load() != 0 {
		t.Fatal("led to the wrong server")
	}

	// One miss is nothing. Then the meeting goes on elsewhere, for all in it, and stays there when the server is back.
	two.off.Store(true)
	look()
	if o.callOf(callA) == nil {
		t.Fatal("gave up at once")
	}
	look()
	callA, on = a.inCallAt(o, "hall/spot-1")
	if _, other := b.inCallAt(o, "hall/spot-1"); on != "one" || other != "one" {
		t.Fatal("not moved")
	}
	if reach(callA) != http.StatusOK || one.came.Load() != 1 {
		t.Fatal("not let in there")
	}
	two.off.Store(false)
	look()
	if at := o.callOf(callA); at == nil || at.name != "one" {
		t.Fatal("moved back")
	}

	// Without any, meetings wait for one.
	for _, x := range []*client{a, b, c} {
		x.say(map[string]string{"type": "back"})
		x.next("call", func(m map[string]any) bool { return m["place"] == "" })
	}
	one.off.Store(true)
	two.off.Store(true)
	look()
	look()
	a.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
	a.next("error", nil)
	two.off.Store(false)
	look()
	if _, on := a.inCallAt(o, "hall/spot-1"); on != "two" {
		t.Fatal("did not go on")
	}
}

// inCallAt waits for the call, and says where it is.
func (c *client) inCallAt(o *testOffice, place string) (token, on string) {
	c.t.Helper()
	token = c.next("call", func(m map[string]any) bool { return m["place"] == place && m["token"] != "" })["token"].(string)
	if at := o.callOf(token); at != nil {
		on = at.name
	}
	return token, on
}

func TestParseMedia(t *testing.T) {
	here := &mediaServer{name: "here"}
	list, err := parseMedia(" here, http://10.0.0.5:7880/ ,https://calls.example.com", "key", "secret", here)
	if err != nil || len(list) != 3 || list[0] != here || list[1].name != "http://10.0.0.5:7880" {
		t.Fatal(list, err)
	}
	for _, wrong := range []string{"", ",", "10.0.0.5:7880", "ws://10.0.0.5", "http://a/b", "http://a,http://a/", "http://x@a"} {
		if _, err := parseMedia(wrong, "key", "secret", here); err == nil {
			t.Error(wrong)
		}
	}
	if _, err := parseMedia("http://a", "", "", here); err == nil {
		t.Error("without a key")
	}
}
