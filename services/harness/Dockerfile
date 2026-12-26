# The speech model that listens on this laptop: Kroko's community model for English, CC-BY-SA, https://huggingface.co/Banafo/Kroko-ASR
FROM python:3.12-slim AS speech
ADD --checksum=sha256:c8676e5ff9ac2a85296e53ee0fd4d5fb1db6770e7a7647166eeafe349ade6834 \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06.tar.bz2 /speech.tar.bz2
RUN mkdir -p /models/speech && python -c "import tarfile; tarfile.open('/speech.tar.bz2').extractall('/unpacked', filter='data')" \
    && mv /unpacked/*/*.onnx /unpacked/*/tokens.txt /models/speech/

# The voice that speaks on this laptop: Pocket TTS by Kyutai, CC-BY-4.0, https://huggingface.co/kyutai/pocket-tts
# Its speakers are recordings from the VCTK corpus, CC-BY-4.0, https://datashare.ed.ac.uk/handle/10283/3443
FROM python:3.12-slim AS voice
ADD --checksum=sha256:f4da7c7bd465f7b91e89191487fe90504396a51d6f0bcf94d0787633e2657293 \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-pocket-tts-int8-2026-01-26.tar.bz2 /voice.tar.bz2
ADD --checksum=sha256:10d947a5f12cc0f3b009a91d8b22c2f9e4ecd3c42d9f63ecfbe5b8facb74004c \
    https://huggingface.co/kyutai/tts-voices/resolve/323332d33f997de8394f24a193e1a76df720e01a/vctk/p225_023_enhanced.wav /models/voice/speakers/p225.wav
ADD --checksum=sha256:795e02903a3ffaabdb27a075f4151d19d8e7f5907a13241928283d601d775bf4 \
    https://huggingface.co/kyutai/tts-voices/resolve/323332d33f997de8394f24a193e1a76df720e01a/vctk/p248_023_enhanced.wav /models/voice/speakers/p248.wav
ADD --checksum=sha256:5666c909e99d9c5bd204763d9e8418fa6ff5f50c50bc1c62a3b449d500726c0b \
    https://huggingface.co/kyutai/tts-voices/resolve/323332d33f997de8394f24a193e1a76df720e01a/vctk/p251_023_enhanced.wav /models/voice/speakers/p251.wav
ADD --checksum=sha256:4d3113ac66bd2da5535b40968aa2183dddc9ff7615a317ba7f45c2745ee073c0 \
    https://huggingface.co/kyutai/tts-voices/resolve/323332d33f997de8394f24a193e1a76df720e01a/vctk/p294_023_enhanced.wav /models/voice/speakers/p294.wav
RUN python -c "import tarfile; tarfile.open('/voice.tar.bz2').extractall('/unpacked', filter='data')" \
    && mv /unpacked/*/*.onnx /unpacked/*/*.json /unpacked/*/LICENSE /models/voice/ && chmod -R a+rX /models

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 KNOWLEDGE_DIR=/knowledge SPEECH_MODEL_DIR=/models/speech VOICE_MODEL_DIR=/models/voice
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=speech /models /models
COPY --from=voice /models /models
COPY harness harness
USER nobody
CMD ["uvicorn", "harness.main:app", "--host", "0.0.0.0", "--port", "8000"]
