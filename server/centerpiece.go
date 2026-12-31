package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

const (
	mostCenterpieces   = 4
	largestCenterpiece = 5 << 20
)

// Centerpiece is what floats over the fountain: 3D models of this office, from bottom to top.
type Centerpiece struct {
	Models   []string `yaml:"models"` // .glb files next to the configuration
	Hologram bool     `yaml:"hologram"`

	files [][]byte
	paths []string
}

// load reads the models once, so that a mistake shows at the start and not when somebody comes in.
func (c *Centerpiece) load(folder string) error {
	if len(c.Models) > mostCenterpieces {
		return fmt.Errorf("- centerpiece: at most %d models, not %d", mostCenterpieces, len(c.Models))
	}
	for i, name := range c.Models {
		if filepath.Base(name) != name || filepath.Ext(name) != ".glb" {
			return fmt.Errorf("- centerpiece: %q must be the name of a .glb file next to the configuration", name)
		}
		file := filepath.Join(folder, name)
		if info, err := os.Stat(file); err == nil && info.Size() > largestCenterpiece {
			return fmt.Errorf("- centerpiece: %s is larger than %d MB", name, largestCenterpiece>>20)
		}
		data, err := os.ReadFile(file)
		if err != nil {
			return fmt.Errorf("- centerpiece: %w", err)
		}
		if !bytes.HasPrefix(data, []byte("glTF")) {
			return fmt.Errorf("- centerpiece: %s is not a .glb file", name)
		}
		sum := sha256.Sum256(data)
		c.files = append(c.files, data)
		// Another file gets another address, so clients can keep them.
		c.paths = append(c.paths, fmt.Sprintf("/api/centerpiece/%d?%s", i, hex.EncodeToString(sum[:8])))
	}
	return nil
}

// MarshalJSON is for clients: where to get the models.
func (c Centerpiece) MarshalJSON() ([]byte, error) {
	return json.Marshal(map[string]any{"models": c.paths, "hologram": c.Hologram})
}

func (c *Centerpiece) serve(w http.ResponseWriter, r *http.Request) {
	n, err := strconv.Atoi(r.PathValue("n"))
	if c == nil || err != nil || n < 0 || n >= len(c.files) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "model/gltf-binary")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(c.files[n]))
}
