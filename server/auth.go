package main

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

// Auth decides who may enter. Another way to sign in is another Auth, chosen in newAuth,
// and a form for its mode in client/src/door.tsx.
type Auth interface {
	// Describe tells browsers how to sign in. Anybody can see it.
	Describe() map[string]string
	// Identify says who it is, as far as this way knows. It may take a moment.
	Identify(context.Context, Login) (Account, error)
	// Check looks at the password, or uses up the sign-in. It is quick, as only one at a time is checked.
	Check(Login) error
	// Allowed says whether somebody who signed in before may still come in.
	Allowed(Account) error
	// Grant changes when everybody has to sign in again.
	Grant() string
	// Key is what calls and chats are encrypted with, for whoever is let in. It is empty when they make it themselves.
	Key() string
}

// Account is who somebody is elsewhere. It is empty with a shared password.
type Account struct {
	ID     string
	Email  string // confirmed, and really theirs
	Domain string // of their company
	Name   string
}

func newAuth(mode string, config *Config) (Auth, error) {
	switch mode {
	case "google":
		return googleFromEnv(config)
	case "password":
		return newPasswordAuth(os.Getenv("OFFICE_PASSWORD_CHECK"))
	default:
		return nil, fmt.Errorf("OFFICE_AUTH: unknown mode %q", mode)
	}
}

// passwordAuth is one password for everybody. The server never sees it: browsers derive a proof from it, and
// separately the key for calls and chats, which they keep to themselves. We only have a hash of the proof.
type passwordAuth struct {
	salt string
	hash []byte
}

const passwordRounds = 600_000 // the same as in client/src/keys.ts

const errWrongPassword = wrong("that is not the password")

func newPasswordAuth(check string) (*passwordAuth, error) {
	salt, digest, _ := strings.Cut(check, ":")
	hash, err := hex.DecodeString(digest)
	if err != nil || len(hash) != sha256.Size || salt == "" {
		return nil, errors.New("there is no password yet; set one with: ./office password")
	}
	return &passwordAuth{salt: salt, hash: hash}, nil
}

func (a *passwordAuth) Describe() map[string]string {
	return map[string]string{"mode": "password", "salt": a.salt}
}

func (a *passwordAuth) Grant() string { return a.salt } // every password has its own

func (a *passwordAuth) Key() string { return "" } // it is made from the password, which we never see

func (a *passwordAuth) Identify(context.Context, Login) (Account, error) { return Account{}, nil }

func (a *passwordAuth) Allowed(Account) error { return nil }

func (a *passwordAuth) Check(login Login) error {
	hash := sha256.Sum256([]byte(login.Proof))
	if subtle.ConstantTimeCompare(hash[:], a.hash) != 1 {
		return errWrongPassword
	}
	return nil
}

// passwordProof does what the browser does with a password.
func passwordProof(password, salt string) (string, error) {
	master, err := pbkdf2.Key(sha256.New, password, []byte(salt), passwordRounds, 32)
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, master)
	mac.Write([]byte("proof"))
	return hex.EncodeToString(mac.Sum(nil)), nil
}

func passwordCheck(password string) (string, error) {
	salt := rand.Text()
	proof, err := passwordProof(password, salt)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256([]byte(proof))
	return salt + ":" + hex.EncodeToString(hash[:]), nil
}

// setPassword asks for a password, or makes one, and puts its check in the .env file.
func setPassword(in io.Reader, out io.Writer, path string) error {
	fmt.Fprint(out, "New password (leave empty to get a strong one): ")
	line, err := bufio.NewReader(in).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	password := strings.TrimSpace(line)
	if password == "" {
		text := strings.ToLower(rand.Text())
		password = text[:4] + "-" + text[4:8] + "-" + text[8:12] + "-" + text[12:16]
	} else if len(password) < 8 {
		return errors.New("use at least 8 characters")
	}
	check, err := passwordCheck(password)
	if err != nil {
		return err
	}
	old, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	const checkName, keyName = "OFFICE_PASSWORD_CHECK=", "OFFICE_TOKEN_KEY="
	key := keyName + rand.Text() + rand.Text()
	lines := []string{}
	for line := range strings.Lines(string(old)) {
		line = strings.TrimRight(line, "\r\n")
		switch {
		case strings.HasPrefix(line, checkName):
		case strings.HasPrefix(line, keyName):
			if line != keyName {
				key = line // people stay who they are
			}
		default:
			lines = append(lines, line)
		}
	}
	lines = append(lines, key, checkName+check)
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		return err
	}
	fmt.Fprintf(out, "\nThe password is: %s\nOnly its check is in %s, so write it down. Restart the office to use it.\n", password, path)
	return nil
}
