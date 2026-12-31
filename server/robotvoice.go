package main

import (
	"bufio"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"os"
	"strings"
	"sync"
	"time"
)

// Somebody on this computer can answer for the test robot, over a socket. They get the robot's own chat with who called it,
// and the chats and calls of the meetings it is in, and nothing of other chats. It needs the key of the office, which the
// server only has when people sign in with Google.
type robotVoice struct {
	mu   sync.Mutex
	conn net.Conn
	call *robotEvent // where it is now, for who comes later
}

// robotEvent is one line for who answers for the robot.
type robotEvent struct {
	Type    string `json:"type"` // chat, call, gone or error
	Channel string `json:"channel,omitempty"`
	Name    string `json:"name,omitempty"`
	Text    string `json:"text,omitempty"`
	// Of a call: how to get into it, in LiveKit or Google Meet. All are empty after it.
	Room  string `json:"room,omitempty"`
	Token string `json:"token,omitempty"`
	Key   string `json:"key,omitempty"`
	Meet  string `json:"meet,omitempty"`
}

const robotSays = "I'm a test robot, and somebody answers for me, maybe an AI. While I'm here they can read this chat and join this call."

// tell says whether somebody listens.
func (v *robotVoice) tell(event robotEvent) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	switch event.Type {
	case "call":
		v.call = &event
	case "gone":
		v.call = nil
	}
	return v.write(event)
}

func (v *robotVoice) write(event robotEvent) bool {
	if v.conn == nil {
		return false
	}
	data, _ := json.Marshal(event)
	_ = v.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if _, err := v.conn.Write(append(data, '\n')); err != nil {
		v.conn.Close()
		v.conn = nil
		return false
	}
	return true
}

func (v *robotVoice) listens() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.conn != nil
}

func (s *Server) listenForRobot(ctx context.Context, path string) error {
	if s.auth.Key() == "" {
		return errors.New("needs OFFICE_AUTH=google")
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) { // of a server that stopped at once
		return err
	}
	listener, err := net.Listen("unix", path)
	if err != nil {
		return err
	}
	if err := os.Chmod(path, 0o600); err != nil {
		listener.Close()
		return err
	}
	context.AfterFunc(ctx, func() { listener.Close() })
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go s.hearVoice(conn)
		}
	}()
	return nil
}

// hearVoice is for one who answers. A new one takes the place of the one before.
func (s *Server) hearVoice(conn net.Conn) {
	v := &s.voice
	v.mu.Lock()
	if v.conn != nil {
		v.conn.Close()
	}
	v.conn = conn
	if v.call != nil {
		v.write(*v.call)
	}
	v.mu.Unlock()
	defer func() {
		conn.Close()
		v.mu.Lock()
		if v.conn == conn {
			v.conn = nil
		}
		v.mu.Unlock()
	}()
	lines := bufio.NewScanner(conn)
	for lines.Scan() {
		var said struct{ Channel, Text string }
		err := json.Unmarshal(lines.Bytes(), &said)
		if err == nil {
			err = s.robotWrites(said.Channel, said.Text)
		}
		if err != nil {
			v.tell(robotEvent{Type: "error", Text: err.Error()})
		}
	}
}

func (s *Server) robotWrites(channel, text string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	l := s.links[robotID]
	if l == nil {
		return errors.New("the robot is not in the office")
	}
	if strings.HasPrefix(channel, "area/") {
		return errors.New("the robot only writes to who called it, and in meetings")
	}
	body, err := sealChat(s.auth.Key(), channel, robotID, text)
	if err != nil {
		return err
	}
	return s.chat(l, channel, body)
}

// robotReads passes on what is for the robot. It is in more chats than that, such as the hallway.
func (s *Server) robotReads(l *link, user, channel string, messages []Message) {
	direct := channel == directChannel(robotID, user)
	if s.auth.Key() == "" || !direct && !strings.HasPrefix(channel, "spot/") && !strings.HasPrefix(channel, "ghost/") {
		return
	}
	for _, m := range messages {
		if m.From == robotID {
			continue
		}
		text, err := openChat(s.auth.Key(), channel, m.From, m.Body)
		if err != nil {
			slog.Warn("the robot cannot read a message", "error", err)
			continue
		}
		if !s.voice.tell(robotEvent{Type: "chat", Channel: channel, Name: m.Name, Text: text}) && direct {
			_ = s.robotWrites(channel, "Nobody answers for me right now.")
		}
	}
}

// robotAt is for every call that the robot comes to or leaves.
func (s *Server) robotAt(l *link, room, token, meet string) {
	event := robotEvent{Type: "call", Room: room, Token: token, Meet: meet}
	if token != "" && s.auth.Key() != "" {
		event.Key = hex.EncodeToString(derive(s.auth.Key(), "call:"+room))
	}
	s.voice.tell(event)
	s.mu.Lock()
	place := s.roomOf(l.person)
	s.mu.Unlock()
	if place == "" || place == l.told || !s.voice.listens() {
		return
	}
	l.told = place
	if !strings.HasPrefix(place, "ghost/") {
		place = "spot/" + place
	}
	_ = s.robotWrites(place, robotSays)
}

// The same as in client/src/keys.ts.
func derive(secret, purpose string) []byte {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(purpose))
	return mac.Sum(nil)
}

func chatCipher(secret, channel string) cipher.AEAD {
	block, err := aes.NewCipher(derive(secret, "chat:"+channel))
	if err != nil {
		panic(err) // the key always has the right size
	}
	sealer, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	return sealer
}

func sealChat(secret, channel, from, text string) (string, error) {
	if strings.TrimSpace(text) == "" {
		return "", errors.New("say something")
	}
	iv := make([]byte, 12)
	_, _ = rand.Read(iv) // never fails
	return base64.StdEncoding.EncodeToString(chatCipher(secret, channel).Seal(iv, iv, []byte(text), []byte(channel+"|"+from))), nil
}

func openChat(secret, channel, from, body string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(body)
	if err != nil || len(data) < 12 {
		return "", errors.New("not a message")
	}
	text, err := chatCipher(secret, channel).Open(nil, data[:12], data[12:], []byte(channel+"|"+from))
	return string(text), err
}

// answerForRobot is `office robot SOCKET`: what is heard comes out, and what goes in is said.
func answerForRobot(path string, in io.Reader, out io.Writer) error {
	conn, err := net.Dial("unix", path)
	if err != nil {
		return err
	}
	defer conn.Close()
	go func() {
		_, _ = io.Copy(conn, in)
		conn.Close()
	}()
	if _, err := io.Copy(out, conn); err != nil && !errors.Is(err, net.ErrClosed) {
		return err
	}
	return nil
}
