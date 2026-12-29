const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/windows/service/panel.html','utf8');
const script=html.slice(html.indexOf('const triggerLabels='),html.indexOf('const causeColors='));
const {switchCause,causeReport,causeBuckets}=vm.runInNewContext(script+'\n({switchCause,causeReport,causeBuckets})',
  {delayLimit:500,local:t=>new Date(t*1000)});
const timeout={kind:'timeout'},slow={ms:501};
const t=new Date(2026,11,29,23).getTime()/1000;
const events=[[slow],[timeout,slow],[timeout,timeout],[timeout,{kind:'unknown'}],undefined,[{ms:500}]]
  .map((attempts,i)=>({at:t+i*1800,attempts,old:i<3?'A':'B',current:'C',reason:i<2?'slow_connect':'dial_failed',dial_kind:'timeout'}));
const report=causeReport(events,'','','');
assert.deepEqual({...report.results},{primary:1,backup:1,timeout:1,failed:1,unknown:2});
assert.deepEqual({...report.triggers},{slow:2,timeout:4});
assert.equal(report.nodes.get('A').total,3);
assert.equal(report.nodes.has('C'),false);
assert.equal(causeReport(events,'c','timeout','failed').rows.length,1);
assert.equal(causeReport(events,'a','slow','timeout').rows.length,0);
assert.equal(switchCause({before:800}).result,'unknown');
assert.equal(switchCause({reason:'dial_failed'}).trigger,'legacy');
assert.equal(switchCause({reason:'dial_failed',dial_kind:'refused'}).trigger,'refused');
const bounds=[t-60,t+10800];
assert.deepEqual(Array.from(causeBuckets(report.rows,bounds,false),b=>b.total),[0,2,2,2]);
assert.deepEqual(Array.from(causeBuckets(report.rows,bounds,true),b=>b.total),[2,4]);
