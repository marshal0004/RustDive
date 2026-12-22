Wake-word models for RC, vendored from sherpa-onnx's open-vocabulary
keyword-spotting release:

  sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01
  https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models

License: Apache-2.0 (the sherpa-onnx models are Apache-2.0; the
GigaSpeech-training caveat applies to the training data, not to using
the trained model for keyword spotting).

Files (int8 quantized, ~5.5 MB total):
  encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx
  decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx
  joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx
  tokens.txt            the BPE vocabulary
  bpe.model             the tokenizer (for regenerating keywords.txt)
  keywords.txt          RC's wake phrases, in BPE tokens

The keywords file was generated with:

  sherpa-onnx-cli text2token --tokens-type bpe --bpe-model bpe.model \
      --tokens tokens.txt raw.txt keywords.txt

with raw.txt:

  HEY JARVIS
  HEY FRIDAY
  HEY ARE SEE

"HEY ARE SEE" spells the name the way it is spoken ("arr-see"), like the
("are", "see") pair the text wake gate already accepts. text2token's own
spelling of "HEY RC" produced "▁HE Y ▁ R ▁C" — a lone space token followed
by a bare "R", a path the model never emits, so that keyword never fired
on any speech (verified against real recordings; see
tests/test_voice_e2e.py).

To add a wake name: put the phrase (uppercase, spelled as spoken) in a copy
of raw.txt, re-run the command above, and add the phrase -> name mapping in
rc/wakeword.py (NAMES). No training involved: the spotter is
open-vocabulary.
