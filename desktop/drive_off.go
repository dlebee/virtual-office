//go:build !drive && !linux

package main

import (
	"net/http"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The tests build the app with drive.go, which lets them look inside its pages.
const driver = ""

func driven(http.ResponseWriter, *http.Request) bool { return false }

func drive(*offices, *notifier, *application.WebviewWindow) {}

func browser(app *application.App) func(string) error { return app.Browser.OpenURL }

// meetWindow is a window of Chrome, or a tab of the usual browser for who has no Chrome.
func meetWindow(app *application.App) func(string) error {
	return func(address string) error {
		if chromeWindow(address) == nil {
			return nil
		}
		return app.Browser.OpenURL(address)
	}
}
