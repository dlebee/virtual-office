package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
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
	"golang.org/x/oauth2"
)

// googleAuth lets in who is on the list. Google says who somebody is. The key for calls and chats comes from us, so
// unlike with a password, whoever has this server could read them.
//
// The app opens Google for the client that we name, and brings us the code that Google gave it. We get the ID token for
// that. Offices share the client publicClient, which has no secret, so another one could try to use a sign-in that it got
// here. That is what the nonce in the token is for: the app makes it from our challenge, which
// works once, and the address that it is connected to. See nonceFor.
type googleAuth struct {
	key, salt string // the salt says which key it is
	issuer    string
	public    string      // the client at Google that has no secret, for signing in
	meet      string      // the one of this office for Google Meet, without a secret too; can be empty
	client    string      // another one of this office, of the type "Desktop app"; can be empty
	secret    string      // of that one
	seal      cipher.AEAD // for the permissions that people keep for us; see serveMeet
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
)

// publicClient is the one of 3D Virtual Office, for every office. It is of the type "iOS", which has no secret: Google only
// sends people back to the app, with a link that starts with the ID of the app. See desktop/google.
const publicClient = "469043082480-32f5vgcl8mmk936jfu8g9cmcvt7d9je8.apps.googleusercontent.com"
const appLink = "app.office.desktop:/google"

var validGoogleClient = regexp.MustCompile(`^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$`)

var googleIssuer = "https://accounts.google.com" // only a build with the tag fakegoogle can change it

var (
	errGoogleAgain = errors.New("that took too long; sign in with Google again")
	errOldApp      = errors.New("this version of the app is too old for this office; get the new one")
	errNotListed   = errors.New("you are not on the list of this office anymore")
)

func newGoogleAuth(issuer, addresses, tokenKey, client, secret string, allow []string) (*googleAuth, error) {
	if len(allow) == 0 {
		return nil, errors.New("google.allow in the configuration is empty, so nobody could sign in")
	}
	if (client == "") != (secret == "") {
		return nil, errors.New("OFFICE_GOOGLE_CLIENT_ID and OFFICE_GOOGLE_CLIENT_SECRET belong together; without both, the office uses the client of the app, which needs no secret")
	}
	mac := hmac.New(sha256.New, []byte(tokenKey))
	mac.Write([]byte("calls and chats"))
	key := hex.EncodeToString(mac.Sum(nil))
	mac.Reset()
	mac.Write([]byte("google meet permissions")) // not the key above: every app has that one
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return nil, err
	}
	seal, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	g := &googleAuth{seal: seal, key: key, salt: hashOf(key)[:32], issuer: issuer, public: publicClient, client: client, secret: secret, allow: allow, challenges: map[string]time.Time{}}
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

func (g *googleAuth) Key() string { return g.key }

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

// take uses up a challenge.
func (g *googleAuth) take(challenge string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	ends, ok := g.challenges[challenge]
	delete(g.challenges, challenge)
	return ok && time.Now().Before(ends)
}

// nonceFor is what the app has Google sign. An office that passes on our challenge as its own gets a token for its own
// address, which does not work here. The value is only known to the app until it signs in, so the code alone is no
// use to anybody. The same is in client/src/keys.ts.
func nonceFor(challenge, address, value string) string {
	return hashOf(challenge + "\n" + address + "\n" + value)
}

// Identify asks Google who it is. Every challenge gets one try, so nobody can make us ask again and again.
func (g *googleAuth) Identify(ctx context.Context, login Login) (Account, error) {
	return g.identify(ctx, login, nil)
}

func (g *googleAuth) identify(ctx context.Context, login Login, access *oauth2.TokenSource) (who Account, err error) {
	if login.Code == "" { // until test.5 the app went to Google by itself
		return who, errOldApp
	}
	if !validProof.MatchString(login.Value) || login.Redirect != appLink && !validRedirect.MatchString(login.Redirect) || !g.take(login.Challenge) {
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
	id := g.client
	if login.Redirect == appLink {
		id = g.public
		if access != nil {
			id = g.meet
		}
	}
	app := g.app(provider, id)
	if app.ClientID == "" {
		return who, errOldApp
	}
	app.RedirectURL = login.Redirect
	given, err := app.Exchange(webContext(ctx), login.Code, oauth2.VerifierOption(login.Verifier))
	if err != nil {
		return failed(err)
	}
	idToken, _ := given.Extra("id_token").(string)
	token, err := provider.Verifier(&oidc.Config{ClientID: app.ClientID}).Verify(ctx, idToken)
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
	if len(token.Audience) != 1 || token.Audience[0] != app.ClientID || said.App != "" && said.App != token.Audience[0] {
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
	if access != nil {
		scope, _ := given.Extra("scope").(string)
		if slices.Contains(strings.Fields(scope), "https://www.googleapis.com/auth/meetings.space.created") {
			*access = app.TokenSource(webContext(context.Background()), given)
		}
	}
	return who, nil
}

// app is a client at Google. Only one of them has a secret.
func (g *googleAuth) app(provider *oidc.Provider, id string) oauth2.Config {
	at := provider.Endpoint()
	at.AuthStyle = oauth2.AuthStyleInParams
	if id != g.client {
		return oauth2.Config{ClientID: id, Endpoint: at}
	}
	return oauth2.Config{ClientID: g.client, ClientSecret: g.secret, Endpoint: at}
}

func (g *googleAuth) Check(Login) error { return nil } // Identify did

func googleFromEnv(config *Config) (*googleAuth, error) {
	g, err := newGoogleAuth(googleIssuer, os.Getenv("OFFICE_URL"), os.Getenv("OFFICE_TOKEN_KEY"),
		os.Getenv("OFFICE_GOOGLE_CLIENT_ID"), os.Getenv("OFFICE_GOOGLE_CLIENT_SECRET"), config.Google.Allow)
	if err != nil {
		return nil, err
	}
	// What the office has of its own is for everything. Only without that, people sign in with the client of the app.
	if own := config.Google.Client; own != "" {
		g.public, g.meet = own, own
	} else if g.client != "" {
		g.public = ""
	}
	if slices.Contains(config.Providers, "meet") && g.meet == "" && g.client == "" {
		return nil, errors.New("call_providers has meet, which needs a client of your own at Google: put its ID in google.client. See the README")
	}
	return g, nil
}

var (
	validRedirect = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{1,5}$`)
	validDomain   = regexp.MustCompile(`^(\*\*?\.)?([a-z0-9-]+\.)+[a-z0-9-]+$`)
	validEmail    = regexp.MustCompile(`^[^@\s]+@([a-z0-9-]+\.)+[a-z0-9-]+$`)
)
