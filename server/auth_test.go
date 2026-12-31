package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPassword(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(path, []byte("OFFICE_ADDR=x\nOFFICE_PASSWORD_CHECK=old\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	var out strings.Builder
	refused(t, setPassword(strings.NewReader("short\n"), &out, path))
	ok(t, setPassword(strings.NewReader("correct horse\n"), &out, path))
	data, err := os.ReadFile(path)
	ok(t, err)
	env := string(data)
	if !strings.HasPrefix(env, "OFFICE_ADDR=x\nOFFICE_TOKEN_KEY=") || strings.Contains(env, "old") || strings.Contains(env, "horse") {
		t.Fatalf("unexpected .env: %s", env)
	}
	_, check, _ := strings.Cut(strings.TrimSpace(env), "OFFICE_PASSWORD_CHECK=")

	refused(t, func() error { _, err := newPasswordAuth(""); return err }())
	auth, err := newPasswordAuth(check)
	ok(t, err)
	right, err := passwordProof("correct horse", auth.salt)
	ok(t, err)
	ok(t, auth.Check(Login{Proof: right}))
	if err := auth.Check(Login{Proof: "guess"}); err != errWrongPassword {
		t.Fatal(err)
	}
}
