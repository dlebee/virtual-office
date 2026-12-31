package main

import "os/exec"

// chromeWindow shows a page in a window of its own, without tabs, in the Chrome that the person uses. So they are signed in
// there already. Chrome that runs already gets it from the new one.
func chromeWindow(address string) error {
	return exec.Command("open", "-n", "-b", "com.google.Chrome", "--args", "--app="+address).Run()
}
