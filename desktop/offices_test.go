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
