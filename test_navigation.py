import os
import subprocess
import tempfile
import unittest
from pathlib import Path
import navigate


class NavigationTest(unittest.TestCase):
    def setUp(self):
        old = Path.cwd()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.addCleanup(os.chdir, old)
        os.chdir(self.tmp.name)
        subprocess.run(['git', 'init', '-q'], check=True)
        Path('a.c').write_text('int twice(int n) { return n+n; }\n')
        Path('b.c').write_text('int run(void) { return twice(2); }\n')
        Path('untracked').write_text('excluded')
        subprocess.run(['git', 'add', 'a.c', 'b.c'], check=True)
        navigate.root = None
        self.assertEqual(navigate.handle(dict(op='list',root=self.tmp.name)), ['a.c','b.c'])

    def test_scope(self):
        for filename in ('../a.c','untracked','.git/config'):
            with self.assertRaises(ValueError):
                navigate.source(filename)

    def test_definition_and_call(self):
        result = navigate.handle(dict(op='symbol', symbol='twice', file='b.c'))
        self.assertEqual([(r['kind'],r['file'],r['owner']) for r in result['rows']],
                         [('def','a.c',''),('in','b.c','run')])
        out = navigate.handle(dict(op='symbol', symbol='run', file='b.c'))
        self.assertEqual(out['rows'][-1]['symbol'], 'twice')


if __name__ == '__main__':
    unittest.main()
