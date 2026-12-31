package main

import (
	"errors"
	"fmt"
)

var version = "dev" // set by the build

// Protocol is what one side of a connection can speak: every version from the oldest to the newest. The app and the
// server both have a range, and get along if those meet. The same numbers are in client/src/protocol.ts.
//
// Something that others may ignore, such as a new field, needs no new version. Something they must know does: raise
// newest, and raise oldest once the old way does not work any more.
//
//	2: the server exchanges the code from Google (0.1.0-test.6)
//	3: a call can be in Google Meet, and people say when they join the one here. Only offices with Meet need it.
type Protocol struct {
	Oldest int `json:"oldest"`
	Newest int `json:"newest"`
}

var (
	protocol = Protocol{Oldest: 2, Newest: 3}
	unsaid   = Protocol{Oldest: 2, Newest: 2} // of apps from before they said it (up to 0.1.0-test.7)
)

// app is what an app says about itself when it signs in and when it connects.
type app struct {
	Protocol *Protocol `json:"protocol"`
	Version  string    `json:"version"` // to show and to log, never to decide
}

func (a app) check() error {
	theirs := unsaid
	if a.Protocol != nil {
		theirs = *a.Protocol
	}
	name := "your app"
	if v := cleanName(a.Version); v != "" {
		name += " (" + v + ")"
	}
	switch {
	case theirs.Newest < protocol.Oldest:
		return fmt.Errorf("%s is too old for this office; get the new one", name)
	case theirs.Oldest > protocol.Newest:
		return fmt.Errorf("%s is too new for this office; its server (%s) needs an update", name, version)
	case theirs.Oldest > theirs.Newest:
		return errors.New("that is no range of versions")
	}
	return nil
}
