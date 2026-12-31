package main

import (
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

func TestTokens(t *testing.T) {
	const key = "0123456789abcdef0123456789abcdef"
	refused(t, func() error { _, err := newTokens("short", "a"); return err }())
	tokens, err := newTokens(key, "first password")
	ok(t, err)
	token, err := tokens.issue(tokens.signedIn(claims{}, Account{}))
	ok(t, err)
	person, err := tokens.check(token)
	ok(t, err)

	// A new password ends old tokens, but whoever signs in again stays the same person.
	changed, err := newTokens(key, "second password")
	ok(t, err)
	refused(t, func() error { _, err := changed.check(token); return err }())
	old, err := changed.signed(token)
	ok(t, err)
	token, err = changed.issue(changed.signedIn(old, Account{}))
	ok(t, err)
	if again, err := changed.check(token); err != nil || again.Subject != person.Subject {
		t.Fatalf("became %q: %v", again.Subject, err)
	}

	other, err := newTokens("another key, also long enough to use", "second password")
	ok(t, err)
	forged, err := other.issue(person)
	ok(t, err)
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.HS256, Key: []byte(key)}, nil)
	ok(t, err)
	expired, err := jwt.Signed(signer).Claims(claims{Grant: "second password", Claims: jwt.Claims{
		Issuer: tokenIssuer, Subject: person.Subject, Expiry: jwt.NewNumericDate(time.Now().Add(-time.Minute))}}).Serialize()
	ok(t, err)
	unsigned := "eyJhbGciOiJub25lIn0." + "eyJpc3MiOiJvZmZpY2UiLCJzdWIiOiJ4In0" + "."
	for name, bad := range map[string]string{"forged": forged, "expired": expired, "unsigned": unsigned, "empty": ""} {
		if _, err := changed.check(bad); err == nil {
			t.Errorf("%s token works", name)
		}
	}
}
