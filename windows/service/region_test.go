package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

const (
	parent   = "🇺🇸 美国节点"
	auto     = "♻️ 美国自动故障转移"
	provider = "US-OnDemand"
)

func TestRegionPanel(t *testing.T) {
	us, sg, gb := regions[0], regions[1], regions[2]
	var mu sync.Mutex
	selected, writes := us.parent(), 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		root := group{Now: selected, Type: "Selector", All: []string{us.parent(), sg.parent(), gb.parent()}}
		groups := map[string]group{router: root}
		for _, reg := range []region{us, sg} {
			n := reg.Code + "-01"
			groups[reg.parent()] = group{Type: "Selector", Now: reg.auto(), All: []string{reg.auto(), n}}
			groups[reg.auto()] = group{Type: "Fallback", TestURL: testURL, Now: n, All: []string{n}}
		}
		if r.URL.Path == "/proxies" {
			json.NewEncoder(w).Encode(map[string]any{"proxies": groups})
			return
		}
		if r.URL.Path == "/proxies/"+router && r.Method == "PUT" {
			var data struct{ Name string }
			json.NewDecoder(r.Body).Decode(&data)
			selected = data.Name
			writes++
			w.WriteHeader(204)
			return
		}
		for key, g := range groups {
			if r.URL.Path == "/proxies/"+key {
				json.NewEncoder(w).Encode(g)
				return
			}
		}
		t.Error("unexpected request", r.URL.Path)
		w.WriteHeader(404)
	}))
	defer server.Close()
	p := newPanel("")
	p.setClient(testClient(server))
	origin := "http://" + panelAddress
	for _, tc := range []struct {
		method, url, origin string
		status              int
	}{
		{"GET", "/regions", "", 200},
		{"POST", "/region/SG", "", 403},
		{"POST", "/region/SG", "https://other.invalid", 403},
		{"POST", "/region/GB", origin, 409},
		{"POST", "/region/invalid", origin, 409},
		{"POST", "/region/SG", origin, 204},
		{"POST", "/region/SG", origin, 204},
	} {
		req := httptest.NewRequest(tc.method, origin+tc.url, nil)
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("X-Monitor-Action", "region")
		w := httptest.NewRecorder()
		p.ServeHTTP(w, req)
		if w.Code != tc.status {
			t.Fatal(tc, w.Code)
		}
		if tc.method == "GET" {
			var opts []regionOption
			if json.Unmarshal(w.Body.Bytes(), &opts) != nil || len(opts) != 2 || opts[1].Code != "SG" || opts[1].Count != 1 {
				t.Fatal(w.Body.String())
			}
		}
	}
	c := controller{client: p.client}
	g, err := c.active()
	if err != nil || g.region != sg || g.Now != "SG-01" {
		t.Fatal(g, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if writes != 1 || selected != sg.parent() {
		t.Fatal(writes, selected)
	}
}
