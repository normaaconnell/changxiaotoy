# -*- coding: utf-8 -*-
"""SenseVoice-Small 本地语音识别 + 语音合成服务（Edge TTS 云端 / matcha 本地）。

启动：python server.py   （默认监听 http://127.0.0.1:8730）
接口：
  GET  /health     -> {"status":"ok","model":"sense-voice-small","tts_local":true|false}
  POST /transcribe -> multipart 上传 WAV 文件，返回 {"text":"..."}
  POST /tts        -> {"text":"...","voice":"...","engine":"edge"|"local"}
                      engine=edge   返回 audio/mpeg（Edge TTS，需联网）
                      engine=local  返回 audio/wav（本地 matcha-icefall-zh-baker，离线）
模型目录默认取本目录下的 sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17，
可用环境变量 ASR_MODEL_DIR 覆盖；本地 TTS 模型目录 matcha-icefall-zh-baker。
"""
import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
from starlette.middleware.trustedhost import TrustedHostMiddleware
import wave
import json
from contextlib import asynccontextmanager
import numpy as np
import sherpa_onnx
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
from pydantic import BaseModel

from llm_keys import load as load_server_keys, normalize_endpoint

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL_DIR = os.path.join(
    BASE_DIR, "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17"
)
MODEL_DIR = os.environ.get("ASR_MODEL_DIR", DEFAULT_MODEL_DIR)
PORT = int(os.environ.get("ASR_PORT", "8730"))

@asynccontextmanager
async def lifespan(_app: FastAPI):
    global http_session
    # 无论用 python server.py 还是 uvicorn server:app 启动，都会加载模型
    load_model()
    try:
        import aiohttp
        timeout = aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=180)
        http_session = aiohttp.ClientSession(timeout=timeout)
    except ImportError:
        http_session = None
    # 后台预热本地 TTS，不阻塞 /health 就绪，同时在 tts_worker 单线程内与请求自然串行
    asyncio.get_running_loop().run_in_executor(tts_worker, get_local_tts)
    try:
        yield
    finally:
        if http_session is not None and not http_session.closed:
            await http_session.close()
        http_session = None
        asr_worker.shutdown(wait=False)
        tts_worker.shutdown(wait=False)


app = FastAPI(title="SenseVoice ASR Server", lifespan=lifespan)
asr_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="asr")
tts_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="tts")
http_session = None
ui_port = int(os.getenv("KIOSK_PORT", "8740"))
origins = {f"http://{host}:{port}" for host in ("localhost", "127.0.0.1")
           for port in (ui_port, 8741, PORT)}
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(origins),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def restrict_origin(request, call_next):
    origin = request.headers.get("origin")
    if origin and origin not in origins:
        return JSONResponse({"detail": "来源未授权"}, status_code=403)
    return await call_next(request)


recognizer = None
model_info = {}


def load_model():
    global recognizer, model_info
    model_path = os.path.join(MODEL_DIR, "model.int8.onnx")
    tokens_path = os.path.join(MODEL_DIR, "tokens.txt")
    if not (os.path.isfile(model_path) and os.path.isfile(tokens_path)):
        msg = f"未找到模型文件 {model_path} / {tokens_path}，请先运行 python download_model.py"
        print("[ASR] " + msg)
        model_info = {"model": "sense-voice-small-int8", "dir": MODEL_DIR, "error": msg}
        return

    try:
        recognizer = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=model_path,
            tokens=tokens_path,
            num_threads=4,
            use_itn=True,       # 数字/日期归一化
            language="auto",    # 自动检测 zh/en/ja/ko/yue
        )
    except Exception as e:
        msg = f"模型加载失败: {e}"
        print("[ASR] " + msg)
        model_info = {"model": "sense-voice-small-int8", "dir": MODEL_DIR, "error": msg}
        return

    model_info = {"model": "sense-voice-small-int8", "dir": MODEL_DIR}
    print(f"[ASR] 模型加载完成: {MODEL_DIR}")


def read_wav_bytes(data: bytes):
    """从字节流读取 16bit PCM WAV，返回 (samples float32, sample_rate)"""
    import io
    with wave.open(io.BytesIO(data), "rb") as wf:
        if wf.getsampwidth() != 2:
            raise ValueError(f"不支持的位深 {wf.getsampwidth() * 8}bit，仅支持 16bit PCM")
        if wf.getnchannels() > 1:
            # 多声道取平均降为单声道
            frames = wf.readframes(wf.getnframes())
            samples = np.frombuffer(frames, dtype=np.int16).astype(np.float32)
            samples = samples.reshape(-1, wf.getnchannels()).mean(axis=1)
        else:
            frames = wf.readframes(wf.getnframes())
            samples = np.frombuffer(frames, dtype=np.int16).astype(np.float32)
        sr = wf.getframerate()
    samples /= 32768.0
    return samples, sr


@app.get("/health")
def health():
    ready = recognizer is not None
    body = {
        "status": "ok" if ready else "unavailable",
        "asr_ready": ready,
        "tts_local": tts_local_ready(),
        **model_info,
    }
    # 模型没加载好时返回 503，前端据此退回浏览器识别
    return JSONResponse(body, status_code=200 if ready else 503)


@app.post("/transcribe")
async def transcribe(file: UploadFile = File(...)):
    limit = 8 * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, "录音不能超过 8 MiB")
    return await asyncio.get_running_loop().run_in_executor(asr_worker, recognize, data)


def recognize(data):
    if not data:
        raise HTTPException(400, "empty file")
    try:
        samples, sr = read_wav_bytes(data)
    except Exception:
        raise HTTPException(
            400,
            "只支持 16bit PCM WAV。请从页面录音（页面已内置 WAV 编码），"
            "或先用 ffmpeg 转码: ffmpeg -i in.webm -ar 16000 -ac 1 out.wav",
        )
    if samples.size == 0:
        raise HTTPException(400, "音频为空")
    if sr < 8000 or sr > 96000 or samples.size > sr * 90:
        raise HTTPException(400, "录音限 90 秒，采样率 8–96 kHz")
    # 由 sherpa-onnx 按输入采样率重采样，避免直接抽点造成失真。
    duration = samples.size / sr
    if recognizer is None:
        raise HTTPException(
            503,
            "ASR 模型未加载：" + model_info.get("error", "请查看服务启动日志"),
        )
    stream = recognizer.create_stream()
    stream.accept_waveform(sr, samples)
    recognizer.decode_stream(stream)
    text = stream.result.text.strip()

    print(f"[ASR] 时长 {duration:.1f}s")
    return {"text": text, "duration": round(duration, 2)}


# ============ TTS ============
# 引擎一：Edge TTS（云端 Azure 神经语音，免费，需联网）
# 引擎二：本地 matcha-icefall-zh-baker（离线，CPU 实时，懒加载）

TTS_LOCAL_DIR = os.path.join(BASE_DIR, "matcha-icefall-zh-baker")
local_tts = None          # 懒加载，首次 engine=local 请求时初始化
local_tts_failed = False  # 模型缺失/加载失败标记，避免重复尝试


def find_local_tts_files():
    """返回 (声学模型, 声码器) 路径；缺失返回 None。"""
    if not os.path.isdir(TTS_LOCAL_DIR):
        return None
    names = os.listdir(TTS_LOCAL_DIR)
    acoustic = os.path.join(TTS_LOCAL_DIR, "model-steps-3.onnx")
    if not os.path.isfile(acoustic):
        candidates = [f for f in names if f.startswith("model") and f.endswith(".onnx")]
        if not candidates:
            return None
        acoustic = os.path.join(TTS_LOCAL_DIR, candidates[0])
    vocoder = os.path.join(TTS_LOCAL_DIR, "vocos-22khz-univ.onnx")
    if not os.path.isfile(vocoder):
        vc = [f for f in names if "vocos" in f.lower() or "hifigan" in f.lower()]
        if not vc:
            return None
        vocoder = os.path.join(TTS_LOCAL_DIR, vc[0])
    return acoustic, vocoder


def tts_local_ready():
    return find_local_tts_files() is not None and not local_tts_failed


def get_local_tts():
    """懒加载本地 matcha TTS；模型缺失返回 None（下载后无需重启即可恢复）。"""
    global local_tts, local_tts_failed
    if local_tts is not None:
        return local_tts
    if local_tts_failed:
        return None
    files = find_local_tts_files()
    if files is None:
        print(f"[TTS] 本地模型缺失: {TTS_LOCAL_DIR}（离线合成不可用）")
        return None
    acoustic, vocoder = files
    cfg = sherpa_onnx.OfflineTtsMatchaModelConfig(
        acoustic_model=acoustic,
        vocoder=vocoder,
        lexicon=os.path.join(TTS_LOCAL_DIR, "lexicon.txt"),
        tokens=os.path.join(TTS_LOCAL_DIR, "tokens.txt"),
    )
    rule_fsts = ",".join(
        os.path.join(TTS_LOCAL_DIR, f)
        for f in ("phone.fst", "date.fst", "number.fst")
        if os.path.isfile(os.path.join(TTS_LOCAL_DIR, f))
    )
    try:
        local_tts = sherpa_onnx.OfflineTts(
            sherpa_onnx.OfflineTtsConfig(
                model=sherpa_onnx.OfflineTtsModelConfig(matcha=cfg, num_threads=2),
                max_num_sentences=1,
                rule_fsts=rule_fsts,
            )
        )
    except Exception as e:
        print(f"[TTS] 本地模型加载失败: {e}")
        local_tts_failed = True  # 真实加载异常才标记，避免反复重试
        return None
    print(f"[TTS] 本地 matcha 模型加载完成: {TTS_LOCAL_DIR}")
    return local_tts


def pcm_to_wav_bytes(samples: np.ndarray, sample_rate: int) -> bytes:
    import io
    buf = io.BytesIO()
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype(np.int16)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


class TtsRequest(BaseModel):
    text: str
    voice: str = "zh-CN-XiaoxiaoNeural"
    engine: str = "edge"  # edge | local


class LlmRequest(BaseModel):
    baseUrl: str
    apiKey: str = ""
    model: str
    messages: list[dict]


def endpoint(base):
    base = base.strip().rstrip("/")
    return base if base.endswith("/chat/completions") else base + "/chat/completions"


DEFAULT_BASE = "https://api.z.ai/api/coding/paas/v4"
LOCAL_BASE = "http://127.0.0.1:11434/v1"
KEY_TARGET = endpoint(os.getenv("KIOSK_LLM_BASE", DEFAULT_BASE))
TARGETS = {endpoint(base) for base in [
    DEFAULT_BASE, LOCAL_BASE, "https://open.bigmodel.cn/api/paas/v4",
    "https://api.deepseek.com/v1", "https://api.moonshot.cn/v1",
    "https://dashscope.aliyuncs.com/compatible-mode/v1", "https://api.openai.com/v1",
    KEY_TARGET, *os.getenv("KIOSK_EXTRA_BASES", "").split(",")
] if base.strip()}


def server_key(url):
    """读取服务端保存的共享密钥（管理员在展板设置里一次保存，所有客户端共用）。"""
    entry = load_server_keys().get(url)
    return entry["key"] if entry else ""


def resolve_target(req):
    try:
        url = normalize_endpoint(req.baseUrl)
    except ValueError as e:
        raise HTTPException(400, str(e))
    parts = urlsplit(url)
    local = parts.hostname in ("localhost", "127.0.0.1", "::1")
    stored = server_key(url)
    # 管理员为自定义地址保存过密钥即视为授权，便于接入白名单以外的 OpenAI 兼容服务
    if url not in TARGETS and not stored:
        raise HTTPException(403, "代理地址未授权，请检查 KIOSK_EXTRA_BASES")
    if parts.scheme != "https" and not (local and parts.scheme == "http"):
        raise HTTPException(400, "非本机模型必须使用 HTTPS")
    # 优先级：本次请求携带的密钥 > 服务端保存的共享密钥 > 部署环境变量 KIOSK_LLM_KEY
    raw_key = req.apiKey.strip()
    if any(ch in raw_key for ch in "\r\n"):
        raise HTTPException(400, "API Key 格式不正确")
    key = raw_key or stored
    if not key and url == KEY_TARGET:
        key = os.getenv("KIOSK_LLM_KEY", "").strip()
    if not key and not local:
        raise HTTPException(400, "请在设置中填写 API Key 或配置服务端密钥")
    return url, key


@app.post("/llm/chat")
async def llm_chat(req: LlmRequest):
    """转发 OpenAI 兼容请求，绕开浏览器 CORS（Z.ai/智谱等不支持网页直连）。"""
    global http_session
    url, key = resolve_target(req)

    try:
        import aiohttp
    except ImportError:
        raise HTTPException(503, "aiohttp 未安装，请执行 pip install aiohttp")

    if http_session is None or http_session.closed:
        timeout = aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=180)
        http_session = aiohttp.ClientSession(timeout=timeout)

    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key

    try:
        upstream = await http_session.post(
            url, allow_redirects=False,
            json={"model": req.model, "messages": req.messages, "stream": True},
            headers=headers,
        )
    except asyncio.CancelledError:
        raise
    except Exception as e:
        raise HTTPException(502, f"无法连接模型服务：{e}")

    if 300 <= upstream.status < 400:
        upstream.release()
        raise HTTPException(502, "上游重定向已阻止")
    if upstream.status >= 400:
        try:
            raw = await upstream.text(errors="replace")
        finally:
            upstream.release()
        try:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError
        except Exception:
            data = {"error": {"message": (raw or f"HTTP {upstream.status}")[:500]}}
        return JSONResponse(data, status_code=upstream.status)

    async def relay():
        try:
            async for chunk in upstream.content.iter_any():
                yield chunk
        finally:
            upstream.release()

    print(f"[LLM] proxy {url} ({len(req.messages)} messages)")
    return StreamingResponse(relay(), media_type="text/event-stream")


@app.post("/tts")
async def tts(req: TtsRequest):
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(400, "empty text")
    text = text[:2000]  # 防超长

    if req.engine == "local":
        return await asyncio.get_running_loop().run_in_executor(tts_worker, synthesize, text)

    return edge_response(req, text)


def synthesize(text):
    tts_obj = get_local_tts()
    if tts_obj is None:
        raise HTTPException(503, "本地 TTS 模型不可用（matcha-icefall-zh-baker 未下载）")
    try:
        audio = tts_obj.generate(text, sid=0, speed=1.0)
    except Exception as e:
        raise HTTPException(500, f"本地合成失败: {e}")
    if audio.samples is None or len(audio.samples) == 0:
        raise HTTPException(500, "合成失败")
    print(f"[TTS] local ({len(text)} 字, {audio.sample_rate}Hz)")
    return StreamingResponse(
        iter([pcm_to_wav_bytes(np.array(audio.samples), audio.sample_rate)]),
        media_type="audio/wav",
    )


def edge_response(req, text):
    # edge-tts 是可选依赖：缺失时只让云端引擎不可用，不影响 ASR / 本地 TTS
    try:
        import edge_tts
    except ImportError:
        raise HTTPException(503, "edge-tts 未安装，请执行 pip install edge-tts")

    async def gen():
        try:
            com = edge_tts.Communicate(text, req.voice)
            async for chunk in com.stream():
                if chunk["type"] == "audio":
                    yield chunk["data"]
        except Exception as e:
            print(f"[TTS] edge 合成中断: {e}")

    print(f"[TTS] edge ({len(text)} 字)")
    return StreamingResponse(gen(), media_type="audio/mpeg")


if __name__ == "__main__":
    print(f"[ASR] 服务启动: http://127.0.0.1:{PORT}")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
