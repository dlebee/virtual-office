package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/goccy/go-yaml"
)

type Config struct {
	Providers     []string     `yaml:"call_providers" json:"callProviders"`
	Company       string       `yaml:"company" json:"company"`
	HallwaySpots  []int        `yaml:"hallway_spots" json:"hallwaySpots"`
	SharedOffices Shared       `yaml:"shared_offices" json:"sharedOffices"`
	CommonAreas   []CommonArea `yaml:"common_areas" json:"commonAreas"`
	Teams         []Team       `yaml:"teams" json:"teams"`
	ExtraSpots    int          `yaml:"extra_spots" json:"extraSpots"`
	KeepDesksDays int          `yaml:"keep_desks_days" json:"keepDesksDays"`
	ChatHistory   int          `yaml:"chat_history" json:"chatHistory"`
	KeepChatsDays int          `yaml:"keep_chats_days" json:"keepChatsDays"`

	Centerpiece *Centerpiece `yaml:"centerpiece" json:"centerpiece,omitempty"`

	// Who gets in with OFFICE_AUTH=google, and who of them may invite guests. Not for clients.
	Google struct {
		Allow []string `yaml:"allow"`
	} `yaml:"google" json:"-"`
	Admins []string `yaml:"admins" json:"-"`

	// Keys for GIF services, from the environment. Those want to be asked by clients directly, so clients get them.
	Gifs map[string]string `yaml:"-" json:"gifs"`
}

type Shared struct {
	Max   int   `yaml:"max" json:"max"`
	Desks int   `yaml:"desks" json:"desks"`
	Spots []int `yaml:"spots" json:"spots"`
}

// CommonArea is a large place to meet for everybody.
type CommonArea struct {
	ID    string `yaml:"id" json:"id"`
	Name  string `yaml:"name" json:"name"`
	Spots []int  `yaml:"spots" json:"spots"`
	// The higher, the closer to the courtyard. The app puts everything in its place.
	Center int `yaml:"center" json:"center"`
}

type Team struct {
	ID    string `yaml:"id" json:"id"`
	Name  string `yaml:"name" json:"name"`
	Desks int    `yaml:"desks" json:"desks"`
	Spots []int  `yaml:"spots" json:"spots"`
	// Like that of a common area.
	Center int `yaml:"center" json:"center"`
}

var validID = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func loadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var config Config
	if err := yaml.UnmarshalWithOptions(data, &config, yaml.Strict()); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	config.fill()
	if err := config.check(); err != nil {
		return nil, fmt.Errorf("%s:\n%w", path, err)
	}
	if config.Centerpiece != nil {
		if err := config.Centerpiece.load(filepath.Dir(path)); err != nil {
			return nil, fmt.Errorf("%s:\n%w", path, err)
		}
	}
	return &config, nil
}

var notInID = regexp.MustCompile(`[^a-z0-9]+`)

// fill works out what a team can leave away: only the name and the number of desks are needed.
func (c *Config) fill() {
	if c.Providers == nil {
		c.Providers = []string{"livekit"}
	}
	for _, list := range [][]string{c.Google.Allow, c.Admins} {
		for i := range list {
			list[i] = strings.ToLower(strings.TrimSpace(list[i]))
		}
	}
	for i := range c.CommonAreas {
		if area := &c.CommonAreas[i]; area.ID == "" {
			area.ID = fmt.Sprintf("common-%d", i+1)
		}
	}
	for i := range c.Teams {
		team := &c.Teams[i]
		if team.ID == "" {
			team.ID = strings.Trim(notInID.ReplaceAllString(strings.ToLower(team.Name), "-"), "-")
		}
		if team.ID == "" { // a name without latin letters
			team.ID = fmt.Sprintf("team-%d", i+1)
		}
		if team.Name == "" {
			team.Name = team.ID
		}
		if team.Spots == nil {
			team.Spots = []int{6} // the couch
		}
	}
}

func (c *Config) check() error {
	var problems []error
	bad := func(format string, args ...any) { problems = append(problems, fmt.Errorf("- "+format, args...)) }
	if c.Providers != nil && len(c.Providers) == 0 {
		bad("call_providers needs at least one provider")
	}
	seen := map[string]bool{}
	for _, provider := range c.Providers {
		if provider != "livekit" && provider != "meet" || seen[provider] {
			bad("call_providers: use livekit and meet at most once each (got %q)", provider)
		}
		seen[provider] = true
	}
	spots := func(where string, sizes []int) {
		for _, size := range sizes {
			if !validSize(size) {
				bad("%s: a meeting spot fits 2 to 12 people, not %d", where, size)
			}
		}
	}

	center := func(where string, number int) {
		if number < 0 {
			bad("%s: center is 0 or a higher number, not %d", where, number)
		}
	}

	spots("hallway_spots", c.HallwaySpots)
	spots("shared_offices", c.SharedOffices.Spots)
	if c.SharedOffices.Max < 0 || c.SharedOffices.Max > 0 && c.SharedOffices.Desks < 1 {
		bad("shared_offices: max cannot be negative, and each needs at least 1 desk")
	}
	teams := map[string]bool{}
	for _, area := range c.CommonAreas {
		if !validID.MatchString(area.ID) || area.ID == hall || sharedID.MatchString(area.ID) || teams[area.ID] || area.Name == "" {
			bad("common area %q needs a name, and an id of its own", area.Name)
		}
		spots(area.Name, area.Spots)
		center(area.Name, area.Center)
		teams[area.ID] = true
	}
	for _, team := range c.Teams {
		if !validID.MatchString(team.ID) || team.ID == hall || sharedID.MatchString(team.ID) {
			bad("team %q: the id must be lowercase letters, digits and dashes, and not %q or shared-<number>", team.ID, hall)
		}
		if teams[team.ID] {
			bad("team %q is there twice", team.ID)
		}
		if team.Desks < 1 {
			bad("team %q needs at least 1 desk", team.ID)
		}
		spots("team "+team.ID, team.Spots)
		center("team "+team.ID, team.Center)
		teams[team.ID] = true
	}
	for _, entry := range c.Google.Allow {
		if !validDomain.MatchString(entry) && !validEmail.MatchString(entry) {
			bad("google.allow: %q is not a domain like example.com, \"*.example.com\" or \"**.example.com\", and not an email address", entry)
		}
	}
	for _, admin := range c.Admins {
		if !validEmail.MatchString(admin) {
			bad("admins: %q is not an email address", admin)
		}
	}
	if c.KeepDesksDays < 1 {
		bad("keep_desks_days must be at least 1")
	}
	if c.ChatHistory < 1 || c.ChatHistory > 2000 || c.KeepChatsDays < 1 {
		bad("chat_history must be 1 to 2000 messages, and keep_chats_days at least 1")
	}
	if c.ExtraSpots < 0 {
		bad("extra_spots cannot be negative")
	}
	return errors.Join(problems...)
}

func validSize(size int) bool { return size >= 2 && size <= 12 }
