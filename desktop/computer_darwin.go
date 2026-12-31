package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Cocoa
#import <Cocoa/Cocoa.h>

static double idleSeconds(void) {
	return CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGAnyInputEventType);
}

static bool isLocked(void) {
	CFDictionaryRef session = CGSessionCopyCurrentDictionary();
	if (!session) return false;
	bool locked = CFDictionaryGetValue(session, CFSTR("CGSSessionScreenIsLocked")) == kCFBooleanTrue;
	CFRelease(session);
	return locked;
}

// Without this, macOS may slow the app down while nobody looks at it. The computer can still sleep.
static void stayAwake(void) {
	[[[NSProcessInfo processInfo] beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"In the office"] retain];
}
*/
import "C"

// Pages are at wails://office, a scheme that is answered inside the app.
const (
	pageScheme = "wails"
	pageHost   = "office"
)

func readComputer() computer {
	return computer{Idle: float64(C.idleSeconds()) >= idleTime.Seconds(), Locked: bool(C.isLocked())}
}

func stayAwake() { C.stayAwake() }

func canStart() bool { return true }
