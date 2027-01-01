//go:build !drive

package main

import (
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
