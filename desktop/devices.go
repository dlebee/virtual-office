package main

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"slices"
)

// devices is the microphone, speaker and camera for the calls of all offices, and how loud others are. They go by their
// names: every page gets other ids for the same ones.
type devices struct {
	Picked map[string]string   `json:"picked"` // by kind; empty is what the computer uses
	Known  map[string][]string `json:"known"`  // what there was last time, as pages only see it once they use one
	Volume int                 `json:"volume"` // in percent
}

var deviceKinds = []string{"audioinput", "audiooutput", "videoinput"}

func readDevices(file string) devices {
	d := devices{Volume: 100}
	if data, err := os.ReadFile(file); err == nil {
		_ = json.Unmarshal(data, &d) // else it starts anew
	}
	if d.Picked == nil {
		d.Picked = map[string]string{}
	}
	if d.Known == nil {
		d.Known = map[string][]string{}
	}
	return d
}

// setDevices changes only what is in the message.
func (s *offices) setDevices(body []byte) error {
	var part struct {
		Picked map[string]string
		Known  map[string][]string
		Volume *int
	}
	if err := json.Unmarshal(body, &part); err != nil {
		return err
	}
	for kind := range part.Picked {
		if !slices.Contains(deviceKinds, kind) {
			return errors.New("no such kind of device")
		}
	}
	for kind := range part.Known {
		if !slices.Contains(deviceKinds, kind) {
			return errors.New("no such kind of device")
		}
	}
	if part.Volume != nil && (*part.Volume < 0 || *part.Volume > 100) {
		return errors.New("the volume is from 0 to 100")
	}
	var err error
	s.update(func() {
		maps.Copy(s.devices.Picked, part.Picked)
		maps.Copy(s.devices.Known, part.Known)
		if part.Volume != nil {
			s.devices.Volume = *part.Volume
		}
		data, _ := json.Marshal(s.devices)
		err = writeFile(s.file("devices"), data)
	})
	return err
}
