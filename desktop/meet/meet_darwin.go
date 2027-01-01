// Package meet puts Google Meet over the offices, in the same window. See panel_darwin.m.
package meet

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#include <stdlib.h>
void openMeet(void *window, const char *address, const char *profile, int signIn);
void shutMeet(void);
void shutSignIn(void);
void forgetMeet(const char *profile);
*/
import "C"

import "unsafe"

var left func()
var inChrome func(address string)
var came func(link string)

// Open shows it in this NSWindow. Someone can leave it there, or go on in Chrome. The profile is a UUID: what is
// signed in to Google with one is not with another. Only for the main thread, as are the others.
func Open(window unsafe.Pointer, address, profile string, whenLeft func(), openInChrome func(address string)) {
	left, inChrome = whenLeft, openInChrome
	show(window, address, profile, 0)
}

// SignIn shows Google for signing in to an office, with the same profile as its Meet: who signs in here is known there.
// Google answers with a link to the app, which goes to whenCame. Someone can stop, or go on in their browser.
func SignIn(window unsafe.Pointer, address, profile string, stopped func(), inBrowser func(address string), whenCame func(link string)) {
	left, inChrome, came = stopped, inBrowser, whenCame
	show(window, address, profile, 1)
}

func show(window unsafe.Pointer, address, profile string, signIn C.int) {
	text := C.CString(address)
	defer C.free(unsafe.Pointer(text))
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.openMeet(window, text, id, signIn)
}

// ShutSignIn takes it away, if it is still there. A Meet stays.
func ShutSignIn() { C.shutSignIn() }

func Shut() { C.shutMeet() }

// Forget signs out of Google there, for good.
func Forget(profile string) {
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.forgetMeet(id)
}

//export meetWasLeft
func meetWasLeft() { go left() }

//export googleCame
func googleCame(link *C.char) { go came(C.GoString(link)) }

//export meetInChrome
func meetInChrome(address *C.char) { go inChrome(C.GoString(address)) }
