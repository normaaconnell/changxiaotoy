"""Start the two loopback servers, supervise them and release both on exit."""
import argparse
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parent
UI = ROOT / "voice-chat-kiosk"
ASR = ROOT / "voice-chat" / "asr-server"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--build", action="store_true")
    args = parser.parse_args()
    if args.build or not (UI / "dist/index.html").exists():
        subprocess.run(["npm.cmd", "run", "build"], cwd=UI, check=True)
    ports = [int(os.getenv("ASR_PORT", "8730")), int(os.getenv("KIOSK_PORT", "8740"))]
    if ports[0] == ports[1]:
        sys.exit("服务端口不能相同")
    for port in ports:
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                sys.exit(f"端口 {port} 已占用，请检查是否已经启动。")
    children = []
    url = f"http://127.0.0.1:{ports[1]}/"
    try:
        for script in [ASR / "server.py", UI / "serve.py"]:
            env = os.environ.copy()
            env.pop("KIOSK_ADMIN_PASSWORD" if script.parent == ASR else "KIOSK_LLM_KEY", None)
            children.append(subprocess.Popen(
                [sys.executable, "-B", "-u", "-X", "utf8", str(script)], cwd=script.parent, env=env))
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for target in [url, f"http://127.0.0.1:{ports[0]}/health"]:
            deadline = time.monotonic() + 60
            while all(child.poll() is None for child in children):
                try:
                    with opener.open(target, timeout=2):
                        break
                except urllib.error.HTTPError as error:
                    if error.code == 503 and target.endswith("/health"):
                        print("本地识别模型未就绪，可切换为浏览器识别")
                        break
                    raise
                except OSError:
                    if time.monotonic() > deadline:
                        sys.exit("启动超时，请检查服务日志")
                    time.sleep(0.3)
            else:
                sys.exit("启动失败，请检查服务日志")
        print(f"展板已就绪 {url}  按 Ctrl+C 关闭", flush=True)
        if args.check:
            return
        if not args.no_browser:
            webbrowser.open(url)
        while all(child.poll() is None for child in children):
            time.sleep(0.5)
        sys.exit("服务意外停止")
    except KeyboardInterrupt:
        pass
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


if __name__ == "__main__":
    main()
