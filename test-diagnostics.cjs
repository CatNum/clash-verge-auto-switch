const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/windows/service/panel.html','utf8');
const code=html.slice(html.indexOf('const failureNames='),html.indexOf('let faults='));
const {diagnosticRows,probeText}=vm.runInNewContext(code+'\n({diagnosticRows,probeText})');
const events=[
 {state:'switched',old:'A',current:'B',at:1,before:null,delay:160},
 {state:'ok',current:'B',at:2,delay:190,attempts:[{kind:'timeout',http:504,elapsed:4002},{target:'cloudflare',ms:190}]},
 {state:'candidates',at:3,readings:{A:null,C:200,D:null},failures:{D:{kind:'refused',elapsed:45}}},
 {state:'switched',old:'B',current:'C',before:410,delay:130,at:4}
];
const active=diagnosticRows(events,false,'');
assert.equal(active.length,2);
assert.equal(active[0].node,'B');
assert.match(probeText(active[0].a),/请求超时.*504.*4002 ms/);
assert.match(probeText(active[0].backup),/Cloudflare 190 ms/);
assert.equal(active[1].a.kind,'legacy');
const candidates=diagnosticRows(events,true,'');
assert.equal(candidates.length,2);
assert.equal(diagnosticRows(events,true,'d')[0].a.kind,'refused');
console.log('PASS failure details, backup, historical samples and candidate filter');

const reason=vm.runInNewContext(code+'\nprobeReason');
assert.match(reason({state:'ok',reason:'slow_connect',connect_ms:1132}),/触发原因.*1132 ms.*500 ms/);
assert.match(reason({state:'ok',reason:'dial_failed',dial_kind:'timeout',cooldown_bypassed:true}),/拨号失败.*超时.*跳过冷却/);
assert.match(reason({state:'switched',reason:'dial_failed',dial_kind:'dns',before:750}),/DNS.*筛选原因.*750 ms/);
assert.match(reason({state:'no_candidate',reason:'slow_connect',attempts:[{},{}]}),/主备测速均失败/);
assert.equal(reason({state:'listening'}),'');
assert.equal(reason({state:'ok'}),'');
assert.match(diagnosticRows([{...events[2],reason:'dial_failed',candidate_reason:'both_failed'}],true,'')[0].reason,/拨号失败.*主备测速均失败/);
console.log('PASS event, chart and candidate explanations');
