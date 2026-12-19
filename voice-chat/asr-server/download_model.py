# -*- coding: utf-8 -*-
"""下载 sherpa-onnx 模型：SenseVoice ASR（~163MB）+ matcha 中文 TTS（~72MB）。

来源: sherpa-onnx 官方 Release（GitHub）。国内网络慢时自动走 gh-proxy 镜像。
用法: python download_model.py
"""
import os
import sys
import urllib.request
import tarfile

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
MIRROR = "https://gh-proxy.com/"

# (tar 包名, 解压后期望存在的文件) 或 (onnx 直链, 目标文件)
MODELS = [
    (
        "asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
        "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17/model.int8.onnx",
    ),
    (
        "tts-models/matcha-icefall-zh-baker.tar.bz2",
        "matcha-icefall-zh-baker/model-steps-3.onnx",
    ),
    (
        "vocoder-models/vocos-22khz-univ.onnx",
        "matcha-icefall-zh-baker/vocos-22khz-univ.onnx",
    ),
]


def fetch(url, dest):
    for candidate in (MIRROR + url, url):
        try:
            print("下载:", candidate)
            urllib.request.urlretrieve(candidate, dest)
            return
        except Exception as e:
            print("  失败:", e)
    sys.exit(1)


def main():
    for pkg, expected in MODELS:
        expected_path = os.path.join(BASE_DIR, expected)
        if os.path.isfile(expected_path):
            print("已存在，跳过:", expected)
            continue
        if pkg.endswith(".tar.bz2"):
            tar_name = pkg.split("/")[-1]
            archive = os.path.join(BASE_DIR, tar_name)
            fetch(GH + "/" + pkg, archive)
            print("解压中...")
            with tarfile.open(archive, "r:bz2") as tf:
                tf.extractall(BASE_DIR)
            os.remove(archive)
        else:
            fetch(GH + "/" + pkg, expected_path)
        print("就绪:" if os.path.isfile(expected_path) else "下载异常:", expected)


if __name__ == "__main__":
    main()
