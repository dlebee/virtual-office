//go:build !drive

package main

import (
	"office/desktop/google"
	"office/desktop/meet"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// showMeet puts Google Meet over the office, in the same window. Who wants it in Chrome can move it there.
func showMeet(app *application.App, window *application.WebviewWindow) (open func(address, profile string, left func()) error, shut func(), forget func(profile string)) {
	inChrome := func(address string) {
		if chromeWindow(address) != nil {
			_ = app.Browser.OpenURL(address)
		}
	}
	return func(address, profile string, left func()) error {
			application.InvokeSync(func() { meet.Open(window.NativeWindow(), address, profile, left, inChrome) })
			return nil
		}, func() {
			application.InvokeAsync(meet.Shut)
		}, func(profile string) {
			application.InvokeAsync(func() { meet.Forget(profile) })
		}
}

// googleInApp lets people sign in to an office with Google inside the app, in the profile that its Meet uses. So every
// office has its own Google account, apart from the browser, and its Meet knows who they are.
func googleInApp(app *application.App, window func() *application.WebviewWindow) (show func(address, profile string, stop func()) error, hide func()) {
	return func(address, profile string, stop func()) error {
			application.InvokeSync(func() {
				meet.SignIn(window().NativeWindow(), address, profile, stop, func(address string) { _ = app.Browser.OpenURL(address) }, func(link string) { google.Came(link) })
			})
			return nil
		}, func() {
			application.InvokeAsync(meet.ShutSignIn)
		}
}
