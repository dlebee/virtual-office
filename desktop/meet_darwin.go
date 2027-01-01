//go:build !drive

package main

import (
	"net/url"
	"time"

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

// googleForMeet knows whether an office is signed in to Google in its own browser, and lets somebody sign in there before
// a Meet is made for them. Nobody gets to a meeting that they cannot join.
func googleForMeet(window func() *application.WebviewWindow) (ready func(profile string) bool, signIn func(profile, email string) bool) {
	return func(profile string) bool {
			answer := make(chan bool, 1)
			application.InvokeSync(func() { meet.SignedIn(profile, func(yes bool) { answer <- yes }) })
			select {
			case yes := <-answer:
				return yes
			case <-time.After(5 * time.Second):
				return true // better a Meet that asks than no Meet
			}
		}, func(profile, email string) bool {
			address := "https://accounts.google.com/ServiceLogin?continue=" + url.QueryEscape("https://meet.google.com/")
			if email != "" {
				address += "&Email=" + url.QueryEscape(email)
			}
			ended := make(chan bool, 1)
			application.InvokeSync(func() {
				meet.SignIn(window().NativeWindow(), address, profile, func(signedIn bool) {
					select {
					case ended <- signedIn:
					default:
					}
				})
			})
			select {
			case signedIn := <-ended:
				return signedIn
			case <-time.After(15 * time.Minute):
				application.InvokeAsync(meet.Shut)
				return false
			}
		}
}

// googleInApp lets people sign in to an office with Google inside the app, in the profile that its Meet uses. So one
// sign-in is enough for both. Only for offices that ask for it: Google prefers the browser.
func googleInApp(app *application.App, window func() *application.WebviewWindow) (show func(address, profile string, stop func()) error, hide func()) {
	return func(address, profile string, stop func()) error {
			application.InvokeSync(func() {
				meet.OfficeSignIn(window().NativeWindow(), address, profile, stop, func(address string) { _ = app.Browser.OpenURL(address) }, func(link string) { google.Came(link) })
			})
			return nil
		}, func() {
			application.InvokeAsync(meet.ShutSignIn)
		}
}
