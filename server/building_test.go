package main

import (
	"slices"
	"strings"
	"testing"
	"time"
)

func testBuilding(t *testing.T) (*Building, func(id string) *Person) {
	config, err := loadConfig("testdata/office.yaml")
	if err != nil {
		t.Fatal(err)
	}
	teams := map[string]string{"ana": "red", "ben": "red", "dan": "blue"}
	b, err := openBuilding(config, memoryStore{}, "pw")
	if err != nil {
		t.Fatal(err)
	}
	return b, func(id string) *Person { return b.enter(id, id, teams[id]) }
}

func ok(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("should be allowed, got: %v", err)
	}
}

func refused(t *testing.T, err error) {
	t.Helper()
	if err == nil {
		t.Fatal("should be refused")
	}
}

func TestADeskHasOneOwner(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben := enter("ana"), enter("ben")
	ok(t, b.takeDesk(ana, "red/desk-1"))
	refused(t, b.takeDesk(ben, "red/desk-1"))
	ok(t, b.joinSpot(ana, "hall/spot-1"))
	refused(t, b.takeDesk(ben, "red/desk-1")) // still hers during a meeting
	b.back(ana)
	if ana.Area != "red" || ana.Spot != "" {
		t.Fatalf("should be back at her desk, is in %q", ana.Area)
	}
	b.leave(ana)
	refused(t, b.takeDesk(ben, "red/desk-1")) // and while she is away
	ana = enter("ana")
	b.stand(ana, true)
	ok(t, b.takeDesk(ben, "red/desk-1"))
	refused(t, b.takeDesk(ben, "red/desk-3"))
	refused(t, b.takeDesk(ben, "red/desk-01"))
	refused(t, b.takeDesk(ben, "hall/desk-1"))
}

func TestOfficesAreOpenToEverybody(t *testing.T) {
	b, enter := testBuilding(t)
	guest := enter("guest")
	ok(t, b.takeDesk(guest, "red/desk-1"))
	ok(t, b.joinSpot(guest, "red/spot-1"))
	b.leave(guest)
	if guest = enter("guest"); guest.Desk != "red/desk-1" {
		t.Fatal("lost the desk in the office of a team")
	}
}

func TestSpotHoldsOnlySoMany(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben, dan := enter("ana"), enter("ben"), enter("dan")
	ok(t, b.joinSpot(ana, "hall/spot-1"))
	ok(t, b.joinSpot(ben, "hall/spot-1"))
	ok(t, b.joinSpot(ben, "hall/spot-1")) // already there
	refused(t, b.joinSpot(dan, "hall/spot-1"))
	b.back(ana)
	ok(t, b.joinSpot(dan, "hall/spot-1"))
	if ben.Seat == dan.Seat {
		t.Fatal("two people on one seat")
	}
	_, err := b.walk(ben, "hall", "hall/spot-1", Point{1, 1})
	ok(t, err)
	ok(t, b.joinSpot(ben, "hall/spot-1"))
	if ben.At != nil {
		t.Fatal("should sit down again")
	}
}

func TestSharedOfficesOpenUpToTheLimitAndCloseWhenEmpty(t *testing.T) {
	b, enter := testBuilding(t)
	ana, dan, guest := enter("ana"), enter("dan"), enter("guest")
	refused(t, b.takeDesk(guest, "shared-1/desk-1")) // not open yet
	ok(t, b.openShared(ana))
	ok(t, b.takeDesk(guest, "shared-1/desk-2"))
	ok(t, b.openShared(dan))
	refused(t, b.openShared(guest)) // the limit is 2
	b.stand(ana, true)
	if !b.shared["shared-1"] {
		t.Fatal("closed with somebody in it")
	}
	b.leave(guest)
	if b.shared["shared-1"] {
		t.Fatal("still open, but empty")
	}
	ok(t, b.openShared(ana))
}

func TestConfigMistakesAreFound(t *testing.T) {
	config := Config{
		HallwaySpots:  []int{1},
		Teams:         []Team{{ID: "hall", Desks: 1}, {ID: "red", Desks: 0, Center: -1}},
		ExtraSpots:    -1,
		KeepDesksDays: 1,
		ChatHistory:   1, KeepChatsDays: 1,
	}
	err := config.check()
	if err == nil {
		t.Fatal("should be refused")
	}
	if found := len(err.(interface{ Unwrap() []error }).Unwrap()); found != 5 {
		t.Fatalf("found %d mistakes instead of 5:\n%v", found, err)
	}
}

func TestWalking(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben, dan := enter("ana"), enter("ben"), enter("dan")
	walk := func(person *Person, area, spot string) error {
		_, err := b.walk(person, area, spot, Point{1, 2})
		return err
	}
	ok(t, b.takeDesk(ana, "red/desk-1"))
	moved, err := b.walk(ana, "red", "", Point{1, 1})
	ok(t, err)
	if !moved {
		t.Fatal("everybody should see that she got up")
	}
	moved, err = b.walk(ana, "red", "", Point{1, 1})
	ok(t, err)
	if moved {
		t.Fatal("walking inside the office is nothing to tell everybody")
	}
	ok(t, walk(ana, "hall", ""))
	if ana.Area != "hall" || ana.Desk != "red/desk-1" {
		t.Fatal("she is in the hallway, and keeps her desk")
	}
	ok(t, walk(dan, "red", ""))
	ok(t, walk(dan, "hall", ""))
	refused(t, walk(dan, "hall", "red/spot-1"))
	refused(t, walk(dan, "nowhere", ""))
	ok(t, walk(ana, "hall", "hall/spot-1"))
	ok(t, walk(ben, "hall", "hall/spot-1"))
	refused(t, walk(dan, "hall", "hall/spot-1"))
	if dan.Spot != "" {
		t.Fatal("got into a full spot")
	}
	ok(t, walk(ben, "hall", ""))
	ok(t, walk(dan, "hall", "hall/spot-1"))
	b.back(ana)
	if ana.Area != "red" || ana.At != nil {
		t.Fatal("should be back at her desk")
	}
}

func TestAddedSpotsStayForAWhile(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben, dan := enter("ana"), enter("ben"), enter("dan")
	ok(t, b.addSpot(ana, "hall", "Planning", 3, 60))
	const id = "hall/spot-2"
	if ana.Spot != id {
		t.Fatalf("should be at the new spot, is at %q", ana.Spot)
	}
	refused(t, b.addSpot(dan, "hall", "Alone", 1, 60))
	refused(t, b.addSpot(dan, "hall", "Forever", 2, 1_000_000))
	ok(t, b.addSpot(dan, "red", "", 4, 60))
	refused(t, b.addSpot(ben, "hall", "One too many", 2, 60))

	refused(t, b.removeSpot(id)) // somebody is there
	b.back(ana)
	left := time.Until(time.UnixMilli(b.extra[id].Until))
	if left < 59*time.Minute || left > time.Hour {
		t.Fatalf("goes away in %v", left)
	}
	ok(t, b.joinSpot(ben, id))
	if b.extra[id].Until != 0 {
		t.Fatal("the time runs with somebody there")
	}
	b.leave(ben)
	b.closeEmpty()
	if b.extra[id] == nil {
		t.Fatal("gone too soon")
	}
	b.extra[id].Until = time.Now().Add(-time.Second).UnixMilli()
	b.closeEmpty()
	if b.extra[id] != nil {
		t.Fatal("still there after its time")
	}
	refused(t, b.joinSpot(ana, id))
	b.back(dan)
	ok(t, b.removeSpot("red/spot-2"))
	refused(t, b.removeSpot("hall/spot-1")) // from the config
}

func TestChats(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben, dan := enter("ana"), enter("ben"), enter("dan")
	say := func(person *Person, channel string) error {
		_, err := b.say(person, channel, "text")
		return err
	}
	ok(t, say(dan, "area/hall"))
	ok(t, say(ana, "area/red"))
	refused(t, say(dan, "area/red"))
	refused(t, say(ana, "area/nowhere"))

	ok(t, b.joinSpot(ana, "hall/spot-1"))
	ok(t, b.joinSpot(ben, "hall/spot-1"))
	ok(t, say(ana, "spot/hall/spot-1"))
	refused(t, say(dan, "spot/hall/spot-1"))
	b.back(ana)
	if len(b.chats["spot/hall/spot-1"]) != 1 {
		t.Fatal("the chat went away with somebody still there")
	}
	b.back(ben)
	if b.chats["spot/hall/spot-1"] != nil {
		t.Fatal("the chat stayed after everybody left")
	}

	dm := directChannel("dan", "ana")
	ok(t, say(ana, dm))
	ok(t, say(dan, dm))
	refused(t, say(ben, dm))
	refused(t, say(ben, directChannel("ben", "nobody")))
	b.leave(ana)
	if len(b.chats[dm]) != 2 {
		t.Fatal("dan lost the chat")
	}
	b.leave(dan)
	if len(b.chats[dm]) != 2 {
		t.Fatal("a chat of two people is gone because they went home")
	}
	b.chats[dm][0].At = time.Now().AddDate(0, 0, -8).UnixMilli()
	b.forget()
	if len(b.chats[dm]) != 1 {
		t.Fatal("old messages stay forever")
	}
	for range 2 * b.config.ChatHistory {
		ok(t, say(ben, "area/hall"))
	}
	if len(b.chats["area/hall"]) != b.config.ChatHistory {
		t.Fatal("chats grow without end")
	}
}

func TestTeamsNeedOnlyANameAndDesks(t *testing.T) {
	config := Config{Teams: []Team{{Name: "Sales & Support", Desks: 2}, {Name: "営業", Desks: 1}}, KeepDesksDays: 1, ChatHistory: 1, KeepChatsDays: 1}
	config.fill()
	ok(t, config.check())
	if config.Teams[0].ID != "sales-support" || config.Teams[1].ID != "team-2" || !slices.Equal(config.Teams[0].Spots, []int{6}) {
		t.Fatalf("%+v", config.Teams)
	}
	b, err := openBuilding(&config, memoryStore{}, "pw")
	ok(t, err)
	for _, want := range []string{"sales-support/desk-1", "sales-support/desk-2", ""} { // the third finds none free
		person := b.enter("person"+want, "Person", "sales-support")
		b.giveDesk(person)
		if person.Desk != want {
			t.Fatalf("got %q instead of %q", person.Desk, want)
		}
	}
}

func TestSomebodyIsInSeveralDepartments(t *testing.T) {
	b, enter := testBuilding(t)
	eva := b.come(&Person{ID: "eva", User: "eva", Name: "eva", Team: "red", Also: []string{"blue"}})
	for _, channel := range []string{"area/red", "area/blue"} {
		if !slices.Contains(b.channels(eva), channel) {
			t.Errorf("no chat %s", channel)
		}
	}
	b.giveDesk(eva)
	if area, _, _ := strings.Cut(eva.Desk, "/"); area != "red" {
		t.Fatalf("the desk should be in the main department, is %q", eva.Desk)
	}
	b.stand(eva, true)
	ok(t, b.takeDesk(enter("ana"), "red/desk-1"))
	ok(t, b.takeDesk(enter("ben"), "red/desk-2"))
	b.giveDesk(eva)
	if area, _, _ := strings.Cut(eva.Desk, "/"); area != "blue" {
		t.Fatalf("red is full, so the desk should be in blue, is %q", eva.Desk)
	}
}

func TestSwitchingBetweenDepartments(t *testing.T) {
	b, enter := testBuilding(t)
	eva := b.come(&Person{ID: "eva", User: "eva", Name: "eva", Team: "red", Also: []string{"blue"}})
	b.giveDesk(eva)
	red := eva.Desk
	ok(t, b.sitIn(eva, "blue"))
	if _, taken := b.desks[red]; taken || !strings.HasPrefix(eva.Desk, "blue/") || eva.Area != "blue" {
		t.Fatalf("eva should only have a desk in blue, has %q, and red is taken: %v", eva.Desk, taken)
	}
	blue := eva.Desk
	b.stand(enter("ben"), false)
	_, err := b.walk(eva, "hall", "", Point{1, 1})
	ok(t, err)
	ok(t, b.sitIn(eva, "blue"))
	if eva.Desk != blue || !eva.sitsAt(blue) {
		t.Fatal("eva should be back at the same desk")
	}
	dan := enter("dan")
	ok(t, b.takeDesk(enter("ana"), "red/desk-1"))
	ok(t, b.takeDesk(dan, "red/desk-2"))
	refused(t, b.sitIn(eva, "red"))
	if eva.Desk != blue {
		t.Fatal("eva should keep the desk when red is full")
	}
}

func TestAddedSpotsKeepTheirPlace(t *testing.T) {
	b, enter := testBuilding(t)
	ana, ben := enter("ana"), enter("ben")
	ok(t, b.addSpot(ana, "red", "", 12, 60))
	ok(t, b.addSpot(ben, hall, "", 2, 60))
	first, second := b.extra[ana.Spot], b.extra[ben.Spot]
	if first.Place != 0 || second.Place != 1 {
		t.Fatalf("they are at %d and %d", first.Place, second.Place)
	}
	b.stand(ana, false)
	ok(t, b.removeSpot(first.ID))
	if second.Place != 1 {
		t.Fatal("the second one moved")
	}
	ok(t, b.addSpot(ana, "blue", "", 2, 60))
	if b.extra[ana.Spot].Place != 0 {
		t.Fatal("the free place is not used again")
	}
}

func TestPickSeats(t *testing.T) {
	b, enter := testBuilding(t)
	a, c := enter("one"), enter("two")
	const room = "hall/spot-1"
	first, last := 0, 1
	ok(t, b.joinSeat(a, room, &last))
	refused(t, b.joinSeat(c, room, &last))
	if c.Spot != "" || a.Seat != 1 {
		t.Fatal("seat conflict changed either person")
	}
	ok(t, b.joinSpot(c, room))
	if c.Seat != 0 {
		t.Fatal("automatic seat was occupied")
	}
	refused(t, b.joinSeat(a, room, &first))
	for _, bad := range []int{-1, 2} {
		refused(t, b.joinSeat(a, room, &bad))
	}
	b.back(c)
	ok(t, b.joinSeat(a, room, &first))
	if a.Seat != 0 {
		t.Fatal("could not change seats")
	}
	p := Point{1, 2}
	ok(t, b.rest(c, hall, p))
	refused(t, b.rest(a, hall, p))
	if a.Spot != room {
		t.Fatal("lost meeting on seat conflict")
	}
	b.back(c)
	ok(t, b.rest(a, hall, p))
}
