package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestOfficeBoards(t *testing.T) {
	c, err := loadConfig("office.yaml")
	if err != nil {
		t.Fatal(err)
	}
	c.Boards = []Board{{Source: "pocket-gecko", Tokens: []string{"creditcoin-2"}, Place: "square-nw"}}
	if err = c.check(); err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(c)
	if err != nil || !strings.Contains(string(data), `"boards":[{"source":"pocket-gecko","tokens":["creditcoin-2"],"place":"square-nw"}]`) {
		t.Fatal(string(data), err)
	}
	c.Boards = append(c.Boards, c.Boards[0])
	if c.check() == nil {
		t.Error("accepted duplicate place")
	}
	c.Boards = c.Boards[:1]
	c.Boards[0].Place = "nowhere"
	if c.check() == nil {
		t.Error("accepted unknown place")
	}
	c.Boards[0].Place = "square-nw"
	for _, source := range []string{"https://example.com", "bad/..@v1", "org/repo"} {
		c.Boards[0].Source = source
		if c.check() == nil {
			t.Errorf("accepted %q", source)
		}
	}
	for _, source := range []string{"world-clock", "org/repo@v1"} {
		c.Boards[0].Source = source
		if err = c.check(); err != nil {
			t.Fatal(err)
		}
	}
	six := []string{"eastern", "central", "pacific", "belgium", "georgia", "korea"}
	c.Boards[0].Tokens = six
	if c.check() == nil {
		t.Error("accepted six tokens for a board that is no clock")
	}
	c.Boards[0].Source = "world-clock"
	if err = c.check(); err != nil {
		t.Fatal(err)
	}
	c.Boards[0].Tokens = []string{"abc", "abc"}
	if c.check() == nil {
		t.Error("accepted duplicate token")
	}
}
