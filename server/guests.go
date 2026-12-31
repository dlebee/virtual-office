package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/coder/websocket"
)

// Guest is somebody whom an admin invited by name, for some time. They get a link with a secret, and a code.
//
// The admin's app makes both, and the guest's app makes two proofs of them: one of the secret, and one of the secret
// and the code. We only have hashes of the proofs, and the key of the office encrypted with something else made from
// the secret and the code. So we can check an invitation, but not use it, and not read the key.
type Guest struct {
	ID    string    `json:"id"`
	Name  string    `json:"name"`           // what the admin calls them
	Full  string    `json:"full,omitempty"` // the name they gave when they joined
	By    string    `json:"by"`
	Added time.Time `json:"added"`
	Until time.Time `json:"until,omitzero"` // without it, until somebody removes them
	Open  time.Time `json:"open"`           // the invitation has to be used before
	Used  bool      `json:"used"`           // by one computer, whose token works from then on
	Wrong int       `json:"wrong"`          // codes
	Link  string    `json:"link"`
	Proof string    `json:"proof,omitempty"` // gone once used, like the key
	Key   string    `json:"key,omitempty"`
}

const (
	openFor    = 7 * 24 * time.Hour
	mostGuests = 100
	wrongCodes = 5
)

var (
	errNoInvitation = wrong("this invitation does not work; ask for a new one")
	errUsed         = errors.New("this invitation was used already, and works on one computer only; ask for a new one")
	errLocked       = errors.New("this invitation is locked after too many wrong codes; ask for a new one")
	errFullName     = errors.New("type your full name, first and last")
	errVisitOver    = errors.New("your visit is over")

	validInvitation = regexp.MustCompile(`^guest-[0-9a-f]{32}$`)
	validProof      = regexp.MustCompile(`^[0-9a-f]{64}$`)
	validWrapped    = regexp.MustCompile(`^[A-Za-z0-9+/=]{40,400}$`)
)

func (g *Guest) over(now time.Time) bool {
	return !g.Until.IsZero() && !now.Before(g.Until) || !g.Used && !now.Before(g.Open)
}

func (g *Guest) shown() string { return g.Full + " (guest)" }

func hashOf(proof string) string {
	hash := sha256.Sum256([]byte(proof))
	return hex.EncodeToString(hash[:])
}

func matches(hash, proof string) bool {
	return subtle.ConstantTimeCompare([]byte(hash), []byte(hashOf(proof))) == 1
}

// ending is when a visit ends that gets this many more days. 0 is never.
func ending(from time.Time, days int) (time.Time, error) {
	if !slices.Contains([]int{0, 1, 7, 30}, days) {
		return time.Time{}, errors.New("a guest stays a day, a week, a month, or until removed")
	}
	if days == 0 {
		return time.Time{}, nil
	}
	return from.AddDate(0, 0, days), nil
}

func (b *Building) addGuest(g Guest, days int) error {
	now := time.Now()
	until, err := ending(now, days)
	if err != nil {
		return err
	}
	if g.Name == "" {
		return errors.New("give the guest a name")
	}
	if !validInvitation.MatchString(g.ID) || !validProof.MatchString(g.Link) || !validProof.MatchString(g.Proof) || !validWrapped.MatchString(g.Key) || b.guests[g.ID] != nil {
		return errors.New("cannot read the invitation")
	}
	if len(b.guests) >= mostGuests {
		return fmt.Errorf("there are %d guests already; remove some first", mostGuests)
	}
	for _, other := range b.guests {
		if strings.EqualFold(other.Name, g.Name) {
			return fmt.Errorf("there is a guest called %s already", other.Name)
		}
	}
	g.Added, g.Until, g.Open = now, until, now.Add(openFor)
	g.Link, g.Proof = hashOf(g.Link), hashOf(g.Proof)
	b.guests[g.ID] = &g
	b.save()
	return nil
}

func (b *Building) extendGuest(id string, days int) error {
	g := b.guests[id]
	if g == nil {
		return errors.New("that guest is gone")
	}
	from := g.Until
	if from.IsZero() {
		from = time.Now()
	}
	until, err := ending(from, days)
	if err != nil {
		return err
	}
	g.Until = until
	if !g.Used {
		g.Open = time.Now().Add(openFor)
	}
	b.save()
	return nil
}

// redeem uses an invitation. Whoever does not have its secret learns nothing about it, and cannot lock it.
func (b *Building) redeem(id, link, proof, name string) (guest *Guest, key string, err error) {
	g := b.guests[id]
	if g == nil || !matches(g.Link, link) || g.over(time.Now()) {
		return nil, "", errNoInvitation
	}
	if g.Used {
		return nil, "", errUsed
	}
	if g.Wrong >= wrongCodes {
		return nil, "", errLocked
	}
	if !matches(g.Proof, proof) {
		g.Wrong++
		b.save()
		switch left := wrongCodes - g.Wrong; left {
		case 0:
			return nil, "", wrong(errLocked.Error())
		case 1:
			return nil, "", wrong("that is not the code; one more try")
		default:
			return nil, "", wrong(fmt.Sprintf("that is not the code; %d more tries", left))
		}
	}
	if len(strings.Fields(name)) < 2 {
		return nil, "", errFullName // the invitation still works
	}
	key = g.Key
	g.Full = name
	g.Used, g.Proof, g.Key = true, "", ""
	b.save()
	return g, key, nil
}

// guestLine is what admins see of a guest. Times are in milliseconds, 0 for never.
type guestLine struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Full  string `json:"full"` // empty before they join
	By    string `json:"by"`
	Until int64  `json:"until"`
	Open  int64  `json:"open"`
	State string `json:"state"` // "invited", "locked", "joined"
}

func (b *Building) guestList() []guestLine {
	list := []guestLine{}
	for _, g := range b.guests {
		line := guestLine{ID: g.ID, Name: g.Name, Full: g.Full, By: g.By, Open: g.Open.UnixMilli(), State: "invited"}
		if !g.Until.IsZero() {
			line.Until = g.Until.UnixMilli()
		}
		if g.Used {
			line.State = "joined"
		} else if g.Wrong >= wrongCodes {
			line.State = "locked"
		}
		list = append(list, line)
	}
	slices.SortFunc(list, func(a, b guestLine) int { return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) })
	return list
}

// dismiss ends visits: out of the office and out of the call, and the invitation and the token stop working.
// The caller has s.mu.
func (s *Server) dismiss(ids ...string) {
	if len(ids) == 0 {
		return
	}
	for _, id := range ids {
		delete(s.building.guests, id)
		for _, l := range s.links {
			if l.person.User != id {
				continue
			}
			l.close(websocket.StatusPolicyViolation, errVisitOver.Error())
			delete(s.links, l.person.ID)
			s.building.leave(l.person)
			if l.room != "" {
				go s.hangUp(l.room, l.person.ID)
			}
		}
		maps.DeleteFunc(s.building.desks, func(_ string, owner Owner) bool { return owner.ID == id })
	}
	s.building.save()
	s.update()
}

func (s *Server) dismissOver(now time.Time) {
	var over []string
	for id, g := range s.building.guests {
		if g.over(now) {
			slog.Info("the time of a guest is over", "guest", g.Name)
			over = append(over, id)
		}
	}
	s.dismiss(over...)
}

// serveGuests is for admins only, which is checked for every request.
func (s *Server) serveGuests(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
		Do    string `json:"do"`
		ID    string `json:"id"`
		Days  int    `json:"days"`
		Name  string `json:"name"`
		Link  string `json:"link"`
		Proof string `json:"proof"`
		Key   string `json:"key"`
	}
	if !read(w, r, &req) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	who, _, err := s.admit(req.Token)
	if err != nil {
		http.Error(w, err.Error(), http.StatusUnauthorized)
		return
	}
	if !s.isAdmin(who) {
		http.Error(w, "only admins can do that", http.StatusForbidden)
		return
	}
	switch req.Do {
	case "list":
	case "add":
		err = s.building.addGuest(Guest{ID: req.ID, Name: cleanName(req.Name), By: who.Email, Link: req.Link, Proof: req.Proof, Key: req.Key}, req.Days)
	case "extend":
		err = s.building.extendGuest(req.ID, req.Days)
	case "remove":
		s.dismiss(req.ID)
	default:
		err = errors.New("unknown request")
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if req.Do != "list" {
		slog.Info("guests changed", "by", who.Email, "did", req.Do, "guest", req.ID, "days", req.Days)
	}
	respond(w, s.building.guestList())
}
