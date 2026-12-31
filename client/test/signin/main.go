package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"office/desktop/google"
)

func main() {
	google.Fake(os.Getenv("OFFICE_FAKE_GOOGLE"))
	answer, err := google.Authorize(context.Background(), os.Args[2], os.Args[1], len(os.Args) > 3, func(url string) error { fmt.Println("OPEN " + url); return nil })
	if err != nil {
		fmt.Println("ERROR " + err.Error())
		return
	}
	data, _ := json.Marshal(answer)
	fmt.Println("ANSWER " + string(data))
}
