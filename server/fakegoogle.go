//go:build fakegoogle

package main

import "os"

// Only for trying the whole office without Google: go build -tags fakegoogle. A normal build does not have this.
func init() {
	googleIssuer = os.Getenv("OFFICE_FAKE_GOOGLE")
	meetAddress = googleIssuer + "/meet/"
}
