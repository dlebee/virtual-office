package main

import "testing"

func TestGhostMeetings(t *testing.T) {
	b, enter := testBuilding(t)
	for _, id := range []string{"ana", "ben", "dan", "eve"} {
		enter(id)
	}
	g := &b.ghosts
	refused(t, g.accept("ben", "ana")) // nobody asked
	g.ask("ana", "ben")
	if g.of["ana"] != nil {
		t.Fatal("started before the other one accepted")
	}
	ok(t, g.accept("ben", "ana"))
	refused(t, g.accept("ben", "ana")) // only once
	if g.of["ana"] == nil || g.of["ana"] != g.of["ben"] {
		t.Fatal("not together")
	}
	channel := g.of["ana"].ID
	_, err := b.say(b.people["ana"], channel, "psst")
	ok(t, err)
	_, err = b.say(b.people["dan"], channel, "hello?")
	refused(t, err)

	// A third person needs two people in the call, and has to accept.
	others, err := g.propose("ana", "dan")
	ok(t, err)
	if len(others) != 1 || others[0] != "ben" {
		t.Fatalf("asked %v to agree", others)
	}
	refused(t, g.accept("dan", "ana"))
	refused(t, g.agree("ana", "dan")) // her own idea
	refused(t, g.agree("eve", "dan"))
	ok(t, g.agree("ben", "dan"))
	ok(t, g.accept("dan", "ben"))
	if len(g.of["ana"].Members) != 3 {
		t.Fatal("dan is not in")
	}

	// Going to a meeting spot leaves it, and the last one is not left alone in it.
	ok(t, b.joinSpot(b.people["dan"], "hall/spot-1"))
	b.leave(b.people["ben"])
	if len(g.of) != 0 {
		t.Fatalf("still going on: %v", g.of)
	}
	b.forget()
	if b.chats[channel] != nil {
		t.Fatal("its chat is still there")
	}
}
