# The speech model that listens on this laptop: Kroko's community model for English, CC-BY-SA, https://huggingface.co/Banafo/Kroko-ASR
FROM python:3.12-slim AS speech
ADD --checksum=sha256:c8676e5ff9ac2a85296e53ee0fd4d5fb1db6770e7a7647166eeafe349ade6834 \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06.tar.bz2 /speech.tar.bz2
RUN mkdir -p /models/speech && python -c "import tarfile; tarfile.open('/speech.tar.bz2').extractall('/unpacked', filter='data')" \
    && mv /unpacked/*/*.onnx /unpacked/*/tokens.txt /models/speech/

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 KNOWLEDGE_DIR=/knowledge SPEECH_MODEL_DIR=/models/speech
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=speech /models /models
COPY harness harness
USER nobody
CMD ["uvicorn", "harness.main:app", "--host", "0.0.0.0", "--port", "8000"]
