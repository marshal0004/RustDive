"""The RC wake word: decides whether a transcript addresses the assistant.

The voice stack hands every finished sentence here before anything else runs,
so this sits on the hot path of every spoken interaction. It borrows the
normalize-and-match approach of LocalDive's voice commands, with one grammar:
an optional greeting ("hey", "ok", ...), then the name "rc" (however the
recognizer spelled it), then the request.
"""

from __future__ import annotations

from typing import Literal

Wake = Literal["awake", "asleep"]
"""Awake: the sentence addresses RC. Asleep: it does not; stay quiet."""

_GREETINGS = "hey|hay|heya|ok|okay|oh|hi|yo|oi"
"""Said before the name."""
_SPELLINGS = ("rc", "are see", "arcee", "arsea", "r c")
"""How recognizers spell the name."""
_COMMANDS = ("wake up", "you there", "you awake", "are you there")
"""The name plus one of these wakes RC with no request attached."""


def _normalize(text: str) -> list[str]:
    """Lower-case words with punctuation dropped, in recognition order."""
    cleaned = text.lower().replace(".", " ")
    return [w for w in cleaned.split() if w.isalpha()]


def _is_name(word: str, words: list[str], index: int) -> bool:
    """Is `words[index]` (with its neighbor) the name?"""
    if word == "r" and index + 1 < len(words) and words[index + 1] == "c":
        return True
    if word == "are" and index + 1 < len(words) and words[index + 1] == "see":
        return True
    return word in ("rc", "arcee", "arsea")


def _named_after(words: list[str], index: int) -> bool:
    """A greeting at `index` followed by the name (one filler word allowed between)."""
    rest = words[index + 1 :]
    if not rest:
        return False
    if _is_name(rest[0], rest, 0):
        return True
    return len(rest) > 1 and rest[0] in _GREETINGS_SET and _is_name(rest[1], rest, 1)


_GREETINGS_SET = frozenset(_GREETINGS.split("|"))


def wake_word(text: str) -> Wake:
    """Did the sentence call RC by name?

    The name may be wrapped in a greeting; anything before it is ignored, as
    people often ramble into commands ("so, ok rc, open the mail").
    """
    words = _normalize(text)
    for index, word in enumerate(words):
        if _is_name(word, words, index):
            return "awake"
        if word in _GREETINGS_SET and _named_after(words, index):
            return "awake"
    return "asleep"


def request(text: str) -> str | None:
    """The part of a waking sentence that is the actual request, or None.

    Everything up to and including the name is dropped; wake-only commands
    ("rc, wake up") return the empty string, meaning RC should greet back.
    """
    words = _normalize(text)
    for index, word in enumerate(words):
        if _is_name(word, words, index):
            return _tail(words, index + 1)
        if word in _GREETINGS_SET and _named_after(words, index):
            # Skip greeting and name: the name starts at index + 2 at the
            # latest (greeting, optional filler, name).
            if _is_name(words[index + 1], words, index + 1):
                return _tail(words, index + 2)
            return _tail(words, index + 3)
    return None


def _tail(words: list[str], start: int) -> str | None:
    rest = words[start:]
    if not rest:
        return ""
    command = " ".join(rest)
    if command in _COMMANDS:
        return ""
    return command
# >>> rust-anything: wake-rs is on. `rust-anything disable ../rust/wake-rs` removes this block.
def _rust_anything_wake_rs():
    import importlib, os, sys
    mode = os.environ.get("RUST_ANYTHING_MODE")
    if mode == "old" or os.environ.get("RUST_ANYTHING_UNIT_WAKE") == "original":
        return
    at = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../rust/wake-rs/python"))
    sys.path.insert(0, at)
    try:
        native = importlib.import_module("wake_rs")
    except ImportError:
        if mode == "new":
            raise
        return
    finally:
        sys.path.remove(at)
    globals().update({name: getattr(native, name) for name in ["wake_word", "request"]})


_rust_anything_wake_rs()
del _rust_anything_wake_rs
# <<< rust-anything: wake-rs
