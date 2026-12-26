FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 KNOWLEDGE_DIR=/knowledge DATABASE=/data/learning.db
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY learning learning
RUN mkdir /data && chown nobody /data
USER nobody
CMD ["uvicorn", "learning.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
