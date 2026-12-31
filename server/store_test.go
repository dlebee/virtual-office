package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDesksOutliveARestart(t *testing.T) {
	store := fileStore{filepath.Join(t.TempDir(), "state.json")}
	config, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	open := func() *Building {
		b, err := openBuilding(config, store, "pw")
		ok(t, err)
		return b
	}

	b := open()
	ana := b.enter("ana", "Ana", "red")
	ok(t, b.takeDesk(ana, "red/desk-1"))
	b.leave(ana)

	b = open()
	ben := b.enter("ben", "Ben", "red")
	refused(t, b.takeDesk(ben, "red/desk-1")) // hers, also while she is away
	ana = b.enter("ana", "Ana", "red")
	if ana.Desk != "red/desk-1" || ana.Area != "red" {
		t.Fatalf("not back at her desk: %+v", ana)
	}
	b.stand(ana, true)
	b = open()
	ok(t, b.takeDesk(b.enter("ben", "Ben", "red"), "red/desk-1"))

	// Desks of people who stay away for long are free again.
	ok(t, store.Save(Saved{Desks: map[string]Owner{
		"red/desk-1":  {ID: "ana", Name: "Ana", Seen: time.Now().AddDate(0, 0, -8)},
		"red/desk-2":  {ID: "dan", Name: "Dan", Seen: time.Now().AddDate(0, 0, -6)},
		"gone/desk-1": {ID: "eve", Name: "Eve", Seen: time.Now()},
	}}))
	b = open()
	ben = b.enter("ben", "Ben", "red")
	refused(t, b.takeDesk(ben, "red/desk-2"))
	ok(t, b.takeDesk(ben, "red/desk-1"))
	if len(b.desks) != 2 {
		t.Fatalf("a desk that no longer exists is kept: %v", b.desks)
	}

	ok(t, os.WriteFile(store.path, []byte("{"), 0o600))
	if _, err := openBuilding(config, store, "pw"); err == nil {
		t.Fatal("a broken file should stop the start, not lose the desks")
	}
}

func TestStandingOutlivesARestart(t *testing.T) {
	store := fileStore{filepath.Join(t.TempDir(), "state.json")}
	config, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	// A file from before people could stand.
	ok(t, os.WriteFile(store.path, []byte(`{"desks": {"red/desk-1": {"id": "ana", "name": "Ana", "seen": "2099-01-01T00:00:00Z"}}}`), 0o600))
	open := func() (*Building, *Person) {
		b, err := openBuilding(config, store, "pw")
		ok(t, err)
		return b, b.enter("ana", "Ana", "red")
	}
	b, ana := open()
	if ana.Desk != "red/desk-1" || b.desks[ana.Desk].Standing {
		t.Fatalf("should sit at her old desk: %+v", b.desks)
	}
	refused(t, b.setStanding(b.enter("guest", "Guest", ""), true)) // no desk
	ok(t, b.setStanding(ana, true))
	b, ana = open() // also without leaving first
	if !b.desks["red/desk-1"].Standing {
		t.Fatal("forgot that she stands")
	}
	ok(t, b.takeDesk(ana, "red/desk-2"))
	if !b.desks["red/desk-2"].Standing {
		t.Fatal("should still stand at another desk")
	}
	b.leave(ana)
	b, ana = open()
	ok(t, b.setStanding(ana, false))
	if b, ana = open(); b.desks[ana.Desk].Standing {
		t.Fatal("forgot that she sat down")
	}
	b.stand(ana, true)
	ok(t, b.takeDesk(b.enter("ben", "Ben", "red"), "red/desk-2"))
	if b.desks["red/desk-2"].Standing {
		t.Fatal("somebody else starts sitting")
	}
}

func TestChatsOutliveARestartButNotAnotherPassword(t *testing.T) {
	store := fileStore{filepath.Join(t.TempDir(), "state.json")}
	config, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	b, err := openBuilding(config, store, "pw")
	ok(t, err)
	ana := b.enter("ana", "Ana", "red")
	b.enter("ben", "Ben", "red")
	ok(t, b.joinSpot(ana, "hall/spot-1"))
	for _, channel := range []string{"area/hall", "area/red", directChannel("ana", "ben"), "spot/hall/spot-1"} {
		_, err := b.say(ana, channel, "sealed")
		ok(t, err)
	}
	b.save()
	for grant, want := range map[string]int{"pw": 3, "another": 0} { // never what was said at a meeting spot
		b, err := openBuilding(config, store, grant)
		ok(t, err)
		if len(b.chats) != want {
			t.Fatalf("with password %q there are %d chats, not %d", grant, len(b.chats), want)
		}
	}
}
