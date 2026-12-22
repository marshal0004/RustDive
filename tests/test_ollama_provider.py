"""Regression tests for Friday's Ollama provider, over a real socket.

The provider speaks Ollama's HTTP API directly (POST /api/chat, NDJSON
streaming) — no `ollama` pip package involved. These tests run the
provider's full real code path against a loopback HTTP server that
implements the same wire protocol as the Ollama server, so the request
construction (think flag, /no_think suffix, keep_alive), the stream
decoding, tool-call normalization and every error mapping are verified
on the actual bytes that go over the wire — no monkeypatching, no fake
modules.
"""

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent.parent
sys.path.insert(0, str(HERE / "vendor" / "friday"))

from providers.ollama import OllamaProvider  # noqa: E402


class OllamaServer:
    """A real HTTP server speaking Ollama's /api/chat wire protocol.

    Each POST is recorded; replies come off a scripted queue of
    (status, chunks) pairs — chunks being either the exact NDJSON objects
    Ollama streams, or a raw string of NDJSON text (for testing torn or
    junk lines).
    """

    def __init__(self):
        self.requests: list[dict] = []
        self.replies: list[tuple[int, list[dict]]] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802 — http.server's naming
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                outer.requests.append(json.loads(body))
                if not outer.replies:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(b'{"error": "test server has no scripted reply"}')
                    return
                status, chunks = outer.replies.pop(0)
                self.send_response(status)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                if isinstance(chunks, str):  # raw NDJSON text, as-is
                    self.wfile.write(chunks.encode())
                    self.wfile.flush()
                    return
                for chunk in chunks:
                    self.wfile.write(json.dumps(chunk).encode() + b"\n")
                    self.wfile.flush()

            def log_message(self, *args):  # keep pytest output clean
                pass

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self._httpd.server_port}"

    def script(self, *replies: tuple[int, list | str]) -> None:
        self.replies.extend(replies)

    def close(self):
        self._httpd.shutdown()
        self._httpd.server_close()
        self.thread.join(timeout=5)


def _streamed(chunks: list[str], done: bool = True) -> list[dict]:
    """A plain content answer as Ollama streams it: one word per line."""
    out = [{"model": "m", "message": {"role": "assistant", "content": c}, "done": False}
           for c in chunks]
    if done:
        out.append({"model": "m", "message": {"role": "assistant", "content": ""},
                    "done": True, "done_reason": "stop"})
    return out


def _chat(cfg: dict, replies: list[tuple[int, list | str]]) -> tuple[list[dict], dict | None]:
    """Run one chat against a scripted server; returns (events, request)."""
    server = OllamaServer()
    try:
        server.script(*replies)
        provider = OllamaProvider({"base_url": server.base_url, **cfg})
        events = list(provider.chat([{"role": "user", "content": "hi"}],
                                     tools=[{"name": "t"}]))
        request = server.requests[0] if server.requests else None
        return events, request
    finally:
        server.close()


# ---- construction: no ollama package anywhere ----


def test_builds_without_the_ollama_package():
    # The whole point of the httpx rewrite: the default provider must
    # construct on a fresh install, and must not even try to import the
    # ollama package (it crashed there before).
    assert "ollama" not in sys.modules  # the test env has no such package
    provider = OllamaProvider({})
    assert provider.name == "ollama"
    assert provider._base_url == "http://localhost:11434"
    assert "ollama" not in sys.modules


# ---- request construction on the wire ----


def test_default_sends_think_false_and_suffix():
    events, req = _chat(
        {"model": "qwen3:4b"},
        [(200, _streamed(["Done."]))],
    )
    assert events[-1] == {"type": "done", "content": "Done.", "tool_calls": None}
    assert req["think"] is False
    assert req["keep_alive"] == "30m"
    assert req["model"] == "qwen3:4b"
    assert req["stream"] is True
    assert req["options"] == {"temperature": 0.7, "num_predict": 2048, "num_ctx": 8192}
    assert req["messages"][-1]["content"] == "hi /no_think"


def test_think_true_disables_the_suffix():
    _, req = _chat({"model": "qwen3:4b", "think": True}, [(200, _streamed(["ok"]))])
    assert req["think"] is True
    assert req["messages"][-1]["content"] == "hi"


def test_think_none_omits_the_flag_but_keeps_the_suffix():
    # Very old Ollama servers reject the `think` key outright.
    _, req = _chat({"model": "qwen2.5:3b", "think": None}, [(200, _streamed(["ok"]))])
    assert "think" not in req
    assert req["messages"][-1]["content"] == "hi /no_think"


def test_no_double_suffix():
    events = list(OllamaProvider({})._build_request(
        [{"role": "user", "content": "hi /no_think"}], tools=None
    )["messages"])
    assert events[-1]["content"] == "hi /no_think"


def test_input_messages_are_not_mutated():
    messages = [{"role": "system", "content": "You are RC."},
                {"role": "user", "content": "hello"}]
    OllamaProvider({})._build_request(messages, tools=None)
    assert messages[-1]["content"] == "hello"  # the caller's list is untouched


def test_custom_keep_alive_is_honored():
    _, req = _chat({"model": "qwen3:4b", "keep_alive": "2h"}, [(200, _streamed(["ok"]))])
    assert req["keep_alive"] == "2h"


def test_custom_temperature_and_tokens_reach_the_options():
    _, req = _chat({"temperature": 0.2, "max_tokens": 512}, [(200, _streamed(["ok"]))])
    assert req["options"] == {"temperature": 0.2, "num_predict": 512, "num_ctx": 8192}


def test_num_ctx_is_configurable():
    # The tool schemas alone run past Ollama's 2048-4096 default; a small
    # VRAM machine can trade speed down, a big one up.
    _, req = _chat({"num_ctx": 16384}, [(200, _streamed(["ok"]))])
    assert req["options"]["num_ctx"] == 16384


# ---- warm-up: prefill without generation ----


def test_warm_up_prefills_with_a_one_token_request():
    server = OllamaServer()
    try:
        server.script((200, [{"message": {"content": ""}, "done": True}]))
        provider = OllamaProvider({"base_url": server.base_url, "model": "qwen3:4b"})
        result = provider.warm_up(
            [{"role": "system", "content": "You are RC."},
             {"role": "user", "content": "warm up"}],
            tools=[{"name": "t"}],
        )
        assert result == {"ok": True, "model": "qwen3:4b", "error": None}
        req = server.requests[0]
        assert req["stream"] is False
        assert req["options"]["num_predict"] == 1  # prefill only, no generation
        assert req["options"]["num_ctx"] == 8192
        assert req["keep_alive"] == "30m"
        assert req["tools"] == [{"name": "t"}]
    finally:
        server.close()


def test_warm_up_reports_model_not_pulled():
    server = OllamaServer()
    try:
        server.script((404, [{"error": 'model "qwen3:4b" not found, try pulling it first'}]))
        provider = OllamaProvider({"base_url": server.base_url, "model": "qwen3:4b"})
        result = provider.warm_up([{"role": "user", "content": "warm up"}])
        assert result["ok"] is False
        assert "ollama pull qwen3:4b" in result["error"]
    finally:
        server.close()


def test_warm_up_reports_server_down():
    provider = OllamaProvider({"base_url": "http://127.0.0.1:1", "timeout": 5})
    result = provider.warm_up([{"role": "user", "content": "warm up"}])
    assert result["ok"] is False
    assert "not running" in result["error"]
    assert "ollama serve" in result["error"]


# ---- streaming decode ----


def test_streaming_chunks_become_tokens_then_done():
    events, _ = _chat({}, [(200, _streamed(["Hel", "lo, ", "world", "!"]))])
    tokens = [e for e in events if e["type"] == "tokens"]
    done = events[-1]
    assert done["type"] == "done"
    assert done["content"] == "Hello, world!"
    assert done["tool_calls"] is None
    # Nothing was lost between the token events and the final content.
    assert "".join(t["content"] for t in tokens) == "Hello, world!"


def test_tool_calls_are_normalized_to_string_arguments():
    # Ollama sends tool_calls with dict arguments; the executor expects
    # OpenAI-style JSON-string arguments.
    chunk = {
        "model": "m",
        "message": {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"function": {"name": "open_app", "arguments": {"name": "firefox"}}}],
        },
        "done": False,
    }
    events, _ = _chat({}, [(200, [chunk, {"message": {"content": ""}, "done": True}])])
    done = events[-1]
    assert done["tool_calls"] == [{
        "id": "",
        "type": "function",
        "function": {"name": "open_app", "arguments": '{"name": "firefox"}'},
    }]


def test_blank_lines_and_junk_lines_in_the_stream_are_skipped():
    # A proxy or a torn write can slip a blank or garbage line in; the
    # stream must survive it.
    raw = (
        "\n"
        + json.dumps({"message": {"content": "Hel"}, "done": False}) + "\n"
        + "this is not json\n"
        + json.dumps({"message": {"content": "lo"}, "done": False}) + "\n"
        + "\n"
        + json.dumps({"message": {"content": ""}, "done": True}) + "\n"
    )
    events, _ = _chat({}, [(200, raw)])
    done = events[-1]
    assert done["type"] == "done"
    assert done["content"] == "Hello"
    assert "final" not in done  # a clean stream is not an error event


def test_error_events_carry_final_flag():
    # The planner and executor pass 'final' error events straight to the
    # speaker; without the flag the reply would be lost.
    events, _ = _chat({}, [(404, [])])
    assert events[0].get("final") is True


# ---- error mapping: spoken, actionable replies ----


def test_server_down_is_an_actionable_spoken_error():
    # Nothing listens on this port: the connect error must become a done
    # event that says how to start Ollama — not an exception.
    provider = OllamaProvider({"base_url": "http://127.0.0.1:1",
                               "model": "qwen2.5:3b", "timeout": 5})
    events = list(provider.chat([{"role": "user", "content": "hi"}]))
    assert len(events) == 1
    done = events[0]
    assert done["type"] == "done"
    assert done["final"] is True
    assert "not running" in done["content"]
    assert "ollama serve" in done["content"]
    assert "ollama pull qwen2.5:3b" in done["content"]


def test_model_not_found_tells_the_pull_command():
    body = [{"error": 'model "qwen9:99b" not found, try pulling it first'}]
    server = OllamaServer()
    try:
        server.script((404, body))
        provider = OllamaProvider({"base_url": server.base_url, "model": "qwen9:99b"})
        events = list(provider.chat([{"role": "user", "content": "hi"}]))
        done = events[-1]
        assert done["final"] is True
        assert "ollama pull qwen9:99b" in done["content"]
        assert "not pulled" in done["content"]
    finally:
        server.close()


def test_other_http_errors_are_surfaced():
    events, _ = _chat({"model": "m"}, [(500, [{"error": "boom"}])])
    done = events[-1]
    assert done["final"] is True
    assert "HTTP 500" in done["content"]
    assert "boom" in done["content"]


def test_connect_timeout_maps_to_not_running():
    # A black-holed address (no route/refused is instant; this one is a
    # reserved address that never answers) — the timeout maps to the
    # same actionable message as a refusal.
    provider = OllamaProvider({"base_url": "http://10.255.255.1:11434",
                               "timeout": 0.3})
    events = list(provider.chat([{"role": "user", "content": "hi"}]))
    assert events[0]["final"] is True
    assert "not running" in events[0]["content"]
