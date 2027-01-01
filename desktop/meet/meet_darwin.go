// Package meet puts Google Meet over the offices, in the same window. See panel_darwin.m.
package meet

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#include <stdlib.h>
void openMeet(void *window, const char *address, const char *profile);
void shutMeet(void);
void forgetMeet(const char *profile);
*/
import "C"

import "unsafe"

var left func()
var inChrome func(address string)

// Open shows it in this NSWindow. Someone can leave it there, or go on in Chrome. The profile is a UUID: what is
// signed in to Google with one is not with another. Only for the main thread, as are the others.
func Open(window unsafe.Pointer, address, profile string, whenLeft func(), openInChrome func(address string)) {
	left, inChrome = whenLeft, openInChrome
	text := C.CString(address)
	defer C.free(unsafe.Pointer(text))
	id := C.CString(profile)
	defer C.free(unsafe.Pointer(id))
	C.openMeet(window, text, id)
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
