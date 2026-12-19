# -*- coding: utf-8 -*-
"""展板静态服务器：托管 dist/，默认 http://127.0.0.1:8740

用法：
  npm run build
  python serve.py

除静态文件外还提供：
  GET  /kiosk-policy.json    是否启用管理员口令
  POST /admin/check          校验管理员口令，成功后下发 HttpOnly 会话 Cookie
  GET  /api/llm-keys         已保存的服务端共享密钥（仅脱敏尾号，不含明文）
  POST /api/llm-keys         保存密钥 {"baseUrl","apiKey"}（需管理员会话）
  POST /api/llm-keys/delete  删除密钥 {"baseUrl"}（需管理员会话）
  GET  /api/prompt           服务端共享的系统提示词（未保存时为 null）
  POST /api/prompt           保存提示词 {"presetId","text","quickPrompts"}（需管理员会话）
  POST /api/prompt/delete    删除共享提示词（需管理员会话）
"""
import functools
import hmac
import json
import secrets
import sys
import threading
import time
import http.server
import os
import socketserver
from http.cookies import SimpleCookie
from urllib.parse import urlsplit

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DIST_DIR = os.environ.get("KIOSK_DIST", os.path.join(BASE_DIR, "dist"))
PORT = int(os.environ.get("KIOSK_PORT", "8740"))

# 与语音服务共用同一份存储实现
sys.path.insert(0, os.path.join(BASE_DIR, "..", "voice-chat", "asr-server"))
import llm_keys  # noqa: E402
import prompt_store  # noqa: E402


PASSWORD = os.getenv("KIOSK_ADMIN_PASSWORD", "").encode()
attempt_lock = threading.Lock()
next_attempt = 0.0
SESSION_TTL = 8 * 3600
sessions: dict[str, float] = {}
session_lock = threading.Lock()


class KioskHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # 展板长期运行，避免浏览器缓存旧版本
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _origin_ok(self) -> bool:
        return self.headers.get("Origin") in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}")

    def _read_json(self, limit: int):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= limit:
                return None
            data = json.loads(self.rfile.read(length))
        except (ValueError, TypeError):
            return None
        return data if isinstance(data, dict) else None

    def _send_json(self, status: int, body: dict) -> None:
        payload = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _is_admin(self) -> bool:
        """未设置口令的展板视为开放管理；设置口令后需通过 /admin/check 获得会话。"""
        if not PASSWORD:
            return True
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except Exception:
            return False
        morsel = cookie.get("kiosk_admin")
        if not morsel:
            return False
        with session_lock:
            expiry = sessions.get(morsel.value)
            now = time.monotonic()
            if expiry is None or now > expiry:
                sessions.pop(morsel.value, None)
                return False
            sessions[morsel.value] = now + SESSION_TTL
        return True

    def _api_save_key(self) -> None:
        if not self._origin_ok():
            return self.send_error(403)
        if not self._is_admin():
            return self._send_json(403, {"detail": "请先输入管理员口令"})
        body = self._read_json(4096)
        if body is None:
            return self._send_json(400, {"detail": "请求格式不正确"})
        try:
            entry = llm_keys.save_key(body.get("baseUrl", ""), body.get("apiKey", ""))
        except ValueError as e:
            return self._send_json(400, {"detail": str(e)})
        except OSError:
            return self._send_json(500, {"detail": "密钥文件写入失败"})
        self._send_json(200, {"ok": True, "key": entry, "keys": llm_keys.public_keys(True)})

    def _api_delete_key(self) -> None:
        if not self._origin_ok():
            return self.send_error(403)
        if not self._is_admin():
            return self._send_json(403, {"detail": "请先输入管理员口令"})
        body = self._read_json(4096)
        if body is None:
            return self._send_json(400, {"detail": "请求格式不正确"})
        try:
            removed = llm_keys.delete_key(body.get("baseUrl", ""))
        except ValueError as e:
            return self._send_json(400, {"detail": str(e)})
        except OSError:
            return self._send_json(500, {"detail": "密钥文件写入失败"})
        self._send_json(200, {"ok": True, "removed": removed, "keys": llm_keys.public_keys(True)})

    def _api_save_prompt(self) -> None:
        if not self._origin_ok():
            return self.send_error(403)
        if not self._is_admin():
            return self._send_json(403, {"detail": "请先输入管理员口令"})
        body = self._read_json(96 * 1024)
        if body is None:
            return self._send_json(400, {"detail": "请求格式不正确或提示词过长"})
        try:
            saved = prompt_store.save(body)
        except ValueError as e:
            return self._send_json(400, {"detail": str(e)})
        except OSError:
            return self._send_json(500, {"detail": "提示词文件写入失败"})
        self._send_json(200, {"ok": True, "prompt": saved})

    def _api_delete_prompt(self) -> None:
        if not self._origin_ok():
            return self.send_error(403)
        if not self._is_admin():
            return self._send_json(403, {"detail": "请先输入管理员口令"})
        try:
            removed = prompt_store.delete()
        except OSError:
            return self._send_json(500, {"detail": "提示词文件删除失败"})
        self._send_json(200, {"ok": True, "removed": removed})

    def _admin_check(self) -> None:
        global next_attempt
        if not PASSWORD:
            return self.send_error(404)
        if not self._origin_ok():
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
        if status != 204:
            self.send_response(status)
            self.end_headers()
            return
        token = secrets.token_urlsafe(32)
        with session_lock:
            now = time.monotonic()
            for key, expiry in list(sessions.items()):
                if expiry < now:
                    sessions.pop(key, None)
            sessions[token] = now + SESSION_TTL
        self.send_response(204)
        self.send_header(
            "Set-Cookie",
            f"kiosk_admin={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={SESSION_TTL}",
        )
        self.end_headers()

    def do_POST(self):
        path = urlsplit(self.path).path
        if path == "/admin/check":
            return self._admin_check()
        if path == "/api/llm-keys":
            return self._api_save_key()
        if path == "/api/llm-keys/delete":
            return self._api_delete_key()
        if path == "/api/prompt":
            return self._api_save_prompt()
        if path == "/api/prompt/delete":
            return self._api_delete_prompt()
        return self.send_error(404)

    def do_GET(self):
        req_path = urlsplit(self.path).path
        if req_path == "/kiosk-policy.json":
            self._send_json(200, {"locked": bool(PASSWORD)})
            return
        if req_path == "/api/llm-keys":
            admin = self._is_admin()
            self._send_json(200, {"keys": llm_keys.public_keys(include_hint=admin), "admin": admin})
            return
        if req_path == "/api/prompt":
            self._send_json(200, {"prompt": prompt_store.load()})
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
