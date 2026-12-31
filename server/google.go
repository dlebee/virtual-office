package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

// googleAuth lets in who is on the list and knows the office passphrase. Google says who somebody is. The passphrase
// is for the encryption: like the password in the other mode, we only have a hash of a proof of it.
//
// The app signs people in with Google by itself, and brings us an ID token. All offices accept tokens for the same app,
// so another office could try to use a token that it got here. That is what the nonce in the token is for: the app makes
// it from our challenge, which works once, and the address that it is connected to. See nonceFor.
type googleAuth struct {
	*passwordAuth
	issuer    string
	clients   []string // the apps
	allow     []string
	addresses []string // of this office, as people type them

	finding  sync.Mutex
	provider *oidc.Provider

	mu         sync.Mutex
	challenges map[string]time.Time // until when they work
}

const (
	challengeLife  = 10 * time.Minute
	mostChallenges = 10_000

	ourApp = "469043082480-k75gjfrulrcmq6dhbvqghhni2d8b7197.apps.googleusercontent.com" // also in packaging/app.env
)

var googleIssuer = "https://accounts.google.com" // only a build with the tag fakegoogle can change it

var (
	errWrongPassphrase = wrong("that is not the office passphrase")
	errGoogleAgain     = errors.New("that took too long; sign in with Google again")
	errNotListed       = errors.New("you are not on the list of this office anymore")
)

func newGoogleAuth(issuer, addresses, check string, clients, allow []string) (*googleAuth, error) {
	password, err := newPasswordAuth(check)
	if err != nil {
		return nil, err
	}
	if len(allow) == 0 {
		return nil, errors.New("google.allow in the configuration is empty, so nobody could sign in")
	}
	if len(clients) == 0 {
		clients = []string{ourApp}
	}
	g := &googleAuth{passwordAuth: password, issuer: issuer, clients: clients, allow: allow, challenges: map[string]time.Time{}}
	for text := range strings.SplitSeq(addresses, ",") {
		address, err := cleanAddress(text)
		if err != nil {
			return nil, err
		}
		g.addresses = append(g.addresses, address)
	}
	return g, nil
}

// cleanAddress writes an address like the client does in client/src/server.ts.
func cleanAddress(text string) (string, error) {
	at, err := url.Parse(strings.TrimSpace(text))
	if err != nil || at.Scheme != "https" && at.Scheme != "http" || at.Hostname() == "" || at.RawQuery != "" || at.Fragment != "" || at.User != nil {
		return "", errors.New("OFFICE_URL must have the addresses that people type for this office, like https://office.example.com")
	}
	host := strings.ToLower(at.Host)
	host = strings.TrimSuffix(host, map[string]string{"https": ":443", "http": ":80"}[at.Scheme])
	return at.Scheme + "://" + host + strings.TrimRight(at.Path, "/"), nil
}

func (g *googleAuth) Describe() map[string]string {
	return map[string]string{"mode": "google", "salt": g.salt}
}

// Grant is not the one of password mode, or tokens from there would work here.
func (g *googleAuth) Grant() string { return "google:" + g.salt }

func (g *googleAuth) Allowed(who Account) error {
	if !onList(g.allow, who) {
		return errNotListed
	}
	return nil
}

// onList looks for an account that owns its address; see ownsEmail.
//
// For a company it is the domain that Google signs (hd) that counts, not the end of the address: anybody can make a
// Google account with an address that they have elsewhere. Google only says that hd is "the domain associated with the
// Google Workspace or Cloud organization of the user", not whether people on a second domain of a company get that one
// or the first. So whoever is refused sees what Google said.
func onList(allow []string, who Account) bool {
	if who.Email == "" {
		return false
	}
	return slices.ContainsFunc(allow, func(entry string) bool {
		switch {
		case strings.Contains(entry, "@"):
			return who.Email == entry
		case entry == "gmail.com":
			return who.Domain == "" && strings.HasSuffix(who.Email, "@gmail.com")
		case strings.HasPrefix(entry, "**."):
			return strings.HasSuffix(who.Domain, entry[2:])
		case strings.HasPrefix(entry, "*."):
			_, parent, _ := strings.Cut(who.Domain, ".")
			return parent == entry[2:]
		default:
			return who.Domain == entry
		}
	})
}

// ownsEmail is Google's rule for when an address surely belongs to who signs in: it is a Gmail address, or it is
// verified and the account is of a company (hd). Without hd, "verified" only means that it was theirs at some time.
// https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
func ownsEmail(email string, verified bool, domain string) bool {
	return verified && (domain != "" || strings.HasSuffix(email, "@gmail.com"))
}

func (g *googleAuth) discover() (*oidc.Provider, error) {
	g.finding.Lock()
	defer g.finding.Unlock()
	if g.provider == nil {
		provider, err := oidc.NewProvider(webContext(context.Background()), g.issuer) // it gets new keys later, too
		if err != nil {
			return nil, err
		}
		g.provider = provider
	}
	return g.provider, nil
}

func webContext(ctx context.Context) context.Context {
	return oidc.ClientContext(ctx, &http.Client{Timeout: 10 * time.Second})
}

func (g *googleAuth) challenge() string {
	g.mu.Lock()
	defer g.mu.Unlock()
	for old, ends := range g.challenges {
		if time.Now().After(ends) || len(g.challenges) >= mostChallenges {
			delete(g.challenges, old)
		}
	}
	challenge := rand.Text()
	g.challenges[challenge] = time.Now().Add(challengeLife)
	return challenge
}

func (g *googleAuth) waiting(challenge string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	ends, ok := g.challenges[challenge]
	return ok && time.Now().Before(ends)
}

// nonceFor is what the app has Google sign. An office that passes on our challenge as its own gets a token for its own
// address, which does not work here. The value is only known to the app until it signs in, so the token alone is no
// use to anybody. The same is in client/src/keys.ts.
func nonceFor(challenge, address, value string) string {
	return hashOf(challenge + "\n" + address + "\n" + value)
}

// Identify looks at the ID token. It may have to get Google's keys first.
func (g *googleAuth) Identify(ctx context.Context, login Login) (who Account, err error) {
	if !g.waiting(login.Challenge) || !validProof.MatchString(login.Value) {
		return who, errGoogleAgain
	}
	failed := func(err error) (Account, error) {
		slog.Warn("a Google sign-in failed", "error", err)
		return Account{}, errors.New("Google did not confirm who you are; try again")
	}
	provider, err := g.discover()
	if err != nil {
		return failed(err)
	}
	token, err := provider.Verifier(&oidc.Config{SkipClientIDCheck: true}).Verify(ctx, login.IDToken) // we have several; see below
	if err != nil {
		return failed(err)
	}
	var said struct {
		App      string `json:"azp"`
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
		Domain   string `json:"hd"`
		Name     string `json:"name"`
	}
	if err := token.Claims(&said); err != nil {
		return failed(err)
	}
	if len(token.Audience) != 1 || !slices.Contains(g.clients, token.Audience[0]) || said.App != "" && said.App != token.Audience[0] {
		return failed(errors.New("the token is for another app"))
	}
	if age := time.Since(token.IssuedAt); age > challengeLife || age < -time.Minute {
		return failed(errors.New("the token is not new"))
	}
	if !slices.ContainsFunc(g.addresses, func(address string) bool {
		return subtle.ConstantTimeCompare([]byte(token.Nonce), []byte(nonceFor(login.Challenge, address, login.Value))) == 1
	}) {
		slog.Warn("a Google sign-in was for another address than those in OFFICE_URL")
		return who, errors.New("this office does not know the address that you used for it; whoever runs it can add it to OFFICE_URL")
	}
	who = Account{ID: token.Subject, Email: strings.ToLower(said.Email), Domain: strings.ToLower(said.Domain), Name: cleanName(said.Name)}
	if !ownsEmail(who.Email, said.Verified, who.Domain) {
		return who, fmt.Errorf("%s is not managed by a company at Google, and it is not a Gmail address, so Google cannot say for sure whose it is", who.Email)
	}
	if !onList(g.allow, who) {
		of := "no company"
		if who.Domain != "" {
			of = who.Domain
		}
		return who, fmt.Errorf("%s (Google says: of %s) is not on the list of this office", who.Email, of)
	}
	return who, nil
}

// Check is for the passphrase. When it is right, the challenge is used up, and the token with it.
func (g *googleAuth) Check(login Login) error {
	if g.passwordAuth.Check(login) != nil {
		return errWrongPassphrase
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if ends, ok := g.challenges[login.Challenge]; !ok || time.Now().After(ends) {
		return errGoogleAgain
	}
	delete(g.challenges, login.Challenge)
	return nil
}

func googleFromEnv(config *Config) (*googleAuth, error) {
	return newGoogleAuth(googleIssuer, os.Getenv("OFFICE_URL"), os.Getenv("OFFICE_PASSWORD_CHECK"), config.Google.Clients, config.Google.Allow)
}

var (
	validDomain = regexp.MustCompile(`^(\*\*?\.)?([a-z0-9-]+\.)+[a-z0-9-]+$`)
	validEmail  = regexp.MustCompile(`^[^@\s]+@([a-z0-9-]+\.)+[a-z0-9-]+$`)
)
