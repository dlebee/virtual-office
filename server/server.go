package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/livekit/protocol/auth"
	"golang.org/x/time/rate"
)

const mostComputers = 8 // of one person

const closedElsewhere = websocket.StatusCode(4000) // this person opened the office in another window

// Clients have the avatars; here they are only names.
var (
	validAvatar = regexp.MustCompile(`^[a-z0-9-]{1,30}$`)
	validColor  = regexp.MustCompile(`^([0-9a-f]{6})?$`)
	errNoAvatar = errors.New("there is no such avatar")
)

// Server keeps everybody's browser up to date. All of it is in memory.
type Server struct {
	voice       robotVoice
	config      *Config
	auth        Auth
	tokens      *Tokens
	media       []*mediaServer // empty without LiveKit
	mediaFailed chan struct{}  // somebody could not reach one: look now
	run         string         // names our calls there; another one each time we start

	guesses *limiter
	proxies []netip.Prefix                             // in front of us
	hangUp  func(on *mediaServer, room, person string) // takes somebody out of a call

	mu           sync.Mutex
	building     *Building
	links        map[string]*link
	meetings     map[string]*meeting
	meetSessions map[string]meetSession
	meetAPI      string // test endpoint
}

// link is one browser's connection.
type link struct {
	channels map[string]bool // the chats they have
	chatting *rate.Limiter
	reacting *rate.Limiter
	person   *Person
	out      chan []byte
	room     string // admitted to LiveKit
	email    string // verified by Google
	admin    bool
	offer    callMessage // current choice before joining
	waits    bool        // for a video server, to go on
	told     string      // the meeting where the robot said what it is
	close    func(websocket.StatusCode, string)
}

type request struct {
	Seat     *int   `json:"seat"`
	Type     string `json:"type"`
	Provider string `json:"provider"`
	Place    string `json:"place"`

	// hello
	app
	Token    string   `json:"token"` // the access token
	Name     string   `json:"name"`
	Team     string   `json:"team"` // the main department
	Also     []string `json:"also"` // more of them
	Avatar   string   `json:"avatar"`
	Reaction string   `json:"reaction"`
	Color    string   `json:"color"`
	Computer string   `json:"computer"` // what they call this one

	Away     bool `json:"away"`
	Standing bool `json:"standing"`
	Running  bool `json:"running"`

	Person  string `json:"person"`
	Area    string `json:"area"`
	Spot    string `json:"spot"`
	At      Point  `json:"at"`
	Size    int    `json:"size"`
	Minutes int    `json:"minutes"`
	Channel string `json:"channel"`
	Body    string `json:"body"`
}

type welcomeMessage struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	User string `json:"user"`
}

type stateMessage struct {
	Type   string           `json:"type"`
	People []Person         `json:"people"`
	Desks  map[string]Owner `json:"desks"`
	Shared []string         `json:"shared"`
	Extra  []Spot           `json:"extra"`
	Ghost  *Ghost           `json:"ghost"`             // only theirs
	Meet   bool             `json:"canMeet,omitempty"` // whether they allowed Google Meet
}

type callMessage struct {
	Place    string       `json:"place"`
	Provider string       `json:"provider,omitempty"`
	Meet     string       `json:"meet,omitempty"`
	Starting bool         `json:"starting,omitempty"`
	on       *mediaServer // with LiveKit; nil if none answers

	Type  string `json:"type"`
	Room  string `json:"room"`
	Token string `json:"token"`
}

type walkMessage struct {
	Type   string `json:"type"`
	Person string `json:"person"`
	Area   string `json:"area"`
	At     Point  `json:"at"`

	Running bool `json:"running"`
}

// chatMessage has all messages of a chat when somebody gets into it, and then each new one.
type chatMessage struct {
	Type     string    `json:"type"`
	Channel  string    `json:"channel"`
	Messages []Message `json:"messages"`
}

type inviteMessage struct {
	Type string `json:"type"`
	From string `json:"from"`
	Spot string `json:"spot"`
}

// ghostMessage asks somebody about a ghost meeting: to come ("ask"), or whether somebody may ("propose").
type ghostMessage struct {
	Type   string `json:"type"`
	Kind   string `json:"kind"`
	From   string `json:"from"`
	Person string `json:"person"`
}

type reactMessage struct {
	Type     string `json:"type"`
	Person   string `json:"person"`
	Reaction string `json:"reaction"`
}

type errorMessage struct {
	Type    string `json:"type"`
	Message string `json:"message"`
}

func (s *Server) serveLink(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // clients live elsewhere; the access token is in the hello
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(16 << 10)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var hello request
	helloCtx, done := context.WithTimeout(ctx, 10*time.Second)
	err = wsjson.Read(helloCtx, conn, &hello)
	done()
	if err != nil {
		return
	}
	l := &link{channels: map[string]bool{}, chatting: rate.NewLimiter(3, 10), reacting: rate.NewLimiter(2, 5), out: make(chan []byte, 64), close: func(code websocket.StatusCode, why string) { go conn.Close(code, why) }}
	if err := s.join(l, hello); err != nil {
		conn.Close(websocket.StatusPolicyViolation, err.Error())
		return
	}
	defer s.part(l)

	go func() {
		defer cancel()
		alive := time.NewTicker(20 * time.Second)
		defer alive.Stop()
		for {
			send := conn.Ping // notices a laptop that went to sleep, and frees its desk
			select {
			case message := <-l.out:
				send = func(ctx context.Context) error { return conn.Write(ctx, websocket.MessageText, message) }
			case <-alive.C:
			case <-ctx.Done():
				return
			}
			sendCtx, done := context.WithTimeout(ctx, 10*time.Second)
			err := send(sendCtx)
			done()
			if err != nil {
				return
			}
		}
	}()
	for {
		var req request
		if err := wsjson.Read(ctx, conn, &req); err != nil {
			return
		}
		s.handle(l, req)
	}
}

func (s *Server) join(l *link, hello request) error {
	name := cleanName(hello.Name)
	if hello.Type != "hello" {
		return errors.New("say who you are first")
	}
	if err := hello.check(); err != nil {
		return err
	}
	if hello.Avatar != "" && !validAvatar.MatchString(hello.Avatar) || !validColor.MatchString(hello.Color) {
		return errNoAvatar
	}
	also, err := s.config.others(hello.Team, hello.Also)
	if err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	who, guest, err := s.admit(hello.Token)
	if err != nil {
		return err
	}
	person := &Person{ID: who.Subject, User: who.Subject, Name: name, Team: hello.Team, Also: also}
	if guest != nil {
		person.Name = guest.shown() // not what they say now
	}
	if person.Name == "" {
		return errors.New("say who you are first")
	}
	if who.Computer != "" {
		person.ID += "." + who.Computer
		if person.Computer = cleanName(hello.Computer); person.Computer == "" {
			person.Computer = "another computer"
		}
	}
	id := person.ID
	others := 0
	for _, other := range s.building.people {
		if other.User == person.User && other.ID != id {
			others++
		}
	}
	if others >= mostComputers {
		return fmt.Errorf("you are here with %d computers already", others)
	}
	if old := s.links[id]; old != nil {
		old.close(closedElsewhere, "opened in another window")
	}
	l.email, l.admin = who.Email, s.isAdmin(who)
	l.person = s.building.come(person)
	l.person.Avatar, l.person.Color = hello.Avatar, hello.Color
	s.building.giveDesk(l.person)
	s.links[id] = l
	s.send(l, welcomeMessage{"welcome", id, person.User})
	s.update()
	return nil
}

func cleanName(name string) string {
	name = strings.Join(strings.FieldsFunc(name, func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	if runes := []rune(name); len(runes) > 40 {
		name = string(runes[:40])
	}
	return name
}

func (s *Server) part(l *link) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.links[l.person.ID] != l {
		return // replaced by another window
	}
	delete(s.links, l.person.ID)
	s.building.leave(l.person)
	s.update()
}

func (s *Server) handle(l *link, req request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.links[l.person.ID] != l {
		return
	}
	var err error
	switch req.Type {
	case "provider":
		if req.Place == "" || req.Place != s.roomOf(l.person) || !slices.Contains(s.config.Providers, req.Provider) || s.building.guests[l.person.User] != nil {
			err = errors.New("cannot change the call here")
		} else if req.Provider == "meet" && !s.anyoneCanMeet(req.Place) {
			err = errors.New("nobody at this spot has allowed Google Meet yet")
		} else if s.meetings[req.Place].provider != req.Provider {
			s.meetings[req.Place] = &meeting{provider: req.Provider}
		}
	case "join-livekit":
		if req.Place == "" || req.Place != l.offer.Place || l.offer.Provider != "livekit" {
			err = errors.New("that call is no longer available")
		} else {
			s.admitCall(l)
			return
		}
	case "desk":
		err = s.building.takeDesk(l.person, req.Place)
	case "department":
		err = s.building.sitIn(l.person, req.Team)
	case "departments":
		var also []string
		if also, err = s.config.others(req.Team, req.Also); err == nil {
			l.person.Team, l.person.Also = req.Team, also
			s.building.giveDesk(l.person)
		}
	case "spot":
		err = s.building.joinSeat(l.person, req.Place, req.Seat)
	case "rest":
		err = s.building.rest(l.person, req.Area, req.At)
	case "back":
		s.building.back(l.person)
	case "hallway":
		s.building.stand(l.person, true)
	case "walk":
		var moved bool
		moved, err = s.building.walk(l.person, req.Area, req.Spot, req.At)
		if err == nil && !moved { // too often to send everything
			for _, other := range s.links {
				if other != l {
					s.send(other, walkMessage{"walk", l.person.ID, l.person.Area, req.At, req.Running})
				}
			}
			return
		}
	case "avatar":
		if !validAvatar.MatchString(req.Avatar) || !validColor.MatchString(req.Color) {
			err = errNoAvatar
			break
		}
		l.person.Avatar, l.person.Color = req.Avatar, req.Color
	case "away":
		l.person.Away = req.Away
	case "posture":
		err = s.building.setStanding(l.person, req.Standing)
	case "open-shared":
		err = s.building.openShared(l.person)
	case "add-spot":
		err = s.building.addSpot(l.person, req.Area, cleanName(req.Name), req.Size, req.Minutes)
	case "remove-spot":
		err = s.building.removeSpot(req.Place)
	case "chat":
		if err = s.chat(l, req.Channel, req.Body); err == nil {
			return
		}
	case "react":
		if l.reacting.Allow() && validAvatar.MatchString(req.Reaction) {
			for _, other := range s.links {
				s.send(other, reactMessage{"react", l.person.ID, req.Reaction})
			}
		}
		return
	case "ghost-ask", "ghost-agree", "ghost-accept", "ghost-leave":
		err = s.ghost(l, req)
	case "robot":
		err = s.callRobot(l)
	case "invite":
		err = s.invite(l, req.Person)
	default:
		err = errors.New("unknown request")
	}
	if err != nil {
		s.send(l, errorMessage{"error", err.Error()})
		return
	}
	s.update()
}

func (s *Server) chat(l *link, channel, body string) error {
	if !l.chatting.Allow() {
		return errors.New("slow down a little")
	}
	message, err := s.building.say(l.person, channel, body)
	if err != nil {
		return err
	}
	for _, other := range s.links {
		if slices.Contains(s.building.channels(other.person), channel) {
			other.channels[channel] = true
			s.send(other, chatMessage{"chat", channel, []Message{message}})
		}
	}
	return nil
}

// updateChats gives somebody the chats they can read now, and takes away the others.
func (s *Server) updateChats(l *link) {
	open := map[string]bool{}
	for _, channel := range s.building.channels(l.person) {
		open[channel] = true
		if !l.channels[channel] {
			s.send(l, chatMessage{"chat-open", channel, append([]Message{}, s.building.chats[channel]...)})
		}
	}
	for channel := range l.channels {
		if !open[channel] {
			s.send(l, chatMessage{Type: "chat-close", Channel: channel})
		}
	}
	l.channels = open
}

func (s *Server) ghost(l *link, req request) error {
	ghosts, me := &s.building.ghosts, l.person.ID
	if req.Type == "ghost-leave" {
		ghosts.leave(me)
		s.building.forget()
		return nil
	}
	other := s.links[req.Person]
	if other == nil || other == l {
		return errors.New("they are not in the office")
	}
	switch req.Type {
	case "ghost-accept":
		if l.person.Spot != "" && ghosts.asks[me][req.Person] {
			s.building.back(l.person)
		}
		if other.person.Spot != "" && ghosts.of[req.Person] == nil && ghosts.asks[me][req.Person] {
			s.building.back(other.person)
		}
		return ghosts.accept(me, req.Person)
	case "ghost-agree":
		if err := ghosts.agree(me, req.Person); err != nil {
			return err
		}
		s.send(other, ghostMessage{"ghost", "ask", me, ""})
	case "ghost-ask":
		if ghosts.of[me] == nil {
			ghosts.ask(me, req.Person)
			s.send(other, ghostMessage{"ghost", "ask", me, ""})
			return nil
		}
		others, err := ghosts.propose(me, req.Person)
		if err != nil {
			return err
		}
		for _, id := range others {
			s.send(s.links[id], ghostMessage{"ghost", "propose", me, req.Person})
		}
	}
	return nil
}

func (s *Server) invite(l *link, id string) error {
	guest := s.links[id]
	if l.person.Spot == "" {
		return errors.New("go to a meeting spot first")
	}
	if guest == nil {
		return errors.New("they are not in the office")
	}
	s.send(guest, inviteMessage{"invite", l.person.ID, l.person.Spot})
	return nil
}

func (s *Server) save() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.building.save()
}

// tidy ends the visits of guests, takes away meeting spots that nobody came back to, and saves new chats now and then.
func (s *Server) tidy(ctx context.Context) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for n := 1; ; n++ {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		s.mu.Lock()
		s.dismissOver(time.Now())
		if n%10 != 0 {
			s.mu.Unlock()
			continue
		}
		for id, session := range s.meetSessions {
			if time.Now().After(session.until) {
				delete(s.meetSessions, id)
			}
		}
		before := len(s.building.extra)
		s.building.closeEmpty()
		if len(s.building.extra) != before {
			s.update()
		}
		if s.building.unsaved {
			s.building.save()
		}
		s.mu.Unlock()
	}
}

// update tells everybody who is where, and lets people into the call of the place they are at now.
func (s *Server) update() {
	people, shared, extra := s.building.snapshot()
	// Keep the choice until the last occupant leaves, even during a ghost meeting.
	active := map[string]*meeting{}
	for _, l := range s.links {
		for _, id := range []string{l.person.Spot, s.roomOf(l.person)} {
			if id == "" {
				continue
			}
			if _, ok := active[id]; ok {
				continue
			}
			m, ok := s.meetings[id]
			if !ok {
				m = &meeting{provider: s.firstProvider(id)}
			}
			active[id] = m
		}
	}
	s.meetings = active
	for _, m := range active { // a meeting stays where it is, unless its server is gone and another one is there
		if m.provider == "livekit" && (m.on == nil || m.on.misses >= mostMisses) {
			if best := s.leastBusy(); best != nil {
				m.on = best
			}
		}
	}
	// Reserve the spot once before broadcasting to everyone, even for simultaneous arrivals.
	for _, l := range s.links {
		place := s.roomOf(l.person)
		m := active[place]
		if m == nil || m.provider != "meet" || m.starting || m.code != "" {
			continue
		}
		if s.canMeet(l) && !m.failed[l.email] {
			m.starting = true
			go s.createMeet(l, place, m, s.meetSessions[l.email].source)
		}
	}
	for _, l := range s.links {
		s.send(l, stateMessage{"state", people, s.building.desks, shared, extra, s.building.ghosts.of[l.person.ID], s.canMeet(l)})
		s.updateChats(l)
		place := s.roomOf(l.person)
		offer := callMessage{Place: place}
		if m := active[place]; m != nil {
			offer.Provider, offer.Meet, offer.Starting, offer.on = m.provider, m.code, m.starting, m.on
			if m.space != "" && l.email != "" && !m.invited[l.email] {
				m.invited[l.email] = true
				go s.inviteMeet(place, m, l)
			}
		}
		if offer == l.offer {
			continue
		}
		// Whoever is in the call goes along to another server. Who is not in it yet still has to say so.
		goes := l.offer.Place != place || l.offer.Provider == "livekit" && (l.room != "" || l.waits)
		l.offer = offer
		l.room, l.waits = "", false
		if offer.Provider == "livekit" && goes {
			s.admitCall(l)
		} else {
			offer.Type = "call"
			s.send(l, offer)
		}
	}
}

// Who arrives at a spot is in its call. But when others switch the call, nobody's devices go on before they say so.
func (s *Server) admitCall(l *link) {
	room, on := l.offer.Place, l.offer.on
	if on == nil {
		l.waits = true
		offer := l.offer
		offer.Type, offer.Starting = "call", true
		s.send(l, offer)
		s.send(l, errorMessage{"error", "No video server answers. The call starts when one does."})
		return
	}
	token, err := s.token(on, l.person.ID, room)
	if err != nil {
		s.send(l, errorMessage{"error", "cannot start the call"})
		return
	}
	l.room = room
	s.send(l, callMessage{Type: "call", Provider: "livekit", Place: room, Room: room, Token: token})
}

func (s *Server) roomOf(person *Person) string {
	if ghost := s.building.ghosts.of[person.ID]; ghost != nil {
		return ghost.ID
	}
	return person.Spot
}

func (s *Server) token(on *mediaServer, person, room string) (string, error) {
	return auth.NewAccessToken(on.key, on.secret).
		SetIdentity(person).
		SetValidFor(2 * time.Minute). // only to get in
		SetVideoGrant(&auth.VideoGrant{RoomJoin: true, Room: s.roomName(room)}).
		ToJWT()
}

func (s *Server) send(l *link, message any) {
	data, err := json.Marshal(message)
	if err != nil {
		slog.Error("cannot send", "error", err)
		return
	}
	select {
	case l.out <- data:
	default:
		l.close(websocket.StatusTryAgainLater, "too slow") // it connects again and gets everything anew
	}
}
