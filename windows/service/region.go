package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
)

const router = "🌐 监控地区"

type region struct {
	Code  string `json:"code"`
	Label string `json:"label"`
}

var regions = []region{
	{"US", "🇺🇸 美国"},
	{"SG", "🇸🇬 新加坡"},
	{"GB", "🇬🇧 英国"},
	{"JP", "🇯🇵 日本"},
	{"HK", "🇭🇰 香港"},
	{"TW", "🇹🇼 台湾"},
	{"KR", "🇰🇷 韩国"},
	{"CA", "🇨🇦 加拿大"},
	{"AU", "🇦🇺 澳大利亚"},
	{"DE", "🇩🇪 德国"},
	{"FR", "🇫🇷 法国"},
	{"NL", "🇳🇱 荷兰"},
}

func (r region) parent() string { return r.Label + "节点" }
func (r region) auto() string {
	_, name, _ := strings.Cut(r.Label, " ")
	return "♻️ " + name + "自动故障转移"
}
func (r region) provider() string { return r.Code + "-OnDemand" }

func (c controller) currentRegion() (region, error) {
	var g group
	err := c.call(path(router), "", &g)
	if errors.Is(err, status(404)) {
		return regions[0], nil
	} // 旧版单地区扩展
	if err != nil {
		return region{}, err
	}
	for _, r := range regions {
		if r.parent() == g.Now {
			return r, nil
		}
	}
	return region{}, errChanged
}

type regionOption struct {
	region
	Count  int  `json:"count"`
	Manual bool `json:"manual"`
}

func (c controller) regionOptions() ([]regionOption, error) {
	var res struct{ Proxies map[string]group }
	if err := c.call("/proxies", "", &res); err != nil {
		return nil, err
	}
	root := res.Proxies[router]
	if root.Type != "Selector" {
		return nil, errChanged
	}
	choices := []regionOption{}
	for _, r := range regions {
		if !slices.Contains(root.All, r.parent()) {
			continue
		}
		sel, fb := res.Proxies[r.parent()], res.Proxies[r.auto()]
		if sel.Type == "Selector" && fb.Type == "Fallback" && fb.TestURL == testURL &&
			slices.Contains(fb.All, fb.Now) && slices.Equal(sel.All, append([]string{r.auto()}, fb.All...)) {
			choices = append(choices, regionOption{r, len(fb.All), sel.Now != r.auto()})
		}
	}
	return choices, nil
}

func (p *panel) regionRequest(w http.ResponseWriter, req *http.Request) {
	if req.Method == http.MethodPost {
		if req.Header.Get("Origin") != "http://"+panelAddress || req.Header.Get("X-Monitor-Action") != "region" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		p.regionMu.Lock()
		defer p.regionMu.Unlock()
	}
	p.mu.Lock()
	c := controller{client: p.client}
	p.mu.Unlock()
	if c.client == nil {
		w.WriteHeader(503)
		return
	}
	choices, err := c.regionOptions()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	if req.Method == http.MethodGet {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(choices)
		return
	}
	code := strings.TrimPrefix(req.URL.Path, "/region/")
	for _, r := range choices {
		if r.Code != code {
			continue
		}
		current, err := c.currentRegion()
		if err != nil {
			w.WriteHeader(503)
			return
		}
		if current.Code != code {
			if err = c.call(path(router), r.parent(), nil); err != nil {
				w.WriteHeader(503)
				return
			}
		}
		selected, err := c.currentRegion()
		if err != nil || selected.Code != code {
			w.WriteHeader(503)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.WriteHeader(http.StatusConflict)
}
