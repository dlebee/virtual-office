package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"

	"office/desktop/google"
)

func main() {
	google.Fake(os.Getenv("OFFICE_FAKE_GOOGLE"))
	var ask google.Ask
	if err := json.Unmarshal([]byte(os.Args[1]), &ask); err != nil {
		panic(err)
	}
	go func() { // links that open the app
		for lines := bufio.NewScanner(os.Stdin); lines.Scan(); {
			google.Came(lines.Text())
		}
	}()
	answer, err := google.Authorize(context.Background(), ask, func(url string) error { fmt.Println("OPEN " + url); return nil })
	if err != nil {
		fmt.Println("ERROR " + err.Error())
		return
	}
	data, _ := json.Marshal(answer)
	fmt.Println("ANSWER " + string(data))
}
