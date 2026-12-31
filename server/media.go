package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"github.com/twitchtv/twirp"
)

// mediaServer is one LiveKit. An office can have several: every meeting is on one of them, for all who are in it, and a
// new one starts where the least is going on. People reach each through us, so the app does not know which it is; only
// sound and pictures go straight there.
type mediaServer struct {
	name        string
	url         *url.URL
	key, secret string

	// Under the lock of the Server.
	misses int // how often in a row it did not answer
	others int // the load of the calls that are not ours
}

const (
	mediaPause  = 5 * time.Second // between two looks at them
	mostMisses  = 2               // then the meetings go on elsewhere
	mediaAnswer = 2 * time.Second
	mediaAgain  = 300 * time.Millisecond
)

func newMediaServer(name, address, key, secret string) (*mediaServer, error) {
	at, err := url.Parse(address)
	if err != nil || at.Scheme != "http" && at.Scheme != "https" || at.Host == "" || at.User != nil || strings.Trim(at.Path, "/") != "" || at.RawQuery != "" {
		return nil, fmt.Errorf("%q is not the address of a LiveKit server, like http://10.0.0.5:7880", address)
	}
	if key == "" || secret == "" {
		return nil, errors.New("OFFICE_LIVEKIT_KEY and OFFICE_LIVEKIT_SECRET are missing; the other LiveKit servers have them in their settings, under keys")
	}
	return &mediaServer{name: name, url: at, key: key, secret: secret}, nil
}

// parseMedia reads OFFICE_LIVEKITS. "here" is the one that we run ourselves.
func parseMedia(list, key, secret string, here *mediaServer) (servers []*mediaServer, err error) {
	seen := map[string]bool{}
	for text := range strings.SplitSeq(list, ",") {
		text = strings.TrimRight(strings.TrimSpace(text), "/")
		if text == "" {
			continue
		}
		if seen[text] {
			return nil, fmt.Errorf("OFFICE_LIVEKITS has %s twice", text)
		}
		seen[text] = true
		one := here
		if text != "here" {
			if one, err = newMediaServer(text, text, key, secret); err != nil {
				return nil, fmt.Errorf("OFFICE_LIVEKITS: %w", err)
			}
		}
		servers = append(servers, one)
	}
	if len(servers) == 0 {
		return nil, errors.New("OFFICE_LIVEKITS has no server; use here for the one that the office runs itself")
	}
	return servers, nil
}

// load is about how much a server has to pass on: everybody in a call gets what all others send.
func load(people int) int { return people * people }

// leastBusy is where the next meeting starts; nil if no server answers.
func (s *Server) leastBusy() *mediaServer {
	ours := map[*mediaServer]int{}
	people := map[string]int{}
	for _, l := range s.links {
		people[s.roomOf(l.person)]++
	}
	for place, m := range s.meetings {
		if m.on != nil && m.provider == "livekit" {
			ours[m.on] += load(people[place])
		}
	}
	var best *mediaServer
	for _, one := range s.media {
		if one.misses < mostMisses && (best == nil || one.others+ours[one] < best.others+ours[best]) {
			best = one
		}
	}
	return best
}

// roomName is what a call is called at LiveKit. Other offices may use the same servers, and have the same places.
func (s *Server) roomName(place string) string { return s.run + "/" + place }

// watchMedia looks at all servers now and then. With only our own there is nothing to choose.
func (s *Server) watchMedia(ctx context.Context) {
	if len(s.media) == 1 {
		return
	}
	tick := time.NewTicker(mediaPause)
	defer tick.Stop()
	for {
		s.lookAtMedia(ctx)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-s.mediaFailed: // the apps try again and again, so this comes twice soon
			time.Sleep(mediaAgain)
		}
	}
}

func (s *Server) proxyTo(m *mediaServer) http.Handler {
	return &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) { r.SetURL(m.url) },
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) { // not the error: it can have the token in it
			w.WriteHeader(http.StatusBadGateway)
			select {
			case s.mediaFailed <- struct{}{}:
			default:
			}
		},
	}
}

func (s *Server) lookAtMedia(ctx context.Context) {
	var all sync.WaitGroup
	for _, one := range s.media {
		all.Go(func() {
			others, err := one.othersThere(ctx, s.run+"/")
			if ctx.Err() != nil {
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			was := one.misses < mostMisses
			if err == nil {
				one.misses, one.others = 0, others
			} else {
				one.misses++
			}
			if is := one.misses < mostMisses; is != was {
				if is {
					slog.Info("a video server answers", "server", one.name)
				} else {
					slog.Warn("a video server does not answer; no calls there for now", "server", one.name, "error", err)
				}
				s.update()
			}
		})
	}
	all.Wait()
}

func (m *mediaServer) rooms(ctx context.Context, grant *auth.VideoGrant) (context.Context, livekit.RoomService, error) {
	token, err := auth.NewAccessToken(m.key, m.secret).SetValidFor(time.Minute).SetVideoGrant(grant).ToJWT()
	if err != nil {
		return nil, nil, err
	}
	ctx, err = twirp.WithHTTPRequestHeaders(ctx, http.Header{"Authorization": {"Bearer " + token}})
	return ctx, livekit.NewRoomServiceProtobufClient(m.url.String(), &http.Client{Timeout: 5 * time.Second}), err
}

func (m *mediaServer) othersThere(ctx context.Context, ours string) (others int, err error) {
	ctx, done := context.WithTimeout(ctx, mediaAnswer)
	defer done()
	ctx, rooms, err := m.rooms(ctx, &auth.VideoGrant{RoomList: true})
	if err != nil {
		return 0, err
	}
	list, err := rooms.ListRooms(ctx, &livekit.ListRoomsRequest{})
	if err != nil {
		return 0, err
	}
	for _, room := range list.Rooms {
		if !strings.HasPrefix(room.Name, ours) {
			others += load(int(room.NumParticipants))
		}
	}
	return others, nil
}

// remove takes somebody out of a call. It looks again, as they may have been on their way in.
func (m *mediaServer) remove(room, person string) {
	ctx, rooms, err := m.rooms(context.Background(), &auth.VideoGrant{RoomAdmin: true, Room: room})
	if err != nil {
		slog.Error("cannot end a call", "error", err)
		return
	}
	for _, wait := range []time.Duration{0, time.Second, 5 * time.Second} {
		time.Sleep(wait)
		_, err := rooms.RemoveParticipant(ctx, &livekit.RoomParticipantIdentity{Room: room, Identity: person})
		var problem twirp.Error
		if err != nil && !(errors.As(err, &problem) && problem.Code() == twirp.NotFound) {
			slog.Error("somebody was not taken out of a call", "server", m.name, "error", err)
		}
	}
}

func newRun() string { return rand.Text()[:12] }
