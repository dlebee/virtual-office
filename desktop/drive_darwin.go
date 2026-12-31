//go:build drive

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Cocoa
#import <Cocoa/Cocoa.h>

static void clickIn(void *w, double x, double y) {
	NSWindow *window = w;
	for (int i = 0; i < 2; i++) {
		[window sendEvent:[NSEvent mouseEventWithType:i ? NSEventTypeLeftMouseUp : NSEventTypeLeftMouseDown location:NSMakePoint(x, y)
			modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil
			eventNumber:0 clickCount:1 pressure:i ? 0 : 1]];
	}
}
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

// front keeps the window above all others, and clicks in it like a person: pages are slow until then.
func front(window *application.WebviewWindow, on bool) {
	window.SetAlwaysOnTop(on)
	application.InvokeSync(func() { C.clickIn(window.NativeWindow(), 700, 60) })
}
