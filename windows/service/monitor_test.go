package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestEvents(t *testing.T) {
	for _, ms := range []int{120, 300, 301, 499, 500, 900} {
		times := starts{}
		now := time.Now()
		times.event("Auth success from 127.0.0.1:1000 -> ", now)
		msg := "[TCP] 127.0.0.1:1000 --> test:443 match Match using " + parent + "[A]"
		n, ok := times.event(msg, now.Add(time.Duration(ms)*time.Millisecond))
		if ok != (ms >= 500) || (ok && (n != "A" || times.connectMS != int64(ms))) {
			t.Fatal(n, ok, ms)
		}
		if _, ok = times.event(msg, now.Add(time.Second)); ok {
			t.Fatal("missing start")
		}
	}
	if _, ok := (&starts{}).event("[TCP] dial "+parent+" (match Match/) a --> b error: timeout", time.Now()); !ok {
		t.Fatal("failure")
	}
	if _, ok := (&starts{}).event("[TCP] dial DIRECT a --> b error", time.Now()); ok {
		t.Fatal("direct")
	}
}

func TestExpiredStart(t *testing.T) {
	times := starts{}
	now := time.Now()
	times.event("Auth success from 127.0.0.1:1000 -> ", now)
	msg := "[TCP] 127.0.0.1:1000 --> test:443 match Match using " + parent + "[A]"
	if _, ok := times.event(msg, now.Add(time.Minute+time.Millisecond)); ok {
		t.Fatal("expired start")
	}
}
func TestTiers(t *testing.T) {
	values := map[string]int{"A": 81, "B": 240, "C": 210, "D": 501, "2倍率-X": 110, "10倍率-Y": 60}
	nodes := []string{"A", "B", "C", "D", "2倍率-X", "10倍率-Y"}
	chooseBest := func() (result, error) {
		return choose(nodes, "A", func(n string) attempt { return attempt{MS: values[n]} }, func() bool { return true }, nil)
	}
	got, e := chooseBest()
	if e != nil || got.name != "C" {
		t.Fatal(got, e)
	}
	values["C"] = 0
	values["B"] = 500
	got, e = chooseBest()
	if e != nil || got.name != "B" {
		t.Fatal(got, e)
	}
	values["B"] = 501
	got, e = chooseBest()
	if e != nil || got.name != "2倍率-X" {
		t.Fatal(got, e)
	}
	values["2倍率-X"] = 0
	values["10倍率-Y"] = 570
	if _, err := chooseBest(); err == nil {
		t.Fatal("no good candidate")
	}
}
func testClient(s *httptest.Server) *http.Client {
	return &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "tcp", s.Listener.Addr().String())
	}}}
}
func TestController(t *testing.T) {
	for _, ms := range []int{0, 250, 300, 301, 499, 500, 501, 972} {
		var mu sync.Mutex
		current := "A"
		probes := 0
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			p := r.URL.Path
			switch {
			case p == "/proxies/"+router:
				json.NewEncoder(w).Encode(group{Now: parent})
			case p == "/proxies/"+parent:
				json.NewEncoder(w).Encode(group{Now: auto})
			case p == "/proxies/"+auto && r.Method == "PUT":
				var v struct{ Name string }
				json.NewDecoder(r.Body).Decode(&v)
				current = v.Name
				w.WriteHeader(204)
			case p == "/proxies/"+auto:
				fmt.Fprintf(w, `{"type":"Fallback","testUrl":%q,"now":%q,"all":["A","B","C","2倍率-X"],"extra":{%q:{"alive":true}}}`, testURL, current, testURL)
			case p == "/proxies/"+auto+"/delay":
				if ms == 0 {
					w.WriteHeader(504)
				} else {
					fmt.Fprintf(w, `{"delay":%d}`, ms)
				}
			case strings.HasPrefix(p, "/providers/proxies/"+provider+"/"):
				if strings.HasSuffix(p, "/healthcheck") {
					probes++
					d := 198
					if strings.Contains(p, "/B/") {
						d = 501
					}
					fmt.Fprintf(w, `{"delay":%d}`, d)
				} else {
					fmt.Fprintf(w, `{"extra":{%q:{"alive":true}}}`, testURL)
				}
			default:
				w.WriteHeader(404)
			}
		}))
		c := controller{client: testClient(s), panel: newPanel("")}
		if err := c.check("A", 500, ""); err != nil {
			t.Fatal(err)
		}
		c.client.CloseIdleConnections()
		record := c.panel.events[0]
		if record.ConnectMS != 500 || record.Current != current || (record.State == "switched") != (ms == 0 || ms > 500) {
			t.Fatal(record)
		}
		s.Close()
		mu.Lock()
		if ms == 0 || ms > 500 {
			if current != "C" || probes != 2 {
				t.Fatal(current, probes)
			}
		} else if current != "A" || probes != 0 {
			t.Fatal(current, probes)
		}
		mu.Unlock()
	}
}

func TestBatches(t *testing.T) {
	nodes := []string{"10倍率-X", "A", "2倍率-Y", "Z", "B", "C", "D", "E", "F", "G", "H", "Last"}
	for _, tc := range []struct {
		first, last int
		want        string
		total       int
	}{
		{420, 100, "Z", 8}, {501, 500, "Last", 9}, {501, 0, "2倍率-Y", 10},
	} {
		var mu sync.Mutex
		var seen []string
		test := func(n string) attempt {
			mu.Lock()
			defer mu.Unlock()
			seen = append(seen, n)
			switch n {
			case "Z", "B":
				return attempt{MS: tc.first}
			case "Last":
				return attempt{MS: tc.last}
			case "2倍率-Y", "10倍率-X", "A":
				return attempt{MS: 90}
			default:
				return attempt{MS: 570}
			}
		}
		got, err := choose(nodes, "A", test, func() bool { return true }, nil)
		if err != nil || got.name != tc.want || len(seen) != tc.total || (tc.total > 8 && seen[8] != "Last") {
			t.Fatal(got, err, seen)
		}
	}
}

func TestNormalCheckCooldown(t *testing.T) {
	start := time.Now()
	var d cooldown
	d.finish(entry{State: "ok", Current: "A", Delay: 500}, start)
	if !d.cooling("A", start.Add(60*time.Second-time.Nanosecond)) || d.cooling("A", start.Add(time.Minute)) ||
		d.cooling("B", start) || d.cooling("", start) {
		t.Fatal("cooldown must apply only to same-node slow connects before the deadline")
	}
	for _, state := range []string{"switched", "no_candidate", "controller_error", "selection_changed"} {
		d.finish(entry{State: "ok", Current: "A"}, start)
		d.finish(entry{State: state, Attempts: []attempt{{MS: 590}}}, start.Add(time.Second))
		if d.cooling("A", start.Add(2*time.Second)) {
			t.Fatal(state)
		}
	}
}

func TestDialFailureBypassesCooldown(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/proxies/" + router:
			json.NewEncoder(w).Encode(group{Now: parent})
		case "/proxies/" + parent:
			json.NewEncoder(w).Encode(group{Now: auto})
		case "/proxies/" + auto:
			fmt.Fprintf(w, `{"type":"Fallback","testUrl":%q,"now":"A","all":["A"],"extra":{%q:{"alive":true}}}`, testURL, backupURL)
		case "/proxies/" + auto + "/delay":
			if r.URL.Query().Get("url") == testURL {
				w.WriteHeader(504)
				return
			}
			fmt.Fprint(w, `{"delay":500}`)
		default:
			t.Error("unexpected request")
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c := controller{client: testClient(srv), panel: newPanel("")}
	if err := c.check("A", 1132, ""); err != nil {
		t.Fatal(err)
	}
	until := c.cooldown.until
	if len(c.panel.events) != 1 || c.panel.events[0].ConnectMS != 1132 || !c.cooldown.cooling("A", time.Now()) {
		t.Fatal("missing cooldown")
	}
	if err := c.check("", 0, "timeout"); err != nil {
		t.Fatal(err)
	}
	e := c.panel.events[0]
	if len(c.panel.events) != 2 || !e.CooldownBypassed || e.Reason != "dial_failed" || e.DialKind != "timeout" || !c.cooldown.until.After(until) {
		t.Fatal(e)
	}
}

func TestCoolingSlowConnectionDoesNotBlockNextDialFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/proxies/" + router:
			json.NewEncoder(w).Encode(group{Now: parent})
		case "/proxies/" + parent:
			json.NewEncoder(w).Encode(group{Now: auto})
		case "/proxies/" + auto:
			fmt.Fprintf(w, `{"type":"Fallback","testUrl":%q,"now":"A","all":["A"],"extra":{%q:{"alive":true}}}`, testURL, testURL)
		case "/proxies/" + auto + "/delay":
			fmt.Fprint(w, `{"delay":180}`)
		case "/logs":
			enc := json.NewEncoder(w)
			enc.Encode(map[string]string{"payload": "Auth success from 127.0.0.1:3011 -> "})
			w.(http.Flusher).Flush()
			time.Sleep(600 * time.Millisecond)
			enc.Encode(map[string]string{"payload": "[TCP] 127.0.0.1:3011 --> test.invalid match Match using " + router + "[A]"})
			enc.Encode(map[string]string{"payload": "[TCP] dial " + router + " (match Match/) a --> test.invalid error: timeout"})
		default:
			t.Error("unexpected request")
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c := controller{client: testClient(srv), panel: newPanel(""), cooldown: cooldown{node: "A", until: time.Now().Add(time.Minute)}}
	if err := c.listen(); err != io.EOF {
		t.Fatal(err)
	}
	events := c.panel.events
	if len(events) != 2 || events[0].Reason != "dial_failed" || !events[0].CooldownBypassed || events[0].Delay != 180 || events[1].State != "listening" {
		t.Fatal(events)
	}
}
