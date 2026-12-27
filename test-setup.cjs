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
  const plan={result:{names,group:'Proxy'},report:{}};
  const state={
    '/configs':{mode:'rule'},
    ['/proxies/'+encodeURIComponent(parent)]:{type:'Selector',all:[auto,...names],now:names[0]},
    ['/proxies/'+encodeURIComponent(auto)]:{type:'Fallback',all:names,now:names[0],testUrl:'https://www.gstatic.com/generate_204'},
    '/providers/proxies/US-OnDemand':{proxies:names.map(name=>({name}))},
    '/rules':{rules:[{proxy:parent}]}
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
  for (const patch of [{},{proxies:[{name:'SG'}],rules:['MATCH,A']},
    {'proxy-providers':{'US-OnDemand':{}},rules:['MATCH,A']},
    {proxies:[], 'proxy-providers':{external:{type:'http'}},rules:['MATCH,A']},
    {proxies:[{name:'US01'},{name:'US01'}],rules:['MATCH,A']}]){
    const conf={...make(),...patch}, copy=structuredClone(conf);
    assert.ok(adapt(conf,{}).reason);
    assert.deepEqual(conf,copy);
  }
});

test('热加载校验失败时恢复内核配置和原脚本，移除临时文件', async t => {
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
      assert.equal(fs.existsSync(target),true);
      return;
    }
    if(endpoint==='/configs')return config;
    if(endpoint==='/proxies')return {proxies:{Custom:{}}};
    if(endpoint==='/rules')return {rules:[{proxy:'Custom'}]};
    throw new Error('simulated reload mismatch');
  }
  await assert.rejects(install(root,active,plan(root,active,{}),call),/simulated reload mismatch/);
  assert.equal(reloads.length,2);
  assert.equal(reloads[1],runtime);
  assert.equal(fs.existsSync(reloads[0]),false);
  assert.equal(fs.readFileSync(file,'utf8'),script);
  assert.deepEqual(JSON.parse(fs.readFileSync(runtime)),config);
});
test('代理主组与兜底组分离，保留原有分流',()=>{
  const plan=adapt({proxies:[{name:'美国 01'}],
    'proxy-groups':[{type:'select',name:'🚀 节点选择'},{type:'select',name:'漏网之鱼'}],
    rules:['DOMAIN,site.invalid,🚀 节点选择','MATCH,漏网之鱼']},{});
  assert.equal(plan.group,'🚀 节点选择');
  assert.deepEqual(plan.config.rules,['DOMAIN,site.invalid,🇺🇸 美国节点','MATCH,漏网之鱼']);
});
