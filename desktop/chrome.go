package main

import "os/exec"

// start does not wait for the end, which can be hours later.
func start(command *exec.Cmd) error {
	if err := command.Start(); err != nil {
		return err
	}
	go func() { _ = command.Wait() }()
	return nil
}
