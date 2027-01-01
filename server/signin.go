package main

import (
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/livekit/protocol/auth"
	"golang.org/x/oauth2"
)

// Login is what somebody sends to sign in. Which parts depends on the way.
type Login struct {
	app
	Token string `json:"token"` // an old one, if they have it
	Proof string `json:"proof"` // of the password; of the secret and the code for an invitation
	// Google
	Code      string `json:"code"`      // from Google
	Verifier  string `json:"verifier"`  // of the code (PKCE)
	Redirect  string `json:"redirect"`  // where the app got the code
	Challenge string `json:"challenge"` // of ours
	Value     string `json:"value"`     // of the app; see nonceFor
	Meet      bool   `json:"meet"`      // they were asked for Google Meet on the same page
	// an invitation
	Invitation string `json:"invitation"`
	Link       string `json:"link"` // the proof of its secret
	Name       string `json:"name"` // the full name of the guest
}

// you is what somebody is told about themselves.
type you struct {
	Name  string `json:"name,omitempty"` // at Google, or as a guest
	Email string `json:"email,omitempty"`
	Admin bool   `json:"admin"`
	Guest bool   `json:"guest"`
}

// fits says no to an app that does not get along with this server.
func fits(w http.ResponseWriter, a app) bool {
	err := a.check()
	if err != nil {
		http.Error(w, err.Error(), http.StatusUpgradeRequired)
	}
	return err == nil
}

// serveLogin and serveRenew both give an access token and what the office looks like: for signing in, and for coming
// back with a token that still works.
func (s *Server) serveLogin(w http.ResponseWriter, r *http.Request) {
	var login Login
	if !read(w, r, &login) || !fits(w, login.app) {
		return
	}
	old, err := s.tokens.signed(login.Token)
	known := err == nil
	from := addressOf(r, s.proxies)
	var account Account
	err = nil
	var meet oauth2.TokenSource // only if they allowed it; signing in works without
	google, _ := s.auth.(*googleAuth)
	if login.Invitation != "" {
	} else if google != nil && login.Meet && slices.Contains(s.config.Providers, "meet") {
		account, err = google.identify(r.Context(), login, &meet)
	} else {
		account, err = s.auth.Identify(r.Context(), login)
	}
	var who claims
	var name string
	if err == nil {
		wait := s.guesses.try(from, known, func() bool {
			who, name, err = s.signIn(login, account, old)
			var guess wrong
			return errors.As(err, &guess)
		})
		if wait != nil {
			http.Error(w, wait.Error(), http.StatusTooManyRequests)
			return
		}
	}
	if err != nil {
		slog.Warn("a sign-in failed", "from", from, "app", cleanName(login.Version), "error", err)
		http.Error(w, err.Error(), http.StatusUnauthorized)
		return
	}
	grant := ""
	if meet != nil && who.Email != "" {
		grant = s.keepMeet(google, who.Email, meet, login.Redirect)
	}
	s.letIn(w, who, name, grant)
}

func (s *Server) signIn(login Login, account Account, old claims) (who claims, name string, err error) {
	if login.Invitation != "" {
		s.mu.Lock()
		defer s.mu.Unlock()
		guest, err := s.building.redeem(login.Invitation, login.Link, login.Proof, cleanName(login.Name))
		if err != nil {
			return who, "", err
		}
		who.Subject, who.Guest = guest.ID, true
		return who, guest.Full, nil
	}
	if err := s.auth.Check(login); err != nil {
		return who, "", err
	}
	return s.tokens.signedIn(old, account), account.Name, nil
}

func (s *Server) serveRenew(w http.ResponseWriter, r *http.Request) {
	var renew struct {
		app
		Token string `json:"token"`
	}
	if !read(w, r, &renew) || !fits(w, renew.app) {
		return
	}
	s.mu.Lock()
	who, guest, err := s.admit(renew.Token)
	s.mu.Unlock()
	if err != nil {
		http.Error(w, err.Error(), http.StatusUnauthorized)
		return
	}
	name := ""
	if guest != nil {
		name = guest.Full
	}
	s.letIn(w, who, name, "")
}

// letIn also gives the sealed permission for Google Meet, if they just gave one: their computer keeps it.
func (s *Server) letIn(w http.ResponseWriter, who claims, name, grant string) {
	token, err := s.tokens.issue(who)
	if err != nil {
		slog.Error("no token", "error", err)
		http.Error(w, "could not sign you in", http.StatusInternalServerError)
		return
	}
	answer := map[string]any{"token": token, "config": s.config, "key": s.auth.Key(),
		"you": you{Name: name, Email: who.Email, Admin: s.isAdmin(who), Guest: who.Guest}}
	if grant != "" {
		answer["grant"] = grant
	}
	respond(w, answer)
}

// admit looks at a token, and whether its person may still come in: the list or their visit may have changed since.
// The caller has s.mu.
func (s *Server) admit(token string) (claims, *Guest, error) {
	who, err := s.tokens.check(token)
	if err != nil {
		return claims{}, nil, err
	}
	if who.Guest {
		guest := s.building.guests[who.Subject]
		if guest == nil || !guest.Used || guest.over(time.Now()) {
			return claims{}, nil, errVisitOver
		}
		return who, guest, nil
	}
	if err := s.auth.Allowed(Account{Email: who.Email, Domain: who.Domain}); err != nil {
		return claims{}, nil, err
	}
	return who, nil, nil
}

// isAdmin is only for people whose address Google confirmed.
func (s *Server) isAdmin(who claims) bool {
	return !who.Guest && who.Email != "" && slices.Contains(s.config.Admins, who.Email)
}

// serveMedia lets people into the call of the place they are at now, at the server that has it. The tokens for calls work
// a little longer than that.
func (s *Server) serveMedia(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("access_token")
	if token == "" {
		token = strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	}
	at := s.callOf(token)
	if at == nil {
		http.Error(w, "you are not in that call", http.StatusUnauthorized)
		return
	}
	s.proxyTo(at).ServeHTTP(w, r)
}

// callOf is the server that a token is for, or nil if they are not in that call now.
func (s *Server) callOf(token string) *mediaServer {
	parsed, err := auth.ParseAPIToken(token)
	if err != nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	l := s.links[parsed.Identity()]
	if l == nil || l.room == "" {
		return nil
	}
	_, grants, err := parsed.Verify(l.offer.on.secret)
	if err != nil || grants.Video == nil || grants.Identity != l.person.ID || grants.Video.Room != s.roomName(l.room) {
		return nil
	}
	return l.offer.on
}
