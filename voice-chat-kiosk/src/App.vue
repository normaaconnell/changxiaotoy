<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ChatStream from './components/ChatStream.vue'
import Mascot from './components/Mascot.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import { PROMPT_PRESETS } from './config/providers'
import { useConversation } from './composables/useConversation'
import { useVoiceInput } from './composables/useVoiceInput'
import { checkSpeechService } from './services/asr'
import { fetchServerKeys, saveServerKey, type ServerKeyMap } from './services/keys'
import { fetchServerPrompt, saveServerPrompt, type ServerPrompt } from './services/prompt'
import { loadConfig, saveConfig } from './services/storage'
import { speechQueue, stopSpeaking } from './services/tts'
import type { AppConfig } from './types'

const config = ref<AppConfig>(loadConfig())
const serverKeys = ref<ServerKeyMap>({})
const serverPrompt = ref<ServerPrompt | null>(null)
const settingsOpen = ref(false)
const savingSettings = ref(false)
const statusText = ref('正在检查语音服务…')
const talking = ref(false)
const thinkingSeconds = ref(0)
let thinkingTimer: number | null = null

const { messages, busy, send, cancel, reset } = useConversation()
const playing = ref(false)
let turn = 0
let idleTimer = 0
const { phase, recording, level, start, stop, abort } = useVoiceInput(() => config.value.speech, {
  onStatus: (text) => {
    statusText.value = text
  },
  onInterrupt: interruptAnswer,
  onTranscript: (text) => {
    void ask(text)
  },
})

const holdMode = ref(false)
const holdCancelled = ref(false)
let pressId: number | null = null
let pressStartY = 0
let holdTimer = 0
let suppressClick = false

function clearPress() {
  window.clearTimeout(holdTimer)
  holdTimer = 0
  pressId = null
  holdMode.value = false
  holdCancelled.value = false
}

watch(phase, (next) => {
  if (next !== 'opening' && next !== 'recording') clearPress()
})

const mascotState = computed<'idle' | 'recording' | 'thinking' | 'talking'>(() => {
  if (talking.value) return 'talking'
  if (busy.value || playing.value || phase.value === 'transcribing') return 'thinking'
  if (recording.value) return 'recording'
  return 'idle'
})

const displayStatus = computed(() => {
  if (holdCancelled.value) return '松开即可取消录音'
  if (holdMode.value && recording.value) return '正在聆听… 松开发送，上滑取消'
  if (talking.value) return phase.value === 'monitor' ? '正在播报 · 麦克风开启，说话可打断' : '正在播报…'
  if (busy.value) return `小风车正在思考… ${thinkingSeconds.value}s（点一下可中止）`
  return statusText.value
})

const streamingId = computed(() => {
  if (!busy.value) return ''
  const last = messages.value[messages.value.length - 1]
  return last?.role === 'assistant' ? last.id : ''
})

const hintText = computed(() => {
  if (holdCancelled.value) return '松手取消本次录音'
  if (holdMode.value && recording.value) return '松开结束并发送 · 上滑取消'
  if (talking.value || playing.value) return '点击或按住小风车打断并提问'
  if (busy.value) return '点击小风车可中止回答'
  if (phase.value === 'transcribing' || phase.value === 'opening') return '点击小风车取消'
  if (recording.value) return '再次点击小风车结束录音'
  return '点一下开始说话 · 或按住说、松手发'
})

watch(busy, (value) => {
  if (thinkingTimer !== null) {
    window.clearInterval(thinkingTimer)
    thinkingTimer = null
  }
  if (value) {
    thinkingSeconds.value = 0
    thinkingTimer = window.setInterval(() => {
      thinkingSeconds.value += 1
    }, 1000)
  }
})

function interruptAnswer() {
  turn++
  cancel()
  stopSpeaking()
  playing.value = talking.value = false
}

async function ask(text: string) {
  if (busy.value || settingsOpen.value || !text.trim()) return
  const id = ++turn
  const speech = config.value.speech
  const queue = speechQueue(speech, {
    onStart: () => {
      if (id !== turn) return
      talking.value = true
      if (speech.interrupt && speech.asrProvider === 'local') void start(true)
    },
    onEnd: () => {
      if (id !== turn) return
      talking.value = false
      if (phase.value === 'monitor') abort()
    },
  })
  const answer = await send(text, config.value, queue.push)
  if (id !== turn) return
  if (!answer) {
    interruptAnswer()
    abort()
    statusText.value = '点击小风车重新提问'
    return
  }
  if (speech.ttsEnabled) {
    playing.value = true
    if (!talking.value) statusText.value = '正在准备语音… 点击可打断'
  }
  const ok = await queue.finish()
  if (id !== turn) return
  playing.value = false
  statusText.value = ok ? '点击小风车开始说话' : '朗读失败，请检查语音设置'
  if (ok && speech.continuous && speech.asrProvider === 'local') void start()
}

function onMascotAction(): boolean {
  if (recording.value) {
    void stop()
    return false
  }
  const wasSpeaking = talking.value || playing.value
  const cancelOnly = busy.value || phase.value !== 'idle'
  abort()
  interruptAnswer()
  if (cancelOnly && !wasSpeaking) {
    statusText.value = '已停止，点击小风车重新提问'
    return false
  }
  void start()
  return true
}

function onMascotClick(event: MouseEvent) {
  // 指针交互已在 pointerdown/pointerup 中处理，仅保留键盘触发（detail === 0）
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (event.detail !== 0) return
  onMascotAction()
}

function onMascotPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  suppressClick = true
  clearPress()
  const started = onMascotAction()
  if (!started) {
    window.setTimeout(() => {
      suppressClick = false
    }, 0)
    return
  }
  pressId = event.pointerId
  pressStartY = event.clientY
  try {
    ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  } catch {
    /* 忽略不支持 pointer capture 的环境 */
  }
  holdTimer = window.setTimeout(() => {
    if (pressId !== event.pointerId) return
    if (phase.value === 'recording' || phase.value === 'opening') {
      holdMode.value = true
    }
  }, 350)
}

function onMascotPointerMove(event: PointerEvent) {
  if (pressId !== event.pointerId || !holdMode.value) return
  if (!recording.value && phase.value !== 'opening') return
  holdCancelled.value = pressStartY - event.clientY > 70
}

function onMascotPointerEnd(event: PointerEvent) {
  window.setTimeout(() => {
    suppressClick = false
  }, 0)
  if (pressId !== event.pointerId) return
  const wasHold = holdMode.value
  const cancelled = holdCancelled.value || event.type === 'pointercancel'
  clearPress()
  if (!wasHold) return
  if (cancelled) {
    abort()
    statusText.value = '已取消录音，点击或按住小风车说话'
    return
  }
  if (recording.value) {
    void stop()
  } else if (phase.value === 'opening') {
    abort()
    statusText.value = '麦克风尚未就绪，请稍后再试'
  }
}

function onQuickPick(text: string) {
  if (busy.value || settingsOpen.value) return
  abort()
  interruptAnswer()
  void ask(text)
}

function resetChat() {
  interruptAnswer()
  abort()
  reset()
  statusText.value = '点击小风车开始说话'
}

function clearChat() {
  if (messages.value.length && confirm('确定清空所有对话记录吗？')) resetChat()
}

function scheduleClear() {
  window.clearTimeout(idleTimer)
  const minutes = config.value.speech.idleMinutes
  if (minutes > 0 && messages.value.length && !busy.value && !playing.value &&
      phase.value === 'idle' && !settingsOpen.value) {
    idleTimer = window.setTimeout(resetChat, Math.min(1440, minutes) * 60000)
  }
}
watch([busy, playing, phase, settingsOpen, () => messages.value.length, config], scheduleClear, { immediate: true })

const adminDialog = ref<HTMLDialogElement>()
const password = ref('')
const adminError = ref('')

async function refreshServerKeys(): Promise<void> {
  try {
    serverKeys.value = await fetchServerKeys()
  } catch {
    /* 开发模式（Vite）或服务不可用时忽略，密钥仍可仅保存在当前页面内存 */
  }
}

/** 服务端保存过共享提示词时以其为准（只作用于当前页面内存，不改写本地设置） */
async function refreshServerPrompt(): Promise<void> {
  try {
    serverPrompt.value = await fetchServerPrompt()
  } catch {
    return
  }
  const shared = serverPrompt.value
  if (!shared) return
  const presetId = PROMPT_PRESETS.some((preset) => preset.id === shared.presetId) ? shared.presetId : 'custom'
  config.value = {
    ...config.value,
    prompt: { presetId, text: shared.text, quickPrompts: [...shared.quickPrompts] },
  }
}

async function unlock() {
  const id = turn
  try {
    const check = await fetch('/admin/check', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password.value }), signal: AbortSignal.timeout(4000),
    })
    if (id !== turn || !adminDialog.value?.open) return
    if (!check.ok) throw new Error()
    adminDialog.value.close()
    await Promise.all([refreshServerKeys(), refreshServerPrompt()])
    if (id !== turn) return
    settingsOpen.value = true
  } catch {
    adminError.value = '验证失败，请稍后重试'
  } finally {
    password.value = ''
  }
}

async function openSettings() {
  abort()
  interruptAnswer()
  statusText.value = '点击小风车开始说话'
  const id = turn
  try {
    if (import.meta.env.PROD) {
      const policy = await fetch('/kiosk-policy.json', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
      if (id !== turn) return
      if (policy.ok && (await policy.json()).locked) {
        password.value = ''
        adminError.value = ''
        adminDialog.value?.showModal()
        return
      } else if (!policy.ok) throw new Error('无法读取展板配置')
    }
    if (turn === id) {
      await Promise.all([refreshServerKeys(), refreshServerPrompt()])
      if (turn === id) settingsOpen.value = true
    }
  } catch (error) {
    statusText.value = '无法打开设置：' + (error as Error).message
  }
}

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { statusText.value = '请使用 F11 切换全屏' }
}

function closeSettings(): void {
  settingsOpen.value = false
}

async function applySettings(next: AppConfig): Promise<void> {
  if (savingSettings.value) return
  savingSettings.value = true
  try {
    let applied = next
    let keyError = ''
    let promptError = ''
    const apiKey = next.llm.apiKey.trim()
    if (apiKey) {
      try {
        // 保存到服务端，所有接入本服务的展板共享；页面不再保留明文
        serverKeys.value = await saveServerKey(next.llm.baseUrl, apiKey)
        applied = { ...applied, llm: { ...applied.llm, apiKey: '' } }
      } catch (error) {
        // 服务端不可用时退化为仅当前页面内存生效
        keyError = (error as Error).message
      }
    }
    if (JSON.stringify(applied.prompt) !== JSON.stringify(config.value.prompt)) {
      try {
        const saved = await saveServerPrompt(applied.prompt)
        serverPrompt.value = saved
        const presetId = PROMPT_PRESETS.some((preset) => preset.id === saved.presetId) ? saved.presetId : 'custom'
        applied = {
          ...applied,
          prompt: { presetId, text: saved.text, quickPrompts: [...saved.quickPrompts] },
        }
      } catch (error) {
        // 未登录管理员会话或服务不可用时，仅保存到本机
        promptError = (error as Error).message
      }
    }
    config.value = applied
    saveConfig(applied)
    settingsOpen.value = false
    stopSpeaking()
    talking.value = false
    await refreshStatus()
    const notes = [
      keyError && `密钥未能存到服务端：${keyError}`,
      promptError && `提示词未能同步到服务端：${promptError}`,
    ].filter(Boolean)
    if (notes.length) statusText.value = `已保存设置，但${notes.join('；')}`
  } finally {
    savingSettings.value = false
  }
}

async function refreshStatus(): Promise<void> {
  const { speech } = config.value
  if (speech.asrProvider === 'browser') {
    statusText.value = '浏览器语音识别已就绪，点击小风车开始说话'
    return
  }
  const id = turn
  const ok = await checkSpeechService(speech.serviceUrl)
  if (id !== turn || phase.value !== 'idle' || speech !== config.value.speech) return
  statusText.value = ok
    ? '本地语音服务已连接，点击小风车开始说话'
    : '本地识别不可用，请启动服务或在设置中切换引擎'
}

onMounted(() => {
  void refreshServerPrompt()
  void refreshStatus()
  if (import.meta.env.DEV) {
    // 仅开发环境暴露测试入口，生产构建不包含
    ;(window as unknown as Record<string, unknown>).__kiosk = {
      ask,
      config,
      messages,
      settings: () => (settingsOpen.value = true),
    }
  }
})

onBeforeUnmount(() => {
  clearPress()
  window.clearTimeout(idleTimer)
  interruptAnswer()
  abort()
  if (thinkingTimer !== null) window.clearInterval(thinkingTimer)
})
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        <h1>小风车 · 语音问答</h1>
      </div>
      <div class="actions">
        <button class="icon-btn" @click="fullscreen">全屏</button>
        <button class="icon-btn" @click="clearChat">清空对话</button>
        <button class="icon-btn" @click="openSettings">设置</button>
      </div>
    </header>

    <main class="chat-wrap">
      <ChatStream
        :messages="messages"
        :streaming-id="streamingId"
        :quick-prompts="config.prompt.quickPrompts"
        @pick="onQuickPick"
      />
    </main>

    <footer class="stage">
      <p class="status" :class="{ rec: recording && !holdCancelled, warn: holdCancelled }" aria-live="polite">{{ displayStatus }}</p>
      <Mascot
        :state="mascotState"
        :level="level"
        :cancelling="holdCancelled"
        @click="onMascotClick"
        @pointerdown="onMascotPointerDown"
        @pointermove="onMascotPointerMove"
        @pointerup="onMascotPointerEnd"
        @pointercancel="onMascotPointerEnd"
      />
      <p class="hint">{{ hintText }}</p>
    </footer>

    <dialog ref="adminDialog" @close="password = ''">
      <form @submit.prevent="unlock">
        <label>管理员口令 <input v-model="password" autofocus type="password" autocomplete="off" required /></label>
        <p role="alert">{{ adminError }}</p>
        <button class="icon-btn" type="button" @click="adminDialog?.close()">取消</button>
        <button class="icon-btn">进入设置</button>
      </form>
    </dialog>
    <SettingsPanel
      :open="settingsOpen"
      :saving="savingSettings"
      :config="config"
      :server-keys="serverKeys"
      :server-prompt="serverPrompt"
      @close="closeSettings"
      @save="applySettings"
      @server-keys="serverKeys = $event"
      @server-prompt="serverPrompt = $event"
    />
  </div>
</template>

<style scoped>
dialog { margin: auto; padding: 1.5rem; border: 0; border-radius: 1rem; color: #594428; background: #fff9ee; }
dialog::backdrop { background: #30221066; }
dialog input { display: block; padding: .6rem; margin-top: .5rem; max-width: 70vw; }
dialog p { min-height: 1.8rem; color: #ab3627; }
dialog button { margin-right: .5rem; }
.app {
  height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: 1.4rem clamp(1rem, 3vw, 3rem) 1rem;
  gap: 0.4rem;
  overflow: hidden;
}

.topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.4rem;
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}
.brand-mark {
  width: 1.9rem;
  height: 1.9rem;
  border-radius: 50%;
  background: conic-gradient(from 0deg, #35a9e0, #9fdcf7, #35a9e0, #9fdcf7, #35a9e0);
  box-shadow: 0 0.25rem 0.7rem rgba(53, 169, 224, 0.35);
  animation: brand-spin 12s linear infinite;
}
.brand h1 {
  font-size: 1.45rem;
  font-weight: 700;
  color: #4a3820;
  letter-spacing: 0.03em;
}

.actions {
  display: flex;
  gap: 0.6rem;
}
.icon-btn {
  border: 1px solid rgba(120, 90, 40, 0.2);
  background: rgba(255, 255, 255, 0.72);
  color: #6f5c40;
  border-radius: 0.75rem;
  padding: 0.55rem 1.05rem;
  font-size: 0.98rem;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}
.icon-btn:hover {
  color: #2b7fd4;
  border-color: #2b7fd4;
  background: #fff;
}

.chat-wrap {
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: 76rem;
  margin: 0 auto;
  display: flex;
}

.stage {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  padding-top: 0.2rem;
}

.status {
  min-height: 1.9rem;
  font-size: 1.12rem;
  color: #7a6a55;
  text-align: center;
  transition: color 0.15s;
}
.status.rec {
  color: #c0392b;
  font-weight: 600;
}
.status.warn {
  color: #b45309;
  font-weight: 600;
}

.hint {
  font-size: 0.88rem;
  color: #a5906f;
  letter-spacing: 0.03em;
}

@keyframes brand-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-mark {
    animation: none;
  }
}
@media (max-width: 680px) {
  .topbar { flex-wrap: wrap; justify-content: center; gap: 0.5rem; }
  .icon-btn { padding: 0.45rem 0.7rem; }
}
</style>
