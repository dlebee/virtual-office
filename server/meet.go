package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"slices"
	"time"

	"golang.org/x/oauth2"
)

// meetSession is somebody's permission to create calls in Google Meet. They give it inside the office, if they want to.
// Signing in never asks for it, and everything else works without it.
type meetSession struct {
	source oauth2.TokenSource
	until  time.Time
}
type meeting struct {
	provider, code string
	on             *mediaServer // with LiveKit
	starting       bool
	space          string
	source         oauth2.TokenSource
	failed         map[string]bool
	invited        map[string]bool
}

var meetAddress = "https://meet.googleapis.com/v2/"
var meetCode = regexp.MustCompile(`^[a-z]{3}-[a-z]{4}-[a-z]{3}$`)
var spaceName = regexp.MustCompile(`^spaces/[a-zA-Z0-9_-]+$`)

// serveMeet takes the permission of somebody who is signed in already. It has to be the same Google account.
func (s *Server) serveMeet(google *googleAuth) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(s.config.Providers, "meet") {
			http.Error(w, "this office has no Google Meet", http.StatusNotFound)
			return
		}
		var login Login
		if !read(w, r, &login) || !fits(w, login.app) {
			return
		}
		s.mu.Lock()
		who, _, err := s.admit(login.Token)
		s.mu.Unlock()
		if err != nil || who.Email == "" {
			http.Error(w, "sign in to the office with Google first", http.StatusUnauthorized)
			return
		}
		var source oauth2.TokenSource
		account, err := google.identify(r.Context(), login, &source)
		switch {
		case err != nil:
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		case account.Email != who.Email:
			http.Error(w, "choose the Google account that you use in this office", http.StatusForbidden)
			return
		case source == nil:
			http.Error(w, "Google Meet was not allowed; the calls of the office still work", http.StatusForbidden)
			return
		}
		s.mu.Lock()
		if s.meetSessions == nil {
			s.meetSessions = map[string]meetSession{}
		}
		s.meetSessions[who.Email] = meetSession{source, time.Now().Add(tokenLife)}
		for _, m := range s.meetings {
			delete(m.failed, who.Email)
		}
		s.update()
		s.mu.Unlock()
		respond(w, struct{}{})
	}
}

// canMeet says whether this person can create a call in Google Meet.
func (s *Server) canMeet(l *link) bool {
	session := s.meetSessions[l.email]
	return l.email != "" && session.source != nil && time.Now().Before(session.until)
}

func (s *Server) anyoneCanMeet(place string) bool {
	for _, l := range s.links {
		if s.roomOf(l.person) == place && s.canMeet(l) {
			return true
		}
	}
	return false
}

// firstProvider is the one of the office, but nobody waits for Google Meet if there are calls here.
func (s *Server) firstProvider(place string) string {
	first := s.config.Providers[0]
	if first == "meet" && slices.Contains(s.config.Providers, "livekit") && !s.anyoneCanMeet(place) {
		return "livekit"
	}
	return first
}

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
			m.failed[l.email] = true
			says := "Google could not create a Meet. The Google Meet API may be off, or the permission is over."
			if slices.Contains(s.config.Providers, "livekit") {
				m.provider = "livekit"
				says += " This spot uses the call of the office."
			}
			s.send(l, errorMessage{"error", says})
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
		base = meetAddress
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
