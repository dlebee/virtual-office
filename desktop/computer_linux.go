package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
)

func canStart() bool { return true }

// findBrowser also says where the browser may keep the files of this window. They are not those of the person.
func findBrowser(folder string) (command, profile string) {
	profile = filepath.Join(folder, "browser")
	for _, name := range []string{"google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "brave-browser"} {
		path, err := exec.LookPath(name)
		if err != nil {
			continue
		}
		if strings.HasPrefix(name, "chromium") {
			if _, err := os.Stat("/snap/bin/chromium"); err == nil { // Ubuntu's; it can only write in its own folder
				if home, err := os.UserHomeDir(); err == nil {
					profile = filepath.Join(home, "snap/chromium/common", filepath.Base(folder)+"-window")
				}
			}
		}
		return path, profile
	}
	return "", ""
}

// prepareProfile answers what the browser would ask. The rail passes the camera and the microphone on to the offices.
func prepareProfile(profile string) error {
	folder := filepath.Join(profile, "Default")
	file := filepath.Join(folder, "Preferences")
	if _, err := os.Stat(file); err == nil {
		return nil
	}
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	allowed := map[string]any{}
	for _, what := range []string{"media_stream_camera", "media_stream_mic", "notifications"} {
		allowed[what] = map[string]any{"http://" + pageHost + ",*": map[string]any{"setting": 1}}
	}
	data, err := json.Marshal(map[string]any{"profile": map[string]any{"content_settings": map[string]any{"exceptions": allowed}}})
	if err != nil {
		return err
	}
	return writeFile(file, data)
}

var buses = sync.OnceValues(func() (session, system *dbus.Conn) {
	session, _ = dbus.ConnectSessionBus()
	system, _ = dbus.ConnectSystemBus()
	return session, system
})

// readComputer asks GNOME, or else KDE and others. Without an answer somebody is there.
func readComputer() (now computer) {
	session, system := buses()
	if session != nil {
		var idle uint64
		if session.Object("org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core").
			Call("org.gnome.Mutter.IdleMonitor.GetIdletime", dbus.FlagNoAutoStart).Store(&idle) != nil {
			var short uint32
			_ = session.Object("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver").
				Call("org.freedesktop.ScreenSaver.GetSessionIdleTime", dbus.FlagNoAutoStart).Store(&short)
			idle = uint64(short)
		}
		now.Idle = time.Duration(idle)*time.Millisecond >= idleTime
	}
	if system != nil {
		if locked, err := system.Object("org.freedesktop.login1", "/org/freedesktop/login1/session/auto").
			GetProperty("org.freedesktop.login1.Session.LockedHint"); err == nil {
			now.Locked, _ = locked.Value().(bool)
		}
	}
	return now
}

// tell shows a message without a window of our own.
func tell(message string) {
	for _, command := range [][]string{
		{"zenity", "--error", "--title=3D Virtual Office", "--text=" + message}, {"kdialog", "--title", "3D Virtual Office", "--error", message},
		{"notify-send", "3D Virtual Office", message},
	} {
		if exec.Command(command[0], command[1:]...).Run() == nil {
			return
		}
	}
}
