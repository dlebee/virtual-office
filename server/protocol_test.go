package main

import (
	"strings"
	"testing"
)

func TestAppsAndServersKnowWhetherTheyGetAlong(t *testing.T) {
	was := protocol
	defer func() { protocol = was }()
	protocol = Protocol{Oldest: 3, Newest: 5}
	for _, c := range []struct {
		theirs *Protocol
		says   string
	}{
		{&Protocol{1, 2}, "too old"}, {&Protocol{1, 3}, ""}, {&Protocol{4, 4}, ""}, {&Protocol{2, 9}, ""},
		{&Protocol{5, 7}, ""}, {&Protocol{6, 7}, "too new"}, {&Protocol{5, 4}, "no range"}, {nil, "too old"},
	} {
		err := app{Protocol: c.theirs, Version: "1.2.3"}.check()
		if c.says == "" {
			ok(t, err)
		} else if err == nil || !strings.Contains(err.Error(), c.says) {
			t.Errorf("%v: should say %q, says %v", c.theirs, c.says, err)
		}
	}
	protocol = was
	ok(t, app{}.check()) // apps in use today
}
