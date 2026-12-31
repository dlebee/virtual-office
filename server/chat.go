package main

import (
	"errors"
	"slices"
	"strings"
	"time"
)

// Message is one line in a chat. Its text is encrypted by the browser that sent it.
type Message struct {
	From string `json:"from"` // the person, whichever computer it was
	Name string `json:"name"`
	At   int64  `json:"at"` // in milliseconds
	Body string `json:"body"`
}

// Chats are kept by channel:
//
//	area/<area>     the hallway (everybody), or an office: everybody of that department, and whoever is there or has a desk there
//	spot/<spot>     a meeting spot, until everybody left it
//	dm/<id>/<id>    two people
//	ghost/<id>      a ghost meeting, until it ends
//
// Only the newest messages stay, and none longer than the config says.
type Chats map[string][]Message

const longestInChat = 12_000 // encrypted

func directChannel(a, b string) string {
	if a > b {
		a, b = b, a
	}
	return "dm/" + a + "/" + b
}

// channels are the chats somebody can read and write now.
func (b *Building) channels(person *Person) []string {
	open := []string{"area/" + hall}
	for _, team := range person.teams() {
		open = append(open, "area/"+team)
	}
	desk, _, _ := strings.Cut(person.Desk, "/")
	for _, id := range []string{desk, person.Area} {
		if channel := "area/" + id; id != "" && !slices.Contains(open, channel) {
			open = append(open, channel)
		}
	}
	if ghost := b.ghosts.of[person.ID]; ghost != nil {
		open = append(open, ghost.ID)
	}
	if person.Spot != "" {
		open = append(open, "spot/"+person.Spot)
	}
	for channel := range b.chats {
		if ids := strings.Split(channel, "/"); ids[0] == "dm" && slices.Contains(ids[1:], person.User) {
			open = append(open, channel)
		}
	}
	return open
}

func (b *Building) say(person *Person, channel, body string) (Message, error) {
	if body == "" || len(body) > longestInChat {
		return Message{}, errors.New("that message is too long")
	}
	if !slices.Contains(b.channels(person), channel) {
		// The first message to somebody opens the chat with them.
		opens := false
		for _, other := range b.people {
			opens = opens || other.User != person.User && channel == directChannel(person.User, other.User)
		}
		if !opens {
			return Message{}, errors.New("you are not in that chat")
		}
	}
	message := Message{From: person.User, Name: person.Name, At: time.Now().UnixMilli(), Body: body}
	kept := append(b.chats[channel], message)
	b.chats[channel] = slices.Clone(kept[max(0, len(kept)-b.config.ChatHistory):])
	b.unsaved = true
	return message, nil
}

// forget drops what is too old, and the chats of places that are gone.
func (b *Building) forget() {
	oldest := time.Now().AddDate(0, 0, -b.config.KeepChatsDays).UnixMilli()
	for channel, messages := range b.chats {
		kind, rest, _ := strings.Cut(channel, "/")
		_, _, closed := b.area(rest)
		if kind == "ghost" && !b.anybody(func(p *Person) bool { return b.ghosts.of[p.ID] != nil && b.ghosts.of[p.ID].ID == channel }) ||
			kind == "spot" && !b.anybody(func(p *Person) bool { return p.Spot == rest }) || kind == "area" && closed != nil {
			delete(b.chats, channel)
			continue
		}
		if len(messages) > 0 && messages[0].At < oldest {
			b.chats[channel] = slices.DeleteFunc(slices.Clone(messages), func(m Message) bool { return m.At < oldest })
			b.unsaved = true
		}
		if len(b.chats[channel]) == 0 {
			delete(b.chats, channel)
		}
	}
}
