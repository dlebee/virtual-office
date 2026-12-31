package main

import (
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Places are named "<area>/desk-<n>" and "<area>/spot-<n>", counting from 1.
// An area is the hallway, a team's id, or "shared-<n>".
const hall = "hall"

var sharedID = regexp.MustCompile(`^shared-[0-9]+$`)

// Person is somebody who is in the building now.
type Person struct {
	ID   string   `json:"id"`   // this character. Somebody has one for each computer they are here with.
	User string   `json:"user"` // who it is: has the desk, and gets the direct messages. Often the same as the ID.
	Name string   `json:"name"` // for others: with the computer if they are here with several
	Team string   `json:"team"` // their main department; may be empty
	Also []string `json:"also"` // the others they are in

	Called   string `json:"called"` // the name alone
	Computer string `json:"-"`
	// What they look like, and whether they are not at their computer. Clients say so.
	Avatar string `json:"avatar"`
	Color  string `json:"color"` // of their clothes, like 5b9bd0; empty if they did not choose
	Away   bool   `json:"away"`

	Desk string `json:"desk"` // stays theirs while they are in a meeting
	Spot string `json:"spot"` // the meeting spot they are at, if any
	Seat int    `json:"seat"` // which seat of the spot, or where they stand in the hallway
	Area string `json:"area"` // where they are now
	At   *Point `json:"at"`   // from the middle of the area, once they walked away from their seat
}

// teams are all departments of somebody, the main one first.
func (p *Person) teams() []string {
	if p.Team == "" {
		return p.Also
	}
	return append([]string{p.Team}, p.Also...)
}

type Point struct {
	X float64 `json:"x"`
	Z float64 `json:"z"`
}

// Spot is a meeting spot that somebody added.
type Spot struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int    `json:"size"`
	// Which of the places for added spots it has, from 0. It stays there when others come and go.
	Place int `json:"place"`
	// While nobody is there, it goes away at this time, in milliseconds. 0 while somebody is.
	Until int64 `json:"until"`

	keep time.Duration
}

// Building holds who is where, and the rules. It is not safe for concurrent use.
type Building struct {
	config  *Config
	people  map[string]*Person
	shared  map[string]bool  // the shared offices that are open
	extra   map[string]*Spot // the meeting spots people added
	chats   Chats
	ghosts  Ghosts
	guests  map[string]*Guest
	desks   map[string]Owner // who has which desk, also while they are away
	store   Store
	grant   string // what the chats are encrypted with changes together with this
	unsaved bool
}

func openBuilding(config *Config, store Store, grant string) (*Building, error) {
	saved, err := store.Load()
	if err != nil {
		return nil, err
	}
	b := &Building{
		config: config, store: store, grant: grant, people: map[string]*Person{}, desks: map[string]Owner{},
		shared: map[string]bool{}, extra: map[string]*Spot{}, chats: Chats{}, ghosts: newGhosts(), guests: map[string]*Guest{},
	}
	for desk, owner := range saved.Desks {
		area, n, err := parsePlace(desk, "desk")
		for _, team := range config.Teams {
			if err == nil && team.ID == area && n >= 1 && n <= team.Desks { // the office may have changed
				b.desks[desk] = owner
			}
		}
	}
	if saved.Grant == grant && saved.Chats != nil {
		b.chats = saved.Chats
	}
	if saved.Grant == grant && saved.Guests != nil {
		b.guests = saved.Guests
	}
	b.forget()
	return b, nil
}

// enter brings somebody to their desk, or to the hallway if they have none.
func (b *Building) enter(id, name, team string) *Person {
	return b.come(&Person{ID: id, User: id, Name: name, Team: team})
}

func (b *Building) come(person *Person) *Person {
	b.people[person.ID] = person
	b.stand(person, false)
	for desk, owner := range b.desks {
		if owner.ID != person.User {
			continue
		}
		if err := b.takeDesk(person, desk); err != nil { // another team now
			b.stand(person, true)
		}
		break
	}
	return person
}

func (b *Building) leave(person *Person) {
	delete(b.people, person.ID)
	b.ghosts.gone(person.ID)
	if owner, ok := b.desks[person.Desk]; ok {
		owner.Seen = time.Now()
		b.desks[person.Desk] = owner
	}
	b.closeEmpty()
	b.save()
}

// area gives the desks and spots of an area. Everybody may go everywhere.
func (b *Building) area(id string) (desks int, spots []int, err error) {
	if id == hall {
		return 0, b.config.HallwaySpots, nil
	}
	if b.shared[id] {
		return b.config.SharedOffices.Desks, b.config.SharedOffices.Spots, nil
	}
	for _, common := range b.config.CommonAreas {
		if common.ID == id {
			return 0, common.Spots, nil
		}
	}
	for _, team := range b.config.Teams {
		if team.ID != id {
			continue
		}
		return team.Desks, team.Spots, nil
	}
	return 0, nil, errors.New("that office is not open")
}

func parsePlace(place, kind string) (area string, n int, err error) {
	area, rest, _ := strings.Cut(place, "/")
	digits, ok := strings.CutPrefix(rest, kind+"-")
	n, err = strconv.Atoi(digits)
	if !ok || err != nil || strconv.Itoa(n) != digits {
		return "", 0, fmt.Errorf("there is no such %s", kind)
	}
	return area, n, nil
}

func (b *Building) takeDesk(person *Person, desk string) error {
	area, n, err := parsePlace(desk, "desk")
	if err != nil {
		return err
	}
	desks, _, err := b.area(area)
	if err != nil {
		return err
	}
	if n < 1 || n > desks {
		return errors.New("there is no such desk")
	}
	if owner, ok := b.desks[desk]; ok && owner.ID != person.User && !b.abandoned(owner) {
		return fmt.Errorf("that is the desk of %s", owner.Name)
	}
	standing := b.giveUpDesk(person)
	b.desks[desk] = Owner{ID: person.User, Name: person.Name, Seen: time.Now(), Standing: standing}
	person.Desk, person.Spot, person.Seat, person.Area, person.At = desk, "", 0, area, nil
	for _, other := range b.people {
		if other.User != person.User || other.Desk == desk {
			continue
		}
		was := other.Desk
		other.Desk = desk
		if other.sitsAt(was) {
			other.Area = area
		}
	}
	b.closeEmpty()
	b.save()
	return nil
}

// giveDesk gives somebody without a desk the first free one of their main department, by its number, or else of their others.
func (b *Building) giveDesk(person *Person) {
	if person.Desk != "" {
		return
	}
	for _, team := range person.teams() {
		if b.deskIn(person, team) {
			return
		}
	}
}

// deskIn takes the first free desk of a department.
func (b *Building) deskIn(person *Person, team string) bool {
	desks, _, err := b.area(team)
	for n := 1; err == nil && n <= desks; n++ {
		if b.takeDesk(person, fmt.Sprintf("%s/desk-%d", team, n)) == nil {
			return true
		}
	}
	return false
}

// sitIn moves somebody to a desk in another department. Everybody chooses theirs. They have one at a time, so the other is free then.
func (b *Building) sitIn(person *Person, team string) error {
	if strings.HasPrefix(person.Desk, team+"/") {
		b.back(person)
		return nil
	}
	if !b.deskIn(person, team) {
		return errors.New("every desk there is taken")
	}
	return nil
}

func (b *Building) joinSpot(person *Person, spot string) error {
	return b.joinSeat(person, spot, nil)
}

func (b *Building) joinSeat(person *Person, spot string, preferred *int) error {
	area, n, err := parsePlace(spot, "spot")
	if err != nil {
		return err
	}
	_, spots, err := b.area(area)
	if err != nil {
		return err
	}
	size := 0
	if n >= 1 && n <= len(spots) {
		size = spots[n-1]
	} else if extra := b.extra[spot]; extra != nil {
		size = extra.Size
	} else {
		return errors.New("that meeting spot is gone")
	}
	if person.Spot == spot && preferred == nil {
		person.At = nil // back to their seat
		return nil
	}
	seat := b.freeSeat(func(other *Person) bool { return other != person && other.Spot == spot })
	if preferred != nil {
		if *preferred < 0 || *preferred >= size {
			return errors.New("no such seat")
		}
		for _, other := range b.people {
			if other != person && other.Spot == spot && other.Seat == *preferred {
				return errors.New("that seat is taken")
			}
		}
		seat = *preferred
	}
	if seat >= size {
		return errors.New("that meeting spot is full")
	}
	b.ghosts.leave(person.ID) // one call at a time
	person.Spot, person.Seat, person.Area, person.At = spot, seat, area, nil
	b.closeEmpty()
	return nil
}

// Public seats have a unique position relative to their area. Check it while
// the request lock is held, before anybody moves or leaves their call.
func (b *Building) rest(person *Person, area string, at Point) error {
	for _, other := range b.people {
		if other != person && other.Area == area && other.At != nil && math.Hypot(other.At.X-at.X, other.At.Z-at.Z) < 0.1 {
			return errors.New("that seat is taken")
		}
	}
	_, err := b.walk(person, area, "", at)
	return err
}

// walk follows somebody walking by themselves: to a point in an area, and the spot they stopped at, if any.
// The browser knows the floor plan; whether they may be there is decided here.
func (b *Building) walk(person *Person, area, spot string, at Point) (moved bool, err error) {
	if math.Abs(at.X) > 1000 || math.Abs(at.Z) > 1000 {
		return false, errors.New("that is outside the building")
	}
	if _, _, err := b.area(area); err != nil {
		return false, err
	}
	wasIn, wasAt, wasSeated := person.Area, person.Spot, person.At == nil
	if spot != "" {
		if in, _, _ := parsePlace(spot, "spot"); in != area {
			return false, errors.New("that meeting spot is somewhere else")
		}
		if err := b.joinSpot(person, spot); err != nil {
			return false, err
		}
	}
	person.Area, person.Spot, person.At = area, spot, &at
	b.closeEmpty()
	return person.Area != wasIn || person.Spot != wasAt || wasSeated, nil
}

// back goes to their desk, or to the hallway without one.
func (b *Building) back(person *Person) {
	if person.Desk == "" {
		b.stand(person, false)
		return
	}
	area, _, _ := strings.Cut(person.Desk, "/")
	person.Spot, person.Seat, person.Area, person.At = "", 0, area, nil
	b.closeEmpty()
}

// stand goes to the hallway, and gives up their desk if asked to.
func (b *Building) stand(person *Person, giveUp bool) {
	if giveUp {
		b.giveUpDesk(person)
		for _, other := range b.people {
			if other == person || other.User != person.User {
				continue
			}
			if other.sitsAt(other.Desk) {
				b.stand(other, false)
			}
			other.Desk = ""
		}
		b.save()
	}
	person.Desk, person.Spot, person.Area, person.At = "", "", hall, nil
	person.Seat = b.freeSeat(func(other *Person) bool { return other != person && other.Area == hall && other.Spot == "" })
	b.closeEmpty()
}

func (p *Person) sitsAt(desk string) bool {
	area, _, _ := strings.Cut(desk, "/")
	return desk != "" && p.Spot == "" && p.At == nil && p.Area == area
}

// giveUpDesk says whether they stood there, so they can do the same at another one.
func (b *Building) giveUpDesk(person *Person) (standing bool) {
	for desk, owner := range b.desks {
		if owner.ID == person.User {
			standing = owner.Standing
			delete(b.desks, desk)
		}
	}
	return standing
}

// setStanding chooses between standing and sitting at their desk.
func (b *Building) setStanding(person *Person, standing bool) error {
	owner, ok := b.desks[person.Desk]
	if !ok {
		return errors.New("take a desk first")
	}
	owner.Standing = standing
	b.desks[person.Desk] = owner
	b.save()
	return nil
}

func (b *Building) abandoned(owner Owner) bool {
	return !b.anybody(func(p *Person) bool { return p.User == owner.ID }) && time.Since(owner.Seen) > time.Duration(b.config.KeepDesksDays)*24*time.Hour
}

// save keeps the desks and chats, except of what closes by itself.
func (b *Building) save() {
	desks := maps.Clone(b.desks)
	maps.DeleteFunc(desks, func(desk string, _ Owner) bool { return strings.HasPrefix(desk, "shared-") })
	chats := maps.Clone(b.chats)
	maps.DeleteFunc(chats, func(channel string, _ []Message) bool {
		return strings.HasPrefix(channel, "spot/") || strings.HasPrefix(channel, "ghost/") || strings.HasPrefix(channel, "area/shared-")
	})
	if err := b.store.Save(Saved{Desks: desks, Chats: chats, Grant: b.grant, Guests: b.guests}); err != nil {
		slog.Error("the office was not saved", "error", err)
		return
	}
	b.unsaved = false
}

func (b *Building) openShared(person *Person) error {
	for n := 1; n <= b.config.SharedOffices.Max; n++ {
		if id := fmt.Sprintf("shared-%d", n); !b.shared[id] {
			b.shared[id] = true
			return b.takeDesk(person, id+"/desk-1")
		}
	}
	return fmt.Errorf("all %d shared offices are in use", b.config.SharedOffices.Max)
}

// addSpot makes a meeting spot in an area and joins it. It stays for a while after everybody left.
func (b *Building) addSpot(person *Person, area, name string, size, keepMinutes int) error {
	_, spots, err := b.area(area)
	if err != nil {
		return err
	}
	if !validSize(size) {
		return errors.New("a meeting spot fits 2 to 12 people")
	}
	if keepMinutes < 1 || keepMinutes > 7*24*60 {
		return errors.New("a meeting stays between a minute and a week")
	}
	if len(b.extra) >= b.config.ExtraSpots {
		return fmt.Errorf("people can add %d meeting spots, and all are in use", b.config.ExtraSpots)
	}
	n := len(spots) + 1
	for b.extra[fmt.Sprintf("%s/spot-%d", area, n)] != nil {
		n++
	}
	id := fmt.Sprintf("%s/spot-%d", area, n)
	place := 0
	for taken := true; taken; {
		taken = false
		for _, spot := range b.extra {
			if spot.Place == place {
				taken = true
				place++
				break
			}
		}
	}
	b.extra[id] = &Spot{ID: id, Name: name, Size: size, Place: place, keep: time.Duration(keepMinutes) * time.Minute}
	return b.joinSpot(person, id)
}

// removeSpot takes away an added meeting spot that nobody uses.
func (b *Building) removeSpot(id string) error {
	if b.extra[id] == nil {
		return errors.New("that meeting spot is gone")
	}
	if b.anybody(func(p *Person) bool { return p.Spot == id }) {
		return errors.New("somebody is there")
	}
	delete(b.extra, id)
	return nil
}

func (b *Building) freeSeat(there func(*Person) bool) int {
	taken := map[int]bool{}
	for _, other := range b.people {
		if there(other) {
			taken[other.Seat] = true
		}
	}
	seat := 0
	for taken[seat] {
		seat++
	}
	return seat
}

// closeEmpty ends what only exists while somebody uses it, or for some time after.
func (b *Building) closeEmpty() {
	now := time.Now()
	for id, spot := range b.extra {
		switch {
		case b.anybody(func(p *Person) bool { return p.Spot == id }):
			spot.Until = 0
		case spot.Until == 0:
			spot.Until = now.Add(spot.keep).UnixMilli()
		case spot.Until <= now.UnixMilli():
			delete(b.extra, id)
		}
	}
	for id := range b.shared {
		if !b.anybody(func(p *Person) bool { return p.Area == id || strings.HasPrefix(p.Desk, id+"/") }) {
			delete(b.shared, id)
			maps.DeleteFunc(b.desks, func(desk string, _ Owner) bool { return strings.HasPrefix(desk, id+"/") })
		}
	}
	b.forget()
}

func (b *Building) anybody(is func(*Person) bool) bool {
	for _, person := range b.people {
		if is(person) {
			return true
		}
	}
	return false
}

func (b *Building) snapshot() (people []Person, shared []string, extra []Spot) {
	people, shared, extra = []Person{}, []string{}, []Spot{}
	computers := map[string]int{}
	for _, person := range b.people {
		computers[person.User]++
	}
	for _, person := range b.people {
		shown := *person
		shown.Called = shown.Name
		if computers[person.User] > 1 {
			shown.Name += " · " + shown.Computer
		}
		people = append(people, shown)
	}
	for id := range b.shared {
		shared = append(shared, id)
	}
	for _, spot := range b.extra {
		extra = append(extra, *spot)
	}
	slices.SortFunc(people, func(a, b Person) int { return strings.Compare(a.ID, b.ID) })
	slices.Sort(shared)
	slices.SortFunc(extra, func(a, b Spot) int { return strings.Compare(a.ID, b.ID) })
	return people, shared, extra
}
