package main

import (
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// Wails answers for this host on Windows, whatever the port.
const (
	pageScheme = "http"
	pageHost   = "wails.localhost"
)

var (
	getLastInputInfo = windows.NewLazySystemDLL("user32.dll").NewProc("GetLastInputInfo")
	getTickCount     = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetTickCount")
)

// It does not look for the lock screen, so a locked computer is idle after a while.
func readComputer() computer {
	info := struct{ size, time uint32 }{size: 8}
	if ok, _, _ := getLastInputInfo.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		return computer{}
	}
	now, _, _ := getTickCount.Call()
	return computer{Idle: time.Duration(uint32(now)-info.time)*time.Millisecond >= idleTime}
}

func stayAwake() {}

const webView2 = "https://developer.microsoft.com/microsoft-edge/webview2/"

// canStart explains what is missing. Windows 11 has WebView2, and most of Windows 10.
func canStart() bool {
	if version, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString(""); err == nil && version != "" {
		return true
	}
	text, _ := windows.UTF16PtrFromString("3D Virtual Office needs WebView2 from Microsoft, which is not on this computer. Get it from its page, then start Office again.\n\nOpen the page now?")
	title, _ := windows.UTF16PtrFromString("3D Virtual Office")
	const yes = 6
	if answer, _ := windows.MessageBox(0, text, title, windows.MB_YESNO|windows.MB_ICONWARNING|windows.MB_SETFOREGROUND); answer == yes {
		open, _ := windows.UTF16PtrFromString("open")
		page, _ := windows.UTF16PtrFromString(webView2)
		_ = windows.ShellExecute(0, open, page, nil, nil, windows.SW_SHOWNORMAL)
	}
	return false
}
