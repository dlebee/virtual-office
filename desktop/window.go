//go:build !linux

package main

import (
	"context"
	"net/http"
	"runtime"
	"strings"
	"time"

	"office/desktop/google"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	inBrowser   = false
	pageAddress = pageScheme + "://" + pageHost + ":ID/"
)

// officeOf reads the address of a page. Nothing listens at these ports; they only make each office another origin.
func officeOf(host string) (id string, ok bool) {
	if host == pageHost {
		return "", true // the rail
	}
	return strings.CutPrefix(host, pageHost+":")
}

func run() error {
	folder, id, err := dataFolder()
	if err != nil {
		return err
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
	invited := func(link string) { // or back from Google
		if google.Came(link) {
			return // it comes by itself, see below
		}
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
		Name:     "3D Virtual Office",
		Services: notifier.services(),
		Assets:   application.AssetOptions{Middleware: func(http.Handler) http.Handler { return site }, DisableLogging: true},
		SingleInstance: &application.SingleInstanceOptions{UniqueID: id, OnSecondInstanceLaunch: func(second application.SecondInstanceData) {
			come()
			for _, argument := range second.Args {
				invited(argument)
			}
		}},
	})
	site.google = func(ctx context.Context, ask google.Ask, open func(string) error) (google.Answer, error) {
		if open == nil {
			open = browser(app)
		}
		said, err := google.Authorize(ctx, ask, open)
		if err == nil {
			application.InvokeAsync(come) // from the browser
		}
		return said, err
	}
	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: "3D Virtual Office", Width: 1428, Height: 860, MinWidth: 968, MinHeight: 600,
		URL:              pageScheme + "://" + pageHost + "/",
		BackgroundColour: application.NewRGB(27, 42, 65),
		// The pages are our own. The computer still asks the person.
		Permissions: map[application.PermissionType]application.Permission{
			application.PermissionCamera: application.PermissionAllow, application.PermissionMicrophone: application.PermissionAllow,
		},
		Mac: application.MacWindow{WebviewPreferences: application.MacWebviewPreferences{EnableAutoplayWithoutUserAction: application.Enabled}},
	})

	site.openLink = browser(app)
	site.openMeet, site.closeMeet, offices.forget = showMeet(app, window)
	site.showGoogle, site.hideGoogle = googleInApp(app, func() *application.WebviewWindow { return window })
	site.googleReady, site.googleSignIn = googleForMeet(func() *application.WebviewWindow { return window })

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
			offices.watch(readComputer())
		}
	})
	return app.Run()
}
