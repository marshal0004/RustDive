"""The RC wake word: decides whether a transcript addresses the assistant.

The voice stack hands every finished sentence here before anything else runs,
so this sits on the hot path of every spoken interaction. It borrows the
normalize-and-match approach of LocalDive's voice commands, with one grammar:
an optional greeting ("hey", "ok", ...), then the name "rc" (however the
recognizer spelled it), then the request.
"""

from __future__ import annotations

import unicodedata
from typing import Literal

Wake = Literal["awake", "asleep"]
"""Awake: the sentence addresses RC. Asleep: it does not; stay quiet."""

_GREETINGS = "hey|hay|heya|ok|okay|oh|hi|yo|oi|हे|ओके|अरे|हाय|ये|ए"
"""Said before the name. "ये" and "ए" are how a Hindi decoder writes the
spoken "hey" of an English sentence."""
_SPELLINGS = ("rc", "arcee", "arsea", "आरसी", "आर्सी", "अर्जी")
"""How recognizers spell the name: Latin, and Devanagari — a recognizer set
to Hindi writes the spoken name in Devanagari, never as "rc"."""
_PAIRS = (("r", "c"), ("are", "see"), ("आर", "सी"))
"""Or the name spelled as two words."""
_IRON_MAN = ("jarvis", "jervis", "carvis", "friday", "जार्विस", "जारविस", "जर्विस", "जरविस",
             "फ्राइडे", "फ्रायडे")
"""The Iron Man names, "hey jarvis" / "hey friday" — the phrases the audio
spotter listens for. In text they wake RC only after a greeting: a bare
"friday" in a sentence is a weekday, not a call. "जर्विस" and "जरविस" are
the schwa-deleted spellings: Hindi drops the first vowel of "jarvis", so
the name never carries the "ा". "carvis" is what a recognizer hears when
the speaker's J sounds hard (recorded by the end-to-end test on real
speech)."""
_FUSED = ("एजर्विस", "एफ्राइडे")
"""The greeting fused into the name as one word: a Hindi decoder hears
"hey jarvis" as "ए" + "जर्विस" but writes it fused ("एजर्विस"). The fusion
already carries the greeting, so it wakes RC on its own."""
_COMMANDS = ("wake up", "you there", "you awake", "are you there")
"""The name plus one of these wakes RC with no request attached."""

_PUNCT = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~।॥"
"""Stripped from the edges of words: recognizers punctuate the name ("rc,")
and Hindi sentences end in a danda ("।"), so a punctuated word is not junk."""
_JOINERS = "\u200c\u200d"
"""Zero-width joiner and non-joiner: Devanagari conjuncts are written with them."""


def _is_word(word: str) -> bool:
    """A word of letters, optionally carrying combining marks.

    Devanagari writes its vowels as combining marks — the name आरसी ends in
    ी — and str.isalpha rejects a mark, so marks count as word characters
    here or every Hindi word would be thrown away.
    """
    return bool(word) and all(
        ch.isalpha() or unicodedata.category(ch).startswith("M") or ch in _JOINERS
        for ch in word
    )


def _normalize(text: str) -> list[str]:
    """Lower-case words with edge punctuation stripped, in recognition order."""
    cleaned = text.lower().replace(".", " ")
    words = []
    for token in cleaned.split():
        word = token.strip(_PUNCT)
        if _is_word(word):
            words.append(word)
    return words


def _is_name(word: str, words: list[str], index: int, greeted: bool = False) -> bool:
    """Is `words[index]` (with its neighbor) the name?

    greeted: the word follows a greeting, which is what the Iron Man names
    need ("hey jarvis") — they never wake RC on their own.
    """
    if index + 1 < len(words) and (word, words[index + 1]) in _PAIRS:
        return True
    if word in _SPELLINGS:
        return True
    if word in _FUSED:
        return True
    return greeted and word in _IRON_MAN


def _named_after(words: list[str], index: int) -> bool:
    """A greeting at `index` followed by the name (one filler word allowed between)."""
    rest = words[index + 1 :]
    if not rest:
        return False
    if _is_name(rest[0], rest, 0, greeted=True):
        return True
    return len(rest) > 1 and rest[0] in _GREETINGS_SET and _is_name(rest[1], rest, 1, greeted=True)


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

    Everything up to and including the name is dropped — the whole name: a
    two-word spelling ("R.C.", "are see", "आर सी") drops both words, or its
    second word leaks into every command ("c open the browser"). wake-only
    commands ("rc, wake up") return the empty string, meaning RC should
    greet back.
    """
    words = _normalize(text)
    for index, word in enumerate(words):
        if _is_name(word, words, index):
            return _tail(words, index + 1 + _pair_len(words, index))
        if word in _GREETINGS_SET and _named_after(words, index):
            # Skip greeting and name: the name starts at index + 2 at the
            # latest (greeting, optional filler, name).
            if _is_name(words[index + 1], words, index + 1, greeted=True):
                return _tail(words, index + 2 + _pair_len(words, index + 1))
            return _tail(words, index + 3 + _pair_len(words, index + 2))
    return None


def _pair_len(words: list[str], index: int) -> int:
    """Extra words past index the name occupies: 1 for a pair ("r c"), else 0."""
    return 1 if index + 1 < len(words) and (words[index], words[index + 1]) in _PAIRS else 0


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
