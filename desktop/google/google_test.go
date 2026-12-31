package google

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

var nonce = strings.Repeat("ab", 32)

// fake answers for Google: the token is the nonce that was asked for.
func fake(t *testing.T, secret string) (asked *url.Values) {
	asked = &url.Values{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		challenge := sha256.Sum256([]byte(r.Form.Get("code_verifier")))
		if r.Form.Get("client_secret") != secret {
			http.Error(w, `{"error": "invalid_request", "error_description": "client_secret is missing."}`, http.StatusBadRequest)
			return
		}
		if r.Form.Get("code") != "right" || r.Form.Get("redirect_uri") != asked.Get("redirect_uri") || r.Form.Get("client_id") != "client" ||
			base64.RawURLEncoding.EncodeToString(challenge[:]) != asked.Get("code_challenge") || asked.Get("code_challenge_method") != "S256" {
			http.Error(w, `{"error": "invalid_grant"}`, http.StatusBadRequest)
			return
		}
		_, _ = io.WriteString(w, `{"id_token": "`+asked.Get("nonce")+`"}`)
	}))
	t.Cleanup(server.Close)
	before := tokenAddress
	tokenAddress = server.URL
	t.Cleanup(func() { tokenAddress = before })
	return asked
}

func visit(t *testing.T, address string, change func(*http.Request)) (int, string) {
	t.Helper()
	request, err := http.NewRequest("GET", address, nil)
	if err != nil {
		t.Fatal(err)
	}
	if change != nil {
		change(request)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(text)
}

func opener(asked *url.Values, then func(back, state string)) func(string) error {
	return func(address string) error {
		at, err := url.Parse(address)
		if err != nil {
			return err
		}
		*asked = at.Query()
		go then(asked.Get("redirect_uri"), asked.Get("state"))
		return nil
	}
}

func TestSignIn(t *testing.T) {
	asked := fake(t, "")
	var redirect string
	token, err := SignIn(context.Background(), Client{ID: "client"}, nonce, opener(asked, func(back, state string) {
		redirect = back
		right := back + "/?code=right&state=" + state
		// Others who find the port first: another tab, a website, something that only knows the address.
		for name, address := range map[string]string{
			"nothing": back, "no state": back + "/?code=stolen", "wrong state": back + "/?code=stolen&state=guess", "an error": back + "/?error=access_denied",
			"icon": back + "/favicon.ico", "another path": back + "/x?code=right&state=" + state,
		} {
			if status, _ := visit(t, address, nil); status != http.StatusNotFound {
				t.Errorf("%s: %d", name, status)
			}
		}
		if status, _ := visit(t, right, func(r *http.Request) { r.Host = "evil.com" }); status != http.StatusNotFound {
			t.Error("another host name")
		}
		if status, text := visit(t, right, nil); status != http.StatusOK || !strings.Contains(text, "go back to the app") || strings.Contains(text, "right") {
			t.Errorf("%d %s", status, text)
		}
	}))
	if err != nil || token != nonce {
		t.Fatalf("%q %v", token, err)
	}
	if !strings.HasPrefix(redirect, "http://127.0.0.1:") {
		t.Fatal(redirect)
	}
	if _, err := http.Get(redirect); err == nil {
		t.Fatal("still listening")
	}
}

func TestOnlyTheFirstAnswerCounts(t *testing.T) {
	asked := fake(t, "")
	done := make(chan bool)
	_, err := SignIn(context.Background(), Client{ID: "client"}, nonce, opener(asked, func(back, state string) {
		visit(t, back+"/?error=access_denied&state="+state, nil)
		if response, err := http.Get(back + "/?code=right&state=" + state); err == nil {
			response.Body.Close()
		}
		close(done)
	}))
	<-done
	if err == nil || !strings.Contains(err.Error(), "did not sign in") {
		t.Fatal(err)
	}
}

func TestRefusals(t *testing.T) {
	asked := fake(t, "hush")
	arrive := opener(asked, func(back, state string) { visit(t, back+"/?code=right&state="+state, nil) })
	if _, err := SignIn(context.Background(), Client{ID: "client"}, nonce, arrive); err == nil || !strings.Contains(err.Error(), "client_secret is missing") {
		t.Fatal(err)
	}
	if _, err := SignIn(context.Background(), Client{ID: "client", Secret: "hush"}, nonce, arrive); err != nil {
		t.Fatal(err)
	}
	never := func(string) error { t.Error("opened the browser"); return nil }
	if _, err := SignIn(context.Background(), Client{}, nonce, never); err == nil {
		t.Fatal("without a client")
	}
	if _, err := SignIn(context.Background(), Client{ID: "client"}, "short", never); err == nil {
		t.Fatal("any nonce")
	}
	ctx, cancel := context.WithCancel(context.Background())
	started := time.Now()
	if _, err := SignIn(ctx, Client{ID: "client"}, nonce, func(string) error { cancel(); return nil }); err == nil || time.Since(started) > 3*time.Second {
		t.Fatal("does not stop", err)
	}
}

// A copy that somebody built without Google's value says so before it opens the browser.
func TestWithoutGoogle(t *testing.T) {
	old := tokenAddress
	defer func() { tokenAddress = old }()
	tokenAddress = realTokens
	for _, client := range []Client{{}, {ID: "id"}} {
		_, err := SignIn(t.Context(), client, strings.Repeat("a", 64), func(string) error { t.Fatal("opened the browser"); return nil })
		if err == nil || !strings.Contains(err.Error(), "built without Google") {
			t.Fatal(err)
		}
	}
}
