//go:build !linux

package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
)

// Every page has to come from its own address, and nothing from others.
func TestPages(t *testing.T) {
	offices, err := openOffices(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	offices.add("")
	site := newSite(offices)
	get := func(address string) *httptest.ResponseRecorder {
		at, err := url.Parse(address)
		if err != nil {
			t.Fatal(err)
		}
		answer := httptest.NewRecorder()
		site.ServeHTTP(answer, httptest.NewRequest(http.MethodGet, "http://"+at.Host+"/", nil))
		return answer
	}
	office := strings.Replace(pageAddress, "ID", strconv.Itoa(offices.list[0].ID), 1)
	rail := pageScheme + "://" + pageHost + "/"
	if a, b := get(rail), get(office); a.Code != 200 || b.Code != 200 || a.Body.String() == b.Body.String() {
		t.Fatalf("the rail: %d, an office: %d", a.Code, b.Code)
	}
	for _, other := range []string{strings.Replace(pageAddress, "ID", "999", 1), "http://example.com/"} {
		if got := get(other); got.Code != 404 {
			t.Errorf("%s: %d", other, got.Code)
		}
	}
}
