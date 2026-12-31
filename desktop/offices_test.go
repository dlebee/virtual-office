package main

import (
	"os"
	"slices"
	"strings"
	"testing"
)

// What every page was told last: "shown", "looking" and "side by side", as letters.
func seen(s *offices) (all []string) {
	for _, o := range s.list {
		said := ""
		for _, what := range []string{"shown", "looking", "sideBySide"} {
			if strings.Contains(o.page.last["here"], `"`+what+`":true`) {
				said += what[:2] + " "
			}
		}
		all = append(all, strings.TrimSpace(said))
	}
	return all
}

func TestSideBySide(t *testing.T) {
	s, err := openOffices(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	is := func(when string, want ...string) {
		t.Helper()
		if got := seen(s); !slices.Equal(got, want) {
			t.Errorf("%s: %q, not %q", when, got, want)
		}
	}
	enter := func(o *office, name string) { s.report(o, report{Name: &name, Connected: true}) }
	s.update(func() { s.focused = true })
	north := s.list[0]
	enter(north, "North")
	s.sideBySide(true)
	is("with one office nothing changes", "sh lo")

	s.add("")
	south := s.list[1]
	s.sideBySide(true)
	is("nobody is signed in at the second", "", "sh lo")
	enter(south, "South")
	is("signing in does not change the view", "", "sh lo")

	before, _ := os.ReadFile(s.file("offices"))
	s.sideBySide(true)
	is("side by side", "sh si", "sh lo si")
	if after, _ := os.ReadFile(s.file("offices")); string(after) != string(before) {
		t.Errorf("it was written down: %s", after)
	}
	s.touch(north)
	is("a click in the other", "sh lo si", "sh si")
	s.startCall(north)
	if north.inCall != true || south.inCall {
		t.Error("the call is not in North alone")
	}

	s.show(south.ID)
	is("one fills the window", "", "sh lo")
	s.touch(north)
	is("a late click changes nothing", "", "sh lo")

	s.sideBySide(true)
	s.add("")
	is("a new page fills the window", "", "", "sh lo")
	s.sideBySide(true)
	is("and gives way", "sh lo si", "sh si", "")
	s.open(south.ID, "area/hall")
	is("a notification fills the window", "", "sh lo", "")

	s.sideBySide(true)
	enter(north, "")
	is("only one is left", "", "sh lo", "")
	enter(north, "North")
	is("and it does not come back by itself", "", "sh lo", "")
	s.sideBySide(true)
	s.touch(north)
	s.remove(south.ID)
	is("removing one", "sh lo", "")
}

// Two offices can have different accounts in Google Meet, also after a restart.
func TestEveryOfficeHasItsOwnGoogle(t *testing.T) {
	folder := t.TempDir()
	s, err := openOffices(folder)
	if err != nil {
		t.Fatal(err)
	}
	var gone []string
	s.forget = func(profile string) { gone = append(gone, profile) }
	enter := func(o *office, name, server string) { s.report(o, report{Name: &name, Server: server}) }
	a := s.list[0]
	enter(a, "A", "https://a.example")
	s.add("")
	b := s.active
	enter(b, "B", "https://b.example")
	one, two := s.profileOf(a), s.profileOf(b)
	if one == two || len(one) != 36 || s.profileOf(a) != one {
		t.Fatal(one, two)
	}
	again, err := openOffices(folder)
	if err != nil || again.profileOf(again.list[0]) != one || again.profileOf(again.list[1]) != two {
		t.Fatal("it should stay after a restart", err)
	}
	enter(a, "", "")
	enter(a, "A", "https://a.example")
	if s.profileOf(a) != one || len(gone) != 0 {
		t.Error("signing in again should not change it")
	}
	enter(a, "C", "https://c.example")
	s.remove(b.ID)
	if s.profileOf(a) == one || strings.Join(gone, " ") != one+" "+two {
		t.Error("those of other offices should be gone:", gone)
	}
}

func TestDevices(t *testing.T) {
	folder := t.TempDir()
	s, err := openOffices(folder)
	if err != nil {
		t.Fatal(err)
	}
	if s.devices.Volume != 100 {
		t.Errorf("it starts at %d%%", s.devices.Volume)
	}
	for _, good := range []string{`{"picked":{"audioinput":"Headset"}}`, `{"volume":40}`, `{"known":{"videoinput":["Camera"]}}`, `{"picked":{"videoinput":""}}`} {
		if err := s.setDevices([]byte(good)); err != nil {
			t.Errorf("%s: %v", good, err)
		}
	}
	for _, bad := range []string{`{"volume":101}`, `{"volume":-1}`, `{"picked":{"keyboard":"x"}}`, `{"known":{"keyboard":[]}}`, `no`} {
		if s.setDevices([]byte(bad)) == nil {
			t.Errorf("%s was fine", bad)
		}
	}
	want := `{"picked":{"audioinput":"Headset","videoinput":""},"known":{"videoinput":["Camera"]},"volume":40}`
	if got := s.list[0].page.last["devices"]; got != want {
		t.Errorf("an office heard %s", got)
	}
	again, err := openOffices(folder)
	if err != nil {
		t.Fatal(err)
	}
	if again.devices.Volume != 40 || again.devices.Picked["audioinput"] != "Headset" {
		t.Errorf("after a restart: %+v", again.devices)
	}
}

// A page of an office that is gone must not be taken for the one of the next office.
func TestLeavingTheLast(t *testing.T) {
	s, err := openOffices(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for range 3 {
		before := s.list[0].ID
		s.remove(before)
		if len(s.list) != 1 || s.active != s.list[0] || s.list[0].ID == before {
			t.Fatalf("after leaving %d there is %+v", before, s.list[0])
		}
	}
}
