package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
)

// chromeWindow shows a page in a window of its own, without tabs, in Chrome. The folder keeps who is signed in there, for
// this office only.
func chromeWindow(address, folder string) error {
	for _, programs := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
		if os.Getenv(programs) == "" {
			continue
		}
		chrome := filepath.Join(os.Getenv(programs), "Google", "Chrome", "Application", "chrome.exe")
		if _, err := os.Stat(chrome); err == nil {
			return start(exec.Command(chrome, ofMeet(address, folder)...))
		}
	}
	return errors.New("no Chrome")
}

func meetFolder(profile string) string {
	folder, _, _ := dataFolder()
	return filepath.Join(folder, "meet", profile)
}
