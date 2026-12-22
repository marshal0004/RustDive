"""Friday's Ollama provider, speaking the server's HTTP API directly.

The `ollama` pip package used to be a hard import here — a dependency
declared nowhere (not in pyproject, not in requirements): every fresh
install crashed with ModuleNotFoundError the moment the default provider
was built, before RC could say a word. The client is a thin wrapper over
``POST /api/chat`` anyway, and httpx is already a core dependency, so
this provider speaks that wire format itself: NDJSON, one JSON object
per line, exactly as documented in Ollama's docs/api.md.

The failure modes a voice assistant actually hits become spoken,
actionable replies (the planner and executor pass provider error events
straight through to the speaker) instead of a traceback that kills the
microphone loop:

  - server not running  -> how to start it
  - model not pulled    -> the exact ``ollama pull`` line to run
"""

from __future__ import annotations

import json
import time
from collections.abc import Generator
from typing import Any

import httpx

from providers.base import BaseProvider
from providers.registry import register_provider

_MODEL_MISSING = "not found, try pulling it first"
"""Ollama's exact wording in the 404 body when the model is not pulled."""


class OllamaProvider(BaseProvider):
    @property
    def name(self) -> str:
        return "ollama"

    def __init__(self, config: dict[str, Any]):
        super().__init__(config)
        self._base_url = str(config.get("base_url", "http://localhost:11434")).rstrip("/")
        # The first request may have to load the model into memory (tens of
        # seconds on CPU); keep_alive keeps later requests warm, and the
        # timeout must cover that first load.
        self._timeout = float(config.get("timeout", 300))
        self._client: httpx.Client | None = None

    # ---- the wire ----

    def _ensure_client(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=self._timeout)
        return self._client

    def _build_request(self, messages: list[dict], tools: list[dict] | None) -> dict[str, Any]:
        """The /api/chat JSON body: the same contract the ollama client sent."""
        model = self.config.get("model", "qwen2.5:3b")
        temperature = self.config.get("temperature", 0.7)
        max_tokens = self.config.get("max_tokens", 2048)
        # Thinking models (qwen3 & co.) burn 30-60s of hidden "thinking"
        # tokens before the first word; a voice assistant can't wait for
        # that. `think=False` is Ollama's server-side switch (0.9+); the
        # /no_think suffix on the last user message covers old installs
        # and models that ignore the API flag. Both are harmless on
        # non-thinking models.
        think = self.config.get("think", False)
        if think is not True:  # /no_think even when think=None (old servers)
            messages = [dict(m) for m in messages]
            for m in reversed(messages):
                if m.get("role") == "user":
                    content = m.get("content", "")
                    if not str(content).rstrip().endswith("/no_think"):
                        m["content"] = f"{content} /no_think"
                    break

        request: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "tools": tools,
            "stream": True,
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
                # Ollama's own context default is 2048-4096 tokens; the
                # tool schemas alone run past that, and a silently
                # truncated prompt quietly wrecks planning. Size the
                # window to the prompt RC actually sends.
                "num_ctx": int(self.config.get("num_ctx", 8192)),
            },
        }
        if think is not None:
            request["think"] = think
        # Keep the model warm between voice requests: without this the
        # default ~5m idle unload makes the first sentence after a pause
        # pay the full model-load latency again.
        request["keep_alive"] = self.config.get("keep_alive", "30m")
        return request

    def warm_up(self, messages: list[dict], tools: list[dict] | None = None) -> dict:
        """Prefill one prompt shape with a one-token reply, no streaming.

        Ollama keeps the KV state of the processed prompt while the model
        stays loaded (keep_alive), so a request sharing this prefix starts
        generating almost immediately. RC calls this at startup for both
        prompt shapes it uses — the planner's and the executor's — so the
        first wake does not pay the model load and the ~10k-token prefill.

        Returns {"ok": bool, "model": str, "error": str | None} — errors
        come back as data, never exceptions, so the caller can surface
        them at startup instead of at the first wake.
        """
        request = self._build_request(messages, tools)
        model = str(request["model"])
        request["stream"] = False
        request["options"]["num_predict"] = 1
        try:
            response = self._ensure_client().post(f"{self._base_url}/api/chat", json=request)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            return {
                "ok": False,
                "model": model,
                "error": (
                    f"Ollama is not running at {self._base_url} "
                    f"({exc.__class__.__name__}). Start it with 'ollama serve' "
                    "or 'systemctl --user start ollama', then make sure the "
                    f"model is pulled: 'ollama pull {model}'."
                ),
            }
        except httpx.HTTPError as exc:
            return {"ok": False, "model": model,
                    "error": f"Ollama connection failed ({exc})."}
        if response.status_code != 200:
            return {"ok": False, "model": model,
                    "error": self._http_error(response, model)["content"]}
        return {"ok": True, "model": model, "error": None}

    def chat(
        self,
        messages: list[dict],
        tools: list[dict] | None = None,
    ) -> Generator[dict, None, None]:
        request = self._build_request(messages, tools)
        model = str(request["model"])
        try:
            with self._ensure_client().stream(
                "POST", f"{self._base_url}/api/chat", json=request
            ) as response:
                if response.status_code != 200:
                    yield self._http_error(response, model)
                    return
                yield from self._stream(response, model)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            yield {
                "type": "done",
                "content": (
                    f"Error: Ollama is not running at {self._base_url} "
                    f"({exc.__class__.__name__}). Start it with 'ollama serve' "
                    "or 'systemctl --user start ollama', then make sure the "
                    f"model is pulled: 'ollama pull {model}'."
                ),
                "tool_calls": None,
                "final": True,
            }
        except httpx.HTTPError as exc:
            yield {
                "type": "done",
                "content": f"Error: Ollama connection failed ({exc}).",
                "tool_calls": None,
                "final": True,
            }

    def _stream(self, response: httpx.Response, model: str) -> Generator[dict, None, None]:
        """Turn the NDJSON stream into the provider event protocol."""
        buffer: list[str] = []
        last_flush = time.monotonic()
        content_parts: list[str] = []
        tool_calls: list[dict] | None = None

        try:
            for line in response.iter_lines():
                line = line.strip()
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError:
                    continue  # a torn line mid-stream is lost, not fatal
                if not isinstance(chunk, dict):
                    continue
                message = chunk.get("message") or {}
                if not isinstance(message, dict):
                    continue

                content = message.get("content")
                if content:
                    buffer.append(str(content))
                    content_parts.append(str(content))
                    now = time.monotonic()
                    if now - last_flush >= 0.05 or len(buffer) >= 5:
                        text = "".join(buffer)
                        buffer.clear()
                        last_flush = now
                        yield {"type": "tokens", "content": text}

                raw_calls = message.get("tool_calls")
                if raw_calls:
                    tool_calls = _normalize_tool_calls(raw_calls)
        except httpx.HTTPError as exc:
            yield {
                "type": "done",
                "content": f"Error: lost the Ollama stream for {model} ({exc}).",
                "tool_calls": None,
                "final": True,
            }
            return

        if buffer:
            yield {"type": "tokens", "content": "".join(buffer)}

        yield {
            "type": "done",
            "content": "".join(content_parts),
            "tool_calls": tool_calls,
        }

    def _http_error(self, response: httpx.Response, model: str) -> dict:
        """Map Ollama's HTTP errors to spoken, actionable messages."""
        body = ""
        try:
            body = response.read().decode("utf-8", errors="replace").strip()
        except httpx.HTTPError:
            pass
        try:
            error_text = str(json.loads(body).get("error", body)) if body else ""
        except json.JSONDecodeError:
            error_text = body

        if response.status_code == 404 and _MODEL_MISSING in error_text:
            return {
                "type": "done",
                "content": (
                    f"Error: the model '{model}' is not pulled on this machine. "
                    f"Run 'ollama pull {model}' first, then ask me again."
                ),
                "tool_calls": None,
                "final": True,
            }
        return {
            "type": "done",
            "content": f"Error: Ollama returned HTTP {response.status_code}: {error_text[:200]}",
            "tool_calls": None,
            "final": True,
        }


def _normalize_tool_calls(raw_calls: list) -> list[dict]:
    """Ollama sends tool_calls as plain JSON dicts with dict arguments;
    the executor expects OpenAI-style string arguments."""
    normalized = []
    for tc in raw_calls:
        if not isinstance(tc, dict):
            continue
        fn = tc.get("function") or {}
        name = fn.get("name", "?")
        args = fn.get("arguments", {})
        if isinstance(args, dict):
            args = json.dumps(args, ensure_ascii=False)
        normalized.append(
            {
                "id": tc.get("id", ""),
                "type": "function",
                "function": {"name": name, "arguments": args},
            }
        )
    return normalized


register_provider("ollama", OllamaProvider)
