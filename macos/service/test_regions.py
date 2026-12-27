import unittest
from unittest.mock import patch
import monitor as m


class RegionTests(unittest.TestCase):
    def setUp(self):
        self.groups = {m.ROUTER: dict(type='Selector', now=m.PARENT, all=list(m.PARENTS.values()))}
        for code in ('US', 'SG', 'GB'):
            auto = m.AUTOS[code]
            nodes = [code+'-1', code+'-2']
            self.groups[m.PARENTS[code]] = dict(type='Selector', now=auto, all=[auto]+nodes)
            self.groups[auto] = dict(type='Fallback', now=nodes[0], all=nodes, testUrl=m.URL)
        self.writes = []
        def api(path, target=None, probe=False):
            if path == '/proxies':
                return {'proxies': self.groups}
            name = next(k for k in self.groups if m.proxy(k) == path)
            if target:
                self.writes.append((name, target))
                self.assertIn(target, self.groups[name]['all'])
                self.groups[name]['now'] = target
            return self.groups[name].copy()
        mock = patch.object(m, 'api', api)
        mock.start()
        self.addCleanup(mock.stop)

    def test_available_and_idempotent(self):
        self.assertEqual([r['code'] for r in m.region_options()], ['US','SG','GB'])
        self.assertFalse(m.set_region('JP'))
        self.assertTrue(m.set_region('US'))
        self.assertFalse(self.writes)
        self.assertTrue(m.set_region('SG'))
        self.assertEqual(self.writes, [(m.ROUTER, m.PARENTS['SG'])])
        self.assertEqual(m.active()['region'], 'SG')
        self.groups[m.PARENTS['SG']]['now'] = 'SG-1'
        self.assertIsNone(m.active())
        self.assertTrue(m.region_options()[1]['manual'])

    def test_only_switch_inside_active_region(self):
        m.set_region('GB')
        def probe(name, url, code):
            self.assertEqual(code, 'GB')
            self.assertIn(name, (m.AUTOS['GB'],'GB-2'))
            return 800 if name == m.AUTOS['GB'] else 160
        with patch.object(m,'test',probe):
            self.assertEqual(m.check('slow_connect','GB-1')['current'], 'GB-2')
        self.assertEqual(self.writes[-1], (m.AUTOS['GB'],'GB-2'))

    def test_country_changed_during_retest(self):
        def probe(*args):
            m.set_region('SG')
            return 810
        with patch.object(m,'test',probe):
            self.assertEqual(m.check('slow_connect','US-1')['state'],'selection_changed')
        self.assertEqual(len(self.writes),1)

    def test_region_log(self):
        events = m.Events()
        events.receive('Auth success from 127.0.0.1:8 -> ',1)
        self.assertEqual(events.receive('[TCP] 127.0.0.1:8 --> test.invalid using '+m.ROUTER+'[SG-1]',2),('slow_connect','SG-1'))
        self.assertEqual(events.receive('[TCP] dial '+m.ROUTER+' error: timeout',3),('dial_failed',None))
