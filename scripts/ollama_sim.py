#!/usr/bin/env python3
"""A stand-in Ollama server on loopback, for curl-verifying RC's wire path.

Speaks the documented Ollama HTTP API (docs/api.md):

  GET  /api/tags          -> installed models (the health check)
  POST /api/chat          -> NDJSON stream: one JSON object per line

The first /api/chat of a conversation returns a one-task planner plan
(the JSON Friday's planner expects), the second returns the model's
answer — exactly the two LLM calls one `rc` request makes. Request
bodies are logged to the file given by --log so the exact bytes the
provider sends can be replayed with curl.

Modes:
  default              happy path (plan, then the poem answer)
  --model-not-found    every /api/chat answers Ollama's exact 404 body
  --fail               every /api/chat answers HTTP 500
"""

from __future__ import annotations

import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PLAN = json.dumps([
    {"id": "task_1", "description": "Say the poem", "tool": "none",
     "args": {}, "dependencies": []}
])
ANSWER = "The sea is calm tonight, the tide is full, the pipeline works."


class Handler(BaseHTTPRequestHandler):
    calls = 0
    mode = "ok"
    log_path = None

    def _log(self, body: bytes) -> None:
        if not Handler.log_path:
            return
        with open(Handler.log_path, "a") as f:
            f.write(body.decode("utf-8", errors="replace") + "\n")

    def do_GET(self):  # noqa: N802 — http.server's naming
        if self.path == "/api/tags":
            payload = json.dumps({
                "models": [
                    {"name": "qwen2.5:3b", "model": "qwen2.5:3b",
                     "size": 1900000000, "digest": "sim"},
                    {"name": "qwen3:4b", "model": "qwen3:4b",
                     "size": 2500000000, "digest": "sim"},
                ]
            }).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):  # noqa: N802
        if self.path != "/api/chat":
            self.send_response(404)
            self.end_headers()
            return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self._log(body)
        request = json.loads(body)

        if Handler.mode == "model-not-found":
            payload = json.dumps(
                {"error": f"model \"{request.get('model')}\" not found, "
                          "try pulling it first"}
            ).encode()
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        if Handler.mode == "fail":
            payload = b'{"error": "simulated server error"}'
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        # Happy path: call 1 -> the plan, call 2 -> the answer.
        Handler.calls += 1
        text = PLAN if Handler.calls % 2 == 1 else ANSWER
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()
        for piece in (text[: len(text) // 2], text[len(text) // 2:]):
            chunk = {"model": request.get("model"),
                     "message": {"role": "assistant", "content": piece},
                     "done": False}
            self.wfile.write(json.dumps(chunk).encode() + b"\n")
            self.wfile.flush()
        final = {"model": request.get("model"),
                 "message": {"role": "assistant", "content": ""},
                 "done": True, "done_reason": "stop"}
        self.wfile.write(json.dumps(final).encode() + b"\n")
        self.wfile.flush()

    def log_message(self, *args):
        pass


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=11500)
    parser.add_argument("--log", help="file to append each request body to")
    parser.add_argument("--model-not-found", action="store_true")
    parser.add_argument("--fail", action="store_true")
    args = parser.parse_args()

    if args.model_not_found:
        Handler.mode = "model-not-found"
    elif args.fail:
        Handler.mode = "fail"
    Handler.log_path = args.log

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"ollama-sim on http://127.0.0.1:{args.port} "
          f"(mode: {Handler.mode})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
