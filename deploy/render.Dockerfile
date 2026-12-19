# Internal print/watermark/QR render service for the Fengniao platform. No published port; API calls it on the Docker network.
FROM python:3.11-slim-bookworm
RUN pip install --no-cache-dir -i https://mirrors.cloud.tencent.com/pypi/simple PyMuPDF==1.26.5 Pillow==11.3.0 qrcode==8.2 \
 && useradd -u 1000 -M -s /usr/sbin/nologin render
USER 1000:1000
ENV FN_RENDER_HOST=0.0.0.0 FN_RENDER_PORT=8790 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
CMD ["python3", "render.py"]
