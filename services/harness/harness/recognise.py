"""Speech to text on this laptop, as it is said. Whisper is better with unusual sentences, but cannot listen live."""

import os
from functools import cache
from pathlib import Path

from .audio import RATE

_BITE_S = 1.5       # the model hears in steps of this length, so the end needs quiet after it


@cache
def _model():
    import numpy        # noqa: F401  loaded here, so that everything else works without the model
    import sherpa_onnx
    folder = Path(os.environ.get("SPEECH_MODEL_DIR", "/models/speech"))
    return sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=str(folder / "tokens.txt"), encoder=str(folder / "encoder.onnx"),
        decoder=str(folder / "decoder.onnx"), joiner=str(folder / "joiner.onnx"),
        num_threads=1, sample_rate=RATE, feature_dim=80, decoding_method="greedy_search")


def load() -> None:
    _model()


class Draft:
    """The words of one turn, so far."""

    def __init__(self):
        self._stream = _model().create_stream()

    def feed(self, pcm: bytes) -> str:
        import numpy
        self._stream.accept_waveform(RATE, numpy.frombuffer(pcm, numpy.int16).astype(numpy.float32) / 32768)
        while _model().is_ready(self._stream):
            _model().decode_stream(self._stream)
        return _model().get_result(self._stream).strip()

    def finish(self) -> str:
        return self.feed(bytes(2 * round(RATE * _BITE_S)))
