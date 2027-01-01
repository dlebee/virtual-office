package google

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

var nonce = strings.Repeat("ab", 32)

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
	asked := &url.Values{}
	var redirect string
	said, err := Authorize(context.Background(), Ask{Client: "client", Nonce: nonce}, opener(asked, func(back, state string) {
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
	challenge := sha256.Sum256([]byte(said.Verifier))
	if err != nil || asked.Get("scope") != "openid email profile" || said.Code != "right" || said.Redirect != redirect || asked.Get("client_id") != "client" || asked.Get("nonce") != nonce ||
		asked.Get("code_challenge") != base64.RawURLEncoding.EncodeToString(challenge[:]) || asked.Get("code_challenge_method") != "S256" {
		t.Fatalf("%+v %v", said, err)
	}
	if !strings.HasPrefix(redirect, "http://127.0.0.1:") {
		t.Fatal(redirect)
	}
	if _, err := http.Get(redirect); err == nil {
		t.Fatal("still listening")
	}
}

func TestOnlyTheFirstAnswerCounts(t *testing.T) {
	asked := &url.Values{}
	done := make(chan bool)
	_, err := Authorize(context.Background(), Ask{Client: "client", Nonce: nonce}, opener(asked, func(back, state string) {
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
	never := func(string) error { t.Error("opened the browser"); return nil }
	if _, err := Authorize(context.Background(), Ask{Client: "", Nonce: nonce}, never); err == nil {
		t.Fatal("without a client")
	}
	if _, err := Authorize(context.Background(), Ask{Client: "client", Nonce: "short"}, never); err == nil {
		t.Fatal("any nonce")
	}
	ctx, cancel := context.WithCancel(context.Background())
	started := time.Now()
	if _, err := Authorize(ctx, Ask{Client: "client", Nonce: nonce}, func(string) error { cancel(); return nil }); err == nil || time.Since(started) > 3*time.Second {
		t.Fatal("does not stop", err)
	}
}

func TestMeetScope(t *testing.T) {
	asked := &url.Values{}
	_, err := Authorize(context.Background(), Ask{Client: "client", Nonce: nonce, Meet: true}, opener(asked, func(back, state string) {
		visit(t, back+"/?code=ok&state="+state, nil)
	}))
	if err != nil || asked.Get("scope") != "openid email profile https://www.googleapis.com/auth/meetings.space.created" {
		t.Fatal(err, asked)
	}
}

func TestLink(t *testing.T) {
	asked := &url.Values{}
	said, err := Authorize(context.Background(), Ask{Client: "client", Nonce: nonce, Link: true}, opener(asked, func(back, state string) {
		for _, link := range []string{
			back, back + "?code=stolen", back + "?code=stolen&state=guess", "office://google?code=stolen&state=" + state, "app.office.desktop:/other?code=stolen&state=" + state,
		} {
			if Came(link) {
				t.Error("took", link)
			}
		}
		if right := back + "?state=" + state + "&code=4%2Fright&scope=openid"; !Came(right) || Came(right) {
			t.Error("the right link works once")
		}
	}))
	if err != nil || said.Code != "4/right" || said.Redirect != "app.office.desktop:/google" || asked.Get("redirect_uri") != said.Redirect || said.Verifier == "" {
		t.Errorf("%+v %v", said, err)
	}
	if _, err := Authorize(context.Background(), Ask{Client: "client", Nonce: nonce, Link: true}, opener(asked, func(back, state string) {
		Came(back + "?error=access_denied&state=" + state)
	})); err == nil || len(waiters) != 0 {
		t.Error("said no, but", err)
	}
}
