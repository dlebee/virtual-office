package main

import "os/exec"

// chromeWindow shows a page in the Chrome that the person uses, as any other page there. So they are signed in already.
func chromeWindow(address string) error {
	return exec.Command("open", "-b", "com.google.Chrome", address).Run()
}
