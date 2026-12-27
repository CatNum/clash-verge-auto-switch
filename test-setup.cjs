// 只使用临时、虚构的本机订阅，绝不运行用户的扩展脚本。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const {run, defaultDir, verify} = require('./setup.cjs');
const adapt = require('./macos/clash-verge/profile.js');

function fixture(t, script = 'function main(c, name) { c.local = name; return c; }') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'us-monitor-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const dir = path.join(root,'profiles');
  fs.mkdirSync(dir);
  const index = {current:'active',items:[
    {uid:'Script',type:'script',file:'Script.js'},
    {uid:'other',type:'remote',file:'other.yaml',option:{script:'otherJS'}},
    {uid:'active',type:'local',file:'mine.yaml',option:{script:'mineJS'}},
    {uid:'mineJS',type:'script',file:'active.js'}
  ]};
  const file = path.join(dir,'active.js');
  const source = path.join(dir,'mine.yaml');
  const manifest = path.join(root,'profiles.yaml');
  fs.writeFileSync(file,script);
  fs.writeFileSync(manifest,JSON.stringify(index));
  fs.writeFileSync(source,`proxies:
  - {name: US01, type: http, server: 127.0.0.1, port: 1234}
  - {name: "美国 02", type: http, server: 127.0.0.1, port: 1235}
proxy-groups:
  - {name: Custom, type: select, proxies: [US01]}
rules:
  - MATCH,Custom
`);
  return {root,file,source,manifest,index,script,action:(command,...args)=>run([command,'--dir',root,...args])};
}
test('标准目录与用户路径',()=>{
  assert.match(defaultDir('darwin','/tmp/a b'),/^\/tmp\/a b\/Library\/Application Support\/io.github/);
  assert.ok(defaultDir('win32','',{APPDATA:'D:\\配置'}).startsWith('D:\\配置\\io.github'));
});
test('只读预检、保留脚本、重复安装、订阅刷新、按编号回滚',async t=>{
  const {action,file,script,source,manifest}=fixture(t);
  const before=[source,manifest].map(f=>fs.readFileSync(f,'utf8'));
  const report=await action('inspect');
  assert.equal(report.nodes,2);
  assert.equal(report.redirectedRules,1);
  assert.equal(fs.readFileSync(file,'utf8'),script);
  const applied=await action('apply');
  const merged=fs.readFileSync(file,'utf8');
  assert.equal((await action('apply')).changed,false);
  assert.equal(fs.readFileSync(file,'utf8'),merged);
  const main=vm.runInNewContext(merged+'\nmain');
  const refreshed=main({proxies:[{name:'USA 88'}], 'proxy-groups':[{name:'New',type:'select'}],
    rules:['MATCH,New']},'demo');
  assert.equal(refreshed.local,'demo');
  assert.equal(refreshed['proxy-providers']['US-OnDemand'].payload[0].name,'USA 88');
  assert.deepEqual(before,[source,manifest].map(f=>fs.readFileSync(f,'utf8')));
  await action('restore','--backup',applied.backup);
  assert.equal(fs.readFileSync(file,'utf8'),script);
});
test('指定主分组与自定义标记可持久化，手工修改后不覆盖',async t=>{
  const {action,file,source}=fixture(t,'');
  fs.writeFileSync(source,fs.readFileSync(source,'utf8').replaceAll('US01','sfo-01'));
  const args=['--keyword','SFO','--group','Custom'];
  const first=await action('apply',...args);
  assert.equal(first.nodes,1);
  assert.equal((await action('inspect')).changed,false);
  fs.appendFileSync(file,'// custom');
  await assert.rejects(action('restore','--backup',first.backup),/未覆盖/);
  await assert.rejects(action('apply'),/手动修改/);
});
test('不执行本机脚本，不泄漏订阅内容，不允许写入全局或共享脚本',async t=>{
  const {action,index,manifest,file,script,source}=fixture(t,'throw Error("private"); function main(c){return c;}');
  assert.equal((await action('inspect')).script,'compose');
  index.items[1].option.script='mineJS';
  fs.writeFileSync(manifest,JSON.stringify(index));
  await assert.rejects(action('apply'),/共用/);
  index.items[1].option.script='otherJS';
  index.items[3].file='../active.js';
  fs.writeFileSync(manifest,JSON.stringify(index));
  await assert.rejects(action('apply'),/目录/);
  index.items[3].file='active.js';
  fs.writeFileSync(manifest,JSON.stringify(index));
  fs.writeFileSync(source,'proxies: [secret-private');
  await assert.rejects(action('apply'),e=>/YAML/.test(e.message)&&!e.message.includes('secret'));
  assert.equal(fs.readFileSync(file,'utf8'),script);
});
test('运行态校验仅在明确 select 时切换本项目父组',async()=>{
  const names=['US 1','美国02'], parent='🇺🇸 美国节点', auto='♻️ 美国自动故障转移';
  const plan={result:{names,group:'Proxy',regions:[{names,parent,auto,code:'US',provider:'US-OnDemand'}]},report:{}};
  const state={
    '/configs':{mode:'rule'},
    ['/proxies/'+encodeURIComponent('🌐 监控地区')]:{type:'Selector',all:[parent],now:parent},
    ['/proxies/'+encodeURIComponent(parent)]:{type:'Selector',all:[auto,...names],now:names[0]},
    ['/proxies/'+encodeURIComponent(auto)]:{type:'Fallback',all:names,now:names[0],testUrl:'https://www.gstatic.com/generate_204'},
    '/providers/proxies/US-OnDemand':{proxies:names.map(name=>({name}))},
    '/rules':{rules:[{proxy:'🌐 监控地区'}]}
  };
  const writes=[];
  async function call(url,target) {
    if (target) { writes.push([url,target]);state[url].now=target; }
    return state[url];
  }
  await assert.rejects(verify(plan,call),/手动/);
  assert.equal(writes.length,0);
  assert.ok((await verify(plan,call,true)).verified);
  assert.deepEqual(writes,[['/proxies/'+encodeURIComponent(parent),auto]]);
  state['/rules'].rules=[{proxy:'DIRECT'}];
  await assert.rejects(verify(plan,call,true),/分流/);
  assert.equal(writes.length,1);
});
test('缺少节点、冲突、选组不明时不改变配置',()=>{
  const make=()=>({proxies:[{name:'US01'}],'proxy-groups':[{name:'A',type:'select'},{name:'B',type:'select'}],
    rules:['DOMAIN,test.invalid,A','MATCH,DIRECT']});
  for (const patch of [{},{proxies:[{name:'other'}],rules:['MATCH,A']},
    {'proxy-providers':{'US-OnDemand':{}},rules:['MATCH,A']},
    {proxies:[], 'proxy-providers':{external:{type:'http'}},rules:['MATCH,A']},
    {proxies:[{name:'US01'},{name:'US01'}],rules:['MATCH,A']}]){
    const conf={...make(),...patch}, copy=structuredClone(conf);
    assert.ok(adapt(conf,{}).reason);
    assert.deepEqual(conf,copy);
  }
});

test('热加载校验失败时恢复内核配置和原脚本，不写临时配置', async t => {
  const {current,plan,install}=require('./setup.cjs');
  const {root,file,script}=fixture(t);
  const active=current(root);
  const runtime=path.join(root,'clash-verge.yaml');
  const config={mode:'rule','mixed-port':7891,proxies:[{name:'US01'},{name:'美国 02'}],
    'proxy-groups':[{name:'Custom',type:'select'}],rules:['MATCH,Custom']};
  fs.writeFileSync(runtime,JSON.stringify(config));
  const reloads=[];
  async function call(endpoint,target) {
    if(target) {
      reloads.push(target);
      assert.equal(JSON.parse(target).mode,'rule');
      return;
    }
    if(endpoint==='/configs')return config;
    if(endpoint==='/proxies')return {proxies:{Custom:{}}};
    if(endpoint==='/rules')return {rules:[{proxy:'Custom'}]};
    throw new Error('simulated reload mismatch');
  }
  await assert.rejects(install(root,active,plan(root,active,{}),call),/simulated reload mismatch/);
  assert.equal(reloads.length,2);
  assert.deepEqual(JSON.parse(reloads[1]),config);
  assert.equal(JSON.parse(reloads[0]).rules[0],'MATCH,🌐 监控地区');
  assert.equal(fs.readFileSync(file,'utf8'),script);
  assert.deepEqual(JSON.parse(fs.readFileSync(runtime)),config);
});
test('代理主组与兜底组分离，保留原有分流',()=>{
  const plan=adapt({proxies:[{name:'美国 01'}],
    'proxy-groups':[{type:'select',name:'🚀 节点选择'},{type:'select',name:'漏网之鱼'}],
    rules:['DOMAIN,site.invalid,🚀 节点选择','MATCH,漏网之鱼']},{});
  assert.equal(plan.group,'🚀 节点选择');
  assert.deepEqual(plan.config.rules,['DOMAIN,site.invalid,🌐 监控地区','MATCH,漏网之鱼']);
});

const {discover,configure} = require('./setup.cjs');
const yaml = require('js-yaml');
function savedProfiles(t, current = 'other', otherMatches = false) {
  const f = fixture(t);
  const {root,source,index,manifest} = f;
  index.current = current;
  index.items[1].name = 'private-name';
  index.items[1].url = 'https://private.invalid/secret';
  index.items.push({uid:'otherJS',type:'script',file:'other.js'});
  fs.writeFileSync(path.join(root,'profiles','other.js'),'');
  const data = fs.readFileSync(source,'utf8');
  fs.writeFileSync(path.join(root,'profiles','other.yaml'),otherMatches ? data : data.replaceAll('US01','other-a').replace('美国 02','other-b'));
  fs.writeFileSync(manifest,yaml.dump(index).replaceAll('\n','\r\n'));
  const config = path.join(root,'config.yaml');
  fs.writeFileSync(config,'# settings\r\nmode: global # old\r\nmixed-port: 7891\r\ntun:\r\n  enable: true\r\n');
  const contents = () => [manifest,config,f.file].map(file => fs.readFileSync(file,'utf8'));
  return {...f,config,contents};
}

test('当前优先，未选择时列出脱敏候选，明确选择后绑定订阅编号',async t=>{
  const f = savedProfiles(t,'active',true);
  const active = await f.action('inspect');
  assert.equal(active.position,2);
  assert.equal(active.willSwitchProfile,false);
  f.index.current = null;
  fs.writeFileSync(f.manifest,JSON.stringify(f.index));
  const before = f.contents();
  for (const command of ['inspect','install']) {
    await assert.rejects(f.action(command),e=>/多个/.test(e.message) && e.message.includes(active.profile) &&
      !/private|secret|active|other|mine\.yaml/.test(e.message));
  }
  const target = await f.action('inspect','--profile',active.profile);
  assert.equal(target.willSwitchProfile,true);
  await assert.rejects(f.action('verify','--profile',active.profile),/不同/);
  await assert.rejects(f.action('install','--profile','stale'),/编号/);
  assert.deepEqual(f.contents(),before);
});

test('未选订阅时识别唯一可用项，无匹配或扩展冲突时不写入',async t=>{
  const f = savedProfiles(t,null);
  assert.equal((await f.action('inspect')).position,2);
  const before = f.contents();
  await assert.rejects(f.action('install','--keyword','no-such-node'),/没有可自动配置/);
  assert.deepEqual(f.contents(),before);
  const g = savedProfiles(t,'active',true);
  fs.writeFileSync(g.file,'// invalid');
  await assert.rejects(g.action('inspect'),/入口/);
});

test('关闭时切换唯一订阅、保存规则模式、启动并验证，重复执行不重启', async t=>{
  const f = savedProfiles(t);
  const before = f.contents();
  const report = await f.action('inspect');
  assert.deepEqual(f.contents(),before);
  assert.equal(report.willSwitchProfile,true);
  assert.equal(report.willSetRule,true);
  const parent='🇺🇸 美国节点', auto='♻️ 美国自动故障转移', names=['US01','美国 02'];
  const state = {
    '/configs':{mode:'rule','mixed-port':7891},
    '/proxies':{proxies:{['🌐 监控地区']:{},[parent]:{}}},
    ['/proxies/'+encodeURIComponent('🌐 监控地区')]:{type:'Selector',all:[parent],now:parent},
    ['/proxies/'+encodeURIComponent(parent)]:{type:'Selector',all:[auto,...names],now:auto},
    ['/proxies/'+encodeURIComponent(auto)]:{type:'Fallback',all:names,now:names[0],testUrl:'https://www.gstatic.com/generate_204'},
    '/providers/proxies/US-OnDemand':{proxies:names.map(name=>({name}))},
    '/rules':{rules:[{proxy:'🌐 监控地区'}]}
  };
  let starts = 0;
  const desktop = {
    locations:()=>[__filename], running:()=>starts > 0,
    connect:()=>{ if (!starts) throw new Error(); return async url=>state[url]; },
    waitForCore:require('./client.cjs').waitForCore,
    launch:async ()=>{
      starts++;
      fs.writeFileSync(path.join(f.root,'clash-verge.yaml'),JSON.stringify(state['/configs']));
    }
  };
  const result = await configure(f.root,discover(f.root,{},report.profile),desktop);
  assert.ok(result.verified && result.started && result.switchedProfile && result.setRule);
  const [manifest,config] = f.contents();
  assert.equal(manifest,before[0].replace('current: other','current: "active"'));
  assert.equal(config,before[1].replace('mode: global','mode: "rule"'));
  assert.equal((await configure(f.root,discover(f.root,{}),desktop)).changed,false);
  assert.equal(starts,1);
});

test('启动失败恢复原设置，运行中、接口未就绪或并发改动均不覆盖',async t=>{
  const f = savedProfiles(t);
  const before = f.contents();
  const selection = discover(f.root,{});
  const desktop = {locations:()=>[__filename], running:()=>false, connect:()=>{throw new Error();},
    launch:()=>{throw new Error('launch failed');}};
  await assert.rejects(configure(f.root,selection,desktop),/启动或验证失败/);
  assert.deepEqual(f.contents(),before);
  await assert.rejects(configure(f.root,selection,{...desktop,running:()=>true}),/已运行/);
  await assert.rejects(configure(f.root,selection,{...desktop,connect:()=>async()=>({mode:'global'})}),/正在运行/);
  assert.deepEqual(f.contents(),before);
  fs.appendFileSync(f.config,'# user change');
  await assert.rejects(configure(f.root,selection,desktop),/已变化/);
  assert.deepEqual(f.contents(),[before[0],before[1]+'# user change',before[2]]);
});

test('客户端标准路径包括 Windows 当前用户安装和 macOS 应用',()=>{
  const {locations} = require('./client.cjs');
  assert.ok(locations('win32',{LOCALAPPDATA:'D:\\用户'}).includes('D:\\用户\\Programs\\Clash Verge\\clash-verge.exe'));
  assert.ok(locations('darwin').includes('/Applications/Clash Verge.app/Contents/MacOS/clash-verge'));
});

test('已在界面切到规则模式，生成文件仍为全局模式时热加载和回滚保持规则模式',async t=>{
  const {current,plan,install}=require('./setup.cjs');
  const f = fixture(t);
  const runtime = path.join(f.root,'clash-verge.yaml');
  const config = {mode:'global','mixed-port':7891,proxies:[{name:'US01'},{name:'美国 02'}],
    'proxy-groups':[{name:'Custom',type:'select'}],rules:['MATCH,Custom']};
  fs.writeFileSync(runtime,JSON.stringify(config));
  fs.writeFileSync(path.join(f.root,'config.yaml'),'mode: rule\n');
  const reloads=[];
  async function call(url,target) {
    if (target) return reloads.push(JSON.parse(target));
    if (url==='/configs') return {mode:'rule','mixed-port':7891};
    if (url==='/proxies') return {proxies:{Custom:{}}};
    if (url==='/rules') return {rules:[{proxy:'Custom'}]};
    throw new Error('verify failed');
  }
  const active = current(f.root);
  await assert.rejects(install(f.root,active,plan(f.root,active,{}),call),/verify failed/);
  assert.equal(reloads[0].mode,'rule');
  assert.deepEqual(reloads[1],{...config,mode:'rule'});
  assert.equal(fs.readFileSync(runtime,'utf8'),JSON.stringify(config));
});

test('Windows 能读取本机客户端运行状态',{skip:process.platform!=='win32'},()=>{
  assert.equal(typeof require('./client.cjs').running(),'boolean');
});
