"""Local-only HTTP integration tests. Uses the real speech models and a mock LLM."""
import asyncio
import os
import subprocess
import sys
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
        env = dict(os.environ, KIOSK_LLM_BASE=self.base, KIOSK_LLM_KEY="mock-key",
                   KIOSK_ADMIN_PASSWORD="test", ASR_PORT="18730", KIOSK_PORT="18740",
                   KIOSK_EXTRA_BASES="", KIOSK_DIST=str(ROOT / "voice-chat-kiosk/dist"))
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


if __name__ == "__main__":
    unittest.main()

