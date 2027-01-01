//go:build !drive

package main

import (
	"office/desktop/meet"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// showMeet opens Google Meet in the Chrome that the person uses. Without Chrome it is over the office, in the same window.
func showMeet(app *application.App, window *application.WebviewWindow) (open func(address, profile string, left func()) error, shut func(), forget func(profile string)) {
	inChrome := func(address string) {
		if chromeWindow(address) != nil {
			_ = app.Browser.OpenURL(address)
		}
	}
	return func(address, profile string, left func()) error {
			// Chrome first: whoever uses it is signed in to Google there, so nobody signs in a second time.
			if chromeWindow(address) == nil {
				return nil
			}
			application.InvokeSync(func() { meet.Open(window.NativeWindow(), address, profile, left, inChrome) })
			return nil
		}, func() {
			application.InvokeAsync(meet.Shut)
		}, func(profile string) {
			application.InvokeAsync(func() { meet.Forget(profile) })
		}
}
