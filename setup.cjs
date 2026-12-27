#!/usr/bin/env node
// Only the bundled adapter runs here. Existing profile JS is compiled, never executed by Node.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const client = require('./client.cjs');
const {isDeepStrictEqual} = require('node:util');
const vm = require('node:vm');
const {createHash, randomUUID} = require('node:crypto');
const yaml = require('js-yaml');
const adapt = require('./macos/clash-verge/profile.js');

const APP = 'io.github.clash-verge-rev.clash-verge-rev';
const ROUTER = '🌐 监控地区';
const PARENT = '🇺🇸 美国节点', AUTO = '♻️ 美国自动故障转移', PROVIDER = 'US-OnDemand';
const digest = value => createHash('sha256').update(value).digest('hex');
const normalize = text => text.replace(/\r\n/g, '\n').trim();
// Normalized profile.js shipped through v1.1.1. Never replace a modified copy by hash.
const legacy = '754b2b09a9eaca5e028bed32ecd4d084a3a92b07cbf715dcca857d5989c84097';
// v1.2.0 独立脚本，保留托管脚本中的用户逻辑。
const singleRegion = 'fc5155363d832488894fe2a50f93ef4b591835d80e1b56c45af1c89fea0b224c';
const bundled = fs.readFileSync(require.resolve('./macos/clash-verge/profile.js'), 'utf8');
const marker = '// US-Monitor managed v1 ';
const begin = '// US-Monitor original begin\n', end = '\n// US-Monitor original end';
class SetupError extends Error {}
function check(ok, message) {
  if (!ok) throw new SetupError(message);
}

function defaultDir(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Application Support', APP);
  if (platform === 'win32' && env.APPDATA) return path.win32.join(env.APPDATA, APP);
  throw new SetupError('仅支持 macOS 与 Windows 标准目录。非标准目录请明确指定 --dir。');
}
function regular(file) {
  check(fs.lstatSync(file).isFile(), '配置文件不是普通文件，已停止。');
  return fs.readFileSync(file, 'utf8');
}
function readYaml(file) { return parseYaml(regular(file)); }
function parseYaml(raw) {
  try { return yaml.load(raw, {schema: yaml.JSON_SCHEMA}) || {}; }
  catch { throw new SetupError('本机 YAML 解析失败，请在本地检查格式。'); }
}
function directory(dir, create = false) {
  if (create && !fs.existsSync(dir)) fs.mkdirSync(dir, {mode: 0o700});
  check(fs.lstatSync(dir).isDirectory(), '配置目录或备份目录异常。');
  return dir;
}
function current(root, index = readYaml(path.join(root,'profiles.yaml')), uid = index.current) {
  const items = index.items || [];
  function lookup(uid, types) {
    const found = items.filter(i => uid && i.uid === uid);
    check(found.length === 1 && types.includes(found[0].type),
      '未找到唯一的当前订阅或独立扩展脚本。请在 Clash Verge Rev 中激活订阅并初始化其扩展脚本。');
    const item = found[0];
    check(typeof item.file === 'string' && !/[\\/:]/.test(item.file) && !['.', '..', ''].includes(item.file),
      '订阅文件名不在 profiles 目录内。');
    return item;
  }
  const profile = lookup(uid, ['remote', 'local']);
  const script = lookup(profile.option?.script, ['script']);
  const same = name => name?.toLowerCase() === script.file.toLowerCase();
  check(script.uid !== 'Script' && !same('Script.js') && /\.js$/i.test(script.file) &&
    !items.some(i => (i !== script && same(i.file)) || (i !== profile && i.option?.script === script.uid)),
    '扩展脚本由多个配置共用或属于全局，已停止。请先为当前订阅分配独立脚本。');
  const dir = directory(path.join(root, 'profiles'));
  const file = path.join(dir, script.file);
  return {file, source: path.join(dir, profile.file), text: regular(file),
    identity: digest(JSON.stringify([profile.uid, profile.file, script.uid, script.file]))};
}

function unpack(text) {
  if (text.startsWith(marker)) {
    const pos = text.indexOf('\n'), body = text.slice(pos + 1);
    check(digest(body) === text.slice(marker.length, pos), '托管脚本已被手动修改，未覆盖。');
    const a = body.indexOf(begin), b = body.indexOf(end);
    check(a >= 0 && b > a, '无法识别已安装的脚本结构。');
    return {kind:'managed', original:body.slice(a + begin.length, b),
      options:JSON.parse(body.slice(3, body.indexOf('\n')))};
  }
  const clean = normalize(text);
  if ([legacy,singleRegion].includes(digest(clean)) || clean === normalize(bundled)) return {kind:'upgrade', original:''};
  check(!text.includes(marker) && !text.includes(begin) && !text.includes(end) &&
    !text.includes(PROVIDER) && !text.includes(AUTO), '旧脚本含监控逻辑或冲突标记，未叠加第二套配置。');
  check(!clean || /\bfunction\s+main\s*\(|\b(?:const|let|var)\s+main\s*=/.test(text),
    '原脚本入口不是可识别的 main，未自动覆盖。');
  return {kind:clean ? 'compose' : 'empty', original:text};
}
function compose(original, options) {
  const settings = JSON.stringify(options).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const body = [
    '// ' + settings,
    adapt.toString(),
    'function main(config, profileName) {',
    '  const previous = (function () {',
    begin + original + end,
    original.trim() ? '    return main;' : '    return value => value;',
    '  })();',
    '  return usMonitor(previous(config, profileName), Object.assign({installed:true}, ' + settings + ')).config;',
    '}', ''
  ].join('\n');
  try { new vm.Script(body); }
  catch { throw new SetupError('扩展脚本合并后语法检查失败，未写入。'); }
  return marker + digest(body) + '\n' + body;
}

function plan(root, active, overrides) {
  const prior = unpack(active.text);
  const options = {...prior.options, ...overrides};
  const result = adapt(readYaml(active.source), options);
  check(!result.reason, result.reason);
  const next = compose(prior.original, options);
  const verge = path.join(root, 'verge.yaml');
  const settings = fs.existsSync(verge) ? readYaml(verge) : {};
  return {next, options, result, report:{
    regions:result.regions.map(r => ({code:r.code, label:r.label, nodes:r.names.length})),
    script:prior.kind, nodes:result.names.length, redirectedRules:result.changed,
    changed:next !== active.text,
    clientAutoDelay:typeof settings.enable_auto_delay_detection === 'boolean' ? settings.enable_auto_delay_detection : null,
    needsMultipleNodes:result.names.length < 2
  }};
}
function discover(root, overrides, profile) {
  const file = path.join(root,'profiles.yaml');
  check(fs.existsSync(file), '尚无本地订阅，请在 Clash Verge Rev 中导入含可识别地区节点的订阅。');
  const raw = regular(file);
  const index = parseYaml(raw);
  const profiles = (index.items || []).filter(i => ['remote','local'].includes(i.type) && typeof i.uid === 'string' && i.uid);
  const position = profiles.findIndex(i => i.uid === index.current) + 1;
  const token = item => digest(item.uid).slice(0,12);
  function candidate(item) {
    const active = current(root,index,item.uid);
    const planned = plan(root,active,overrides);
    const info = {profile:token(item), position:profiles.indexOf(item)+1, type:item.type,
      nodes:planned.report.nodes, redirectedRules:planned.report.redirectedRules};
    return {active, planned, info, uid:item.uid};
  }
  let selected;
  if (profile) {
    const matches = profiles.filter(i => token(i) === profile);
    check(matches.length === 1, '订阅编号无效或已变化，请重新 inspect。');
    selected = candidate(matches[0]);
  } else if (position) {
    try { selected = candidate(profiles[position-1]); }
    catch (error) {
      // 不因用户修改了扩展或主组歧义而擅自切换订阅。
      const unavailable = error instanceof SetupError && /^(未识别到可用地区节点|没有可直接读取的节点)/.test(error.message);
      if (!unavailable && error.code !== 'ENOENT') throw error;
    }
  }
  if (!selected) {
    const choices = [];
    for (const item of profiles) {
      if (item.uid === index.current) continue;
      try { choices.push(candidate(item)); }
      catch (error) {
        if (!(error instanceof SetupError) && error.code !== 'ENOENT') throw error;
      }
    }
    check(choices.length, '没有可自动配置的订阅。请在本机导入含可识别地区节点的订阅，或检查节点标记、主组和专属扩展。');
    check(choices.length === 1, '有多个合适的订阅，请用 --profile 指定编号：' + JSON.stringify(choices.map(c => c.info)));
    selected = choices[0];
  }
  const config = path.join(root,'config.yaml');
  const settings = fs.existsSync(config) ? regular(config) : '';
  const mode = (parseYaml(settings).mode ?? 'rule').toLowerCase();
  check(['rule','global','direct'].includes(mode), '无法识别客户端模式，请在本机检查配置。');
  const report = {...selected.planned.report, ...selected.info, currentPosition:position || null,
    willSwitchProfile:index.current !== selected.uid, mode, willSetRule:mode !== 'rule'};
  return {...selected,report,raw,settings};
}

// 仅替换客户端生成的顶层标量，保留其他字段、注释及换行。写入前核对完整结构。
function scalar(raw, key, value) {
  const expected = parseYaml(raw);
  expected[key] = value;
  const pattern = new RegExp('^' + key + ':[^\\r\\n#]*(#[^\\r\\n]*)?', 'm');
  const line = key + ': ' + JSON.stringify(value);
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  let result;
  if (pattern.test(raw)) result = raw.replace(pattern, (_,comment) => line + (comment ? ' ' + comment : ''));
  else if (raw.trimStart().startsWith('{')) result = JSON.stringify({...JSON.parse(raw), [key]:value});
  else result = raw + newline + line + newline;
  check(isDeepStrictEqual(parseYaml(result),expected), '无法安全更新客户端设置，请使用客户端界面。');
  return result;
}
function writeSetting(file, before, after) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp,after,{flag:'wx',mode:0o600});
  try {
    check(regular(file) === before, '客户端设置已变化，请重新预检。');
    fs.renameSync(tmp,file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function connect() {
  const socket = controlSocket();
  return (endpoint,target) => request(socket, endpoint, target);
}

async function probe(open) {
  try {
    const call = open();
    const config = await call('/configs');
    return {call,mode:config.mode?.toLowerCase()};
  } catch { return {}; }
}

async function inspectClient(report) {
  const {call,mode} = await probe(connect);
  let running = !!call;
  if (!running) {
    try { running = client.running(); } catch { running = null; }
  }
  return {...report,clientRunning:running,standardInstall:client.locations().some(file => fs.existsSync(file)),
    liveMode:['rule','global','direct'].includes(mode) ? mode : null,
    willSetRule:report.willSetRule || (!!call && mode !== 'rule')};
}

async function configure(root, selection, desktop = client) {
  const {active,planned,report,uid,raw,settings} = selection;
  const change = report.willSwitchProfile || report.willSetRule;
  const open = desktop.connect || connect;
  const liveCore = await probe(open);
  if (liveCore.call) {
    check(!change && liveCore.mode === 'rule', '客户端正在运行，请由 Agent 在客户端选择预检指定的订阅和规则模式，再执行 install。');
    return install(root,active,planned,liveCore.call);
  }
  check(desktop !== client || root === defaultDir(), '非标准配置目录请由 Agent 启动对应客户端并选择预检指定的订阅和规则模式。');
  const executable = desktop.locations().find(file => fs.existsSync(file));
  check(executable, '未找到标准位置的 Clash Verge Rev，请启动已安装的客户端。');
  check(!desktop.running(), '客户端已运行但控制接口未就绪，请检查本机服务模式。');
  const changes = [];
  if (report.willSwitchProfile) changes.push([path.join(root,'profiles.yaml'),raw,scalar(raw,'current',uid)]);
  if (report.willSetRule) changes.push([path.join(root,'config.yaml'),settings,scalar(settings,'mode','rule')]);
  const written = [];
  try {
    for (const entry of changes) {
      writeSetting(...entry);
      written.push(entry);
    }
    const target = current(root);
    check(target.identity === active.identity && target.text === active.text && savedRule(root),
      '启动前订阅、模式或扩展已变化，请重新预检。');
    await desktop.launch(executable);
    const call = await desktop.waitForCore(open);
    const live = current(root);
    check(live.identity === active.identity && live.text === active.text, '客户端启动期间订阅或扩展发生变化，请重新预检。');
    const refreshed = plan(root,live,planned.options);
    return {...await install(root,live,refreshed,call), started:true,
      switchedProfile:report.willSwitchProfile, setRule:report.willSetRule};
  } catch (error) {
    if (written.length) {
      try {
        if (desktop.running()) throw new Error();
        for (const [file,before,after] of written.reverse()) writeSetting(file,after,before);
      } catch {
        const reason = error instanceof SetupError ? error.message : '启动或验证失败。';
        throw new SetupError(reason + '客户端仍运行或配置已变动，未强制回写。请在客户端核对并恢复预检时的订阅和模式。');
      }
    }
    if (error instanceof SetupError) throw error;
    throw new SetupError('启动或验证失败，请检查 Clash Verge Rev 服务模式和本机控制接口。');
  }
}

function backups(root, create) {
  const monitor = directory(path.join(root, 'us-monitor'), create);
  return directory(path.join(monitor, 'setup-backups'), create);
}
function replace(root, active, value) {
  const tmp = active.file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, value, {flag:'wx', mode:0o600});
  try {
    const live = current(root);
    check(active.identity === live.identity && active.text === live.text, '订阅或扩展已变化，请重新检查。');
    fs.renameSync(tmp, active.file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
function apply(root, active, planned) {
  if (planned.next === active.text) return planned.report;
  const id = randomUUID();
  const dir = directory(path.join(backups(root, true), id), true);
  const meta = {identity:active.identity, before:digest(active.text), after:digest(planned.next)};
  fs.writeFileSync(path.join(dir,'original.js'),active.text,{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(meta),{flag:'wx',mode:0o600});
  replace(root, active, planned.next);
  return {...planned.report, backup:id, reloadRequired:true};
}
function restore(root, active, id) {
  check(/^[a-f0-9-]{36}$/.test(id || ''), 'restore 需要 --backup 和本次返回的备份编号。');
  const dir = directory(path.join(backups(root, false), id));
  const meta = JSON.parse(regular(path.join(dir,'manifest.json')));
  const original = regular(path.join(dir,'original.js'));
  check(meta.identity === active.identity && meta.after === digest(active.text) && meta.before === digest(original),
    '备份不属于当前订阅、文件已变动或已恢复，未覆盖。');
  replace(root, active, original);
  return {restored:true, reloadRequired:true};
}

function controlSocket() {
  if (process.platform === 'darwin') {
    const socket = '/var/run/clash-verge-service/users/' + process.getuid() + '/verge-mihomo.sock';
    const stat = fs.lstatSync(socket);
    check(stat.isSocket() && stat.uid === process.getuid(), '服务模式接口与当前用户不匹配。');
    return socket;
  }
  check(process.platform === 'win32', '仅支持在 macOS 和 Windows 上确认运行状态。');
  const base = '\\\\.\\pipe\\';
  const pipes = fs.readdirSync(base).filter(n => /^verge-mihomo(?:-|$)/.test(n));
  check(pipes.length === 1, '找不到唯一的 Clash Verge Rev 管道。');
  return base + pipes[0];
}
function request(socketPath, endpoint, target) {
  return new Promise((resolve,reject) => {
    const req = http.request({socketPath, path:endpoint, agent:false, method:target?'PUT':'GET',
      headers:{'Content-Type':'application/json'}}, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        if (target && res.statusCode === 204) return resolve();
        if (!target && res.statusCode === 200) {
          try { return resolve(JSON.parse(text)); } catch {}
        }
        reject(new SetupError('本机控制接口未返回预期结果，请核对服务模式及配置重载状态。'));
      });
    });
    req.setTimeout(6000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(target ? JSON.stringify(endpoint === '/configs' ? {path:target} : {name:target}) : undefined);
  });
}
async function verify(planned, call, select = false) {
  const proxy = name => '/proxies/' + encodeURIComponent(name);
  const config = await call('/configs');
  check(config.mode?.toLowerCase() === 'rule', '当前内核不是规则模式，未更改模式。');
  const router = await call(proxy(ROUTER));
  const region = planned.result.regions.find(r => r.parent === router.now);
  check(router.type === 'Selector' && region && planned.result.regions.every(r=>router.all.includes(r.parent)),
    '当前地区没有可用节点或地区配置已变化，请在监控页选择可用地区。');
  const {parent:selectorName,auto:autoName,provider:providerName,names} = region;
  const parent = await call(proxy(selectorName));
  const auto = await call(proxy(autoName));
  const provider = await call('/providers/proxies/' + providerName);
  const rules = await call('/rules');
  const matches = list => Array.isArray(list) && names.length === list.length &&
    names.every((name,i) => list[i] === name);
  check(parent.type === 'Selector' && parent.all?.[0] === autoName && matches(parent.all.slice(1)) &&
    auto.type === 'Fallback' && auto.testUrl === 'https://www.gstatic.com/generate_204' &&
    names.includes(auto.now) && matches(auto.all) && matches(provider.proxies?.map(p => p.name)),
    '运行中的组或节点与预检不一致，请检查扩展顺序并重新激活该订阅。');
  const redirected = rules.rules.filter(r => r.proxy === ROUTER).length;
  check(redirected > 0 && !rules.rules.some(r => r.proxy === planned.result.group),
    '分流规则尚未生效或有其他扩展覆盖了目标，请核对当前订阅。');
  if (select && parent.now !== autoName) await call(proxy(selectorName), autoName);
  check((select ? await call(proxy(selectorName)) : parent).now === autoName, '当前地区已手动选点，未自动接管。');
  return {verified:true, region:region.code, nodes:names.length, needsMultipleNodes:names.length < 2, redirectedRules:redirected,
    unifiedDelay:config['unified-delay'] ?? null, clientAutoDelay:planned.report.clientAutoDelay};
}

function savedRule(root) {
  const file = path.join(root,'config.yaml');
  return !fs.existsSync(file) || (readYaml(file).mode ?? 'rule').toLowerCase() === 'rule';
}

// The GUI owns clash-verge.yaml. Load an adapted copy, leaving the generated file intact.
async function activate(root, active, planned, call) {
  const source = path.join(root, 'clash-verge.yaml');
  const raw = regular(source);
  const runtime = parseYaml(raw);
  const currentConfig = await call('/configs');
  check(savedRule(root) && currentConfig.mode?.toLowerCase() === 'rule' &&
    currentConfig['mixed-port'] === runtime['mixed-port'], '运行模式或端口不一致，请通过客户端重新激活订阅。');
  const groups = await call('/proxies');
  if (groups.proxies[ROUTER]) return verify(planned,call);
  const legacyGroup = groups.proxies[PARENT];
  if (legacyGroup) {
    check(legacyGroup.type === 'Selector' && legacyGroup.now === AUTO &&
      groups.proxies[AUTO]?.type === 'Fallback' && planned.result.regions.some(r => r.code === 'US'),
      '旧版美国组处于手动模式或配置不匹配，未自动接管。');
  }
  const rules = await call('/rules');
  const ruleTargets = runtime.rules.map(rule => {
    const parts = rule.split(',').map(t => t.trim());
    return parts[parts.length - (parts.at(-1).toLowerCase() === 'no-resolve' ? 2 : 1)];
  });
  check(rules.rules.length === ruleTargets.length && rules.rules.every((r,i) => r.proxy === ruleTargets[i]),
    '客户端文件与内核的分流规则不一致，请通过客户端重新激活订阅。');
  // GUI 切换模式只更新 config.yaml 和内核，生成文件仍可能保存旧模式。
  const restoreData = runtime.mode?.toLowerCase() === 'rule' ? null : JSON.stringify({...runtime,mode:'rule'});
  runtime.mode = 'rule';
  // 旧版已生成的配置只含美国组，先在临时副本中还原原主组，再交给新扩展。
  if (legacyGroup && runtime['proxy-groups'].some(g => g.name === PARENT)) {
    const old = runtime['proxy-groups'].find(g=>g.name===AUTO);
    check(old?.type === 'fallback' && old.use?.[0] === PROVIDER &&
      runtime['proxy-providers']?.[PROVIDER]?.type === 'inline', '旧版组结构不匹配，已停止。');
    runtime['proxy-groups'] = runtime['proxy-groups'].filter(g => ![PARENT,AUTO].includes(g.name));
    delete runtime['proxy-providers'][PROVIDER];
    runtime.rules = runtime.rules.map(rule => {
      const parts = rule.split(',');
      const i = parts.length - (parts.at(-1).trim().toLowerCase()==='no-resolve'?2:1);
      if (parts[i]?.trim() === PARENT) parts[i] = planned.result.group;
      return parts.join(',');
    });
  }
  const preview = adapt(runtime,planned.options);
  check(!preview.reason && preview.group === planned.result.group && groups.proxies[preview.group] &&
    isDeepStrictEqual(preview.regions.map(r=>[r.code,r.names]),planned.result.regions.map(r=>[r.code,r.names])),
    '生成配置与当前订阅预检不一致，请通过客户端重新激活订阅。');
  const assertCurrent = () => {
    const live = current(root);
    check(live.identity === active.identity && live.text === active.text && regular(source) === raw,
      '应用期间配置已变动，已停止，请检查客户端。');
  };
  const temp = path.join(root,'us-monitor-' + randomUUID() + '.yaml');
  assertCurrent();
  const data = JSON.stringify(runtime);
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try { fs.writeFileSync(fd,data); } finally { fs.closeSync(fd); }
    try {
      await call('/configs',temp);
      const state = await verify(planned,call);
      const previous = groups.proxies[AUTO]?.now;
      if (legacyGroup && previous && state.region === 'US' &&
          planned.result.regions.find(r=>r.code==='US').names.includes(previous)) {
        const endpoint = '/proxies/' + encodeURIComponent(AUTO);
        if ((await call(endpoint)).now !== previous) {
          await call(endpoint,previous);
          check((await call(endpoint)).now === previous, '未能保留原节点。');
        }
      }
      return {...state, activated:true};
    } catch (error) {
      assertCurrent();
      try {
        if (restoreData) fs.writeFileSync(temp,restoreData);
        await call('/configs',restoreData ? temp : source);
      }
      catch { throw new SetupError('内核重载未确认，请在客户端重新激活原订阅并核对状态。'); }
      throw error;
    }
  } finally {
    fs.unlinkSync(temp);
  }
}

async function install(root, active, planned, call) {
  check(savedRule(root), '客户端未保存规则模式。');
  const applied = apply(root,active,planned);
  try {
    const saved = current(root);
    check(saved.identity === active.identity && saved.text === planned.next, '当前订阅或扩展发生变化。');
    const state = await activate(root,saved,planned,call);
    return {...applied,...state,reloadRequired:false};
  } catch (error) {
    if (applied.backup) {
      try { restore(root,current(root),applied.backup); }
      catch { throw new SetupError('自动恢复未完成，请核对本机备份 ' + applied.backup); }
    }
    throw error;
  }
}

async function run(args) {
  const [action = 'inspect', ...flags] = args;
  check(['inspect','install','apply','restore','activate','verify','select'].includes(action),
    '用法: node setup.cjs inspect|install|apply|activate|verify|select|restore [--profile 编号] [--dir 目录] [--group 分组] [--keyword 节点标记] [--backup 编号]');
  const opts = {};
  for (let i=0;i<flags.length;i+=2) {
    check(['--profile','--dir','--group','--keyword','--backup'].includes(flags[i]) && flags[i+1]?.trim(),
      '参数错误，请核对选项和值。');
    opts[flags[i].slice(2)] = flags[i+1];
  }
  const {dir, backup, profile, ...overrides} = opts;
  check(!backup || action === 'restore', '--backup 仅用于 restore。');
  check(!profile || ['inspect','install','verify'].includes(action), '--profile 仅用于 inspect、install 和 verify。');
  const root = dir ? path.resolve(dir) : defaultDir();
  check(fs.existsSync(root), '没有找到 Clash Verge Rev 数据目录，请确认客户端已安装并在本机导入订阅。');
  directory(root);
  if (action === 'inspect' || action === 'install') {
    const selection = discover(root,overrides,profile);
    if (action === 'inspect') return dir ? selection.report : inspectClient(selection.report);
    return configure(root,selection);
  }
  const index = readYaml(path.join(root,'profiles.yaml'));
  if (action === 'verify') {
    check(!profile || (index.current && digest(index.current).slice(0,12) === profile), '当前订阅与预检指定的订阅不同。');
    check(savedRule(root), '客户端未保存规则模式。');
  }
  const active = current(root,index);
  if (action === 'restore') return restore(root, active, backup);
  const planned = plan(root, active, overrides);
  if (action === 'apply') return apply(root, active, planned);
  check(!planned.report.changed || (action === 'verify' && planned.report.script === 'upgrade'),
    '请先应用脚本并重新激活当前订阅。');
  const call = connect();
  if (action === 'activate') return activate(root,active,planned,call);
  return verify(planned, call, action === 'select');
}

module.exports = {discover, configure, defaultDir, run, verify, request, current, plan, activate, install};
if (require.main === module) {
  run(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(error => {
    // YAML 错误、网络响应和原脚本可能含密钥，禁止输出原文或堆栈。
    console.error(error instanceof SetupError ? error.message :
      '本机配置或控制接口读取失败，请核对安装目录、文件权限和运行状态。');
    process.exitCode = 1;
  });
}
