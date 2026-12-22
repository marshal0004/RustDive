"""Filters for recognizer output that no assistant should act on.

A local Whisper model hallucinates on silence and noise: it repeats a word
it liked ("आद आद अद अद"), or produces its training-data catchphrases
("thank you", "thanks for watching"). None of that is speech, but with the
awake window open each such sentence would otherwise burn an agent call.

The rules are the ones Jiwa (github.com/AryaBandhu/jiwa, app/speech.js
`suspicious`) runs in production on the same class of models:

- a whole sentence that is one word repeated four or more times;
- Whisper's known catchphrases, matched in full (never as substrings, so
  "open the thank you app" survives);
- bracketed and music-note artifacts ("[Music]", "♪ ...").

One Jiwa rule needs the seconds of audio behind the transcript (more words
than speech can carry) and is not ported: the session sees text only.
"""

from __future__ import annotations

import re

_HALLUCINATION = re.compile(
    r"\[.*\]|\(.*\)|♪.*|you|thank you|thanks for watching|आप|धन्यवाद",
    re.IGNORECASE | re.UNICODE,
)
"""Matched against the whole trimmed sentence, never inside it. "you" and
"thank you" are what Whisper writes when it hears room tone; the Hindi
variants (आप, धन्यवाद) cover the recognizer set to Hindi."""

_LOOP = re.compile(r"(.{2,48}?)(?: \1){3,}")
"""A sentence that is nothing but one word (2-48 chars) said four times."""


def is_junk(text: str) -> bool:
    """True when the transcript is recognizer noise, not speech.

    Cheap (two regex passes) and conservative: anything with structure —
    two different words, punctuation inside, a question — passes through.
    """
    stripped = text.strip().lower()
    if not stripped:
        return True
    # Punctuation is how the recognizer decorates a hallucination; the
    # words underneath decide.
    words = re.sub(r"[.,!?।]", "", stripped).split()
    if not words:
        return True
    sentence = " ".join(words)
    if len(words) >= 4 and _LOOP.fullmatch(sentence):
        return True
    return _HALLUCINATION.fullmatch(sentence) is not None
