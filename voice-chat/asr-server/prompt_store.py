# -*- coding: utf-8 -*-
"""服务端共享的系统提示词存储。

管理员在展板设置里保存一次，所有接入本服务的浏览器/展板共用。
默认写入 <仓库>/data/prompt.json，可用环境变量 KIOSK_PROMPT_FILE 覆盖。
文件格式：
  {"prompt": {"presetId": "...", "text": "...", "quickPrompts": ["..."]}, "updatedAt": 1700000000}
"""
import json
import os
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PROMPT_FILE = ROOT / "data" / "prompt.json"
_LOCK = threading.Lock()
MAX_PRESET_ID = 64
MAX_TEXT = 20000
MAX_QUICK_PROMPTS = 6
MAX_QUICK_LEN = 200


def prompt_file() -> Path:
    override = os.getenv("KIOSK_PROMPT_FILE", "").strip()
    return Path(override) if override else DEFAULT_PROMPT_FILE


def _clean(data) -> dict:
    if not isinstance(data, dict):
        raise ValueError("提示词格式不正确")
    preset_id = data.get("presetId", "custom")
    if not isinstance(preset_id, str):
        raise ValueError("提示词预设标识格式不正确")
    preset_id = preset_id.strip()[:MAX_PRESET_ID] or "custom"

    text = data.get("text", "")
    if not isinstance(text, str):
        raise ValueError("提示词内容格式不正确")
    text = text.strip()
    if len(text) > MAX_TEXT:
        raise ValueError(f"提示词过长（最多 {MAX_TEXT} 字）")

    quick_raw = data.get("quickPrompts", [])
    if quick_raw is None:
        quick_raw = []
    if not isinstance(quick_raw, list):
        raise ValueError("快捷提问格式不正确")
    quick = []
    for item in quick_raw:
        if not isinstance(item, str):
            raise ValueError("快捷提问格式不正确")
        item = item.strip()
        if item:
            if len(item) > MAX_QUICK_LEN:
                raise ValueError(f"单条快捷提问不能超过 {MAX_QUICK_LEN} 字")
            quick.append(item)
    return {"presetId": preset_id, "text": text, "quickPrompts": quick[:MAX_QUICK_PROMPTS]}


def _write(prompt: dict, updated_at: int) -> None:
    path = prompt_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"prompt": prompt, "updatedAt": updated_at}, ensure_ascii=False, indent=2)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".prompt-", suffix=".tmp")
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


def load():
    """返回 {"presetId","text","quickPrompts","updatedAt"}；未保存或文件损坏返回 None。"""
    try:
        with open(prompt_file(), "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (FileNotFoundError, ValueError, OSError):
        return None
    if not isinstance(data, dict):
        return None
    try:
        prompt = _clean(data.get("prompt"))
    except ValueError:
        return None
    prompt["updatedAt"] = int(data.get("updatedAt") or 0)
    return prompt


def save(data) -> dict:
    prompt = _clean(data)
    updated_at = int(time.time())
    with _LOCK:
        _write(prompt, updated_at)
    return {**prompt, "updatedAt": updated_at}


def delete() -> bool:
    with _LOCK:
        path = prompt_file()
        try:
            path.unlink()
            return True
        except FileNotFoundError:
            return False
