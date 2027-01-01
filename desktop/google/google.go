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
	"strings"
	"sync"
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

// Ask is what an office wants from Google: with which client, and the nonce that the ID token will have in it. Whoever gets
// the token has to check that.
type Ask struct {
	Client, Nonce string
	// Link is for a client without a secret. Google does not send those to a port of this computer, only to a link that opens
	// the app; see Came.
	Link bool
	Meet bool // also to make meetings
}

// Address is where the links from Google begin: with the ID of the app, which the client at Google knows. The Mac app and the
// Windows installer have it, too.
const Address = "app.office.desktop:/google"

type answer struct {
	code string
	err  error
}

var (
	waiting sync.Mutex
	// who waits for a link, by the state of what they asked
	waiters = map[string]chan answer{}
)

// Came takes a link that opened the app. It says whether that was from Google and somebody waited for it. Any website can
// open such a link, but only the browser that was at Google knows the state.
func Came(link string) bool {
	rest, ok := strings.CutPrefix(link, Address+"?")
	if !ok {
		return false
	}
	query, err := url.ParseQuery(strings.TrimSuffix(rest, "#"))
	if err != nil {
		return false
	}
	waiting.Lock()
	defer waiting.Unlock()
	who := waiters[query.Get("state")]
	if who == nil {
		return false
	}
	delete(waiters, query.Get("state")) // only the first counts
	who <- answerIn(query)
	return true
}

func answerIn(query url.Values) answer {
	if code := query.Get("code"); code != "" {
		return answer{code: code}
	}
	return answer{err: errors.New("you did not sign in with Google")}
}

// Authorize opens the browser, waits for the person, and gives what Google said. Cancel ctx to stop waiting.
func Authorize(ctx context.Context, ask Ask, open func(url string) error) (said Answer, err error) {
	if ask.Client == "" {
		return said, errors.New("this office does not say how to sign in with Google; it may need an update")
	}
	if !validNonce.MatchString(ask.Nonce) {
		return said, errors.New("the nonce for Google is not right")
	}
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()

	state, verifier := rand.Text()+rand.Text(), rand.Text()+rand.Text()
	answers := make(chan answer, 1)
	redirect := Address
	if ask.Link {
		waiting.Lock()
		waiters[state] = answers
		waiting.Unlock()
		defer func() {
			waiting.Lock()
			delete(waiters, state)
			waiting.Unlock()
		}()
	} else {
		stop, at, err := listen(state, answers)
		if err != nil {
			return said, err
		}
		defer stop()
		redirect = at
	}

	challenge := sha256.Sum256([]byte(verifier))
	scope := "openid email profile"
	if ask.Meet {
		scope += " https://www.googleapis.com/auth/meetings.space.created"
	}
	params := url.Values{
		"client_id": {ask.Client}, "redirect_uri": {redirect}, "response_type": {"code"}, "scope": {scope},
		"state": {state}, "nonce": {ask.Nonce}, "prompt": {"select_account"},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"},
	}
	if ask.Meet {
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

// listen waits for the browser on a port of this computer.
func listen(state string, answers chan<- answer) (stop func(), redirect string, err error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, "", err
	}
	host := listener.Addr().String()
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
		select {
		case answers <- answerIn(query): // only the first counts
		default:
		}
		_, _ = io.WriteString(w, page)
	})}
	go func() { _ = server.Serve(listener) }()
	return func() { // the browser still gets its page
		ctx, done := context.WithTimeout(context.Background(), time.Second)
		defer done()
		_ = server.Shutdown(ctx)
		_ = server.Close()
	}, "http://" + host, nil
}
