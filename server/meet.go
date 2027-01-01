package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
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
//
// The permission is theirs: it stays on their computer, sealed, so only this office can use it and only for them. We have it in memory while we run. The app
// brings it back after a restart, and "forget" ends it, at Google too.
func (s *Server) serveMeet(google *googleAuth) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(s.config.Providers, "meet") {
			http.Error(w, "this office has no Google Meet", http.StatusNotFound)
			return
		}
		var ask struct {
			Login
			Grant  string `json:"grant"`
			Forget bool   `json:"forget"`
		}
		if !read(w, r, &ask) || !fits(w, ask.app) {
			return
		}
		s.mu.Lock()
		who, _, err := s.admit(ask.Token)
		s.mu.Unlock()
		if err != nil || who.Email == "" {
			http.Error(w, "sign in to the office with Google first", http.StatusUnauthorized)
			return
		}
		if ask.Forget {
			s.mu.Lock()
			delete(s.meetSessions, who.Email)
			s.update()
			s.mu.Unlock()
			if permission, err := google.unseal(ask.Grant, who.Email); err == nil {
				google.revoke(r.Context(), permission)
			}
			respond(w, struct{}{})
			return
		}
		var source oauth2.TokenSource
		if ask.Grant != "" {
			source, err = google.restore(ask.Grant, who.Email)
			if errors.Is(err, errGrantOver) {
				http.Error(w, err.Error(), http.StatusForbidden)
				return
			} else if err != nil {
				slog.Warn("cannot use a permission for Google Meet", "error", err)
				http.Error(w, "Google does not answer", http.StatusBadGateway)
				return
			}
			s.useMeet(who.Email, source)
		} else {
			account, err := google.identify(r.Context(), ask.Login, &source)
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
			ask.Grant = s.keepMeet(google, who.Email, source, ask.Redirect)
		}
		respond(w, map[string]string{"grant": ask.Grant})
	}
}

// keepMeet takes a permission that Google just gave, and seals it for their computer to keep.
func (s *Server) keepMeet(google *googleAuth, email string, source oauth2.TokenSource, redirect string) (grant string) {
	if token, err := source.Token(); err == nil && token.RefreshToken != "" {
		permission := token.RefreshToken
		if redirect == appLink {
			permission = google.meet + " " + permission
		}
		grant = google.sealed(permission, email)
	}
	s.useMeet(email, source)
	return grant
}

func (s *Server) useMeet(email string, source oauth2.TokenSource) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.meetSessions == nil {
		s.meetSessions = map[string]meetSession{}
	}
	s.meetSessions[email] = meetSession{source, time.Now().Add(tokenLife)}
	for _, m := range s.meetings {
		delete(m.failed, email)
	}
	s.update()
}

var errGrantOver = errors.New("connect Google Meet again")

func (g *googleAuth) sealed(permission, email string) string {
	return base64.RawURLEncoding.EncodeToString(g.seal.Seal(nil, nil, []byte(permission), []byte(email)))
}

func (g *googleAuth) unseal(grant, email string) (string, error) {
	data, err := base64.RawURLEncoding.DecodeString(grant)
	if err != nil {
		return "", errGrantOver
	}
	permission, err := g.seal.Open(nil, nil, data, []byte(email))
	if err != nil {
		return "", errGrantOver
	}
	return string(permission), nil
}

// restore asks Google whether the permission still works.
func (g *googleAuth) restore(grant, email string) (oauth2.TokenSource, error) {
	permission, err := g.unseal(grant, email)
	if err != nil {
		return nil, err
	}
	provider, err := g.discover()
	if err != nil {
		return nil, err
	}
	// Only the client that got it can use it. Its ID is in front; without one, it is the client with a secret.
	id, token, ok := strings.Cut(permission, " ")
	if !ok {
		id, token = g.client, permission
	}
	if id == "" || id != g.client && id != g.meet {
		return nil, errGrantOver
	}
	app := g.app(provider, id)
	source := app.TokenSource(webContext(context.Background()), &oauth2.Token{RefreshToken: token})
	if _, err := source.Token(); isOver(err) {
		return nil, errGrantOver
	} else if err != nil {
		return nil, err
	}
	return source, nil
}

// isOver is when they took the permission back, or it is too old.
func isOver(err error) bool {
	var said *oauth2.RetrieveError
	return errors.As(err, &said) && said.ErrorCode == "invalid_grant"
}

// revoke does its best: the app forgets the permission anyway.
func (g *googleAuth) revoke(ctx context.Context, permission string) {
	provider, err := g.discover()
	if err != nil {
		return
	}
	var at struct {
		Revoke string `json:"revocation_endpoint"`
	}
	if provider.Claims(&at) != nil || at.Revoke == "" {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, at.Revoke, strings.NewReader(url.Values{"token": {permission[strings.Index(permission, " ")+1:]}}.Encode()))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		slog.Warn("cannot revoke a permission for Google Meet") // the error could have it in there
		return
	}
	response.Body.Close()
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
	over := false
	if !ok {
		_, err := source.Token()
		_, gone := meetGone.LoadAndDelete(source)
		over = gone || isOver(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if over && s.meetSessions[l.email].source == source {
		delete(s.meetSessions, l.email) // so the app asks them again
	}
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
			says := "Google could not create a Meet. The server log says why."
			if over {
				says = "Google does not let us create a Meet for you anymore. Connect Google Meet again."
			}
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
	if response.StatusCode/100 != 2 {
		var said struct {
			Error struct{ Status, Message string }
		}
		_ = json.NewDecoder(io.LimitReader(response.Body, 1<<16)).Decode(&said)
		slog.Warn("Google Meet refused", "path", path, "code", response.StatusCode, "status", said.Error.Status, "message", said.Error.Message)
		if response.StatusCode == http.StatusUnauthorized {
			meetGone.Store(source, true) // the permission is gone at Google
		}
		return false
	}
	return result == nil || json.NewDecoder(response.Body).Decode(result) == nil
}

// meetGone has the permissions that Google does not take any more, although their token is not old yet.
var meetGone sync.Map
