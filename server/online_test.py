"""python3 online_test.py"""
import json, os, secrets, tempfile, time, types, unittest
os.environ['STATE_DIRECTORY'] = tempfile.mkdtemp()
import online as o

clock = types.SimpleNamespace(now=1000.0)
o.time = types.SimpleNamespace(monotonic=lambda: clock.now, time=time.time)
post = lambda key, version, ip='8.8.8.8': o.answer('POST', '/online', json.dumps({'id': key, 'v': version}), ip)
new = lambda: secrets.token_hex(16)


class Count(unittest.TestCase):
    def setUp(self):
        o.seen.clear(); o.per_ip.clear(); o.history.clear(); o.known.clear(); o.known.update({'1.1.6', '1.1.7'})
        clock.now += 10000
        for name in (o.FILE, o.NAMES):
            if os.path.exists(name):
                os.remove(name)

    def test_people(self):
        a, b = new(), new()
        self.assertEqual(post(a, '1.1.7'), (200, {'all': 1, 'ver': 1}))
        self.assertEqual(post(b, '1.1.6'), (200, {'all': 2, 'ver': 1}))
        self.assertEqual(post(a, '1.1.7')[1]['all'], 2)
        self.assertEqual(post(b, '1.1.7'), (200, {'all': 2, 'ver': 2}))
        clock.now += 590; post(a, '1.1.7'); clock.now += 15
        self.assertEqual(post(new(), '1.1.7')[1], {'all': 2, 'ver': 2})
        clock.now += 3000
        self.assertEqual(o.answer('GET', '/online', '', '')[1], {'all': 0, 'versions': {}, 'other': 0})
        self.assertFalse(o.per_ip)

    def test_versions_shown(self):
        for version in ('1.1.7', '1.1.7.3', '9.9.9', '1.1.6'):
            post(new(), version)
        clock.now += 3
        row = o.answer('GET', '/online', '', '')[1]
        self.assertEqual(row, {'all': 4, 'versions': {'1.1.7': 2, '1.1.6': 1}, 'other': 1})

    def test_rubbish(self):
        for body in ('', '[]', '{}', 'null', '{"id":1,"v":2}', '{"id":"zz","v":"1.1.7"}', json.dumps({'id': new(), 'v': '<b>'}), b'\xff'):
            self.assertEqual(o.answer('POST', '/online', body, '8.8.8.8')[0], 400)
        self.assertEqual(o.answer('GET', '/', '', '')[0], 404)
        self.assertEqual(o.answer('POST', '/online/stats', '', '')[0], 404)

    def test_one_address(self):
        for _ in range(80):
            post(new(), '1.1.7', '9.9.9.9')
        clock.now += 3
        self.assertEqual(post(new(), '1.1.7', '7.7.7.7')[1]['all'], 61)
        for _ in range(80):
            post(new(), '1.1.7', '100.64.0.1')
        clock.now += 3
        self.assertEqual(post(new(), '1.1.7', '100.64.0.1')[1]['all'], 142)

    def test_history(self):
        wall = 1_800_000_000
        for back in range(40 * 144, -1, -1):
            if not 30 <= back < 36:
                o.remember(wall - back * 600, 100 + back % 7)
        self.assertLessEqual(len(o.history), 31 * 144 + 1)
        before = [list(row) for row in o.history]
        with open(o.FILE, 'a') as out:
            out.write('乱的\n123\n'.encode().decode('ascii', 'ignore'))
        o.history.clear(); o.restore(wall)
        self.assertEqual(o.history, before)
        o.stats['at'] = -1e9
        data = o.overview(clock.now, wall)
        self.assertEqual([len(data[name]['n']) for name in ('day', 'week', 'month')], [144, 168, 30])
        self.assertEqual(data['day']['n'][-1], 100); self.assertEqual(data['day']['n'].count(None), 6)
        self.assertEqual(data['day']['from'] + 143 * 600, wall // 600 * 600)
        self.assertEqual(data['month']['n'][:-1], [106] * 29)
        self.assertEqual((data['month']['from'] + 28800) % 86400, 0)

    def test_mirrors(self):
        asked, real = [], o.read
        def fake(answers):
            asked.clear()
            def read(url):
                asked.append(url)
                got = answers.get(len(asked))
                if got is None:
                    raise OSError
                return got
            o.read = read
        try:
            fake({1: {'1.1.7'}}); self.assertEqual(o.releases(), {'1.1.7'}); self.assertEqual(len(asked), 1)
            fake({2: {'1.1.7', '1.1.6'}}); self.assertEqual(len(o.releases()), 2); self.assertEqual(len(asked), 2)
            fake({4: {'1.1.0'}, 6: {'1.1.8'}}); self.assertEqual(o.releases(), {'1.1.0', '1.1.8'}); self.assertEqual(len(asked), 6)
            fake({}); self.assertEqual(o.releases(), set()); self.assertEqual(len(asked), len(o.LISTS) + len(o.LATEST))
        finally:
            o.read = real


if __name__ == '__main__':
    unittest.main()
