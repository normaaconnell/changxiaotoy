# 小风车语音问答

主应用位于 voice-chat-kiosk，共用语音服务位于 voice-chat/asr-server。两者仅监听本机。

## Windows 快速启动

双击 **start-kiosk.cmd**。启动器使用项目 venv，等待两个服务可用后打开 http://127.0.0.1:8740/ 。在启动窗口按 Ctrl+C 关闭两个服务。首次录音需允许麦克风权限。点击小风车开始录音，再点结束。回答生成时点击可停止，朗读时点击可打断并开始新问题。

- 修改前端后执行 `./start-kiosk.cmd --build` 重新构建。
- `./start-kiosk.cmd --no-browser` 只运行服务。
- `./start-kiosk.cmd --check` 检查启动和 HTTP 响应并退出。识别模型缺失时会提示降级，完整语音验证使用下方测试。
- 顶栏“全屏”或 F11 切换全屏。运行 `./autostart.ps1` 创建当前用户的登录启动快捷方式，`./autostart.ps1 -Remove` 撤销。默认未安装。启动后使用系统默认浏览器。
- 使用旧版时从根目录执行 `./venv/Scripts/python.exe -m http.server 8741 --bind 127.0.0.1 --directory voice-chat` 并访问 http://127.0.0.1:8741/ 。请同时运行语音服务。直接双击 HTML 的来源会被语音服务拒绝。旧版仍采用原有语音降级策略，展板请使用主应用。

## 模型和口令

在“设置 → 大模型”选择服务商。默认 Z.ai glm-4.7，需有效的模型权限和密钥。填写的 API Key 保存后会写入本机服务端 `data/llm-keys.json`（按服务地址分别保存），所有接入该展板的浏览器/设备共享同一份密钥，刷新或重启后无需重填；接口只向页面返回脱敏尾号，绝不回传明文。开启“通过本地服务转发”后，前端留空 API Key 即由语音服务代填。切换提供商或修改地址后，各地址的密钥互不影响。旧版持久化密钥在对应页面首次加载时会从该页面配置中移除，本次页面内仍可使用。

服务端密钥的写入、删除需要管理员会话：设置 `KIOSK_ADMIN_PASSWORD` 时先在设置入口输入口令（成功后下发 HttpOnly 会话 Cookie，有效期 8 小时）；未设置口令的展板视为开放管理。密钥文件位置可用 `KIOSK_KEY_FILE` 覆盖，`data/` 已加入 `.gitignore`，不要提交到仓库。部署环境变量 `KIOSK_LLM_KEY` 仍可用作兜底，优先级为：本次请求携带的密钥 > 服务端保存的共享密钥 > `KIOSK_LLM_KEY`。为白名单以外的自定义地址保存过密钥后，该地址也会被视为已授权。

系统提示词与快捷提问同理：在「设置 → 提示词」修改后保存，会写入 `data/prompt.json`（可用 `KIOSK_PROMPT_FILE` 覆盖），所有接入该展板的浏览器在加载时自动改用服务端提示词，无需逐台填写；服务端提示词只作用于页面内存，不覆盖各端本地保存的设置。删除服务端提示词后，各展板恢复使用各自本地保存的提示词。写入与删除同样需要管理员会话。

固定展板推荐启动前由部署环境注入下列环境变量。不要把密钥写入源码、命令历史或快捷方式。启动快捷方式只继承登录环境，临时 PowerShell 变量仅对当前进程及其子进程有效。

| 环境变量 | 用途 |
| --- | --- |
| KIOSK_LLM_KEY | 服务端密钥，前端开启转发并留空密钥时使用 |
| KIOSK_LLM_BASE | 密钥唯一目标，默认 https://api.z.ai/api/coding/paas/v4 。更换时前端地址也须一致 |
| KIOSK_EXTRA_BASES | 额外允许转发的完整 Base URL，逗号分隔。非本机地址需 HTTPS，拒绝重定向 |
| KIOSK_ADMIN_PASSWORD | 设置入口口令。留空关闭，仅由 serve.py 提供，Vite 开发和预览环境没有保护 |
| KIOSK_KEY_FILE | 服务端共享密钥文件路径，默认 `data/llm-keys.json` |
| KIOSK_PROMPT_FILE | 服务端共享提示词文件路径，默认 `data/prompt.json` |
| ASR_PORT / KIOSK_PORT | 默认 8730 / 8740。修改语音端口后同步修改设置中的语音服务地址 |
| ASR_MODEL_DIR | 覆盖 SenseVoice 模型目录 |

口令用于阻止展板上随手更改配置。它无法隔离有本机控制权的用户，也不对模型代理做用户认证。共享设备请使用受限的系统账号，限制浏览器开发工具和其他程序，仅使用可信语音服务。手填密钥经代理时会传给该服务。不要向不可信页面开放本机端口。

## 离线与交互

- 完全本地模式需要另行安装并启动 Ollama，预先准备模型，然后选择“本机 Ollama”，将模型名改为实际安装的名称。默认地址为 http://127.0.0.1:11434/v1 ，无需 API Key。识别和合成都选本地。
- 使用云端主模型时，可在转发模式下填写本机备用模型名。连接失败或 HTTP 5xx 且尚未收到正文及思考内容时尝试一次。备用请求不携带前端云端密钥。语音代理本身必须可用。认证失败不会触发切换。
- 默认本地语音失败后保留文本，需手动切换引擎。浏览器识别、浏览器语音和 Edge TTS 可能联网。云端大模型会收到问题、提示词和最近最多 20 条有效消息。
- “设置 → 语音识别”可开启停顿自动停止、连续对话、语音打断，也可设定空闲清理分钟数。默认全关，历史在浏览器保留最近 40 条。公共展板建议设为 3 分钟。
- 本地自动结束使用音量阈值，检测到语音后静音约 1.1 秒停止。单次最长 60 秒。连续模式会自动录下一轮，无声约 10 秒退出。语音打断会在播放期间监听，保留短暂音频缓冲，触发后转为录音。请在现场测试扬声器回声和噪声，嘈杂环境建议点按操作。

## 从干净环境安装与测试

现有目录已带模型和构建产物。重建使用 Python 3.13 和 Node.js 24，以下是 PowerShell 命令。

```powershell
py -3.13 -m venv venv
./venv/Scripts/python.exe -m pip install -r voice-chat/asr-server/requirements.txt
# 仅在模型缺失时执行
./venv/Scripts/python.exe voice-chat/asr-server/download_model.py
Push-Location voice-chat-kiosk
npm.cmd ci
npm.cmd test
npm.cmd run build
Pop-Location
./venv/Scripts/python.exe -B -X utf8 test_kiosk.py
```

如需浏览器测试，先设置 `$env:KIOSK_BROWSER_TEST='1'` 再执行 test_kiosk.py。测试使用 18730、18740、18741 端口、项目自带中文样本、模拟模型和测试口令。浏览器部分使用 Chrome 或 Edge 的独立无头会话、模拟麦克风、模拟转写及模型响应、实际本地合成。可用 KIOSK_TEST_BROWSER 指定浏览器可执行文件。

开发时分别运行 `./venv/Scripts/python.exe voice-chat/asr-server/server.py` 和 voice-chat-kiosk 目录的 `npm.cmd run dev`。勿同时运行占用相同端口的启动器。
