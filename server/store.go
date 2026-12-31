package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Store keeps what should outlive a restart. A database would be another Store, chosen in newStore.
// Calls never overlap.
type Store interface {
	Load() (Saved, error)
	Save(Saved) error
}

type Saved struct {
	Desks map[string]Owner `json:"desks"` // by desk
	Chats Chats            `json:"chats"` // encrypted by the clients
	Grant string           `json:"grant"` // the password they belong to

	Guests map[string]*Guest `json:"guests,omitempty"` // they got a key that belongs to the password, too
}

// Owner is whose desk it is, also while they are away.
type Owner struct {
	ID   string    `json:"id"` // the person, not one of their computers
	Name string    `json:"name"`
	Seen time.Time `json:"seen"` // when they last were in the building
	// Whether they work standing up.
	Standing bool `json:"standing,omitempty"`
}

func newStore(mode, path string) (Store, error) {
	switch mode {
	case "memory":
		return memoryStore{}, nil
	case "file":
		return fileStore{path}, nil
	default:
		return nil, fmt.Errorf("OFFICE_STORE: unknown mode %q", mode)
	}
}

// memoryStore forgets everything on a restart.
type memoryStore struct{}

func (memoryStore) Load() (Saved, error) { return Saved{}, nil }
func (memoryStore) Save(Saved) error     { return nil }

// fileStore keeps everything in one JSON file.
type fileStore struct{ path string }

func (s fileStore) Load() (Saved, error) {
	var saved Saved
	data, err := os.ReadFile(s.path)
	if errors.Is(err, fs.ErrNotExist) {
		return saved, nil
	}
	if err != nil {
		return saved, err
	}
	if err := json.Unmarshal(data, &saved); err != nil {
		return saved, fmt.Errorf("%s: %w", s.path, err)
	}
	return saved, nil
}

// Save replaces the file in one step, so a crash leaves the old or the new one, never half.
func (s fileStore) Save(saved Saved) error {
	data, err := json.MarshalIndent(saved, "", "  ")
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(s.path), ".office-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(append(data, '\n'))
	err = errors.Join(err, file.Sync(), file.Close())
	if err != nil {
		return err
	}
	return os.Rename(file.Name(), s.path)
}
