"""Loopback-only wire test with disposable credentials and synthetic image bytes."""
import base64
import json
import os
import secrets
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

token = secrets.token_urlsafe(32)
thread_id = "73fb91ef-366e-41bc-8ab6-9c4a71e21228"
calls = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, status, value):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        if value is not None:
            self.wfile.write(json.dumps(value).encode())

    def route(self):
        calls.append((self.command, self.path))
        assert self.headers["Authorization"] == "Bearer " + token
        if self.path == "/health":
            self.send_json(200, dict(status="ok", provider="fixture", model="local", configured=True, revision=7))
        elif self.path == "/conversations/" + thread_id:
            self.send_json(204, None)
        elif self.path == "/chat":
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            text = data["text"]
            if text == "redirect":
                self.send_response(307)
                self.send_header("Location", "/forbidden")
                self.end_headers()
                return
            if text == "error":
                self.send_json(409, {"error": "Provider offline"})
                return
            if text == "Hello":
                assert data == dict(text="Hello", images=[], mode="ask")
            else:
                assert data["conversation_id"] == thread_id and data["revision"] == 7
                assert len(data["images"]) == 1 and data["mode"] == "read"
                assert base64.b64decode(data["images"][0], validate=True) == bytes([255, 216, 255, 224, 0, 0, 0, 0, 255, 217])
            self.send_json(200, dict(text="Hi" if text == "Hello" else "Read it",
                                     conversation_id=thread_id, provider="fixture", model="local"))
        else:
            self.send_json(400, {"error": "Unexpected endpoint"})

    do_GET = do_POST = do_DELETE = route


with HTTPServer(("127.0.0.1", 0), Handler) as httpd:
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    env = dict(PATH=os.environ["PATH"], HOME=os.path.dirname(sys.argv[1]), FIXTURE_TOKEN=token,
               FIXTURE_ORIGIN=f"http://127.0.0.1:{httpd.server_port}")
    subprocess.run([sys.argv[1]], env=env, check=True, timeout=30)
    httpd.shutdown()

assert calls == [
    ("GET", "/health"), ("POST", "/chat"), ("POST", "/chat"),
    ("DELETE", "/conversations/" + thread_id), ("POST", "/chat"), ("POST", "/chat")
]
