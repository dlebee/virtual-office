//go:build !drive

package main

import (
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// showMeet uses a window of Chrome, or a tab of the usual browser for who has no Chrome.
func showMeet(app *application.App, _ *application.WebviewWindow) (open func(address, profile string, left func()) error, shut func(), forget func(profile string)) {
	return func(address, profile string, _ func()) error {
		if chromeWindow(address, meetFolder(profile)) == nil {
			return nil
		}
		return app.Browser.OpenURL(address)
	}, nil, func(profile string) { _ = os.RemoveAll(meetFolder(profile)) } // Chrome may still have some of it open
}

// googleForMeet is only on a Mac: elsewhere Meet is in a browser that shows its own sign-in.
func googleForMeet(func() *application.WebviewWindow) (func(profile string) bool, func(profile, email string) bool) {
	return nil, nil
}

// googleInApp is only on a Mac so far: elsewhere people sign in with their browser.
func googleInApp(*application.App, func() *application.WebviewWindow) (func(address, profile string, stop func()) error, func()) {
	return nil, nil
}
