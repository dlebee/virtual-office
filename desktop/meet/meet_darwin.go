// Package meet puts Google Meet over the offices, in the same window. See panel_darwin.m.
package meet

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#include <stdlib.h>
void openMeet(void *window, const char *address, const char *profile, int google);
void googleSignedIn(const char *profile, int ask);
void shutSignIn(void);
void shutMeet(void);
void forgetMeet(const char *profile);
*/
import "C"

import (
	"sync"
	"unsafe"
)

var left func()
var inChrome func(address string)

// Open shows it in this NSWindow. Someone can leave it there, or go on in Chrome. The profile is a UUID: what is
// signed in to Google with one is not with another. Only for the main thread, as are the others.
func Open(window unsafe.Pointer, address, profile string, whenLeft func(), openInChrome func(address string)) {
	left, inChrome = whenLeft, openInChrome
	show(window, address, profile, 0)
}

// SignIn shows the sign-in of Google with the profile of an office, before its first Meet. It says how that ended.
func SignIn(window unsafe.Pointer, address, profile string, ended func(signedIn bool)) {
	signInEnded = ended
	show(window, address, profile, 1)
}

func show(window unsafe.Pointer, address, profile string, google C.int) {
	text := C.CString(address)
	defer C.free(unsafe.Pointer(text))
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.openMeet(window, text, id, google)
}

// OfficeSignIn shows Google for signing in to an office, with the same profile as its Meet: who signs in here is known
// there. Google answers with a link to the app, which goes to whenCame. Someone can stop, or go on in their browser.
func OfficeSignIn(window unsafe.Pointer, address, profile string, stopped func(), inBrowser func(address string), whenCame func(link string)) {
	left, inChrome, came = stopped, inBrowser, whenCame
	show(window, address, profile, 2)
}

// ShutSignIn takes that away, if it is still there. A Meet stays.
func ShutSignIn() { C.shutSignIn() }

var came func(link string)

//export googleCame
func googleCame(link *C.char) { go came(C.GoString(link)) }

var (
	signInEnded func(bool)
	asking      sync.Mutex
	asked       = map[int]func(bool){}
	lastAsk     int
)

// SignedIn finds out whether the profile of an office is signed in to Google, and says so later.
func SignedIn(profile string, answer func(bool)) {
	asking.Lock()
	lastAsk++
	ask := lastAsk
	asked[ask] = answer
	asking.Unlock()
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.googleSignedIn(id, C.int(ask))
}

//export googleSignedInIs
func googleSignedInIs(ask, yes C.int) {
	asking.Lock()
	answer := asked[int(ask)]
	delete(asked, int(ask))
	asking.Unlock()
	if answer != nil {
		go answer(yes != 0)
	}
}

//export googleDone
func googleDone(signedIn C.int) {
	if ended := signInEnded; ended != nil {
		go ended(signedIn != 0)
	}
}

func Shut() { C.shutMeet() }

// Forget signs out of Google there, for good.
func Forget(profile string) {
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.forgetMeet(id)
}

//export meetWasLeft
func meetWasLeft() { go left() }

//export meetInChrome
func meetInChrome(address *C.char) { go inChrome(C.GoString(address)) }
