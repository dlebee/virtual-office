// Office is the desktop app: one window, with a page for every office that somebody is in.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode"

	"office/desktop/google"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Set when it is built; see packaging/ldflags.sh.
var (
	version            = "dev"
	googleClientID     string
	googleClientSecret string
)

const (
	appID    = "app.office.desktop"
	scheme   = "office" // of invitations; also in build/darwin/Info.plist and server/join.go
	idleTime = 5 * time.Minute
)

func main() {
	showVersion := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *showVersion {
		fmt.Println("Office", version)
		return
	}
	if !canStart() {
		return
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

// onlyWord makes a path fit in a file name.
func onlyWord(r rune) rune {
	if unicode.IsLetter(r) || unicode.IsDigit(r) {
		return r
	}
	return '-'
}

func run() error {
	folder := os.Getenv("OFFICE_HOME") // for a second app next to the usual one
	id := appID + strings.Map(onlyWord, folder)
	if folder == "" {
		config, err := os.UserConfigDir()
		if err != nil {
			return err
		}
		folder = filepath.Join(config, "Office")
	}
	offices, err := openOffices(folder)
	if err != nil {
		return err
	}

	var window *application.WebviewWindow
	come := func() {
		window.UnMinimise()
		window.Show()
		window.Focus()
	}
	invited := func(link string) {
		if isInvitation(link) {
			offices.add(link)
			come()
		}
	}
	notifier := newNotifier(func(id int, channel string) {
		offices.open(id, channel)
		come()
	})
	site := newSite(offices)
	site.notify = notifier.notify

	app := application.New(application.Options{
		Name:     "Office",
		Services: notifier.services(),
		Assets:   application.AssetOptions{Middleware: func(http.Handler) http.Handler { return site }, DisableLogging: true},
		SingleInstance: &application.SingleInstanceOptions{UniqueID: id, OnSecondInstanceLaunch: func(second application.SecondInstanceData) {
			come()
			for _, argument := range second.Args {
				invited(argument)
			}
		}},
	})
	site.google = func(ctx context.Context, nonce string) (string, error) {
		token, err := google.SignIn(ctx, google.Client{ID: googleClientID, Secret: googleClientSecret}, nonce, browser(app))
		if err == nil {
			application.InvokeAsync(come) // from the browser
		}
		return token, err
	}
	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: "Office", Width: 1428, Height: 860, MinWidth: 968, MinHeight: 600,
		URL:              pageScheme + "://" + pageHost + "/",
		BackgroundColour: application.NewRGB(27, 42, 65),
		// The pages are our own. The computer still asks the person.
		Permissions: map[application.PermissionType]application.Permission{
			application.PermissionCamera: application.PermissionAllow, application.PermissionMicrophone: application.PermissionAllow,
		},
		Mac: application.MacWindow{WebviewPreferences: application.MacWebviewPreferences{EnableAutoplayWithoutUserAction: application.Enabled}},
	})

	focused := func(is bool) func(*application.WindowEvent) {
		return func(*application.WindowEvent) { offices.update(func() { offices.focused = is }) }
	}
	window.OnWindowEvent(events.Common.WindowFocus, focused(true))
	window.OnWindowEvent(events.Common.WindowLostFocus, focused(false))
	if runtime.GOOS == "darwin" {
		// The app goes on without its window, so messages still arrive. Calls do not: nobody would see that they are live.
		window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
			e.Cancel()
			window.Hide()
			offices.endCalls("the window was closed")
		})
		app.Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(*application.ApplicationEvent) { come() })
	}
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) { invited(e.Context().URL()) })

	menu := &menu{app: app, offices: offices}
	offices.changed = func() { application.InvokeAsync(menu.refresh) }
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		stayAwake()
		offices.changed()
		drive(offices, notifier, window)
		for range time.Tick(5 * time.Second) {
			now := readComputer()
			offices.mu.Lock()
			same := now == offices.computer
			offices.mu.Unlock()
			if !same {
				offices.update(func() { offices.computer = now })
			}
		}
	})
	return app.Run()
}
