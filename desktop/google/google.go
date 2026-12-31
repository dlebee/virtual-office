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
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Client is the "Desktop app" client from Google Cloud. Everybody can find the secret in the app, so it protects
// nothing, but Google does not go on without it.
type Client struct{ ID, Secret string }

// Where Google is. The tests have their own.
var (
	authAddress  = "https://accounts.google.com/o/oauth2/v2/auth"
	tokenAddress = realTokens
)

const realTokens = "https://oauth2.googleapis.com/token"

const patience = 5 * time.Minute

var validNonce = regexp.MustCompile(`^[0-9a-f]{64}$`)

const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Office</title>
<p style="font:18px system-ui,sans-serif;margin:20vh auto;text-align:center">You can go back to the app.</p></html>`

// SignIn opens the browser, waits for the person, and gives the ID token from Google. It has the nonce in it, and
// whoever gets the token has to check it. Cancel ctx to stop waiting.
func SignIn(ctx context.Context, client Client, nonce string, open func(url string) error) (idToken string, err error) {
	if client.ID == "" || client.Secret == "" && tokenAddress == realTokens {
		return "", errors.New("this copy of the app was built without Google sign-in; use the downloaded app, or an invitation")
	}
	if !validNonce.MatchString(nonce) {
		return "", errors.New("the nonce for Google is not right")
	}
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()

	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return "", err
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
	if err := open(authAddress + "?" + url.Values{
		"client_id": {client.ID}, "redirect_uri": {redirect}, "response_type": {"code"}, "scope": {"openid email profile"},
		"state": {state}, "nonce": {nonce}, "prompt": {"select_account"},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"},
	}.Encode()); err != nil {
		return "", fmt.Errorf("cannot open the browser: %w", err)
	}
	select {
	case got := <-answers:
		if got.err != nil {
			return "", got.err
		}
		return exchange(ctx, client, got.code, verifier, redirect)
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return "", errors.New("that took too long; sign in with Google again")
		}
		return "", errors.New("signing in with Google was stopped")
	}
}

func exchange(ctx context.Context, client Client, code, verifier, redirect string) (string, error) {
	form := url.Values{"grant_type": {"authorization_code"}, "client_id": {client.ID}, "code": {code}, "code_verifier": {verifier}, "redirect_uri": {redirect}}
	if client.Secret != "" {
		form.Set("client_secret", client.Secret)
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenAddress, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return "", errors.New("Google does not answer; try again")
	}
	defer response.Body.Close()
	var said struct {
		IDToken string `json:"id_token"`
		Error   string `json:"error"`
		Why     string `json:"error_description"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&said); err != nil || response.StatusCode != http.StatusOK || said.IDToken == "" {
		return "", fmt.Errorf("Google refused the sign-in: %s %s", said.Error, said.Why)
	}
	return said.IDToken, nil
}
