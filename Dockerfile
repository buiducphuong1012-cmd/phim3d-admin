# Trang admin Phim3D. Build: docker build -t phim3d-admin .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=3002
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY admin/ /app/admin/
RUN useradd --create-home app && chown -R app /app
USER app

EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s \
  CMD python -c "import os,urllib.request;urllib.request.urlopen('http://127.0.0.1:%s/health' % os.environ.get('PORT','3002'),timeout=9)"
CMD ["sh", "-c", "exec uvicorn admin.main:app --host 0.0.0.0 --port ${PORT}"]
