package main

import "os/exec"

// ofMeet is how Chrome shows it: a window without tabs, with what is in the folder.
func ofMeet(address, folder string) []string {
	return []string{"--app=" + address, "--user-data-dir=" + folder, "--no-first-run", "--no-default-browser-check"}
}

// start does not wait for the end, which can be hours later.
func start(command *exec.Cmd) error {
	if err := command.Start(); err != nil {
		return err
	}
	go func() { _ = command.Wait() }()
	return nil
}
