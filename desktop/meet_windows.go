//go:build !drive

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// showMeet uses a window of Chrome, or a tab of the usual browser for who has no Chrome.
func showMeet(app *application.App, _ *application.WebviewWindow) (open func(address string, left func()) error, shut func()) {
	return func(address string, _ func()) error {
		if chromeWindow(address) == nil {
			return nil
		}
		return app.Browser.OpenURL(address)
	}, nil
}
