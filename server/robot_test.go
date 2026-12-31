package main

import (
	"context"
	"encoding/json"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func init() { robotPace = 20 * time.Millisecond }

func TestRobot(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	boss, err := o.connect(admin, "Boss", "Mac")
	ok(t, err)
	alex, err := o.connect(o.signInAs(alex, "").Token, "Alex", "Mac")
	ok(t, err)
	robot := func(c *client, what string, fits func(r map[string]any) bool) {
		t.Helper()
		c.next("state", func(m map[string]any) bool {
			for _, p := range m["people"].([]any) {
				if r := p.(map[string]any); r["id"] == robotID {
					return fits(r)
				}
			}
			return fits(nil)
		})
	}
	alex.say(map[string]string{"type": "robot"})
	alex.next("error", nil)
	boss.say(map[string]string{"type": "robot"})
	alex.next("react", func(m map[string]any) bool { return m["person"] == robotID && m["reaction"] == "wave" })
	boss.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
	robot(boss, "comes along", func(r map[string]any) bool { return r != nil && r["spot"] == "hall/spot-1" })
	boss.say(map[string]string{"type": "react", "reaction": "dance"})
	alex.next("react", func(m map[string]any) bool { return m["person"] == robotID && m["reaction"] == "dance" })
	boss.say(map[string]string{"type": "back"})
	robot(boss, "goes back", func(r map[string]any) bool { return r != nil && r["spot"] == "" })
	boss.say(map[string]string{"type": "ghost-ask", "person": robotID})
	boss.next("state", func(m map[string]any) bool { return m["ghost"] != nil })
	boss.say(map[string]string{"type": "robot"})
	robot(boss, "is sent away", func(r map[string]any) bool { return r == nil })
	// It does not stay without the one who called it.
	boss.say(map[string]string{"type": "robot"})
	robot(alex, "is there again", func(r map[string]any) bool { return r != nil })
	boss.CloseNow()
	robot(alex, "went home", func(r map[string]any) bool { return r == nil })
}

// Whoever answers for the robot gets its own chat and those of its meetings, and no others.
func TestRobotTalks(t *testing.T) {
	o, admin := guestOffice(t, memoryStore{})
	folder, err := os.MkdirTemp("/tmp", "robot") // the name of a socket cannot be long
	ok(t, err)
	defer os.RemoveAll(folder)
	path := filepath.Join(folder, "s")
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	ok(t, o.listenForRobot(ctx, path))
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatal(info, err)
	}
	boss, err := o.connect(admin, "Boss", "Mac")
	ok(t, err)
	alex, err := o.connect(o.signInAs(alex, "").Token, "Alex", "Mac")
	ok(t, err)
	key := o.auth.Key()
	write := func(c *client, channel, text string) {
		t.Helper()
		body, err := sealChat(key, channel, c.user, text)
		ok(t, err)
		c.say(map[string]string{"type": "chat", "channel": channel, "body": body})
	}
	reads := func(c *client, channel, want string) {
		t.Helper()
		c.next("chat", func(m map[string]any) bool {
			line := m["messages"].([]any)[0].(map[string]any)
			text, err := openChat(key, m["channel"].(string), line["from"].(string), line["body"].(string))
			return err == nil && m["channel"] == channel && line["from"] == robotID && text == want
		})
	}
	boss.say(map[string]string{"type": "robot"})
	boss.next("react", nil)
	direct := directChannel(robotID, boss.user)
	write(boss, direct, "anybody?")
	reads(boss, direct, "Nobody answers for me right now.")

	conn, err := net.Dial("unix", path)
	ok(t, err)
	defer conn.Close()
	ok(t, conn.SetDeadline(time.Now().Add(5*time.Second)))
	lines := json.NewDecoder(conn)
	hears := func(kind string) (event robotEvent) {
		t.Helper()
		for event.Type != kind {
			event = robotEvent{}
			ok(t, lines.Decode(&event))
			if event.Type == "chat" && event.Text == "secret" {
				t.Fatal("it hears a chat that is not for the robot")
			}
		}
		return event
	}
	for !o.voice.listens() {
		time.Sleep(time.Millisecond)
	}
	write(boss, "area/hall", "secret")
	write(alex, directChannel(robotID, alex.user), "secret")
	write(alex, directChannel(alex.user, boss.user), "secret")
	boss.next("chat", func(m map[string]any) bool { return m["channel"] == directChannel(alex.user, boss.user) })
	write(boss, direct, "hello ✨")
	if got := hears("chat"); got.Text != "hello ✨" || got.Channel != direct || got.Name != "Boss" {
		t.Fatalf("%+v", got)
	}
	say := func(channel, text string) {
		ok(t, json.NewEncoder(conn).Encode(map[string]string{"channel": channel, "text": text}))
	}
	say(direct, "hi, I'm here")
	reads(boss, direct, "hi, I'm here")
	say("area/hall", "hello all")
	hears("error")

	boss.say(map[string]string{"type": "spot", "place": "hall/spot-1"})
	reads(boss, "spot/hall/spot-1", robotSays)
	write(boss, "spot/hall/spot-1", "and here?")
	if got := hears("chat"); got.Text != "and here?" || got.Channel != "spot/hall/spot-1" {
		t.Fatalf("%+v", got)
	}
	boss.say(map[string]string{"type": "robot"})
	hears("gone")
	say(direct, "still here?")
	hears("error")
}

// Made by client/src/keys.ts, with the secret "secret".
func TestChatsAreTheSameAsInTheApp(t *testing.T) {
	text, err := openChat("secret", "dm/a/b", "a", "hlMuHxTmHWO/6lQCrCVTRbj2CUPqZ5YExMsu+2o7btfGPA==")
	if err != nil || text != "hi ✨" {
		t.Fatal(text, err)
	}
}
