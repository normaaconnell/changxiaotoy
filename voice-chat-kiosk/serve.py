# -*- coding: utf-8 -*-
"""展板静态服务器：托管 dist/，默认 http://127.0.0.1:8740

用法：
  npm run build
  python serve.py
"""
import functools
import json
import hmac
import time
import threading
import http.server
import os
import socketserver
import sys
from urllib.parse import urlsplit

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DIST_DIR = os.environ.get("KIOSK_DIST", os.path.join(BASE_DIR, "dist"))
PORT = int(os.environ.get("KIOSK_PORT", "8740"))


PASSWORD = os.getenv("KIOSK_ADMIN_PASSWORD", "").encode()
attempt_lock = threading.Lock()
next_attempt = 0.0


class KioskHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # 展板长期运行，避免浏览器缓存旧版本
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_POST(self):
        global next_attempt
        if urlsplit(self.path).path != "/admin/check" or not PASSWORD:
            return self.send_error(404)
        if self.headers.get("Origin") not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self.send_error(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                return self.send_error(400)
            password = json.loads(self.rfile.read(length))["password"].encode()
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.send_error(400)
        with attempt_lock:
            now = time.monotonic()
            if now < next_attempt:
                status = 429
            elif hmac.compare_digest(password, PASSWORD):
                status = 204
            else:
                next_attempt = now + 2
                status = 403
        self.send_response(status)
        self.end_headers()

    def do_GET(self):
        req_path = urlsplit(self.path).path
        if req_path == "/kiosk-policy.json":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"locked": bool(PASSWORD)}).encode())
            return
        # 无扩展名的路径回退到 index.html（SPA 路由预留）
        path = self.translate_path(req_path)
        if req_path != "/" and not os.path.exists(path) and not os.path.splitext(req_path)[1]:
            self.path = "/index.html"
        super().do_GET()


class ReusableThreadingTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    if not os.path.isdir(DIST_DIR):
        sys.exit(f"未找到 {DIST_DIR}，请先执行 npm run build")
    handler = functools.partial(KioskHandler, directory=DIST_DIR)
    with ReusableThreadingTCPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"Kiosk UI: http://127.0.0.1:{PORT}")
        httpd.serve_forever()
