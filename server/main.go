// Office is a small virtual office: a YAML file says what it looks like,
// and clients connect to it. This is only the server.
package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/joho/godotenv"
)

func main() {
	run := serve
	if len(os.Args) > 1 {
		switch {
		case len(os.Args) == 2 && os.Args[1] == "password":
			run = func() error { return setPassword(os.Stdin, os.Stdout, ".env") }
		case len(os.Args) == 3 && os.Args[1] == "robot":
			run = func() error { return answerForRobot(os.Args[2], os.Stdin, os.Stdout) }
		default:
			fmt.Fprintln(os.Stderr, "usage: office                open the office\n       office password       set the password\n       office robot SOCKET   answer for the test robot; see OFFICE_ROBOT_SOCKET")
			os.Exit(2)
		}
	}
	if err := run(); err != nil {
		slog.Error(err.Error())
		os.Exit(1)
	}
}

func serve() error {
	if err := godotenv.Load(); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf(".env: %w", err)
	}
	config, err := loadConfig(env("OFFICE_CONFIG", "office.yaml"))
	if err != nil {
		return err
	}
	config.Gifs = map[string]string{}
	for source, name := range map[string]string{"giphy": "OFFICE_GIPHY_KEY", "klipy": "OFFICE_KLIPY_KEY"} {
		if key := os.Getenv(name); key != "" {
			config.Gifs[source] = key
		}
	}
	auth, err := newAuth(env("OFFICE_AUTH", "password"), config)
	if err != nil {
		return err
	}
	tokens, err := newTokens(os.Getenv("OFFICE_TOKEN_KEY"), auth.Grant())
	if err != nil {
		return err
	}
	store, err := newStore(env("OFFICE_STORE", "memory"), env("OFFICE_STORE_FILE", "office-state.json"))
	if err != nil {
		return err
	}
	building, err := openBuilding(config, store, auth.Grant())
	if err != nil {
		return err
	}
	proxies, err := parseProxies(env("OFFICE_TRUSTED_PROXIES", "127.0.0.0/8,::1/128"))
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, fail := context.WithCancelCause(ctx)
	defer fail(nil)

	server := &Server{
		config: config, auth: auth, tokens: tokens, building: building, links: map[string]*link{},
		guesses: newLimiter(limitTries), proxies: proxies,
	}
	if slices.Contains(config.Providers, "meet") {
		protocol.Oldest = 3
	}
	if slices.Contains(config.Providers, "livekit") {
		port, err := strconv.Atoi(env("OFFICE_MEDIA_PORT", "7890"))
		if err != nil {
			return fmt.Errorf("OFFICE_MEDIA_PORT: %w", err)
		}
		here, err := newMediaServer("here", fmt.Sprintf("http://127.0.0.1:%d", port), "office", rand.Text()+rand.Text())
		if err != nil {
			return err
		}
		server.run, server.mediaFailed = newRun(), make(chan struct{}, 1)
		server.media, err = parseMedia(env("OFFICE_LIVEKITS", "here"), os.Getenv("OFFICE_LIVEKIT_KEY"), os.Getenv("OFFICE_LIVEKIT_SECRET"), here)
		if err != nil {
			return err
		}
		server.hangUp = (*mediaServer).remove
		if slices.Contains(server.media, here) {
			ended, err := startMedia(ctx, port, here.key, here.secret)
			if err != nil {
				return err
			}
			closed := make(chan struct{})
			go func() { fail(<-ended); close(closed) }()
			defer func() { fail(nil); <-closed }() // never leave the video server behind
		}
		go server.watchMedia(ctx)
	}
	if path := os.Getenv("OFFICE_ROBOT_SOCKET"); path != "" {
		if err := server.listenForRobot(ctx, path); err != nil {
			return fmt.Errorf("OFFICE_ROBOT_SOCKET: %w", err)
		}
	}
	handler := routes(server)
	go server.tidy(ctx)
	defer server.save()

	site := &http.Server{Addr: env("OFFICE_ADDR", "127.0.0.1:8090"), Handler: handler, ReadHeaderTimeout: 10 * time.Second}
	defer site.Close()
	go func() { fail(site.ListenAndServe()) }()
	slog.Info("the office is open", "address", site.Addr)

	<-ctx.Done()
	if cause := context.Cause(ctx); !errors.Is(cause, context.Canceled) {
		return cause
	}
	return nil
}

func routes(server *Server) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/door", func(w http.ResponseWriter, r *http.Request) {
		_, google := server.auth.(*googleAuth)
		respond(w, map[string]any{
			"company": server.config.Company, "auth": server.auth.Describe(), "protocol": protocol, "version": version,
			"meet": google && slices.Contains(server.config.Providers, "meet"), // signing in asks for Google Meet, too
		})
	})
	mux.HandleFunc("GET /api/centerpiece/{n}", server.config.Centerpiece.serve)
	mux.Handle("GET /api/image", server.config.picture)
	mux.HandleFunc("GET /api/departments/{id}/image", server.config.servePicture)
	mux.HandleFunc("POST /api/login", server.serveLogin)
	mux.HandleFunc("POST /api/renew", server.serveRenew)
	mux.HandleFunc("POST /api/guests", server.serveGuests)
	if google, ok := server.auth.(*googleAuth); ok {
		mux.HandleFunc("POST /api/meet", server.serveMeet(google))
		starts := newLimiter(30) // here every time counts, not only what fails
		mux.HandleFunc("POST /api/google/challenge", func(w http.ResponseWriter, r *http.Request) {
			challenge := ""
			_ = starts.try(addressOf(r, server.proxies), false, func() bool {
				challenge = google.challenge()
				return true
			})
			if challenge == "" {
				http.Error(w, "too many sign-ins from your address; try again in a few minutes", http.StatusTooManyRequests)
				return
			}
			said := map[string]any{"challenge": challenge, "client": google.client, "public": google.public, "meet": google.meet} // the app takes public, if it can
			if slices.Contains(server.config.Providers, "meet") {
				said["meets"] = true // so signing in can ask for Google Meet on the same page
			}
			if server.config.Google.SignIn == "app" {
				said["inApp"] = true // the app shows Google itself, where it can
			}
			respond(w, said)
		})
		mux.HandleFunc("GET /join/{id}", serveJoin(os.Getenv("OFFICE_APP_URL")))
	}
	mux.HandleFunc("GET /api/link", server.serveLink)
	if site := os.Getenv("OFFICE_SITE"); site != "" {
		mux.HandleFunc("GET /{$}", serveSite(site))
		mux.HandleFunc("GET /{page}", serveSite(site))
	}

	// Clients reach the video server through this one, so there is a single address to know.
	if slices.Contains(server.config.Providers, "livekit") {
		media := http.StripPrefix("/media", http.HandlerFunc(server.serveMedia))
		mux.Handle("/media/rtc", media)
		mux.Handle("/media/rtc/", media)
	}

	// Clients are desktop apps and other websites. That is safe because nothing here relies on cookies:
	// every request has to bring the password or a token itself.
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/join/") {
			w.Header().Set("Cache-Control", "no-store") // unless it says something else
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		mux.ServeHTTP(w, r)
	})
}

func read(w http.ResponseWriter, r *http.Request, into any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(into); err != nil {
		http.Error(w, "cannot read the request", http.StatusBadRequest)
		return false
	}
	return true
}

func respond(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

// startMedia runs the video server, a separate program, until ctx ends. The channel gets why it stopped.
func startMedia(ctx context.Context, port int, key, secret string) (<-chan error, error) {
	config := fmt.Sprintf("port: %d\nbind_addresses: [127.0.0.1]\nkeys: {%s: %s}\nlogging: {level: error}\nrtc: {tcp_port: %d, udp_port: %d",
		port, key, secret, port+1, port+2)
	if ip := env("OFFICE_MEDIA_IP", ""); ip != "" {
		config += ", node_ip: " + strconv.Quote(ip)
	}
	program := "livekit-server"
	if self, err := os.Executable(); err == nil { // the one that came with us, before any other
		if beside := filepath.Join(filepath.Dir(self), program); exists(beside) {
			program = beside
		}
	}
	child := exec.CommandContext(ctx, program)
	child.Env = append(os.Environ(), "LIVEKIT_CONFIG="+config+"}\n")
	child.Stderr = os.Stderr
	child.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} // Ctrl+C reaches it through us
	child.Cancel = func() error { return child.Process.Signal(syscall.SIGTERM) }
	child.WaitDelay = 3 * time.Second
	if err := child.Start(); err != nil {
		return nil, fmt.Errorf("cannot start LiveKit, for the calls: %w. Install it from https://github.com/livekit/livekit/releases, or see OFFICE_LIVEKITS", err)
	}
	ended := make(chan error, 1)
	go func() { ended <- fmt.Errorf("the video server stopped: %v", child.Wait()) }()
	return ended, nil
}

func exists(file string) bool {
	info, err := os.Stat(file)
	return err == nil && !info.IsDir()
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
