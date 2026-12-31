package main

import (
	"bytes"
	"context"
	"encoding/json"
	"golang.org/x/oauth2"
	"net/http"
	"regexp"
	"time"
)

type meetSession struct {
	source oauth2.TokenSource
	until  time.Time
}
type meeting struct {
	provider, code string
	starting       bool
	space          string
	source         oauth2.TokenSource
	failed         map[string]bool
	invited        map[string]bool
}

var meetCode = regexp.MustCompile(`^[a-z]{3}-[a-z]{4}-[a-z]{3}$`)
var spaceName = regexp.MustCompile(`^spaces/[a-zA-Z0-9_-]+$`)

// The first authorized occupant creates one space. Never wait on Google under the office lock.
func (s *Server) createMeet(l *link, place string, m *meeting, source oauth2.TokenSource) {
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	var space struct{ Name, MeetingCode string }
	ok := s.meetPost(ctx, "spaces", source, struct{}{}, &space) && spaceName.MatchString(space.Name) && meetCode.MatchString(space.MeetingCode)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.meetings[place] != m {
		return
	}
	m.starting = false
	if s.links[l.person.ID] == l && s.roomOf(l.person) == place {
		if ok {
			m.code, m.space, m.source = space.MeetingCode, space.Name, source
			m.invited = map[string]bool{l.email: true}
		} else {
			if m.failed == nil {
				m.failed = map[string]bool{}
			}
			m.failed[l.meetSession] = true
			s.send(l, errorMessage{"error", "Google couldn't create a Meet. Check Meet API access or sign in again."})
		}
	}
	s.update()
}

func (s *Server) inviteMeet(place string, m *meeting, l *link) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if s.meetPost(ctx, m.space+"/members", m.source, map[string]string{"email": l.email}, nil) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.meetings[place] == m && s.links[l.person.ID] == l && s.roomOf(l.person) == place {
		s.send(l, errorMessage{"error", "Google could not add you automatically. Open Meet and ask to join."})
	}
}

func (s *Server) meetPost(ctx context.Context, path string, source oauth2.TokenSource, body, result any) bool {
	base := s.meetAPI
	if base == "" {
		base = "https://meet.googleapis.com/v2/"
	}
	data, err := json.Marshal(body)
	if err != nil {
		return false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+path, bytes.NewReader(data))
	if err != nil {
		return false
	}
	token, err := source.Token()
	if err != nil {
		return false
	}
	token.SetAuthHeader(req)
	req.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode/100 == 2 && (result == nil || json.NewDecoder(response.Body).Decode(result) == nil)
}
