import json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import monitor as m
class Tests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        m.STATUS=Path(d.name)/'status.json'
    def rows(self):return json.loads(m.STATUS.read_text())['events']
    def test_existing(self):
        initial=dict(state='ok',at=10,current='B',delay=88,reason='slow_connect',last_switch=dict(at=5,old='A',new='B',trigger_ms=None,rate=1,reason='dial_failed',delay=111))
        m.STATUS.write_text(json.dumps(initial))
        m.save(dict(state='listening'))
        self.assertEqual([v['state'] for v in self.rows()],['listening','ok','switched'])
        self.assertEqual(self.rows()[2]['old'],'A')
        m.save(dict(state='disconnected'))
        m.save(dict(state='disconnected'))
        self.assertEqual(len(self.rows()),4)
    def test_limit(self):
        for i in range(63):m.save(dict(state='ok',current='a',delay=100+i,host='private'))
        self.assertEqual([e['delay'] for e in self.rows()],list(range(162,112,-1)))
        self.assertNotIn('private',str(self.rows()))
    def test_trigger(self):
        e=m.Events()
        e.receive('Auth success from 127.0.0.1:123 -> ',0)
        reason,name=e.receive('[TCP] 127.0.0.1:123 --> private.example:443 match Match using '+m.PARENT+'[A]',.500)
        with patch.object(m,'check',return_value=dict(state='ok',current=name,delay=133)):
            m.handle(reason,name,e.connect_ms)
        self.assertEqual(self.rows()[0]['connect_ms'],500)
        self.assertNotIn('private',m.STATUS.read_text())
        e.receive('[TCP] dial '+m.PARENT+' a --> b error: timeout',1)
        self.assertIsNone(e.connect_ms)
    def test_switch(self):
        m.save(dict(state='switched',at=10,current='B',delay=100,last_switch=dict(at=10,old='A',new='B',rate=2,delay=100,reason='slow_connect',trigger_ms=310)))
        self.assertEqual(self.rows()[0]['before'],310)
        self.assertEqual(self.rows()[0]['current'],'B')
        m.save(dict(state='listening'))
        self.assertEqual(len(self.rows()),2)
if __name__ == "__main__":
    unittest.main()


class CooldownTests(unittest.TestCase):
    def test_exact_window_and_dial_bypass(self):
        gate = m.Cooldown()
        now = [100.]
        def response(reason, node):
            # 复测耗时 2 秒，冷却从结果返回开始。
            now[0] += 2
            return dict(state='ok', current='A', checked='A', delay=500, attempts=[dict(ms=500)])
        with patch.object(m.time, 'monotonic', side_effect=lambda:now[0]), \
             patch.object(m,'check',side_effect=response) as probe, patch.object(m,'save') as save:
            m.handle('slow_connect','A',1132,None,gate)
            self.assertEqual(gate.until,162)
            self.assertEqual(save.call_args.args[0]['connect_ms'],1132)
            now[0]=161.999
            m.handle('slow_connect','A',501,None,gate)
            self.assertEqual((probe.call_count,save.call_count),(1,1))
            self.assertFalse(gate.cooling('B',now[0]))
            now[0]=162
            m.handle('slow_connect','A',500,None,gate)
            self.assertEqual(probe.call_count,2)
            now[0]=165
            m.handle('dial_failed',None,None,'timeout',gate)
            self.assertEqual(probe.call_count,3)
            self.assertEqual(gate.until,227)
            row=m.event_entry(dict(save.call_args.args[0],at=167))
            self.assertTrue(row['cooldown_bypassed'])
            self.assertEqual((row['reason'],row['dial_kind']),('dial_failed','timeout'))
            now[0]=226
            m.handle('slow_connect','A',501,None,gate)
            self.assertEqual(probe.call_count,3)

    def test_backup_success_and_no_cooldown_after_failed_retest(self):
        gate=m.Cooldown()
        group=dict(region='US',now='A',all=['A'])
        with patch.object(m,'active',return_value=group),patch.object(m,'save') as save, \
             patch.object(m,'test',side_effect=[None,200,601,650]) as probe:
            m.handle('slow_connect','A',600,None,gate)
            self.assertTrue(gate.cooling('A',m.time.monotonic()))
            m.handle('dial_failed',None,None,'refused',gate)
            self.assertEqual(save.call_args.args[0]['state'],'no_candidate')
            self.assertFalse(gate.cooling('A',m.time.monotonic()))
            m.handle('slow_connect','A',590,None,gate)
            self.assertEqual(probe.call_count,4)


if __name__ == "__main__":unittest.main()
