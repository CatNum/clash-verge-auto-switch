// 订阅更新时重新识别节点。三个内部名称由 macOS / Windows 监控程序共同使用。
function usMonitor(config, options) {
  const parent = "🇺🇸 美国节点";
  const auto = "♻️ 美国自动故障转移";
  const provider = "US-OnDemand";
  const groups = config["proxy-groups"] || [];
  const providers = config["proxy-providers"] || {};
  const rules = config.rules || [];
  const skip = reason => ({ config, reason });
  const proxies = (config.proxies || []).slice();
  for (const key of Object.keys(providers)) {
    const item = providers[key];
    if (item.type === "inline" && Array.isArray(item.payload) && !item.override &&
        !item.filter && !item["exclude-filter"] && !item["exclude-type"]) {
      for (const node of item.payload) proxies.push(node);
    }
  }
  if (Object.prototype.hasOwnProperty.call(providers, provider) ||
      groups.concat(proxies).some(p => p.name === parent || p.name === auto)) {
    return skip("内部组名或 US-OnDemand 已存在，未覆盖。");
  }
  if (!proxies.length) return skip("没有可直接读取的节点。仅远程或文件 provider 的订阅不自动改写。");

  // 只匹配规则末尾的策略字段，保留 no-resolve 和其他规则内容。
  function target(rule) {
    const parts = rule.split(",");
    const index = parts.length - (parts[parts.length - 1].trim().toLowerCase() === "no-resolve" ? 2 : 1);
    return index > 0 ? parts[index].trim() : "";
  }
  const targets = new Set(rules.map(target));
  const candidates = groups.filter(g => targets.has(g.name) &&
    ["select", "url-test", "fallback", "load-balance"].includes(g.type) &&
    !/^(DIRECT|REJECT.*|PASS|GLOBAL)$/i.test(g.name));
  let group = options.group;
  if (!group) {
    const last = rules.find(rule => /^\s*(MATCH|FINAL)\s*,/i.test(rule));
    const common = candidates.filter(g => /^(节点选择|節點選擇|代理选择|代理選擇|代理|手动选择|手動選擇|proxy|proxies|proxyselect|selectproxy|节点切换|全球代理)$/i
      .test(g.name.replace(/^[^a-zA-Z\u4e00-\u9fff]+/, "").replace(/[\s_-]/g, "")));
    const finalGroup = last && candidates.find(g => g.name === target(last));
    if (common.length === 1) group = common[0].name;
    else if (finalGroup && (!common.length || common.includes(finalGroup))) group = finalGroup.name;
  }
  if (!group || candidates.filter(g => g.name === group).length !== 1) {
    return skip("没有唯一的主代理组。请用 --group 指定现有规则引用的代理组。");
  }

  function rate(n) {
    const m = n.match(/(\d+(?:\.\d+)?)\s*倍率/);
    return m ? Number(m[1]) : 1;
  }
  const us = /🇺🇸|美国|美國|美西|美东|美東|洛杉矶|洛杉磯|旧金山|舊金山|纽约|紐約|西雅图|西雅圖|圣何塞|聖荷西|(?:^|[^a-z])(?:usa?|united[ _-]*states|los angeles|san francisco|new york|seattle|san jose)(?![a-z])/i;
  const nodes = [], seen = new Set();
  for (const p of proxies) {
    const n = p.name;
    if (!n || /^(direct|reject|pass)$/i.test(p.type) || /不限流量|剩余流量|到期时间/.test(n) || rate(n) === 0.5) continue;
    if (options.keyword ? !n.toLowerCase().includes(options.keyword.toLowerCase()) : !us.test(n)) continue;
    if (seen.has(n)) return skip("匹配到重名节点，无法确认节点身份。");
    seen.add(n);
    nodes.push(p);
  }
  if (!nodes.length) return skip("未识别到可用美国节点，请核对订阅或用 --keyword 指定节点标记。");
  nodes.sort((a,b) => rate(a.name) - rate(b.name));
  const names = nodes.map(p => p.name);
  let changed = 0;
  const rewritten = rules.map(rule => {
    if (target(rule) !== group) return rule;
    changed++;
    const fields = rule.split(",");
    fields[fields.length - (fields[fields.length - 1].trim().toLowerCase() === "no-resolve" ? 2 : 1)] = parent;
    return fields.join(",");
  });
  providers[provider] = {
    type: "inline", payload: nodes,
    "health-check": {enable: false, interval: 0, timeout: 3000, url: "https://www.gstatic.com/generate_204"}
  };
  config["proxy-providers"] = providers;
  groups.splice(groups.findIndex(g => g.name === group) + 1, 0,
    {name: parent, type: "select", proxies: [auto, ...names]},
    {name: auto, type: "fallback", interval: 0, timeout: 3000, "max-failed-times": 2, use: [provider]});
  config.rules = rewritten;
  return {config, names, group, changed};
}

function main(config, profileName) {
  return usMonitor(config, {}).config;
}

if (typeof module !== "undefined") module.exports = usMonitor;
