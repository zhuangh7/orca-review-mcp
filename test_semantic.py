"""Run with python3 -B -m unittest test_semantic. Only synthetic files are used."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

import navigate
import semantic


class PositionTests(unittest.TestCase):
    def test_utf16(self):
        self.assertEqual(semantic.utf_index('/*🎯*/f', 6), 5)


@unittest.skipUnless(os.environ.get('REVIEW_CLANGD') or shutil.which('clangd')
                     or (semantic.STATE/'current/bin/clangd').exists(), 'clangd unavailable')
class LspTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        original = Path.cwd()
        old_state = semantic.STATE
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.addClassCleanup(os.chdir, original)
        cls.addClassCleanup(setattr, semantic, 'STATE', old_state)
        semantic.STATE = Path(temp.name) / 'cache'
        cls.root = Path(temp.name).resolve() / 'project'
        cls.root.mkdir()
        os.chdir(cls.root)
        subprocess.run(['git', 'init', '-q'], check=True)
        files = {
            'one.c': '#define STEP(x) ((x)+1)\n'
                     'static int calc(int x) { return STEP(x); }\n'
                     'struct ops { int (*dispatch)(int); };\n'
                     'int run(void) { struct ops o; o.dispatch = calc; return o.dispatch(1); }\n'
                     'int direct(void) { /*🎯*/ return calc(2); }\n',
            'two.c': 'static int calc(int x) { return x*5; }\n'
                     'int second(void) { return calc(1); }\n'
        }
        db = []
        for name, text in files.items():
            Path(name).write_text(text)
            db.append(dict(directory=str(cls.root), file=str(cls.root/name),
                           arguments=['clang','-std=c11','-c',name]))
        Path('compile_commands.json').write_text(json.dumps(db))
        subprocess.run(['git', 'add', 'one.c', 'two.c'], check=True)
        navigate.root = None
        navigate.handle(dict(root=str(cls.root),op='list'))
        cls.client = semantic.Client(cls.root)
        cls.addClassCleanup(cls.client.close)

    def find(self, f, line, name):
        text = Path(f).read_text().splitlines()[line-1]
        col = len(text[:text.rindex(name)].encode('utf-16-le'))//2
        q = dict(file=f, line=line, column=col, text=text, symbol=name)
        return semantic.lookup(self.client,q,navigate.source,navigate.git)

    def test_same_spelling(self):
        for f,line in [('one.c',5),('two.c',2)]:
            v = self.find(f,line,'calc')
            self.assertEqual([x['file'] for x in v['rows'] if x['kind']=='def'], [f])

    def test_macro(self):
        v = self.find('one.c',2,'STEP')
        self.assertEqual(v['category'],'宏')
        self.assertIn('#define STEP',v['hover'])
        self.assertIn(1,[x['line'] for x in v['rows'] if x['kind']=='def'])

    def test_pointer(self):
        v = self.find('one.c',4,'dispatch')
        self.assertEqual(v['category'],'函数指针')
        self.assertIn('calc',[r['symbol'] for r in v['rows'] if r['kind']=='bind'])
        self.assertIn('indirect',[r['kind'] for r in v['rows']])
        self.assertFalse(any(r['kind']=='in' for r in v['rows']))

    def test_stale_line(self):
        with self.assertRaises(ValueError):
            semantic.lookup(self.client,dict(file='one.c',line=1,column=0,text='old',symbol='x'),
                            navigate.source,navigate.git)


if __name__ == '__main__':
    unittest.main()
