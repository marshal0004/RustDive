"""Try fixed 'hey rc' keyword encodings against the real audio fixture."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from measure_kws import FIXTURES, MODEL_DIR, load_blocks  # noqa: E402

CANDIDATES = [
    "▁HE Y ▁ R ▁C",     # current, dead
    "▁HE Y ▁ARE ▁SEE",  # spoken "arr see"
    "▁HE Y ▁ARE ▁SE E",
    "▁HE Y R C",
]


def run_with_keywords(lines: list[str], wav: str, threshold: float) -> list[str]:
    import sherpa_onnx

    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
        handle.write("\n".join(lines) + "\n")
        path = handle.name
    ks = sherpa_onnx.KeywordSpotter(
        encoder=str(MODEL_DIR / "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        decoder=str(MODEL_DIR / "decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        joiner=str(MODEL_DIR / "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        tokens=str(MODEL_DIR / "tokens.txt"),
        num_threads=1,
        keywords_file=path,
        keywords_threshold=threshold,
        provider="cpu",
    )
    stream = ks.create_stream()
    hits: list[str] = []
    for block in load_blocks(FIXTURES / wav):
        stream.accept_waveform(16_000, block)
        while ks.is_ready(stream):
            ks.decode_streams([stream])
            result = ks.get_result(stream)
            if result:
                hits.append(result.strip().lower())
                ks.reset_stream(stream)
    Path(path).unlink()
    return hits


def main() -> None:
    base = [
        "▁HE Y ▁JA R VI S",
        "▁HE Y ▁F RI DAY",
    ]
    for candidate in CANDIDATES:
        for wav in ("hey_rc.wav", "chatter.wav"):
            for threshold in (0.25, 0.20, 0.15):
                hits = run_with_keywords(base + [candidate], wav, threshold)
                mark = "PASS" if (hits if wav == "hey_rc.wav" else not hits) else "FAIL"
                print(f"{candidate!r:<24} {wav:<14} thr={threshold}: {mark} {hits}")


if __name__ == "__main__":
    main()
