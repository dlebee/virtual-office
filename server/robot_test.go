package main

import (
	"testing"
	"time"
)

func TestRobot(t *testing.T) {
	robotPace = 20 * time.Millisecond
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
