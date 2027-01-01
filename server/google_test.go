package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
	"golang.org/x/oauth2"
)

// fakeGoogle signs what Google would. The app talks to it in desktop/google; here we only need its tokens.
type fakeGoogle struct {
	*httptest.Server
	key     *rsa.PrivateKey
	asked   atomic.Int32 // for tokens
	revoked atomic.Bool
}

func newFakeGoogle(t *testing.T) *fakeGoogle {
	return fakeGoogleWithScope(t, "openid email https://www.googleapis.com/auth/meetings.space.created")
}

func fakeGoogleWithScope(t *testing.T, scope string) *fakeGoogle {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	ok(t, err)
	f := &fakeGoogle{key: key}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		respond(w, map[string]any{"issuer": f.URL, "authorization_endpoint": f.URL, "token_endpoint": f.URL + "/token", "revocation_endpoint": f.URL + "/revoke",
			"jwks_uri": f.URL + "/keys", "id_token_signing_alg_values_supported": []string{"RS256"}})
	})
	mux.HandleFunc("GET /keys", func(w http.ResponseWriter, _ *http.Request) {
		respond(w, jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &f.key.PublicKey, KeyID: "1", Algorithm: "RS256", Use: "sig"}}})
	})
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) { // here the code is the token
		if r.FormValue("grant_type") == "refresh_token" {
			if !f.knows(r) || r.FormValue("refresh_token") != "keep" || f.revoked.Load() {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusBadRequest)
				_, _ = w.Write([]byte(`{"error": "invalid_grant"}`))
				return
			}
			respond(w, map[string]any{"access_token": "y", "token_type": "Bearer", "expires_in": 3600})
			return
		}
		if !f.knows(r) || r.FormValue("code_verifier") != "verifier" || r.FormValue("redirect_uri") != map[bool]string{true: appLink, false: appRedirect}[r.FormValue("client_id") != "client"] {
			http.Error(w, `{"error": "invalid_grant"}`, http.StatusBadRequest)
			return
		}
		f.asked.Add(1)
		respond(w, map[string]string{"access_token": "x", "scope": scope, "token_type": "Bearer", "refresh_token": "keep", "id_token": r.FormValue("code")})
	})
	mux.HandleFunc("POST /revoke", func(_ http.ResponseWriter, r *http.Request) { f.revoked.Store(r.FormValue("token") == "keep") })
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

// knows checks the client like Google: one has a secret, the other must not send any.
func (f *fakeGoogle) knows(r *http.Request) bool {
	_, secret := r.PostForm["client_secret"]
	return (r.FormValue("client_id") == publicClient || r.FormValue("client_id") == meetClient) && !secret || r.FormValue("client_id") == "client" && r.FormValue("client_secret") == "hush"
}

func (f *fakeGoogle) token(key *rsa.PrivateKey, nonce string, is map[string]any) string {
	said := map[string]any{"iss": f.URL, "aud": "client", "azp": "client", "sub": "1", "nonce": nonce, "email_verified": true,
		"iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix()}
	maps.Copy(said, is)
	signer, _ := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: jose.JSONWebKey{Key: key, KeyID: "1"}}, nil)
	token, _ := jwt.Signed(signer).Claims(said).Serialize()
	return token
}

const testTokenKey = "0123456789abcdef0123456789abcdef"

// testOffice is a whole server that signs people in with the fake Google. Opening it again is a restart.
type testOffice struct {
	*Server
	t      *testing.T
	google *fakeGoogle
	site   *httptest.Server
	hungUp chan string
}

func openOffice(t *testing.T, google *fakeGoogle, store Store, allow, admins []string) *testOffice {
	t.Helper()
	config, err := loadConfig("testdata/office.yaml")
	ok(t, err)
	config.Google.Allow, config.Admins = allow, admins
	config.fill()
	ok(t, config.check())
	site := httptest.NewUnstartedServer(nil)
	google2, err := newGoogleAuth(google.URL, "http://"+site.Listener.Addr().String()+", https://Office.example.com:443/", testTokenKey, "client", "hush", allow)
	ok(t, err)
	tokens, err := newTokens(testTokenKey, google2.Grant())
	ok(t, err)
	building, err := openBuilding(config, store, google2.Grant())
	ok(t, err)
	proxies, err := parseProxies("127.0.0.0/8")
	ok(t, err)
	o := &testOffice{t: t, google: google, site: site, hungUp: make(chan string, 9)}
	here, err := newMediaServer("here", "http://127.0.0.1:1", "office", rand.Text())
	ok(t, err)
	o.Server = &Server{config: config, auth: google2, tokens: tokens, building: building, links: map[string]*link{}, media: []*mediaServer{here}, run: "test",
		guesses: newLimiter(limitTries), proxies: proxies, hangUp: func(on *mediaServer, room, person string) { o.hungUp <- on.name + " " + room + " " + person }}
	site.Config.Handler = routes(o.Server)
	site.Start()
	t.Cleanup(site.Close)
	return o
}

type answer struct {
	Status    int
	Text      string
	Token     string `json:"token"`
	Key       string `json:"key"`
	You       you    `json:"you"`
	Challenge string `json:"challenge"`
}

func (o *testOffice) post(path string, body any, from ...string) (a answer) {
	o.t.Helper()
	data, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", o.site.URL+path, bytes.NewReader(data))
	if len(from) > 0 {
		req.Header.Set("X-Forwarded-For", from[0])
	}
	response, err := http.DefaultClient.Do(req)
	ok(o.t, err)
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	_ = json.Unmarshal(text, &a)
	a.Status, a.Text = response.StatusCode, strings.TrimSpace(string(text))
	return a
}

var appValue = strings.Repeat("ab", 32)

func (o *testOffice) challenge() string {
	o.t.Helper()
	got := o.post("/api/google/challenge", map[string]string{})
	if got.Challenge == "" {
		o.t.Fatal(got.Text)
	}
	return got.Challenge
}

const appRedirect = "http://127.0.0.1:50000"

func loginWith(challenge, value, code string) Login {
	return Login{Challenge: challenge, Value: value, Code: code, Verifier: "verifier", Redirect: appRedirect}
}

// login is what the app sends after it was at Google, connected to this address.
func (o *testOffice) login(address string, is map[string]any) Login {
	o.t.Helper()
	challenge := o.challenge()
	return loginWith(challenge, appValue, o.google.token(o.google.key, nonceFor(challenge, address, appValue), is))
}

func (o *testOffice) signInAs(is map[string]any, old string) answer {
	o.t.Helper()
	login := o.login(o.site.URL, is)
	login.Token = old
	return o.post("/api/login", login)
}

var (
	alex = map[string]any{"sub": "1", "email": "Alex@acme.com", "hd": "acme.com", "name": "Alex"}
	boss = map[string]any{"sub": "2", "email": "boss@acme.com", "hd": "acme.com", "name": "Boss"}
)

func TestWhoIsOnTheList(t *testing.T) {
	for _, c := range []struct {
		email, domain string
		verified      bool
		allow         string
		in            bool
	}{
		{"a@acme.com", "acme.com", true, "acme.com", true},
		{"a@acme.com", "acme.com", false, "acme.com", false},
		{"a@acme.com", "", true, "acme.com", false}, // a personal account with a company address
		{"a@acme.com", "", true, "a@acme.com", false},
		{"a@acme.com", "acme.com", true, "a@acme.com", true},
		{"b@acme.com", "acme.com", true, "a@acme.com", false},
		{"a@evilacme.com", "evilacme.com", true, "acme.com", false},
		{"a@evilacme.com", "evilacme.com", true, "*.acme.com", false},
		{"a@acme.com.evil.com", "acme.com.evil.com", true, "acme.com", false},
		{"a@acme.com.evil.com", "acme.com.evil.com", true, "*.acme.com", false},
		{"a@acme.com", "evil.com", true, "acme.com", false}, // hd counts, not the address
		{"a@eu.acme.com", "eu.acme.com", true, "acme.com", false},
		{"a@eu.acme.com", "eu.acme.com", true, "*.acme.com", true},
		{"a@x.eu.acme.com", "x.eu.acme.com", true, "*.acme.com", false},
		{"a@eu.acme.com", "eu.acme.com", true, "**.acme.com", true},
		{"a@x.eu.acme.com", "x.eu.acme.com", true, "**.acme.com", true},
		{"a@acme.com", "acme.com", true, "**.acme.com", false},
		{"a@evilacme.com", "evilacme.com", true, "**.acme.com", false},
		{"a@acme.com", "acme.com", true, "*.acme.com", false},
		{"a@gmail.com", "", true, "gmail.com", true},
		{"a@gmail.com", "", false, "gmail.com", false},
		{"a@evilgmail.com", "", true, "gmail.com", false},
		{"a@evilgmail.com", "evilgmail.com", true, "gmail.com", false},
		{"a@gmail.com", "", true, "acme.com", false},
		{"a@gmail.com", "", true, "a@gmail.com", true},
		{"b@gmail.com", "", true, "a@gmail.com", false},
		{"", "acme.com", true, "acme.com", false},
	} {
		in := ownsEmail(c.email, c.verified, c.domain) && onList([]string{c.allow}, Account{Email: c.email, Domain: c.domain})
		if in != c.in {
			t.Errorf("%+v", c)
		}
	}
	bad := Config{KeepDesksDays: 1, ChatHistory: 1, KeepChatsDays: 1, Admins: []string{"acme.com"}}
	bad.Google.Allow = []string{"*", "*.com", "**.com", "***.acme.com", "@acme.com", "acme.*", "https://acme.com"}
	if found := len(bad.check().(interface{ Unwrap() []error }).Unwrap()); found != 8 {
		t.Fatalf("found %d mistakes", found)
	}
}

const meetClient = "1-office.apps.googleusercontent.com"

func TestWithoutASecret(t *testing.T) {
	google := newFakeGoogle(t)
	o := openOffice(t, google, &memoryStore{}, []string{"acme.com"}, nil)
	g := o.auth.(*googleAuth)
	login := func(app string) Login {
		is := maps.Clone(alex)
		is["aud"], is["azp"] = app, app
		l := o.login(o.site.URL, is)
		l.Redirect = appLink
		return l
	}
	for _, secret := range []string{"hush", ""} { // with the other client and without
		if secret == "" {
			g.client, g.secret = "", ""
		}
		if got := o.post("/api/google/challenge", map[string]string{}); !strings.Contains(got.Text, `"public":"`+publicClient+`"`) {
			t.Fatal(got.Text)
		}
		if in := o.post("/api/login", login(publicClient)); in.Status != 200 || in.You.Email != "alex@acme.com" {
			t.Fatalf("%+v", in)
		}
		if o.post("/api/login", login("client")).Status != 401 {
			t.Fatal("took a token for the other client")
		}
	}
	if in := o.signInAs(alex, ""); in.Status != 401 {
		t.Fatalf("an old app got in without a client for it: %+v", in)
	}

	// Google Meet needs the client of the office: the one of the app cannot do it.
	g.meet = meetClient
	var access oauth2.TokenSource
	if _, err := g.identify(t.Context(), login(publicClient), &access); err == nil || access != nil {
		t.Fatal("the client of the app got a permission for Meet")
	}
	if who, err := g.identify(t.Context(), login(meetClient), &access); err != nil || who.Email != "alex@acme.com" || access == nil {
		t.Fatal(who, err)
	}
	if o.post("/api/login", login(meetClient)).Status != 401 {
		t.Fatal("signed in with the client for Meet")
	}

	// The permission for Meet remembers which client it is from.
	if _, err := g.restore(g.sealed("2-before.apps.googleusercontent.com keep", "alex@acme.com"), "alex@acme.com"); err != errGrantOver {
		t.Fatal("one from another client:", err)
	}
	if _, err := g.restore(g.sealed(meetClient+" keep", "alex@acme.com"), "alex@acme.com"); err != nil {
		t.Fatal(err)
	}
	if _, err := g.restore(g.sealed("keep", "alex@acme.com"), "alex@acme.com"); err != errGrantOver {
		t.Fatal("one from the client that is gone:", err)
	}
	g.revoke(t.Context(), meetClient+" keep")
	if !google.revoked.Load() {
		t.Fatal("Google was not told")
	}
	for _, half := range [][2]string{{"client", ""}, {"", "hush"}} {
		if _, err := newGoogleAuth("", "https://a.example.com", testTokenKey, half[0], half[1], []string{"acme.com"}); err == nil {
			t.Fatal("took half of a client")
		}
	}
	if _, err := newGoogleAuth("", "https://a.example.com", testTokenKey, "", "", []string{"acme.com"}); err != nil {
		t.Fatal(err)
	}
}

func TestWhichClient(t *testing.T) {
	t.Setenv("OFFICE_URL", "https://a.example.com")
	t.Setenv("OFFICE_TOKEN_KEY", testTokenKey)
	for _, c := range []struct{ own, secret, public, meet, client string }{
		{"", "", publicClient, "", ""},
		{meetClient, "", meetClient, meetClient, ""},
		{"", "hush", "", "", "client"},
		{meetClient, "hush", meetClient, meetClient, "client"},
	} {
		id := ""
		if c.secret != "" {
			id = "client"
		}
		t.Setenv("OFFICE_GOOGLE_CLIENT_ID", id)
		t.Setenv("OFFICE_GOOGLE_CLIENT_SECRET", c.secret)
		config := &Config{Providers: []string{"livekit"}}
		config.Google.Allow, config.Google.Client = []string{"acme.com"}, c.own
		g, err := googleFromEnv(config)
		if err != nil || g.public != c.public || g.meet != c.meet || g.client != c.client {
			t.Errorf("%+v: %+v %v", c, g, err)
		}
		config.Providers = []string{"livekit", "meet"}
		if _, err := googleFromEnv(config); (err == nil) != (c.own != "" || c.secret != "") {
			t.Errorf("%+v with Meet: %v", c, err)
		}
	}
}

func TestAddresses(t *testing.T) {
	for address, want := range map[string]string{
		"https://office.example.com": "https://office.example.com", " https://Office.example.com:443/ ": "https://office.example.com",
		"http://192.168.1.20:8090": "http://192.168.1.20:8090", "http://a.local:80/office/": "http://a.local/office",
		"": "", "office.example.com": "", "ftp://a.com": "", "https://a.com/?b": "", "https://a@b.com": "",
	} {
		if got, err := cleanAddress(address); got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q %v", address, got, err)
		}
	}
}

func TestGoogleSignIn(t *testing.T) {
	google := newFakeGoogle(t)
	o := openOffice(t, google, memoryStore{}, []string{"acme.com", "gmail.com"}, []string{"boss@acme.com"})

	in := o.signInAs(alex, "")
	if in.Status != 200 || in.You.Email != "alex@acme.com" || in.You.Name != "Alex" || in.You.Admin {
		t.Fatalf("%+v", in)
	}
	if strings.Contains(in.Text, "allow") || strings.Contains(in.Text, "boss@") {
		t.Fatal("tells the list to clients")
	}
	if o.post("/api/renew", map[string]string{"token": in.Token}).Status != 200 {
		t.Fatal("the token does not work")
	}
	if got := o.post("/api/google/challenge", map[string]string{}); !strings.Contains(got.Text, `"client":"client"`) || strings.Contains(got.Text, "hush") {
		t.Fatal("the app needs the client, and never the secret: " + got.Text)
	}

	// What must not be in the token.
	for name, change := range map[string]map[string]any{
		"audience": {"aud": "evil", "azp": "evil"}, "one of two audiences": {"aud": []string{"client", "evil"}}, "another app": {"azp": "evil"},
		"no nonce": {"nonce": ""}, "wrong nonce": {"nonce": hashOf("x")}, "issuer": {"iss": "https://evil.com"},
		"expired": {"exp": time.Now().Add(-time.Hour).Unix()}, "old": {"iat": time.Now().Add(-time.Hour).Unix()}, "from the future": {"iat": time.Now().Add(time.Hour).Unix()},
		"no hd": {"hd": ""}, "unverified": {"email_verified": false}, "other company": {"hd": "evilacme.com"},
	} {
		is := maps.Clone(alex)
		maps.Copy(is, change)
		if got := o.signInAs(is, ""); got.Status != 401 {
			t.Errorf("%s: %+v", name, got)
		}
	}
	other, err := rsa.GenerateKey(rand.Reader, 2048)
	ok(t, err)
	forged := o.login(o.site.URL, alex)
	forged.Code = google.token(other, nonceFor(forged.Challenge, o.site.URL, appValue), alex)
	if o.post("/api/login", forged).Status != 401 {
		t.Error("a forged signature works")
	}

	// Once, and only with everything that the app has.
	for name, change := range map[string]func(*Login){
		"no value": func(l *Login) { l.Value = "" }, "another value": func(l *Login) { l.Value = strings.Repeat("cd", 32) },
		"another challenge": func(l *Login) { l.Challenge = o.challenge() }, "no code": func(l *Login) { l.Code = "" },
		"no verifier": func(l *Login) { l.Verifier = "" }, "another redirect": func(l *Login) { l.Redirect = "https://evil.com" },
	} {
		login := o.login(o.site.URL, alex)
		change(&login)
		if o.post("/api/login", login).Status != 401 {
			t.Errorf("got in with %s", name)
		}
	}
	login := o.login(o.site.URL, alex)
	before := google.asked.Load()
	var group sync.WaitGroup
	var in2 atomic.Int32
	for range 8 {
		group.Go(func() {
			if o.post("/api/login", login).Status == 200 {
				in2.Add(1)
			}
		})
	}
	group.Wait()
	if in2.Load() != 1 {
		t.Fatalf("one sign-in worked %d times", in2.Load())
	}
	if asked := google.asked.Load() - before; asked != 1 {
		t.Fatalf("asked Google %d times", asked)
	}
	late := o.login(o.site.URL, alex)
	g := o.auth.(*googleAuth)
	g.mu.Lock()
	g.challenges[late.Challenge] = time.Now().Add(-time.Second)
	g.mu.Unlock()
	if o.post("/api/login", late).Status != 401 {
		t.Fatal("an old challenge works")
	}
	// Only who is let in gets the key, and the door says which one it is, but not more.
	key := o.auth.Key()
	if in.Key != key || len(key) != 64 || o.post("/api/renew", map[string]string{"token": in.Token}).Key != key {
		t.Fatal("no key for who is let in")
	}
	for _, text := range []string{o.post("/api/login", late).Text, o.post("/api/login", Login{}).Text, fmt.Sprint(o.auth.Describe())} {
		if strings.Contains(text, key) {
			t.Fatal("anybody can get the key")
		}
	}
	if other, err := newGoogleAuth("", "https://a.example.com", testTokenKey+"x", "client", "hush", []string{"acme.com"}); err != nil || other.Key() == key || other.Grant() == o.auth.Grant() {
		t.Fatal("another token key does not change the key")
	}
	// Signing in again keeps the end of the token near; renewing does not move it.
	who, err := o.tokens.check(in.Token)
	ok(t, err)
	who.Expiry = jwt.NewNumericDate(time.Now().Add(time.Hour))
	short, err := o.tokens.issue(who)
	ok(t, err)
	renewed, err := o.tokens.check(o.post("/api/renew", map[string]string{"token": short}).Token)
	ok(t, err)
	if !renewed.Expiry.Time().Equal(who.Expiry.Time()) {
		t.Fatal("renewing goes around Google forever")
	}
	// A token from password mode with the same key.
	others, err := newTokens(testTokenKey, o.auth.(*googleAuth).salt)
	ok(t, err)
	foreign, err := others.issue(claims{Claims: jwt.Claims{Subject: "x"}})
	ok(t, err)
	if o.post("/api/renew", map[string]string{"token": foreign}).Status == 200 {
		t.Fatal("a token from password mode works")
	}
}

func TestOfficesCannotUseEachOthersSignIns(t *testing.T) {
	google := newFakeGoogle(t)
	real := openOffice(t, google, memoryStore{}, []string{"acme.com"}, nil)
	evil := openOffice(t, google, memoryStore{}, []string{"acme.com"}, nil)

	// The evil one shows its visitor a challenge of the real one.
	relayed := real.login(evil.site.URL, alex)
	if got := real.post("/api/login", relayed); got.Status != 401 || !strings.Contains(got.Text, "OFFICE_URL") {
		t.Fatalf("%+v", got)
	}
	// It also picks the value, or says that it is the real one.
	for _, value := range []string{appValue, evil.site.URL + "\n" + appValue, hashOf(appValue)} {
		challenge := real.challenge()
		data, _ := json.Marshal(loginWith(challenge, value, google.token(google.key, nonceFor(challenge, evil.site.URL, appValue), alex)))
		req, _ := http.NewRequest("POST", real.site.URL+"/api/login", bytes.NewReader(data))
		req.Host = strings.TrimPrefix(evil.site.URL, "http://")
		req.Header.Set("Origin", evil.site.URL)
		req.Header.Set("X-Forwarded-Host", req.Host)
		response, err := http.DefaultClient.Do(req)
		ok(t, err)
		response.Body.Close()
		if response.StatusCode != 401 {
			t.Fatalf("relayed with %q", value)
		}
	}
	// A challenge with the address of the real one hidden in it. The app refuses that, too.
	hidden := real.challenge() + "\n" + real.site.URL
	if real.post("/api/login", loginWith(hidden, appValue, google.token(google.key, nonceFor(hidden, evil.site.URL, appValue), alex))).Status != 401 {
		t.Fatal("relayed with a made-up challenge")
	}
	// All its own addresses work.
	if got := real.post("/api/login", real.login("https://office.example.com", alex)); got.Status != 200 {
		t.Fatalf("%+v", got)
	}
}

// client is an app that is connected.
type client struct {
	*websocket.Conn
	t        *testing.T
	id, user string
}

func (o *testOffice) connect(token, name, computer string) (*client, error) {
	ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	conn, _, err := websocket.Dial(ctx, strings.Replace(o.site.URL, "http", "ws", 1)+"/api/link", nil)
	ok(o.t, err)
	o.t.Cleanup(func() { conn.CloseNow() })
	conn.SetReadLimit(1 << 20)
	ok(o.t, wsjson.Write(ctx, conn, map[string]string{"type": "hello", "token": token, "name": name, "computer": computer, "team": "red"}))
	var welcome welcomeMessage
	if err := wsjson.Read(ctx, conn, &welcome); err != nil {
		return nil, err
	}
	return &client{conn, o.t, welcome.ID, welcome.User}, nil
}

// next waits for a message of this type that fits.
func (c *client) next(kind string, fits func(message map[string]any) bool) map[string]any {
	c.t.Helper()
	ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	for {
		var message map[string]any
		if err := wsjson.Read(ctx, c.Conn, &message); err != nil {
			c.t.Fatalf("waiting for %s: %v", kind, err)
		}
		if message["type"] == kind && (fits == nil || fits(message)) {
			return message
		}
	}
}

func (c *client) ended() error {
	ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	for {
		if _, _, err := c.Read(ctx); err != nil {
			return err
		}
	}
}

func (c *client) say(message any) {
	c.t.Helper()
	ok(c.t, wsjson.Write(context.Background(), c.Conn, message))
}

func names(message map[string]any) string {
	var all []string
	for _, person := range message["people"].([]any) {
		all = append(all, person.(map[string]any)["name"].(string))
	}
	return strings.Join(all, ", ")
}

func TestTwoComputersOfOnePerson(t *testing.T) {
	o := openOffice(t, newFakeGoogle(t), memoryStore{}, []string{"acme.com"}, nil)
	first, second := o.signInAs(alex, ""), o.signInAs(alex, "")
	laptop, err := o.connect(first.Token, "Alex", "MacBook")
	ok(t, err)
	if got := names(laptop.next("state", nil)); got != "Alex" {
		t.Fatal("alone, but shown as " + got)
	}
	desktop, err := o.connect(second.Token, "Alex", "Studio")
	ok(t, err)
	if laptop.user != desktop.user || laptop.id == desktop.id {
		t.Fatalf("%+v %+v", laptop, desktop)
	}
	both := laptop.next("state", func(m map[string]any) bool { return len(m["people"].([]any)) == 2 })
	if got := names(both); !strings.Contains(got, "Alex · MacBook") || !strings.Contains(got, "Alex · Studio") {
		t.Fatal(got)
	}
	if desks := both["desks"].(map[string]any); len(desks) != 1 {
		t.Fatalf("one person has %d desks", len(desks))
	}
	desktop.say(map[string]string{"type": "desk", "place": "blue/desk-1"})
	moved := laptop.next("state", func(m map[string]any) bool { return m["desks"].(map[string]any)["blue/desk-1"] != nil })
	for _, person := range moved["people"].([]any) {
		if person.(map[string]any)["desk"] != "blue/desk-1" {
			t.Fatal("two desks")
		}
	}

	// Both get direct messages, also what the other one wrote.
	third := o.signInAs(boss, "")
	other, err := o.connect(third.Token, "Boss", "PC")
	ok(t, err)
	channel := directChannel(other.user, laptop.user)
	other.say(map[string]string{"type": "chat", "channel": channel, "body": "hi"})
	desktop.next("chat", nil)
	laptop.next("chat", nil)
	desktop.say(map[string]string{"type": "chat", "channel": channel, "body": "hello"})
	fromAlex := func(m map[string]any) bool {
		return m["messages"].([]any)[0].(map[string]any)["from"] == laptop.user
	}
	laptop.next("chat", fromAlex)
	other.next("chat", fromAlex)

	// The same computer again replaces the window from before, and nobody else.
	again := o.signInAs(alex, second.Token)
	window, err := o.connect(again.Token, "Alex", "Studio")
	ok(t, err)
	if window.id != desktop.id {
		t.Fatal("not the same computer")
	}
	if websocket.CloseStatus(desktop.ended()) != closedElsewhere {
		t.Fatal("the older window is still open")
	}
	laptop.say(map[string]string{"type": "hallway"})
	laptop.next("state", func(m map[string]any) bool { return len(m["desks"].(map[string]any)) == 1 }) // Boss
	window.CloseNow()
	laptop.next("state", func(m map[string]any) bool {
		return strings.Contains(names(m), "Alex,") || strings.HasSuffix(names(m), "Alex")
	})
}

func TestLeavingTheListEndsAccess(t *testing.T) {
	google := newFakeGoogle(t)
	o := openOffice(t, google, memoryStore{}, []string{"acme.com", "sam@gmail.com"}, []string{"sam@gmail.com"})
	sam := o.signInAs(map[string]any{"sub": "3", "email": "sam@gmail.com"}, "")
	if !sam.You.Admin {
		t.Fatalf("%+v", sam)
	}
	o = openOffice(t, google, memoryStore{}, []string{"acme.com", "sam@gmail.com"}, nil)
	if got := o.post("/api/renew", map[string]string{"token": sam.Token}); got.Status != 200 || got.You.Admin {
		t.Fatalf("after a restart, without admins: %+v", got)
	}
	if o.post("/api/guests", map[string]string{"token": sam.Token, "do": "list"}).Status != 403 {
		t.Fatal("not an admin anymore")
	}
	o = openOffice(t, google, memoryStore{}, []string{"acme.com"}, []string{"sam@gmail.com"})
	if o.post("/api/renew", map[string]string{"token": sam.Token}).Status != 401 {
		t.Fatal("renewed")
	}
	if o.post("/api/guests", map[string]string{"token": sam.Token, "do": "list"}).Status != 401 {
		t.Fatal("still an admin")
	}
	if _, err := o.connect(sam.Token, "Sam", ""); err == nil {
		t.Fatal("connected")
	}
}

func (o *testOffice) inCall(token string) bool { return o.callOf(token) != nil }
