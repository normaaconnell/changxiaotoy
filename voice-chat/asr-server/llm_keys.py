# -*- coding: utf-8 -*-
"""服务端共享的 LLM API Key 存储。

管理员在展板设置里保存一次，所有接入本服务的浏览器/展板共用，无需各自填写。
默认写入 <仓库>/data/llm-keys.json，可用环境变量 KIOSK_KEY_FILE 覆盖。
文件格式：
  {"keys": {"<完整的 /chat/completions 地址>": {"key": "...", "updatedAt": 1700000000}}}
"""
import json
import os
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_KEY_FILE = ROOT / "data" / "llm-keys.json"
_LOCK = threading.Lock()
MAX_KEY_LEN = 512


def key_file() -> Path:
    override = os.getenv("KIOSK_KEY_FILE", "").strip()
    return Path(override) if override else DEFAULT_KEY_FILE


def normalize_endpoint(base_url: str) -> str:
    """把 Base URL 规范成 /chat/completions 完整地址（与前端 normalizeEndpoint 一致）。"""
    if not isinstance(base_url, str):
        raise ValueError("API 地址不能为空")
    url = base_url.strip().rstrip("/")
    if not url:
        raise ValueError("API 地址不能为空")
    if not url.endswith("/chat/completions"):
        url += "/chat/completions"
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("API 地址需为 http(s) 链接")
    local = parts.hostname in ("localhost", "127.0.0.1", "::1")
    if parts.scheme != "https" and not (local and parts.scheme == "http"):
        raise ValueError("非本机模型必须使用 HTTPS")
    return url


def validate_key(api_key: str) -> str:
    if not isinstance(api_key, str):
        raise ValueError("API Key 格式不正确")
    key = api_key.strip()
    if not key or len(key) > MAX_KEY_LEN or any(ch in key for ch in "\r\n"):
        raise ValueError("API Key 格式不正确")
    return key


def load() -> dict:
    """返回 {endpoint: {"key": str, "updatedAt": int}}；文件缺失或损坏时返回空字典。"""
    try:
        with open(key_file(), "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (FileNotFoundError, ValueError, OSError):
        return {}
    keys = data.get("keys") if isinstance(data, dict) else None
    if not isinstance(keys, dict):
        return {}
    result = {}
    for url, entry in keys.items():
        if isinstance(url, str) and isinstance(entry, dict) and isinstance(entry.get("key"), str):
            if entry["key"].strip():
                result[url] = {"key": entry["key"], "updatedAt": int(entry.get("updatedAt") or 0)}
    return result


def _write(keys: dict) -> None:
    path = key_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"keys": keys}, ensure_ascii=False, indent=2)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".llm-keys-", suffix=".tmp")
    try:
        if os.name != "nt":
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(payload)
        for attempt in range(5):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(0.02)
        if os.name != "nt":
            os.chmod(path, 0o600)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def mask(key: str) -> str:
    tail = key[-4:] if len(key) >= 8 else ""
    return f"••••{tail}" if tail else "••••"


def save_key(base_url: str, api_key: str) -> dict:
    url = normalize_endpoint(base_url)
    key = validate_key(api_key)
    with _LOCK:
        keys = load()
        keys[url] = {"key": key, "updatedAt": int(time.time())}
        _write(keys)
        return public_entry(keys[url])


def delete_key(base_url: str) -> bool:
    url = normalize_endpoint(base_url)
    with _LOCK:
        keys = load()
        if url not in keys:
            return False
        del keys[url]
        _write(keys)
        return True


def public_entry(entry: dict, include_hint: bool = True) -> dict:
    info = {"configured": True, "updatedAt": int(entry.get("updatedAt") or 0)}
    if include_hint:
        info["hint"] = mask(entry["key"])
    return info


def public_keys(include_hint: bool = True) -> dict:
    """可安全返回给浏览器的信息：只含是否已配置、更新时间与脱敏尾号，绝不含明文。"""
    return {url: public_entry(entry, include_hint) for url, entry in load().items()}
