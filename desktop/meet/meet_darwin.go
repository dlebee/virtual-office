// Package meet puts Google Meet over the offices, in the same window. See panel_darwin.m.
package meet

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#include <stdlib.h>
void openMeet(void *window, const char *address);
void shutMeet(void);
*/
import "C"

import "unsafe"

var left func()
var inChrome func(address string)

// Open shows it in this NSWindow. Someone can leave it there, or go on in Chrome. Only for the main thread, as is Shut.
func Open(window unsafe.Pointer, address string, whenLeft func(), openInChrome func(address string)) {
	left, inChrome = whenLeft, openInChrome
	text := C.CString(address)
	defer C.free(unsafe.Pointer(text))
	C.openMeet(window, text)
}

func Shut() { C.shutMeet() }

//export meetWasLeft
func meetWasLeft() { go left() }

//export meetInChrome
func meetInChrome(address *C.char) { go inChrome(C.GoString(address)) }
