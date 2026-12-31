//go:build !drive && !linux

package main

import (
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

type notifier struct {
	service *notifications.NotificationService
	allowed func() bool
}

func newNotifier(clicked func(office int, channel string)) *notifier {
	service := notifications.New()
	service.OnNotificationResponse(func(result notifications.NotificationResult) {
		id, isID := result.Response.UserInfo["office"].(float64)
		channel, _ := result.Response.UserInfo["channel"].(string)
		if result.Error == nil && isID {
			clicked(int(id), channel)
		}
	})
	return &notifier{service, sync.OnceValue(func() bool { // the computer asks the person the first time
		ok, err := service.RequestNotificationAuthorization()
		if err != nil {
			log.Println("notifications:", err)
		}
		return ok
	})}
}

func (n *notifier) services() []application.Service {
	return []application.Service{application.NewService(n.service)}
}

func (n *notifier) notify(o *office, title, body, channel string) {
	go func() {
		if !n.allowed() {
			return
		}
		err := n.service.SendNotification(notifications.NotificationOptions{
			ID: fmt.Sprint(time.Now().UnixNano()), Title: title, Body: body, ThreadID: fmt.Sprint(o.ID),
			Data: map[string]any{"office": o.ID, "channel": channel},
		})
		if err != nil {
			log.Println("notifications:", err)
		}
	}()
}
