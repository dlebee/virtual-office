package main

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

// wrong is an answer to a guess: a password, passphrase or code that is not right. These count against the limits.
type wrong string

func (w wrong) Error() string { return string(w) }

// waitError is for somebody who guessed too often.
type waitError time.Duration

func (w waitError) Error() string {
	minutes := int(math.Ceil(time.Duration(w).Minutes()))
	if minutes <= 1 {
		return "too many wrong tries; wait a minute"
	}
	return fmt.Sprintf("too many wrong tries; wait %d minutes", minutes)
}

const (
	limitWindow    = 10 * time.Minute
	limitTries     = 10     // for each address
	limitTotal     = 200    // for all together; from then on, each address that we do not know gets fewer tries
	limitStrangers = 2      // which is that many. Nobody can use up the tries of somebody else.
	limitAddresses = 10_000 // how many we remember
)

// limiter counts wrong tries by address.
type limiter struct {
	most int

	mu    sync.Mutex
	seen  map[netip.Prefix][]time.Time
	total []time.Time
}

func newLimiter(most int) *limiter {
	return &limiter{most: most, seen: map[netip.Prefix][]time.Time{}}
}

// try runs a guess, one at a time, so many at once do not get around the limit. The guess says whether it counts.
// `known` is somebody who was in the office before.
func (l *limiter) try(from netip.Prefix, known bool, guess func() (counts bool)) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	l.total = recent(l.total, now)
	most := l.most
	if len(l.total) >= limitTotal && !known {
		most = min(most, limitStrangers)
	}
	mine := recent(l.seen[from], now)
	if len(mine) >= most {
		return waitError(mine[len(mine)-most].Add(limitWindow).Sub(now))
	}
	if !guess() {
		return nil
	}
	if len(l.seen) >= limitAddresses && l.seen[from] == nil {
		l.makeRoom(now)
	}
	l.seen[from] = append(mine, now)
	l.total = append(l.total, now)
	l.total = l.total[max(0, len(l.total)-limitTotal):]
	return nil
}

func (l *limiter) makeRoom(now time.Time) {
	for address, times := range l.seen {
		if len(recent(times, now)) == 0 {
			delete(l.seen, address)
		}
	}
	for address := range l.seen { // any; the limit for all together still holds
		if len(l.seen) < limitAddresses {
			break
		}
		delete(l.seen, address)
	}
}

func recent(times []time.Time, now time.Time) []time.Time {
	for len(times) > 0 && now.Sub(times[0]) >= limitWindow {
		times = times[1:]
	}
	return times
}

func parseProxies(list string) (proxies []netip.Prefix, err error) {
	for text := range strings.SplitSeq(list, ",") {
		proxy, err := netip.ParsePrefix(strings.TrimSpace(text))
		if err != nil {
			return nil, fmt.Errorf("OFFICE_TRUSTED_PROXIES: %w", err)
		}
		proxies = append(proxies, proxy.Masked())
	}
	return proxies, nil
}

// addressOf is where a request comes from. Only our own proxies are believed when they say that it is from elsewhere.
func addressOf(r *http.Request, proxies []netip.Prefix) netip.Prefix {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	address, _ := netip.ParseAddr(host)
	address = address.Unmap().WithZone("")
	trusted := func(a netip.Addr) bool {
		for _, proxy := range proxies {
			if proxy.Contains(a) {
				return true
			}
		}
		return false
	}
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(hops) - 1; i >= 0 && trusted(address); i-- { // the last one was added by the proxy next to us
		next, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
		if err != nil {
			break
		}
		address = next.Unmap().WithZone("")
	}
	bits := 32
	if address.Is6() {
		bits = 64 // one connection usually gets all of these
	}
	prefix, _ := address.Prefix(bits)
	return prefix
}
