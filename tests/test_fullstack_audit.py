"""Regression tests for the full-stack wiring audit.

Two real bugs were found when re-checking that every Friday feature is
actually reachable through RC:

1. ``make_agent`` never called Friday's ``discover_plugins()`` — Friday's
   own ``main.py`` does it before building an agent, so without it RC's
   agent had ZERO tools: no memory, no filesystem, no web, nothing.
2. Long-term memory only reaches disk inside ``run_maintenance()``; Friday's
   desktop API server calls it after requests, RC did not — so everything
   RC remembered died with the process.

These tests pin both fixes, using a stub LLM provider (no network).
"""

import sys
from pathlib import Path

HERE = Path(__file__).parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "vendor" / "friday"))


class _StubProvider:
    """Speaks Friday's event protocol.

    The planner and the executor each call chat() once per LLM turn, so a
    tool-using reply must offer the tool call on EVERY turn until the tool
    result comes back in the messages (then the loop ends with plain text).
    """

    def __init__(self, cfg) -> None:
        self.tool_offered = False

    def chat(self, messages, tools=None):
        seen_tool_result = any(m.get("role") == "tool" for m in messages)
        if not seen_tool_result:
            yield {
                "type": "done",
                "content": "",
                "tool_calls": [
                    {
                        "id": "c1",
                        "type": "function",
                        "function": {
                            "name": "remember",
                            "arguments": '{"key": "audit_test", "value": "passed"}',
                        },
                    }
                ],
            }
        else:
            yield {"type": "done", "content": "Remembered.", "tool_calls": None}


def _install_stub(monkeypatch):
    """Route Friday's llm at the stub — at the call site.

    agent.llm binds ``get_provider`` at import time, so patching the
    providers package alone only works when agent.llm has not been
    imported yet (import-order-dependent, and any test that builds a
    real agent first silently disables the stub). Patching agent.llm
    itself makes the stub stick regardless of which test ran before.
    """
    import agent.llm
    import providers
    import providers.registry as reg

    reg.register_provider("stub", _StubProvider)
    stub = lambda name=None: _StubProvider({})  # noqa: E731
    monkeypatch.setattr(providers, "get_provider", stub)
    monkeypatch.setattr(agent.llm, "get_provider", stub)
    monkeypatch.setattr(agent.llm, "_provider", None)


def test_agent_has_tools(monkeypatch):
    """The tool-discovery fix: RC's agent must load Friday's plugin tools."""
    _install_stub(monkeypatch)
    from rc.__main__ import make_agent

    agent = make_agent()
    names = {d["function"]["name"] for d in agent._tool_defs}
    assert len(names) >= 50, f"expected Friday's tool set, got {len(names)}"
    assert "remember" in names and "recall" in names, "memory tools missing"
    assert "search_memory" in names, "memory search tool missing"


def test_tool_runs_and_memory_persists(monkeypatch):
    """A request through RCSession executes a tool and the memory lands on disk."""
    _install_stub(monkeypatch)
    import json

    import core.memory as memory_mod

    # Hermetic: forget whatever earlier tests left in the process's memory.
    # The memory_recall reflex reads the vector/embedding stores; stale
    # pickles from a previous run would answer "Relevant memories" and
    # swallow the request before the planner could store it.
    import core.memory as memory_mod  # noqa: F811 — kept for symmetry below
    from core.memory import EmbeddingEngine, LongTermMemory, VectorMemory, WorkingMemory

    long_term_file = memory_mod._long_term._file_path
    Path(long_term_file).parent.mkdir(exist_ok=True)
    for pkl in Path(long_term_file).parent.glob("*.pkl"):
        pkl.unlink()
    memory_mod._long_term = LongTermMemory(long_term_file)
    memory_mod._vector = VectorMemory()
    memory_mod._embeddings = EmbeddingEngine()
    memory_mod._working = WorkingMemory()
    memory_mod._manager.long_term = memory_mod._long_term
    memory_mod._manager.vector = memory_mod._vector
    memory_mod._manager.embeddings = memory_mod._embeddings
    memory_mod._manager.working = memory_mod._working
    if Path(long_term_file).exists():
        Path(long_term_file).unlink()
    memory_mod._long_term._entries.clear()
    memory_mod._long_term._dirty = False

    from rc.session import RCSession
    from rc.__main__ import make_agent

    session = RCSession(make_agent(), on_say=lambda t: None)
    assert session.hear_and_say("rc remember that the audit test passed")
    store = Path(long_term_file)
    assert store.exists(), "run_maintenance was not called: nothing persisted"
    data = json.loads(store.read_text())
    keys = list(data.keys()) if isinstance(data, dict) else [str(e) for e in data]
    assert any("audit_test" in k for k in keys), f"the remembered key is missing: {keys[:5]}"
