"""Local-only HTTP integration tests. Uses the real speech models and a mock LLM."""
import asyncio
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
import aiohttp
from aiohttp import web

ROOT = Path(__file__).resolve().parent


class KioskTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        async def reply(request):
            self.auth = request.headers.get("Authorization")
            return web.Response(text='data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n',
                                content_type="text/event-stream")

        app = web.Application()
        app.router.add_post("/v1/chat/completions", reply)
        runner = web.AppRunner(app)
        await runner.setup()
        self.addAsyncCleanup(runner.cleanup)
        await web.TCPSite(runner, "127.0.0.1", 18741).start()
        self.ui = "http://127.0.0.1:18740"
        self.speech = "http://127.0.0.1:18730"
        self.base = "http://127.0.0.1:18741/v1"
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = dict(os.environ, KIOSK_LLM_BASE=self.base, KIOSK_LLM_KEY="mock-key",
                   KIOSK_ADMIN_PASSWORD="test", ASR_PORT="18730", KIOSK_PORT="18740",
                   KIOSK_EXTRA_BASES="", KIOSK_DIST=str(ROOT / "voice-chat-kiosk/dist"),
                   KIOSK_KEY_FILE=str(Path(tmp.name) / "llm-keys.json"),
                   KIOSK_PROMPT_FILE=str(Path(tmp.name) / "prompt.json"))
        for script, url in [("voice-chat-kiosk/serve.py", self.ui + "/"),
                            ("voice-chat/asr-server/server.py", self.speech + "/health")]:
            proc = subprocess.Popen([sys.executable, "-B", "-X", "utf8", str(ROOT / script)], env=env)
            self.addCleanup(proc.wait)
            self.addCleanup(proc.terminate)
            async with aiohttp.ClientSession() as probe:
                for _ in range(150):
                    await asyncio.sleep(0.2)
                    self.assertIsNone(proc.poll())
                    try:
                        async with probe.get(url) as res:
                            self.assertEqual(res.status, 200)
                            break
                    except aiohttp.ClientConnectionError:
                        continue
                else:
                    self.fail("startup timeout")

    async def test_kiosk(self):
        async with aiohttp.ClientSession(headers={"Origin": self.ui}) as client:
            async with client.get(self.ui + "/kiosk-policy.json") as res:
                self.assertEqual(await res.json(), {"locked": True})
            async with client.get(self.ui + "/kiosk-policy.json?t=1") as res:
                self.assertEqual(await res.json(), {"locked": True})
            for password, expected in [("test", 204), ("wrong", 403)]:
                async with client.post(self.ui + "/admin/check", json={"password": password}) as res:
                    self.assertEqual(res.status, expected)
            async with client.get(self.speech + "/health", headers={"Origin":"https://example.invalid"}) as res:
                self.assertEqual(res.status, 403)
            payload = {"baseUrl": self.base, "model": "test", "messages": []}
            async with client.post(self.speech + "/llm/chat", json=payload) as res:
                self.assertEqual(res.status, 200)
                self.assertIn("你好", await res.text())
                self.assertEqual(self.auth, "Bearer mock-key")
            payload["baseUrl"] += "/other"
            async with client.post(self.speech + "/llm/chat", json=payload) as res:
                self.assertEqual(res.status, 403)
            async with client.post(self.speech + "/llm/chat",
                                   json={"baseUrl": self.base, "apiKey": "bad\r\nkey", "model": "test", "messages": []}) as res:
                self.assertEqual(res.status, 400)
            async with client.post(self.speech + "/tts", json={"engine":"local","text":"你好，小风车。"}) as res:
                self.assertEqual(res.status, 200)
                audio = await res.read()
            form = aiohttp.FormData()
            form.add_field("file", audio, filename="test.wav")
            async with client.post(self.speech + "/transcribe", data=form) as res:
                self.assertEqual(res.status, 200)
                result = await res.json()
                print(result)
                self.assertTrue(result["text"].strip())
                self.assertGreater(result["duration"], 0.5)
            sample = next((ROOT / "voice-chat/asr-server").glob("sherpa-onnx-sense-voice-*/test_wavs/zh.wav"))
            form = aiohttp.FormData()
            form.add_field("file", sample.read_bytes(), filename="zh.wav")
            async with client.post(self.speech + "/transcribe", data=form) as res:
                fixed = (await res.json())["text"]
                self.assertIn("早上9点", fixed)
                self.assertIn("下午5点", fixed)
            if os.getenv("KIOSK_BROWSER_TEST") == "1":
                proc = await asyncio.create_subprocess_exec("node", "browser-test.mjs", cwd=ROOT / "voice-chat-kiosk")
                self.assertEqual(await proc.wait(), 0)

    async def test_shared_server_key(self):
        endpoint = self.base + "/chat/completions"
        payload = {"baseUrl": self.base, "model": "test", "messages": []}
        jar = aiohttp.CookieJar(unsafe=True)
        async with aiohttp.ClientSession(headers={"Origin": self.ui}, cookie_jar=jar) as client:
            # 未解锁：不能写入，读取也只得到“是否已配置”
            async with client.post(self.ui + "/api/llm-keys", json={"baseUrl": self.base, "apiKey": "saved-key"}) as res:
                self.assertEqual(res.status, 403)
            async with client.get(self.ui + "/api/llm-keys") as res:
                body = await res.json()
                self.assertFalse(body["admin"])
            # 跨站 Origin 的写入被拒绝
            async with client.post(self.ui + "/api/llm-keys", headers={"Origin": "https://evil.invalid"},
                                   json={"baseUrl": self.base, "apiKey": "saved-key"}) as res:
                self.assertEqual(res.status, 403)
            # 校验口令后拿到 HttpOnly 会话 Cookie
            async with client.post(self.ui + "/admin/check", json={"password": "test"}) as res:
                self.assertEqual(res.status, 204)
                self.assertIn("kiosk_admin=", res.headers.get("Set-Cookie", ""))
                self.assertIn("HttpOnly", res.headers.get("Set-Cookie", ""))
            # 非本机 HTTP 地址保存密钥被拒绝（与代理要求 HTTPS 一致）
            async with client.post(self.ui + "/api/llm-keys",
                                   json={"baseUrl": "http://example.invalid/v1", "apiKey": "saved-key"}) as res:
                self.assertEqual(res.status, 400)
            async with client.post(self.ui + "/api/llm-keys", json={"baseUrl": self.base, "apiKey": "saved-key"}) as res:
                self.assertEqual(res.status, 200)
                raw = await res.text()
                body = await res.json()
                self.assertTrue(body["ok"])
                self.assertEqual(body["key"]["hint"], "••••-key")
                self.assertNotIn("saved-key", raw)
            async with client.get(self.ui + "/api/llm-keys") as res:
                body = await res.json()
                self.assertTrue(body["admin"])
                self.assertEqual(body["keys"][endpoint]["hint"], "••••-key")
                self.assertNotIn("saved-key", await res.text())
            # 新客户端不带 API Key 也直接使用服务端共享密钥（优先于环境变量 mock-key）
            async with aiohttp.ClientSession(headers={"Origin": self.ui}) as other:
                async with other.get(self.ui + "/api/llm-keys") as res:
                    body = await res.json()
                    self.assertFalse(body["admin"])
                    self.assertNotIn("hint", body["keys"][endpoint])
                async with other.post(self.speech + "/llm/chat", json=payload) as res:
                    self.assertEqual(res.status, 200)
                    self.assertIn("你好", await res.text())
                    self.assertEqual(self.auth, "Bearer saved-key")
            # 删除后回退到部署环境变量里的密钥
            async with client.post(self.ui + "/api/llm-keys/delete", json={"baseUrl": self.base}) as res:
                self.assertEqual(res.status, 200)
                self.assertTrue((await res.json())["removed"])
            async with client.post(self.speech + "/llm/chat", json=payload) as res:
                self.assertEqual(res.status, 200)
                self.assertEqual(self.auth, "Bearer mock-key")

    async def test_shared_server_prompt(self):
        jar = aiohttp.CookieJar(unsafe=True)
        prompt = {"presetId": "campus", "text": "服务端共享提示词", "quickPrompts": ["问题一", "问题二"]}
        async with aiohttp.ClientSession(headers={"Origin": self.ui}, cookie_jar=jar) as client:
            async with client.get(self.ui + "/api/prompt") as res:
                self.assertEqual(res.status, 200)
                self.assertIsNone((await res.json())["prompt"])
            # 未解锁、跨站来源均不能写入
            async with client.post(self.ui + "/api/prompt", json=prompt) as res:
                self.assertEqual(res.status, 403)
            async with client.post(self.ui + "/api/prompt", headers={"Origin": "https://evil.invalid"},
                                   json=prompt) as res:
                self.assertEqual(res.status, 403)
            async with client.post(self.ui + "/admin/check", json={"password": "test"}) as res:
                self.assertEqual(res.status, 204)
            # 非法内容被拒绝
            async with client.post(self.ui + "/api/prompt", json=dict(prompt, text="长" * 20001)) as res:
                self.assertEqual(res.status, 400)
            async with client.post(self.ui + "/api/prompt", json=dict(prompt, quickPrompts="oops")) as res:
                self.assertEqual(res.status, 400)
            async with client.post(self.ui + "/api/prompt", json=prompt) as res:
                self.assertEqual(res.status, 200)
                saved = (await res.json())["prompt"]
                self.assertEqual(saved["presetId"], "campus")
                self.assertEqual(saved["text"], "服务端共享提示词")
                self.assertEqual(saved["quickPrompts"], ["问题一", "问题二"])
                self.assertGreater(saved["updatedAt"], 0)
            # 其他无会话客户端可直接读取共享提示词
            async with aiohttp.ClientSession() as other:
                async with other.get(self.ui + "/api/prompt") as res:
                    shared = (await res.json())["prompt"]
                    self.assertEqual(shared["text"], "服务端共享提示词")
                    self.assertEqual(shared["quickPrompts"], ["问题一", "问题二"])
                async with other.post(self.ui + "/api/prompt/delete", json={}) as res:
                    self.assertEqual(res.status, 403)
            # 删除后各端回退为本地提示词
            async with client.post(self.ui + "/api/prompt/delete", json={}) as res:
                self.assertEqual(res.status, 200)
                self.assertTrue((await res.json())["removed"])
            async with client.get(self.ui + "/api/prompt") as res:
                self.assertIsNone((await res.json())["prompt"])


if __name__ == "__main__":
    unittest.main()

