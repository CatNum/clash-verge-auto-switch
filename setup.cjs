#!/usr/bin/env node
// Only the bundled adapter runs here. Existing profile JS is compiled, never executed by Node.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const vm = require('node:vm');
const {createHash, randomUUID} = require('node:crypto');
const yaml = require('js-yaml');
const adapt = require('./macos/clash-verge/profile.js');

const APP = 'io.github.clash-verge-rev.clash-verge-rev';
const PARENT = '🇺🇸 美国节点', AUTO = '♻️ 美国自动故障转移', PROVIDER = 'US-OnDemand';
const digest = value => createHash('sha256').update(value).digest('hex');
const normalize = text => text.replace(/\r\n/g, '\n').trim();
// Normalized profile.js shipped through v1.1.1. Never replace a modified copy by hash.
const legacy = '754b2b09a9eaca5e028bed32ecd4d084a3a92b07cbf715dcca857d5989c84097';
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
function current(root) {
  const index = readYaml(path.join(root, 'profiles.yaml'));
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
  const profile = lookup(index.current, ['remote', 'local']);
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
  if (digest(clean) === legacy || clean === normalize(bundled)) return {kind:'upgrade', original:''};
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
    '  return usMonitor(previous(config, profileName), ' + settings + ').config;',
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
    script:prior.kind, nodes:result.names.length, redirectedRules:result.changed,
    changed:next !== active.text,
    clientAutoDelay:typeof settings.enable_auto_delay_detection === 'boolean' ? settings.enable_auto_delay_detection : null,
    needsMultipleNodes:result.names.length < 2
  }};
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
  const parent = await call(proxy(PARENT));
  const auto = await call(proxy(AUTO));
  const provider = await call('/providers/proxies/' + PROVIDER);
  const rules = await call('/rules');
  const names = planned.result.names;
  const matches = list => Array.isArray(list) && names.length === list.length &&
    names.every((name,i) => list[i] === name);
  check(parent.type === 'Selector' && parent.all?.[0] === AUTO && matches(parent.all.slice(1)) &&
    auto.type === 'Fallback' && auto.testUrl === 'https://www.gstatic.com/generate_204' &&
    names.includes(auto.now) && matches(auto.all) && matches(provider.proxies?.map(p => p.name)),
    '运行中的组或节点与预检不一致，请检查扩展顺序并重新激活该订阅。');
  const redirected = rules.rules.filter(r => r.proxy === PARENT).length;
  check(redirected > 0 && !rules.rules.some(r => r.proxy === planned.result.group),
    '分流规则尚未生效或有其他扩展覆盖了目标，请核对当前订阅。');
  if (select && parent.now !== AUTO) await call(proxy(PARENT), AUTO);
  check((select ? await call(proxy(PARENT)) : parent).now === AUTO, '美国节点组当前为手动选择，未自动接管。');
  return {verified:true, nodes:names.length, redirectedRules:redirected,
    unifiedDelay:config['unified-delay'] ?? null, clientAutoDelay:planned.report.clientAutoDelay};
}

// The GUI owns clash-verge.yaml. Load an adapted copy, leaving the generated file intact.
async function activate(root, active, planned, call) {
  const source = path.join(root, 'clash-verge.yaml');
  const raw = regular(source);
  const runtime = parseYaml(raw);
  const currentConfig = await call('/configs');
  check(currentConfig.mode?.toLowerCase() === 'rule' && runtime.mode?.toLowerCase() === 'rule' &&
    currentConfig['mixed-port'] === runtime['mixed-port'], '运行模式或端口不一致，请通过客户端重新激活订阅。');
  const groups = await call('/proxies');
  if (groups.proxies[PARENT]) return verify(planned,call);
  const rules = await call('/rules');
  const ruleTargets = runtime.rules.map(rule => {
    const parts = rule.split(',').map(t => t.trim());
    return parts[parts.length - (parts.at(-1).toLowerCase() === 'no-resolve' ? 2 : 1)];
  });
  check(rules.rules.length === ruleTargets.length && rules.rules.every((r,i) => r.proxy === ruleTargets[i]),
    '客户端文件与内核的分流规则不一致，请通过客户端重新激活订阅。');
  const preview = adapt(runtime,planned.options);
  check(!preview.reason && preview.group === planned.result.group && groups.proxies[preview.group] &&
    JSON.stringify(preview.names) === JSON.stringify(planned.result.names),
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
      return {...state, activated:true};
    } catch (error) {
      assertCurrent();
      try { await call('/configs',source); }
      catch { throw new SetupError('内核重载未确认，请在客户端重新激活原订阅并核对状态。'); }
      throw error;
    }
  } finally {
    fs.unlinkSync(temp);
  }
}

async function install(root, active, planned, call) {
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
    '用法: node setup.cjs inspect|install|apply|activate|verify|select|restore [--dir 目录] [--group 分组] [--keyword 节点标记] [--backup 编号]');
  const opts = {};
  for (let i=0;i<flags.length;i+=2) {
    check(['--dir','--group','--keyword','--backup'].includes(flags[i]) && flags[i+1]?.trim(),
      '参数错误，请核对选项和值。');
    opts[flags[i].slice(2)] = flags[i+1];
  }
  const {dir, backup, ...overrides} = opts;
  check(!backup || action === 'restore', '--backup 仅用于 restore。');
  const root = directory(dir ? path.resolve(dir) : defaultDir());
  const active = current(root);
  if (action === 'restore') return restore(root, active, backup);
  const planned = plan(root, active, overrides);
  if (action === 'inspect') return planned.report;
  if (action === 'apply') return apply(root, active, planned);
  check(action === 'install' || !planned.report.changed || (action === 'verify' && planned.report.script === 'upgrade'),
    '请先应用脚本并重新激活当前订阅。');
  const socket = controlSocket();
  const call = (endpoint,target) => request(socket, endpoint, target);
  if (action === 'install') return install(root,active,planned,call);
  if (action === 'activate') return activate(root,active,planned,call);
  return verify(planned, call, action === 'select');
}

module.exports = {defaultDir, run, verify, request, current, plan, activate, install};
if (require.main === module) {
  run(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(error => {
    // YAML 错误、网络响应和原脚本可能含密钥，禁止输出原文或堆栈。
    console.error(error instanceof SetupError ? error.message :
      '本机配置或控制接口读取失败，请核对安装目录、文件权限和运行状态。');
    process.exitCode = 1;
  });
}
