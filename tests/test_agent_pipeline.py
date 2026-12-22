"""End-to-end system test: the whole brain over the Ollama wire protocol.

RCSession -> Friday's real Agent (real planner, executor, memory and
plugin tools) -> the real provider stack (registry -> OllamaProvider)
-> an HTTP server on loopback speaking Ollama's /api/chat NDJSON
protocol. Nothing in RC's code path is monkeypatched: the request
travels the full production route and only the model at the other end
of the wire is scripted. This is the test that fails when a fresh
install cannot even build its default provider (the ModuleNotFoundError
crash) or when a provider error kills the microphone loop instead of
being spoken.
"""

import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent.parent
sys.path.insert(0, str(HERE))                # rc package
sys.path.insert(0, str(HERE / "vendor" / "friday"))

from rc.session import RCSession  # noqa: E402

_REPLY = "The sea is calm tonight, the pipeline works."


class OllamaServer:
    """Loopback HTTP server speaking Ollama's /api/chat NDJSON protocol."""

    def __init__(self):
        self.requests: list[dict] = []
        self.replies: list[list[dict]] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802 — http.server's naming
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                outer.requests.append(json.loads(body))
                if not outer.replies:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(b'{"error": "no scripted reply"}')
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                for chunk in outer.replies.pop(0):
                    self.wfile.write(json.dumps(chunk).encode() + b"\n")
                self.wfile.flush()

            def log_message(self, *args):
                pass

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self._httpd.serve_forever, daemon=True).start()
        self.base_url = f"http://127.0.0.1:{self._httpd.server_port}"

    def script_answer(self, text: str) -> None:
        """One assistant answer, streamed as NDJSON content chunks."""
        self.replies.append([
            {"model": "m", "message": {"role": "assistant", "content": text},
             "done": False},
            {"model": "m", "message": {"role": "assistant", "content": ""},
             "done": True, "done_reason": "stop"},
        ])

    def close(self):
        self._httpd.shutdown()
        self._httpd.server_close()


def _make_agent():
    from agent.core import Agent
    from core.registry import discover_plugins

    discover_plugins()
    return Agent(language="english")


def _point_provider_at(monkeypatch, base_url: str, tmp_path: Path) -> None:
    """Route Friday's provider config at the given Ollama base URL."""
    import config.providers

    toml = tmp_path / "providers.toml"
    toml.write_text(
        "[default]\nprovider = \"ollama\"\n\n"
        f"[ollama]\nbase_url = \"{base_url}\"\nmodel = \"qwen2.5:3b\"\n"
    )
    monkeypatch.setattr(config.providers, "CONFIG_PATH", str(toml))
    # llm.py caches the provider between requests; a rerouted config
    # must build a fresh one — and monkeypatch restores the cache at
    # teardown so later tests see their own provider, not our dead server.
    import agent.llm

    monkeypatch.setattr(agent.llm, "_provider", None)


def test_full_pipeline_over_the_ollama_wire(monkeypatch, tmp_path):
    """Wake gate -> session -> real agent -> planner -> provider -> HTTP ->
    NDJSON -> executor -> final event -> spoken reply."""
    server = OllamaServer()
    try:
        # LLM call 1 (planner): a one-task plan that needs no tool.
        plan = json.dumps([{"id": "task_1", "description": "Say the poem",
                            "tool": "none", "args": {}, "dependencies": []}])
        server.replies.append([
            {"message": {"role": "assistant", "content": plan}, "done": False},
            {"message": {"role": "assistant", "content": ""}, "done": True},
        ])
        # LLM call 2 (executor): the answer RC will speak.
        server.script_answer(_REPLY)

        _point_provider_at(monkeypatch, server.base_url, tmp_path)
        agent = _make_agent()
        said = []
        session = RCSession(agent, on_say=said.append)

        assert session.hear_and_say("rc say a short poem about the sea") is True
        assert said == [_REPLY]

        # The wire saw the two real LLM calls with the full request shape.
        assert len(server.requests) == 2
        for request in server.requests:
            assert request["model"] == "qwen2.5:3b"
            assert request["stream"] is True
            assert request["keep_alive"] == "30m"
            assert request["messages"][-1]["content"].endswith("/no_think")
    finally:
        server.close()


def test_dead_ollama_is_spoken_not_fatal(monkeypatch, tmp_path):
    """The exact production crash: the brain's model server is unreachable.
    RC must speak an actionable error and stay alive for the next request."""
    # A port with nothing listening on it.
    dead = OllamaServer()
    dead_port = dead._httpd.server_port
    dead.close()

    _point_provider_at(monkeypatch, f"http://127.0.0.1:{dead_port}", tmp_path)
    agent = _make_agent()
    said = []
    session = RCSession(agent, on_say=said.append)

    start = time.monotonic()
    assert session.hear_and_say("rc say a short poem about the sea") is True
    assert time.monotonic() - start < 30  # refuses fast; no 300s hang
    assert len(said) == 1
    spoken = said[0].lower()
    assert "not running" in spoken
    assert "ollama serve" in spoken
    assert "ollama pull qwen2.5:3b" in spoken

    # The loop survived: a follow-up still reaches the agent (and gets
    # the same honest error while the server is down — no crash).
    assert session.hear_and_say("another one please") is True
    assert len(said) == 2
    assert "not running" in said[1].lower()
