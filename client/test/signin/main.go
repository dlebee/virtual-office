package main

import (
	"context"
	"fmt"
	"os"

	"office/desktop/google"
)

func main() {
	google.Fake(os.Getenv("OFFICE_FAKE_GOOGLE"))
	token, err := google.SignIn(context.Background(), google.Client{ID: "client"}, os.Args[1], func(url string) error { fmt.Println("OPEN " + url); return nil })
	if err != nil {
		fmt.Println("ERROR " + err.Error())
		return
	}
	fmt.Println("TOKEN " + token)
}
