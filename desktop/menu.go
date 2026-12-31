//go:build !linux

package main

import (
	"fmt"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The menu has the keys for going from one office to another.
type menu struct {
	app     *application.App
	offices *offices
	before  string
}

func (m *menu) refresh() {
	type entry struct {
		id   int
		name string
	}
	var entries []entry
	m.offices.mu.Lock()
	for _, o := range m.offices.list {
		entries = append(entries, entry{o.ID, o.Name})
	}
	m.offices.mu.Unlock()
	now := fmt.Sprint(entries)
	if now == m.before {
		return
	}
	m.before = now

	all := m.app.Menu.New()
	if runtime.GOOS == "darwin" {
		all.AddRole(application.AppMenu)
	}
	list := all.AddSubmenu("Offices")
	for i, e := range entries {
		if e.name == "" {
			e.name = "New office"
		}
		item := list.Add(e.name).OnClick(func(*application.Context) { m.offices.show(e.id) })
		if i < 9 {
			item.SetAccelerator(fmt.Sprintf("CmdOrCtrl+%d", i+1))
		}
	}
	list.AddSeparator()
	list.Add("Add an office").SetAccelerator("CmdOrCtrl+N").OnClick(func(*application.Context) { m.offices.add("") })
	list.Add("Reload this office").SetAccelerator("CmdOrCtrl+R").OnClick(func(*application.Context) {
		m.offices.mu.Lock()
		id := m.offices.active.ID
		m.offices.mu.Unlock()
		m.offices.reload(id)
	})
	if runtime.GOOS != "darwin" {
		list.AddSeparator()
		list.AddRole(application.Quit)
	}
	all.AddRole(application.EditMenu)
	view := all.AddSubmenu("View")
	for _, role := range []application.Role{application.ResetZoom, application.ZoomIn, application.ZoomOut, application.ToggleFullscreen} {
		view.AddRole(role)
	}
	all.AddRole(application.WindowMenu)
	m.app.Menu.Set(all)
}
