FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 KNOWLEDGE_DIR=/knowledge
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY harness harness
USER nobody
CMD ["uvicorn", "harness.main:app", "--host", "0.0.0.0", "--port", "8000"]
