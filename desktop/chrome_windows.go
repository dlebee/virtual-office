package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
)

// chromeWindow shows a page in a window of its own, without tabs, in the Chrome that the person uses. So they are signed in
// there already.
func chromeWindow(address string) error {
	for _, folder := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
		if os.Getenv(folder) == "" {
			continue
		}
		chrome := filepath.Join(os.Getenv(folder), "Google", "Chrome", "Application", "chrome.exe")
		if _, err := os.Stat(chrome); err == nil {
			return start(exec.Command(chrome, "--app="+address))
		}
	}
	return errors.New("no Chrome")
}
