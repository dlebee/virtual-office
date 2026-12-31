package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const largestPicture = 1 << 20

// picture is the image of a department or of the office: a file next to the configuration, or a link. The office passes on what is at the
// link, so that site does not learn who is here, and it works on the map too.
type picture struct {
	link string

	mu    sync.Mutex
	data  []byte
	kind  string
	after time.Time // when to try the link again
}

// loadPicture reads or checks an image, and puts the address for clients in its place.
func loadPicture(image *string, folder, address string) (*picture, error) {
	if *image == "" {
		return nil, nil
	}
	p, of := &picture{}, []byte(*image)
	if link, err := url.Parse(*image); err == nil && link.Scheme == "https" && link.Host != "" {
		p.link = *image
	} else if filepath.Base(*image) != *image || strings.Contains(*image, ":") {
		return nil, errors.New("image must be a link with https, or the name of a file next to the configuration")
	} else {
		file, err := os.Open(filepath.Join(folder, *image))
		if err != nil {
			return nil, err
		}
		defer file.Close()
		if err := p.read(file); err != nil {
			return nil, fmt.Errorf("%s: %w", *image, err)
		}
		of = p.data
	}
	sum := sha256.Sum256(of)
	*image = address + "?" + hex.EncodeToString(sum[:8])
	return p, nil
}

func (p *picture) read(from io.Reader) error {
	data, err := io.ReadAll(io.LimitReader(from, largestPicture+1))
	if err != nil {
		return err
	}
	if len(data) > largestPicture {
		return errors.New("larger than 1 MB")
	}
	kind := http.DetectContentType(data)
	switch start := data[:min(len(data), 1000)]; {
	case kind == "image/png", kind == "image/jpeg", kind == "image/webp", kind == "image/gif":
	case bytes.Contains(start, []byte("<svg")) && !bytes.Contains(bytes.ToLower(start), []byte("<html")):
		kind = "image/svg+xml"
	default:
		return errors.New("not a PNG, JPEG, WebP, GIF or SVG image")
	}
	p.data, p.kind = data, kind
	return nil
}

var pictures = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	if r.URL.Scheme != "https" || len(via) > 5 {
		return errors.New("it leads somewhere else")
	}
	return nil
}}

// get gives the image. It asks at the link once, and after a failure not again for a minute.
func (p *picture) get() ([]byte, string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.data == nil && time.Now().After(p.after) {
		if err := p.fetch(); err != nil {
			slog.Warn("an image does not work", "error", err)
			p.after = time.Now().Add(time.Minute)
		}
	}
	return p.data, p.kind
}

func (p *picture) fetch() error {
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, p.link, nil)
	if err != nil {
		return err
	}
	response, err := pictures.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", p.link, response.Status)
	}
	if err := p.read(response.Body); err != nil {
		return fmt.Errorf("%s: %w", p.link, err)
	}
	return nil
}

func (c *Config) servePicture(w http.ResponseWriter, r *http.Request) {
	for i := range c.Teams {
		if c.Teams[i].ID == r.PathValue("id") {
			c.Teams[i].picture.ServeHTTP(w, r)
			return
		}
	}
	http.NotFound(w, r)
}

func (p *picture) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if p == nil {
		http.NotFound(w, r)
		return
	}
	data, kind := p.get()
	if data == nil {
		http.Error(w, "that image does not work now", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox") // an SVG can have scripts
	w.Header().Set("Cache-Control", "public, max-age=86400")
	_, _ = w.Write(data)
}
