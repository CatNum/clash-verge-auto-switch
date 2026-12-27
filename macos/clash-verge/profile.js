// 订阅更新时重新识别节点。地区组名称由 macOS / Windows 监控程序共同使用。
function usMonitor(config, options) {
  const router = "🌐 监控地区";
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
  if (groups.concat(proxies).some(p => p.name === router)) return skip("监控地区组已存在，未覆盖。");
  if (!proxies.length && !options.installed) return skip("没有可直接读取的节点。仅远程或文件 provider 的订阅不自动改写。");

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
  // 两个地区同时命中的中转节点不参与自动选择，避免误分出口。
  const regions = [
    ["US","🇺🇸 美国",us],
    ["SG","🇸🇬 新加坡",/🇸🇬|新加坡|狮城|獅城|(?:^|[^a-z])(?:sg|sgp|singapore)(?![a-z])/i],
    ["GB","🇬🇧 英国",/🇬🇧|英国|英國|伦敦|倫敦|曼彻斯特|(?:^|[^a-z])(?:uk|gb|gbr|united[ _-]*kingdom|britain|england|london|manchester)(?![a-z])/i],
    ["JP","🇯🇵 日本",/🇯🇵|日本|东京|東京|大阪|(?:^|[^a-z])(?:jp|jpn|japan|tokyo|osaka)(?![a-z])/i],
    ["HK","🇭🇰 香港",/🇭🇰|香港|(?:^|[^a-z])(?:hk|hkg|hong[ _-]*kong)(?![a-z])/i],
    ["TW","🇹🇼 台湾",/🇹🇼|台湾|台灣|臺灣|台北|臺北|(?:^|[^a-z])(?:tw|twn|taiwan|taipei)(?![a-z])/i],
    ["KR","🇰🇷 韩国",/🇰🇷|韩国|韓國|首尔|首爾|(?:^|[^a-z])(?:kr|kor|korea|seoul)(?![a-z])/i],
    ["CA","🇨🇦 加拿大",/🇨🇦|加拿大|多伦多|多倫多|温哥华|溫哥華|(?:^|[^a-z])(?:canada|toronto|vancouver)(?![a-z])/i],
    ["AU","🇦🇺 澳大利亚",/🇦🇺|澳大利[亚亞]|澳洲|悉尼|墨尔本|(?:^|[^a-z])(?:au|australia|sydney|melbourne)(?![a-z])/i],
    ["DE","🇩🇪 德国",/🇩🇪|德国|德國|法兰克福|法蘭克福|(?:^|[^a-z])(?:de|germany|frankfurt)(?![a-z])/i],
    ["FR","🇫🇷 法国",/🇫🇷|法国|法國|巴黎|(?:^|[^a-z])(?:fr|france|paris)(?![a-z])/i],
    ["NL","🇳🇱 荷兰",/🇳🇱|荷兰|荷蘭|阿姆斯特丹|(?:^|[^a-z])(?:nl|netherlands|amsterdam)(?![a-z])/i]
  ].map(([code,label,match]) => ({
    code, label, match, parent:label+"节点", auto:"♻️ "+label.split(" ")[1]+"自动故障转移",
    provider:code+"-OnDemand", nodes:[]
  }));
  const seen = new Set();
  for (const p of proxies) {
    const n = p.name;
    if (!n || /^(direct|reject|pass)$/i.test(p.type) || /不限流量|剩余流量|到期时间/.test(n) || rate(n) === 0.5) continue;
    const matches = regions.filter(r => r.code === "US" && options.keyword ?
      n.toLowerCase().includes(options.keyword.toLowerCase()) : r.match.test(n));
    if (matches.length !== 1) continue;
    if (seen.has(n)) return skip("匹配到重名节点，无法确认节点身份。");
    seen.add(n);
    matches[0].nodes.push(p);
  }
  const present = regions.filter(r => r.nodes.length);
  if (!present.length && !options.installed) return skip("未识别到可用地区节点，请核对订阅。");
  const occupied = new Set(groups.concat(proxies).map(p => p.name));
  const added = [], missing = [];
  for (const r of regions) {
    if (occupied.has(r.parent) || occupied.has(r.auto) || Object.prototype.hasOwnProperty.call(providers,r.provider))
      return skip("监控组或节点提供者名称冲突，未覆盖。");
    if (!r.nodes.length) {
      // 订阅刷新后仍保留原地区的选择。没有节点时阻止出站，不能默认回到美国。
      missing.push({name:r.parent, type:"select", proxies:["REJECT"], hidden:true});
      continue;
    }
    r.nodes.sort((a,b) => rate(a.name) - rate(b.name));
    r.names = r.nodes.map(p => p.name);
    added.push({name:r.parent, type:"select", proxies:[r.auto, ...r.names]},
      {name:r.auto, type:"fallback", interval:0, timeout:3000, "max-failed-times":2, use:[r.provider]});
  }
  let changed = 0;
  const rewritten = rules.map(rule => {
    if (target(rule) !== group) return rule;
    changed++;
    const fields = rule.split(",");
    fields[fields.length - (fields[fields.length - 1].trim().toLowerCase() === "no-resolve" ? 2 : 1)] = router;
    return fields.join(",");
  });
  for (const r of present) {
    providers[r.provider] = {
      type:"inline", payload:r.nodes,
      "health-check":{enable:false, interval:0, timeout:3000, url:"https://www.gstatic.com/generate_204"}
    };
  }
  config["proxy-providers"] = providers;
  config.profile = {...config.profile, "store-selected":true};
  const order = present.map(r => r.parent).concat(missing.map(g => g.name));
  groups.splice(groups.findIndex(g => g.name === group) + 1, 0, ...added, ...missing,
    {name:router, type:"select", proxies:order, hidden:true});
  config.rules = rewritten;
  return {config, names:present.length ? present[0].names : [], group, changed, regions:present, router};
}

function main(config, profileName) {
  return usMonitor(config, {}).config;
}

if (typeof module !== "undefined") module.exports = usMonitor;
