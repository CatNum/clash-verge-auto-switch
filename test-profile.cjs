const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const scripts = ['macos', 'windows'].map(os =>
  fs.readFileSync(__dirname + '/' + os + '/clash-verge/profile.js', 'utf8'));
assert.equal(scripts[0], scripts[1]);
const main = vm.runInNewContext(scripts[0] + '\nmain');
const names = ['🇺🇸 10倍率-美国A', '🇺🇸 美国Z', '🇺🇸 2倍率-美国Z', '🇺🇸 美国A',
  '🇺🇸 2倍率-美国A', '🇺🇸 0.5倍率-美国M', '🇺🇸 不限流量美国', '🇯🇵 日本', '🇺🇸 5倍率-美国B'];
const expected = [1,3,2,4,8,0].map(i => names[i]);
const conf = main({
  proxies: names.map(name => ({name, type: 'ss'})),
  'proxy-groups': [{name:'🔰节点选择', type:'select', proxies:['DIRECT']}],
  rules: ['DOMAIN,local.test,DIRECT', 'MATCH,🔰节点选择']
});
const us = conf['proxy-providers']['US-OnDemand'];
assert.deepEqual(Array.from(us.payload, p => p.name), expected);
assert.deepEqual(Array.from(conf['proxy-groups'][1].proxies).slice(1), expected);
assert.equal(us['health-check'].enable, false);
assert.equal(conf['proxy-groups'][2].type, 'fallback');
assert.equal(conf['proxy-groups'][2].interval, 0);
assert.deepEqual(conf.rules, ['DOMAIN,local.test,DIRECT', 'MATCH,🌐 监控地区']);
const count = conf['proxy-groups'].length;
assert.equal(main(conf)['proxy-groups'].length, count);
const varied = main({
  proxies: ['USA 02','🇺🇸 Fast','美國 03','Los Angeles 1','AUS','Russia','JP','Us-1'].map(name=>({name})),
  'proxy-providers': {local:{type:'inline',payload:[{name:'美国05'}]}},
  'proxy-groups': [{name:'出口 [A]+',type:'select'},{name:'Music',type:'select'}],
  rules:['IP-CIDR,10.0.0.0/8,DIRECT,no-resolve','DOMAIN,test.invalid,Music','DOMAIN,us.test,出口 [A]+,no-resolve','MATCH,出口 [A]+']
});
assert.deepEqual(Array.from(varied['proxy-providers']['US-OnDemand'].payload,p=>p.name),
  ['USA 02','🇺🇸 Fast','美國 03','Los Angeles 1','Us-1','美国05']);
assert.deepEqual(varied.rules,['IP-CIDR,10.0.0.0/8,DIRECT,no-resolve','DOMAIN,test.invalid,Music',
  'DOMAIN,us.test,🌐 监控地区,no-resolve','MATCH,🌐 监控地区']);
assert.equal(varied['proxy-providers'].local.payload.length,1);
console.log('PASS adaptive profile, rule preservation, stable order, idempotence');

const adapt=require('./macos/clash-verge/profile.js');
const sample=names=>({proxies:names.map(name=>({name,type:'http'})),rules:['MATCH,Proxy'],
 'proxy-groups':[{name:'Proxy',type:'select'}]});
const multi=adapt(sample(['SG-2倍率','新加坡 01','🇸🇬 03','JP-US','London','UK1','GB-3','GUEST','US-0.5倍率','🇬🇧 4']),{});
assert.deepEqual(multi.regions.map(r=>[r.code,r.names]),[
  ['SG',['新加坡 01','🇸🇬 03','SG-2倍率']],['GB',['London','UK1','GB-3','🇬🇧 4']]]);
const groups=multi.config['proxy-groups'];
assert.equal(groups.find(g=>g.name===multi.router).proxies[0],'🇸🇬 新加坡节点');
assert.equal(multi.config.profile['store-selected'],true);
assert.deepEqual(groups.find(g=>g.name==='🇺🇸 美国节点').proxies,['REJECT']);
const lost=adapt(sample(['unsupported']),{installed:true});
assert.deepEqual(lost.config['proxy-groups'].find(g=>g.name==='🇸🇬 新加坡节点').proxies,['REJECT']);
assert.equal(lost.config.rules[0],'MATCH,🌐 监控地区');
for(const r of multi.regions) {
  const fb=groups.find(g=>g.name===r.auto);
  assert.equal(fb.interval,0);
  assert.deepEqual(fb.use,[r.provider]);
  assert.equal(multi.config['proxy-providers'][r.provider]['health-check'].enable,false);
}
console.log('PASS region isolation, ambiguous names, loss of country and non-US subscriptions');
