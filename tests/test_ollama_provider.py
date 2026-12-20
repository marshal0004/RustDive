"""Regression tests for Friday's Ollama provider request construction.

RC is a voice assistant: thinking models must not think (30-60s of hidden
tokens before the first word), and the model must stay warm between
requests. These tests pin both behaviors with a fake ollama client, so
they run without an Ollama server.
"""

import sys
from pathlib import Path

import pytest

HERE = Path(__file__).parent.parent
sys.path.insert(0, str(HERE / "vendor" / "friday"))


class _FakeOllama:
    """Stands in for the ollama package; records the last request."""

    last_request = None

    def __init__(self, host=None):
        pass

    @staticmethod
    def chat(**request):
        _FakeOllama.last_request = request
        yield {"message": {"content": "Done."}}


@pytest.fixture()
def provider_module(monkeypatch):
    fake = types_module = type(sys)("ollama")
    fake.Client = _FakeOllama
    monkeypatch.setitem(sys.modules, "ollama", fake)
    from providers import ollama as mod

    return mod


def _chat(mod, cfg, messages):
    prov = mod.OllamaProvider(cfg)
    events = list(prov.chat(messages, tools=[{"name": "t"}]))
    assert events[-1] == {"type": "done", "content": "Done.", "tool_calls": None}
    return _FakeOllama.last_request


def test_default_sends_think_false_and_suffix(provider_module):
    req = _chat(provider_module, {"model": "qwen3:4b"},
                [{"role": "user", "content": "remember I drink chai"}])
    assert req["think"] is False
    assert req["keep_alive"] == "30m"
    assert req["messages"][-1]["content"] == "remember I drink chai /no_think"


def test_think_true_disables_the_suffix(provider_module):
    req = _chat(provider_module, {"model": "qwen3:4b", "think": True},
                [{"role": "user", "content": "hard puzzle"}])
    assert req["think"] is True
    assert req["messages"][-1]["content"] == "hard puzzle"


def test_think_none_omits_the_flag_but_keeps_the_suffix(provider_module):
    # Very old Ollama servers reject the `think` key outright.
    req = _chat(provider_module, {"model": "qwen2.5:3b", "think": None},
                [{"role": "user", "content": "hi"}])
    assert "think" not in req
    assert req["messages"][-1]["content"] == "hi /no_think"


def test_no_double_suffix(provider_module):
    req = _chat(provider_module, {"model": "qwen3:4b"},
                [{"role": "user", "content": "hi /no_think"}])
    assert req["messages"][-1]["content"] == "hi /no_think"


def test_input_messages_are_not_mutated(provider_module):
    messages = [{"role": "system", "content": "You are RC."},
                {"role": "user", "content": "hello"}]
    _chat(provider_module, {"model": "qwen3:4b"}, messages)
    assert messages[-1]["content"] == "hello"  # the caller's list is untouched


def test_custom_keep_alive_is_honored(provider_module):
    req = _chat(provider_module, {"model": "qwen3:4b", "keep_alive": "2h"},
                [{"role": "user", "content": "hi"}])
    assert req["keep_alive"] == "2h"
