package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"office/desktop/google"
)

// The pages come from this program, at a port that it opens on this computer only. Browsers never ask anybody else for
// names under localhost, and treat them as safe, as they must for the camera.
const (
	inBrowser  = true
	pageHost   = "office.localhost"
	cookieName = "office"
)

var pageAddress, windowHost string // both with the port

func officeOf(host string) (id string, ok bool) {
	id, ok = strings.CutSuffix(host, "."+windowHost)
	if ok {
		return id, true
	}
	return "", host == windowHost
}

func run() error {
	runtime.LockOSThread() // the browser ends with the thread that started it
	folder, _, err := dataFolder()
	if err != nil {
		return err
	}
	offices, err := openOffices(folder)
	if err != nil {
		return err
	}
	link := ""
	if last := os.Args[len(os.Args)-1]; isInvitation(last) {
		link = last
	}
	only, err := onlyOne(filepath.Join(folder, "running"), link)
	if only == nil {
		return err // the app that runs already has the link
	}
	defer only.Close()

	command, profile := findBrowser(folder)
	if command == "" {
		tell("3D Virtual Office needs a browser for its window. Install Google Chrome or Chromium, then start it again.")
		return errors.New("no browser found")
	}
	if err := prepareProfile(profile); err != nil {
		return err
	}

	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	windowHost = fmt.Sprintf("%s:%d", pageHost, port)
	pageAddress = fmt.Sprintf("http://ID.%s/", windowHost)

	meetFolder := func(id string) string { return profile + "-meet-" + id } // where this browser can write
	offices.forget = func(id string) { _ = os.RemoveAll(meetFolder(id)) }
	site := newSite(offices)
	site.notify = func(o *office, title, body, channel string) {
		offices.send("notify", map[string]any{"title": title, "body": body, "office": o.ID, "channel": channel})
	}
	site.openMeet = func(address, id string, _ func()) error { // a window of its own, where every office has its own Google account
		if start(exec.Command(command, ofMeet(address, meetFolder(id))...)) == nil {
			return nil
		}
		return exec.Command("xdg-open", address).Run()
	}
	site.google = func(ctx context.Context, client, nonce string, meet bool) (google.Answer, error) {
		return google.Authorize(ctx, client, nonce, meet, func(address string) error {
			return exec.Command("xdg-open", address).Run()
		})
	}
	ticket := rand.Text()
	server := &http.Server{Handler: onlyOurs(site, ticket), ReadHeaderTimeout: 10 * time.Second}
	go func() { log.Println(server.Serve(listener)) }()
	go func() {
		for {
			connection, err := only.Accept()
			if err != nil {
				return
			}
			line, _ := bufio.NewReader(connection).ReadString('\n')
			connection.Close()
			if link := strings.TrimSpace(line); isInvitation(link) {
				offices.add(link)
			}
			// Nobody can bring a browser's window to the front, but a click on a notification does.
			offices.send("notify", map[string]any{"title": "3D Virtual Office is open already", "body": "Click here to see it."})
		}
	}()
	if link != "" {
		offices.add(link)
	}
	offices.update(func() {})
	go func() {
		for range time.Tick(5 * time.Second) {
			offices.watch(readComputer())
		}
	}()

	browser := exec.Command(command,
		"--app=http://"+windowHost+"/?ticket="+ticket, "--user-data-dir="+profile, "--class="+appID, "--window-size=1428,860",
		"--no-first-run", "--no-default-browser-check", "--disable-sync", "--password-store=basic",
		"--autoplay-policy=no-user-gesture-required",
		// Calls go on behind other windows.
		"--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
	)
	browser.Stderr = os.Stderr
	browser.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
	if err := browser.Start(); err != nil {
		return err
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-stop
		_ = browser.Process.Signal(syscall.SIGTERM)
	}()
	if err := browser.Wait(); err != nil && browser.ProcessState.ExitCode() > 0 {
		return fmt.Errorf("%s: %w", command, err)
	}
	return nil
}

// onlyOurs lets in the window that we opened, and nobody else on this computer. The ticket works once.
func onlyOurs(site http.Handler, ticket string) http.Handler {
	pass := rand.Text()
	tickets := make(chan string, 1)
	tickets <- ticket
	same := func(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "frame-ancestors http://"+windowHost)
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		if _, ok := officeOf(r.Host); !ok {
			http.NotFound(w, r)
			return
		}
		if cookie, err := r.Cookie(cookieName); err == nil && same(cookie.Value, pass) {
			site.ServeHTTP(w, r)
			return
		}
		if given := r.URL.Query().Get("ticket"); r.Host == windowHost && r.URL.Path == "/" && same(given, ticket) {
			select {
			case <-tickets:
				http.SetCookie(w, &http.Cookie{Name: cookieName, Value: pass, Domain: pageHost, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			default:
			}
		}
		http.Error(w, "This page is only for the window of the 3D Virtual Office app.", http.StatusForbidden)
	})
}

// onlyOne listens for others that start. If one runs already it gets the link, and there is no listener.
func onlyOne(socket, link string) (net.Listener, error) {
	if running, err := net.Dial("unix", socket); err == nil {
		defer running.Close()
		_, err = fmt.Fprintln(running, link)
		return nil, err
	}
	_ = os.Remove(socket) // of one that crashed
	return net.Listen("unix", socket)
}
