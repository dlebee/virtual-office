//go:build drive

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func front(window *application.WebviewWindow, on bool) { window.SetAlwaysOnTop(on) }
