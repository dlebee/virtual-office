package main

import (
	"crypto/rand"
	"errors"
	"slices"
)

// Ghost is a call that only the people in it know about. They stay wherever they are on the map.
// It starts with two people who both want it. Somebody else comes in when one person in it proposes them,
// another one agrees, and they accept.
type Ghost struct {
	ID       string            `json:"id"`
	Members  []string          `json:"members"`
	proposed map[string]string // who may come, by who said so
}

type Ghosts struct {
	of   map[string]*Ghost          // by person
	asks map[string]map[string]bool // who was asked, by whom
}

func newGhosts() Ghosts { return Ghosts{map[string]*Ghost{}, map[string]map[string]bool{}} }

var errNoAsk = errors.New("that ghost meeting is over")

func (g *Ghosts) ask(from, to string) {
	if g.asks[to] == nil {
		g.asks[to] = map[string]bool{}
	}
	g.asks[to][from] = true
}

// propose gives the others in the call, who are to agree.
func (g *Ghosts) propose(from, guest string) ([]string, error) {
	ghost := g.of[from]
	if ghost == nil {
		return nil, errNoAsk
	}
	if slices.Contains(ghost.Members, guest) {
		return nil, errors.New("they are in it already")
	}
	if len(ghost.Members) >= 8 {
		return nil, errors.New("a ghost meeting fits 8 people")
	}
	ghost.proposed[guest] = from
	return slices.DeleteFunc(slices.Clone(ghost.Members), func(id string) bool { return id == from }), nil
}

func (g *Ghosts) agree(member, guest string) error {
	ghost := g.of[member]
	if ghost == nil || ghost.proposed[guest] == "" {
		return errNoAsk
	}
	if ghost.proposed[guest] == member {
		return errors.New("somebody else in the meeting has to agree")
	}
	delete(ghost.proposed, guest)
	g.ask(member, guest)
	return nil
}

func (g *Ghosts) accept(person, from string) error {
	if !g.asks[person][from] {
		return errNoAsk
	}
	delete(g.asks[person], from)
	ghost := g.of[from]
	if ghost != nil && len(ghost.Members) >= 8 {
		return errors.New("a ghost meeting fits 8 people")
	}
	if ghost != nil && ghost == g.of[person] {
		return nil
	}
	g.leave(person)
	if ghost == nil {
		ghost = &Ghost{ID: "ghost/" + rand.Text(), Members: []string{from}, proposed: map[string]string{}}
		g.of[from] = ghost
	}
	ghost.Members = append(ghost.Members, person)
	g.of[person] = ghost
	return nil
}

// leave ends the call when only one person is left.
func (g *Ghosts) leave(person string) {
	ghost := g.of[person]
	if ghost == nil {
		return
	}
	for _, asked := range g.asks { // nobody comes in through somebody who left
		delete(asked, person)
	}
	delete(g.of, person)
	ghost.Members = slices.DeleteFunc(ghost.Members, func(id string) bool { return id == person })
	if len(ghost.Members) == 1 {
		delete(g.of, ghost.Members[0])
	}
}

func (g *Ghosts) gone(person string) {
	g.leave(person)
	delete(g.asks, person)
	for _, asked := range g.asks {
		delete(asked, person)
	}
}
