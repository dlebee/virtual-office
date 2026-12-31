package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"
)

// The robot is somebody to try the office with, for who is alone. It lives in here: it has no account, cannot read the
// chats, which only the apps can, and has no camera or microphone. An admin calls it, and it does what they do.
const (
	robotID    = "test-robot"
	robotStays = 30 * time.Minute
)

var robotPace = time.Second // between looking where its person is

func (s *Server) callRobot(by *link) error {
	if !by.admin {
		return errors.New("only admins can call the robot")
	}
	if there := s.links[robotID]; there != nil {
		there.close(websocket.StatusNormalClosure, "sent away")
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), robotStays)
	l := &link{
		channels: map[string]bool{}, chatting: rate.NewLimiter(3, 10), reacting: rate.NewLimiter(2, 5), out: make(chan []byte, 256),
		close: func(websocket.StatusCode, string) { cancel() },
	}
	l.person = s.building.come(&Person{ID: robotID, User: robotID, Name: "Robo (test robot)", Called: "Robo (test robot)", Avatar: "astro"})
	s.links[robotID] = l
	go func() {
		defer cancel()
		defer s.part(l)
		s.liveAsRobot(ctx, l, by.person.ID)
	}()
	return nil
}

func (s *Server) liveAsRobot(ctx context.Context, l *link, owner string) {
	look := time.NewTicker(robotPace)
	defer look.Stop()
	greeted := false
	for {
		select {
		case <-ctx.Done():
			return
		case data := <-l.out:
			var heard struct{ Type, Kind, From, Person, Reaction, Spot, Meet string }
			if json.Unmarshal(data, &heard) != nil {
				continue
			}
			switch {
			case heard.Type == "react" && heard.Person == owner:
				s.handle(l, request{Type: "react", Reaction: heard.Reaction})
			case heard.Type == "call" && heard.Meet != "":
				slog.Info("the robot is at a Google Meet", "code", heard.Meet) // so whoever tests can send somebody there
			case heard.Type == "invite":
				s.handle(l, request{Type: "spot", Place: heard.Spot})
			case heard.Type == "ghost" && heard.Kind == "ask":
				s.handle(l, request{Type: "ghost-accept", Person: heard.From})
			}
		case <-look.C:
			if !greeted {
				greeted = true
				s.handle(l, request{Type: "react", Reaction: "wave"})
			}
			s.mu.Lock()
			person := s.building.people[owner]
			spot, here, ghost := "", l.person.Spot, s.building.ghosts.of[robotID] != nil
			if person != nil {
				spot = person.Spot
			}
			s.mu.Unlock()
			switch {
			case person == nil: // they went home
				return
			case ghost || spot == here:
			case spot == "":
				s.handle(l, request{Type: "back"})
			default:
				s.handle(l, request{Type: "spot", Place: spot})
			}
		}
	}
}
