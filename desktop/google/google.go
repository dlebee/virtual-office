// Package google signs somebody in with Google, in the browser of the computer. Google sends the browser back to this
// program, on the computer itself, so nobody else can get what it says (PKCE).
// https://developers.google.com/identity/protocols/oauth2/native-app
package google

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"time"
)

// Answer is what an office needs to get the ID token from Google. The app has nothing of Google itself: the office says
// for which client people sign in, and has its secret.
type Answer struct {
	Code     string `json:"code"`
	Verifier string `json:"verifier"`
	Redirect string `json:"redirect"`
}

var authAddress = "https://accounts.google.com/o/oauth2/v2/auth" // the tests have their own

const patience = 5 * time.Minute

var validNonce = regexp.MustCompile(`^[0-9a-f]{64}$`)

const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Office</title>
<p style="font:18px system-ui,sans-serif;margin:20vh auto;text-align:center">You can go back to the app.</p></html>`

// SignIn opens the browser, waits for the person, and gives what Google said. The ID token will have the nonce in it, and
// whoever gets the token has to check it. Cancel ctx to stop waiting.
func SignIn(ctx context.Context, client, nonce string, open func(url string) error) (said Answer, err error) {
	return Authorize(ctx, client, nonce, false, open)
}

// Authorize adds Meet access only for offices with automatic Meet links.
func Authorize(ctx context.Context, client, nonce string, meet bool, open func(string) error) (said Answer, err error) {
	if client == "" {
		return said, errors.New("this office does not say how to sign in with Google; it may need an update")
	}
	if !validNonce.MatchString(nonce) {
		return said, errors.New("the nonce for Google is not right")
	}
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()

	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return said, err
	}
	host := listener.Addr().String()
	redirect := "http://" + host
	state, verifier := rand.Text()+rand.Text(), rand.Text()+rand.Text()

	type answer struct {
		code string
		err  error
	}
	answers := make(chan answer, 1)
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		query := r.URL.Query()
		// Anything on this computer and any website can come here. Only the browser that was at Google knows the state.
		if r.Method != http.MethodGet || r.URL.Path != "/" || r.Host != host || subtle.ConstantTimeCompare([]byte(query.Get("state")), []byte(state)) != 1 {
			http.NotFound(w, r)
			return
		}
		got := answer{code: query.Get("code")}
		if got.code == "" {
			got.err = errors.New("you did not sign in with Google")
		}
		select {
		case answers <- got: // only the first counts
		default:
		}
		_, _ = io.WriteString(w, page)
	})}
	go func() { _ = server.Serve(listener) }()
	defer func() { // the browser still gets its page
		ctx, done := context.WithTimeout(context.Background(), time.Second)
		defer done()
		_ = server.Shutdown(ctx)
		_ = server.Close()
	}()

	challenge := sha256.Sum256([]byte(verifier))
	scope := "openid email profile"
	if meet {
		scope += " https://www.googleapis.com/auth/meetings.space.created"
	}
	params := url.Values{
		"client_id": {client}, "redirect_uri": {redirect}, "response_type": {"code"}, "scope": {scope},
		"state": {state}, "nonce": {nonce}, "prompt": {"select_account"},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"},
	}
	if meet {
		params.Set("access_type", "offline")
		params.Set("prompt", "select_account consent")
	}
	if err := open(authAddress + "?" + params.Encode()); err != nil {
		return said, fmt.Errorf("cannot open the browser: %w", err)
	}
	select {
	case got := <-answers:
		if got.err != nil {
			return said, got.err
		}
		return Answer{got.code, verifier, redirect}, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return said, errors.New("that took too long; sign in with Google again")
		}
		return said, errors.New("signing in with Google was stopped")
	}
}
