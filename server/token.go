package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

// Tokens signs the access tokens (JWT) that people get for signing in, in whatever way that was.
// The subject is the person. Everything after signing in only looks at the token.
type Tokens struct {
	key   []byte
	grant string // tokens from before it changed, such as with another password, no longer work
}

const (
	tokenIssuer = "office"
	tokenLife   = 30 * 24 * time.Hour // renewed at each visit
)

var errSignIn = errors.New("sign in again")

type claims struct {
	jwt.Claims
	Grant string `json:"grant"`

	// Only with Google: the confirmed address, the company, and which of their computers this is.
	Email       string `json:"email,omitempty"`
	Domain      string `json:"hd,omitempty"`
	Computer    string `json:"computer,omitempty"`
	MeetSession string `json:"meetSession,omitempty"` // opaque reference, never a Google token

	Guest bool `json:"guest,omitempty"` // the subject is the invitation
}

func newTokens(key, grant string) (*Tokens, error) {
	if len(key) < 32 {
		return nil, errors.New("OFFICE_TOKEN_KEY is missing or too short; use the output of: openssl rand -hex 32")
	}
	return &Tokens{key: []byte(key), grant: grant}, nil
}

// issue signs a token for somebody. After signing in with Google it is not made longer, so that Google is asked again
// now and then, and whoever left the company is out by then.
func (t *Tokens) issue(who claims) (string, error) {
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.HS256, Key: t.key}, (&jose.SignerOptions{}).WithType("JWT"))
	if err != nil {
		return "", err
	}
	now := time.Now()
	who.Issuer, who.IssuedAt, who.Grant = tokenIssuer, jwt.NewNumericDate(now), t.grant
	if who.Email == "" || who.Expiry == nil {
		who.Expiry = jwt.NewNumericDate(now.Add(tokenLife))
	}
	return jwt.Signed(signer).Claims(who).Serialize()
}

// signed says whose token this is, even if it no longer works.
func (t *Tokens) signed(token string) (c claims, err error) {
	parsed, err := jwt.ParseSigned(token, []jose.SignatureAlgorithm{jose.HS256})
	if err != nil {
		return c, errSignIn
	}
	if err := parsed.Claims(t.key, &c); err != nil || c.Issuer != tokenIssuer || c.Subject == "" {
		return claims{}, errSignIn
	}
	return c, nil
}

// check says whose token this is, if it works.
func (t *Tokens) check(token string) (claims, error) {
	c, err := t.signed(token)
	if err != nil || c.Grant != t.grant || c.Expiry == nil || c.ValidateWithLeeway(jwt.Expected{Time: time.Now()}, 0) != nil {
		return claims{}, errSignIn
	}
	return c, nil
}

// signedIn is for somebody who just signed in. With their old token, they stay the same person and keep their desk.
// With Google they are the same person everywhere, and the old token only says that this is the same computer.
func (t *Tokens) signedIn(old claims, account Account) (who claims) {
	if account.ID == "" {
		who.Subject = old.Subject
		if who.Subject == "" || old.Email != "" || old.Guest {
			who.Subject = randomID()
		}
		return who
	}
	mac := hmac.New(sha256.New, t.key) // others see it, and it should not tell them the account
	mac.Write([]byte("google:" + account.ID))
	who.Subject, who.Email, who.Domain = hex.EncodeToString(mac.Sum(nil)[:16]), account.Email, account.Domain
	if who.Computer = old.Computer; old.Subject != who.Subject || who.Computer == "" {
		who.Computer = randomID()
	}
	return who
}

func randomID() string {
	id := make([]byte, 8)
	rand.Read(id)
	return hex.EncodeToString(id)
}
