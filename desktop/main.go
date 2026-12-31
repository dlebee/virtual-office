// Office is the desktop app: one window, with a page for every office that somebody is in. On macOS and Windows, Wails
// makes the window. On Linux it is one of an installed browser, as WebKit has no calls there.
package main

import (
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
)

// Set when it is built; see packaging/ldflags.sh.
var version, release = "dev", ""

// versionName is what people see.
func versionName() string {
	switch {
	case release != "":
		return version
	case version == "dev":
		return "dev build"
	}
	return version + " (dev build)"
}

const (
	appID    = "app.office.desktop"
	scheme   = "office" // of invitations; also in build/darwin/Info.plist and server/join.go
	idleTime = 5 * time.Minute
)

func main() {
	showVersion := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *showVersion {
		fmt.Println("3D Virtual Office", version) // the release checks this
		return
	}
	if !canStart() {
		return
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

// onlyWord makes a path fit in a file name.
func onlyWord(r rune) rune {
	if unicode.IsLetter(r) || unicode.IsDigit(r) {
		return r
	}
	return '-'
}

// dataFolder keeps the offices and their sign-ins. The id is for one app at a time in it.
func dataFolder() (folder, id string, err error) {
	if folder = os.Getenv("OFFICE_HOME"); folder != "" { // for a second app next to the usual one
		return folder, appID + strings.Map(onlyWord, folder), nil
	}
	config, err := os.UserConfigDir()
	return filepath.Join(config, "Office"), appID, err
}
