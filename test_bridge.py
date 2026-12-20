"""Run on Linux with python3 -m unittest test_bridge. Uses only a temporary socket."""
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest


@unittest.skipUnless(sys.platform.startswith("linux"), "Unix transport")
class Reconnect(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        script = shutil.copy(Path(__file__).with_name("bridge.py"), root.name)
        self.server = socket.socket(socket.AF_UNIX)
        self.addCleanup(self.server.close)
        self.server.bind(root.name + "/review.sock")
        self.server.listen(2)
        self.server.settimeout(5)
        self.client = subprocess.Popen([sys.executable, "-B", script], stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, text=True)
        self.addCleanup(self.shutdown)
        self.send("initialize", 1)
        self.connect()
        self.reply(1)
        self.assertEqual(self.read()["id"], 1)
        self.send("notifications/initialized")
        self.assertEqual(self.next()["method"], "notifications/initialized")

    def shutdown(self):
        self.client.stdin.close()
        self.client.wait(5)
        self.client.stdout.close()

    def send(self, method, ident=None, **params):
        frame = dict(jsonrpc="2.0", method=method, params=params)
        if ident is not None:
            frame["id"] = ident
        print(json.dumps(frame), file=self.client.stdin, flush=True)

    def connect(self):
        self.peer, _ = self.server.accept()
        self.peer.settimeout(5)
        self.addCleanup(self.peer.close)
        self.stream = self.peer.makefile("rb")
        self.addCleanup(self.stream.close)
        self.assertIn("cwd", self.next())
        self.assertEqual(self.next()["method"], "initialize")

    def next(self):
        return json.loads(self.stream.readline())

    def read(self):
        import select
        self.assertTrue(select.select([self.client.stdout], [], [], 5)[0])
        return json.loads(self.client.stdout.readline())

    def reply(self, ident):
        self.peer.sendall((json.dumps(dict(jsonrpc="2.0", id=ident, result={}))+"\n").encode())

    def test_replay_only_safe_operations(self):
        self.send("tools/call", 2, name="review_show")
        self.send("tools/call", 3, name="review_read")
        self.assertEqual([self.next()["id"], self.next()["id"]], [2, 3])
        self.peer.shutdown(socket.SHUT_RDWR)
        self.assertIn("error", self.read())
        self.connect()
        self.reply(1)
        self.assertEqual(self.next()["method"], "notifications/initialized")
        self.assertEqual(self.next()["id"], 3)
        self.reply(3)
        self.assertEqual(self.read()["id"], 3)
        self.send("tools/list", 4)
        self.assertEqual(self.next()["id"], 4)
        self.reply(4)
        self.assertEqual(self.read()["id"], 4)
