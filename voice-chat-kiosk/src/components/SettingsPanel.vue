<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AppConfig } from '../types'
import { defaultConfig, EDGE_VOICES, LLM_PRESETS, PROMPT_PRESETS } from '../config/providers'
import { checkSpeechService } from '../services/asr'
import { deleteServerKey, normalizeEndpoint, type ServerKeyInfo, type ServerKeyMap } from '../services/keys'
import { deleteServerPrompt, type ServerPrompt } from '../services/prompt'
import { speak, stopSpeaking } from '../services/tts'

const props = defineProps<{
  open: boolean
  saving?: boolean
  config: AppConfig
  serverKeys: ServerKeyMap
  serverPrompt: ServerPrompt | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', config: AppConfig): void
  (e: 'serverKeys', keys: ServerKeyMap): void
  (e: 'serverPrompt', prompt: ServerPrompt | null): void
}>()

type TabId = 'llm' | 'asr' | 'tts' | 'prompt'

const tabs: Array<{ id: TabId; label: string }> = [
  { id: 'llm', label: '大模型' },
  { id: 'asr', label: '语音识别' },
  { id: 'tts', label: '语音合成' },
  { id: 'prompt', label: '提示词' },
]

const tab = ref<TabId>('llm')
const draft = ref<AppConfig>(defaultConfig())
const quickPromptsText = ref('')
const serviceStatus = ref<'idle' | 'testing' | 'ok' | 'fail'>('idle')
const ttsNote = ref('')
const keyNote = ref('')
const deletingKey = ref(false)
const promptNote = ref('')
const deletingPrompt = ref(false)

// Vue 的响应式对象是 Proxy，structuredClone 无法克隆，改用 JSON 深拷贝
function cloneConfig(value: AppConfig): AppConfig {
  return JSON.parse(JSON.stringify(value)) as AppConfig
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    draft.value = cloneConfig(props.config)
    quickPromptsText.value = (draft.value.prompt.quickPrompts || []).join('\n')
    tab.value = 'llm'
    serviceStatus.value = 'idle'
    ttsNote.value = ''
    keyNote.value = ''
    promptNote.value = ''
  },
)

// 手动改提示词后自动切到「自定义」，避免预设显示与实际内容不符
watch(
  () => draft.value.prompt.text,
  (text) => {
    const current = PROMPT_PRESETS.find((p) => p.id === draft.value.prompt.presetId)
    if (current && current.id !== 'custom' && text !== current.text) {
      draft.value.prompt.presetId = 'custom'
    }
  },
)

const llmPreset = computed(() => LLM_PRESETS.find((p) => p.id === draft.value.llm.presetId))
const promptPreset = computed(() => PROMPT_PRESETS.find((p) => p.id === draft.value.prompt.presetId))
const serverKey = computed<ServerKeyInfo | undefined>(() => {
  const url = normalizeEndpoint(draft.value.llm.baseUrl)
  return url ? props.serverKeys[url] : undefined
})

async function removeServerPrompt(): Promise<void> {
  if (deletingPrompt.value) return
  if (!confirm('删除服务端提示词？删除后各展板停止共用，改用各自的本地提示词。')) return
  deletingPrompt.value = true
  promptNote.value = ''
  try {
    await deleteServerPrompt()
    emit('serverPrompt', null)
    promptNote.value = '已删除服务端提示词'
  } catch (error) {
    promptNote.value = '删除失败：' + (error as Error).message
  } finally {
    deletingPrompt.value = false
  }
}

async function removeServerKey(): Promise<void> {
  if (!draft.value.llm.baseUrl.trim() || deletingKey.value) return
  if (!confirm('删除服务端保存的密钥？删除后所有展板都会停止使用它。')) return
  deletingKey.value = true
  keyNote.value = ''
  try {
    emit('serverKeys', await deleteServerKey(draft.value.llm.baseUrl))
    keyNote.value = '已删除服务端密钥'
  } catch (error) {
    keyNote.value = '删除失败：' + (error as Error).message
  } finally {
    deletingKey.value = false
  }
}

function onLlmPresetChange(): void {
  draft.value.llm.apiKey = ''
  keyNote.value = ''
  const preset = llmPreset.value
  if (preset && preset.id !== 'custom') {
    draft.value.llm.baseUrl = preset.baseUrl
    draft.value.llm.model = preset.model
  }
}

function onPromptPresetChange(): void {
  const preset = promptPreset.value
  if (preset && preset.id !== 'custom') {
    draft.value.prompt.text = preset.text
  }
}

async function testService(): Promise<void> {
  serviceStatus.value = 'testing'
  const ok = await checkSpeechService(draft.value.speech.serviceUrl)
  serviceStatus.value = ok ? 'ok' : 'fail'
}

async function previewTts(): Promise<void> {
  ttsNote.value = '正在试听…'
  const ok = await speak('你好，我是小风车，很高兴见到你。', draft.value.speech)
  ttsNote.value = ok ? '试听结束' : '朗读失败，请检查语音服务或浏览器声音设置'
}

function close(): void {
  stopSpeaking()
  emit('close')
}

function resetAll(): void {
  if (!confirm('恢复默认设置？页面内已填写的 API Key 会被清空（服务端已保存的密钥不受影响）。')) return
  draft.value = defaultConfig()
  quickPromptsText.value = draft.value.prompt.quickPrompts.join('\n')
  serviceStatus.value = 'idle'
  ttsNote.value = ''
}

function save(): void {
  stopSpeaking()
  const cleaned = cloneConfig(draft.value)
  cleaned.llm.baseUrl = cleaned.llm.baseUrl.trim()
  cleaned.llm.apiKey = cleaned.llm.apiKey.trim()
  cleaned.llm.model = cleaned.llm.model.trim()
  cleaned.speech.idleMinutes = Math.min(1440, Math.max(0, Number(cleaned.speech.idleMinutes) || 0))
  cleaned.speech.serviceUrl = cleaned.speech.serviceUrl.trim()
  cleaned.prompt.text = cleaned.prompt.text.trim()
  cleaned.prompt.quickPrompts = quickPromptsText.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6)
  emit('save', cleaned)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="overlay" @click.self="close">
        <section class="panel" role="dialog" aria-modal="true" aria-label="设置">
          <header class="panel-head">
            <h2>设置</h2>
            <button class="close" aria-label="关闭设置" @click="close">✕</button>
          </header>

          <nav class="tabs">
            <button
              v-for="item in tabs"
              :key="item.id"
              :class="{ active: tab === item.id }"
              @click="tab = item.id"
            >
              {{ item.label }}
            </button>
          </nav>

          <div class="panel-body">
            <!-- 大模型 -->
            <template v-if="tab === 'llm'">
              <label class="field">
                <span class="label">服务商预设</span>
                <select v-model="draft.llm.presetId" @change="onLlmPresetChange">
                  <option v-for="preset in LLM_PRESETS" :key="preset.id" :value="preset.id">
                    {{ preset.label }}
                  </option>
                </select>
              </label>
              <p class="hint">{{ llmPreset?.hint }}</p>

              <label class="field">
                <span class="label">API 地址（Base URL）</span>
                <input v-model="draft.llm.baseUrl" @input="draft.llm.apiKey = ''; keyNote = ''" spellcheck="false" placeholder="https://api.example.com/v1" />
              </label>

              <label class="field">
                <span class="label label-row">
                  <span>API Key</span>
                  <span v-if="serverKey" class="server-key">服务端已保存 {{ serverKey.hint }}</span>
                </span>
                <input
                  v-model="draft.llm.apiKey"
                  type="password"
                  autocomplete="off"
                  spellcheck="false"
                  :placeholder="serverKey ? '已保存在服务端，留空即使用共享密钥' : 'sk-...'"
                />
              </label>
              <div v-if="serverKey || keyNote" class="key-row">
                <span v-if="serverKey" class="key-note">
                  填写新的 Key 并保存可覆盖；留空则继续使用服务端密钥。
                </span>
                <button
                  v-if="serverKey"
                  class="small-btn"
                  type="button"
                  :disabled="deletingKey"
                  @click="removeServerKey"
                >
                  {{ deletingKey ? '删除中…' : '删除服务端密钥' }}
                </button>
                <span v-if="keyNote" class="test-result" :class="{ ok: keyNote.startsWith('已删除'), fail: keyNote.startsWith('删除失败') }">{{ keyNote }}</span>
              </div>
              <p v-if="serverKey && !draft.llm.apiKey.trim() && !draft.llm.useProxy" class="hint warn">
                服务端共享密钥需要通过本地服务转发，请开启下方“通过本地服务转发”。
              </p>

              <label class="field">
                <span class="label">模型名称</span>
                <input v-model="draft.llm.model" spellcheck="false" placeholder="glm-4.7" />
              </label>

              <label class="switch-row">
                <span>
                  <strong>通过本地服务转发（推荐）</strong>
                  <small>
                    Z.ai、智谱等接口不允许网页直连，开启后由本机语音服务转发请求。
                  </small>
                </span>
                <input v-model="draft.llm.useProxy" type="checkbox" class="switch" />
              </label>

              <label v-if="draft.llm.useProxy && draft.llm.presetId !== 'ollama'" class="field">
                <span class="label">断网备用模型（本机 Ollama）</span>
                <input v-model="draft.llm.fallbackModel" placeholder="留空关闭，例如 qwen2.5:3b" />
              </label>
              <p class="hint">
                保存时填写的密钥会存到本机服务端（data/llm-keys.json），所有接入本服务的展板共用，无需重复填写；
                各服务地址的密钥分别保存。仅在开启转发时由本机服务代填。</p>
            </template>

            <!-- 语音识别 -->
            <template v-else-if="tab === 'asr'">
              <div class="choices">
                <label class="choice" :class="{ active: draft.speech.asrProvider === 'local' }">
                  <input v-model="draft.speech.asrProvider" type="radio" value="local" />
                  <span class="choice-text">
                    <strong>本地 SenseVoice（推荐）</strong>
                    <small>离线、识别准确，需要本机运行 asr-server，适合展板固定电脑。</small>
                  </span>
                </label>
                <label class="choice" :class="{ active: draft.speech.asrProvider === 'browser' }">
                  <input v-model="draft.speech.asrProvider" type="radio" value="browser" />
                  <span class="choice-text">
                    <strong>浏览器语音识别</strong>
                    <small>无需本地服务，但 Chrome 依赖 Google 服务，国内网络可能不稳定。</small>
                  </span>
                </label>
              </div>

              <label class="field">
                <span class="label">本地语音服务地址</span>
                <input v-model="draft.speech.serviceUrl" @input="draft.llm.apiKey = ''"  spellcheck="false" placeholder="http://127.0.0.1:8730" />
              </label>
              <label class="switch-row">
                <span>停顿后自动结束录音</span>
                <input v-model="draft.speech.autoStop" type="checkbox" class="switch" />
              </label>
              <label class="switch-row">
                <span>连续对话<small>本地模式下回答后自动收音，静音约 10 秒后退出。</small></span>
                <input v-model="draft.speech.continuous" :disabled="draft.speech.asrProvider !== 'local'" type="checkbox" class="switch" />
              </label>
              <label class="switch-row">
                <span>语音打断<small>播报时开启本地麦克风，环境噪声可能误触发。</small></span>
                <input v-model="draft.speech.interrupt" :disabled="draft.speech.asrProvider !== 'local'" type="checkbox" class="switch" />
              </label>
              <label class="field">
                <span class="label">空闲清空对话（分钟，0 关闭）</span>
                <input v-model.number="draft.speech.idleMinutes" type="number" min="0" max="1440" />
              </label>
              <p class="hint">识别与合成共用这个地址；页面会自动探测服务是否可用。</p>

              <div class="row">
                <button class="small-btn" :disabled="serviceStatus === 'testing'" @click="testService">
                  {{ serviceStatus === 'testing' ? '检测中…' : '检测语音服务' }}
                </button>
                <span
                  class="test-result"
                  :class="{
                    ok: serviceStatus === 'ok',
                    fail: serviceStatus === 'fail',
                  }"
                >
                  {{
                    serviceStatus === 'ok'
                      ? '✓ 服务已连接'
                      : serviceStatus === 'fail'
                        ? '✗ 无法连接，请确认 server.py 已启动'
                        : ''
                  }}
                </span>
              </div>
            </template>

            <!-- 语音合成 -->
            <template v-else-if="tab === 'tts'">
              <label class="switch-row">
                <span>
                  <strong>AI 回复后自动朗读</strong>
                  <small>关闭后只显示文字，不发出声音。</small>
                </span>
                <input v-model="draft.speech.ttsEnabled" type="checkbox" class="switch" />
              </label>

              <div class="choices">
                <label class="choice" :class="{ active: draft.speech.ttsProvider === 'local' }">
                  <input v-model="draft.speech.ttsProvider" type="radio" value="local" />
                  <span class="choice-text">
                    <strong>本地 matcha</strong>
                    <small>完全离线，单女声，CPU 实时合成，展板首选。</small>
                  </span>
                </label>
                <label class="choice" :class="{ active: draft.speech.ttsProvider === 'edge' }">
                  <input v-model="draft.speech.ttsProvider" type="radio" value="edge" />
                  <span class="choice-text">
                    <strong>Edge TTS</strong>
                    <small>云端神经语音，音质更自然，需要联网，由本地服务转发。</small>
                  </span>
                </label>
                <label class="choice" :class="{ active: draft.speech.ttsProvider === 'browser' }">
                  <input v-model="draft.speech.ttsProvider" type="radio" value="browser" />
                  <span class="choice-text">
                    <strong>浏览器朗读</strong>
                    <small>使用系统语音，无需额外服务，音色取决于操作系统。</small>
                  </span>
                </label>
              </div>

              <label class="field">
                <span class="label">音色（仅 Edge TTS 生效）</span>
                <select v-model="draft.speech.edgeVoice" :disabled="draft.speech.ttsProvider !== 'edge'">
                  <option v-for="voice in EDGE_VOICES" :key="voice.id" :value="voice.id">
                    {{ voice.label }}
                  </option>
                </select>
              </label>

              <div class="row">
                <button class="small-btn" :disabled="!draft.speech.ttsEnabled" @click="previewTts">试听</button>
                <button class="small-btn" @click="stopSpeaking">停止</button>
                <span class="test-result ok">{{ ttsNote }}</span>
              </div>
              <p class="hint">仅使用所选引擎。本地合成失败时保留文字回答。</p>
            </template>

            <!-- 提示词 -->
            <template v-else>
              <div v-if="serverPrompt || promptNote" class="sync-row">
                <span v-if="serverPrompt" class="server-sync">
                  ✓ 提示词已同步到服务端，所有展板共用；修改后点击保存即可更新。
                </span>
                <button
                  v-if="serverPrompt"
                  class="small-btn"
                  type="button"
                  :disabled="deletingPrompt"
                  @click="removeServerPrompt"
                >
                  {{ deletingPrompt ? '删除中…' : '删除服务端提示词' }}
                </button>
                <span v-if="promptNote" class="test-result" :class="{ ok: promptNote.startsWith('已删除'), fail: promptNote.startsWith('删除失败') }">{{ promptNote }}</span>
              </div>

              <label class="field">
                <span class="label">内置提示词</span>
                <select v-model="draft.prompt.presetId" @change="onPromptPresetChange">
                  <option v-for="preset in PROMPT_PRESETS" :key="preset.id" :value="preset.id">
                    {{ preset.label }}
                  </option>
                </select>
              </label>
              <p class="hint">{{ promptPreset?.description }}</p>

              <label class="field">
                <span class="label">系统提示词</span>
                <textarea v-model="draft.prompt.text" rows="9" spellcheck="false" />
              </label>
              <p class="hint">
                提示词会在每次对话前发送给大模型。修改后会自动切换为「自定义」，共
                {{ draft.prompt.text.length }} 字。
              </p>

              <label class="field">
                <span class="label">快捷提问（空状态显示，每行一条，最多 6 条）</span>
                <textarea
                  v-model="quickPromptsText"
                  rows="5"
                  spellcheck="false"
                  placeholder="留空则不显示快捷提问按钮"
                />
              </label>
            </template>
          </div>

          <footer class="panel-foot">
            <button class="ghost" @click="resetAll">恢复默认</button>
            <span class="spacer"></span>
            <button class="ghost" :disabled="saving" @click="close">取消</button>
            <button class="primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 20;
  background: rgba(42, 33, 24, 0.42);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2vh 2vw;
}

.panel {
  width: min(94vw, 60rem);
  max-height: 94vh;
  background: #fffdf8;
  border-radius: 1.4rem;
  box-shadow: 0 2rem 5rem rgba(60, 40, 10, 0.28);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.1rem 1.5rem 0.6rem;
}
.panel-head h2 {
  font-size: 1.5rem;
  color: #4a3820;
}
.close {
  border: none;
  background: transparent;
  font-size: 1.4rem;
  color: #8a7659;
  cursor: pointer;
  padding: 0.4rem 0.6rem;
  border-radius: 0.6rem;
}
.close:hover {
  background: rgba(120, 90, 40, 0.08);
}

.tabs {
  display: flex;
  gap: 0.4rem;
  padding: 0 1.5rem;
  border-bottom: 1px solid rgba(120, 90, 40, 0.14);
}
.tabs button {
  border: none;
  background: transparent;
  padding: 0.85rem 1rem;
  font-size: 1.12rem;
  color: #8a7659;
  cursor: pointer;
  border-bottom: 0.2rem solid transparent;
  transition: color 0.15s, border-color 0.15s;
}
.tabs button.active {
  color: #2b7fd4;
  border-bottom-color: #2b7fd4;
  font-weight: 600;
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1.2rem 1.5rem;
}

.field {
  display: block;
  margin-bottom: 1rem;
}
.label {
  display: block;
  font-size: 0.95rem;
  color: #7a6a55;
  margin-bottom: 0.35rem;
}
.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
}
.server-key {
  font-size: 0.86rem;
  color: #1f8a55;
  font-weight: 600;
}
.key-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin: -0.5rem 0 1rem;
}
.key-note {
  font-size: 0.88rem;
  color: #9a876a;
  flex: 1;
  min-width: 12rem;
}
.hint.warn {
  color: #b45309;
}
.sync-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin: 0 0 1rem;
}
.server-sync {
  flex: 1;
  min-width: 12rem;
  font-size: 0.9rem;
  color: #1f8a55;
  font-weight: 600;
}
.field input,
.field select,
.field textarea {
  width: 100%;
  border: 1px solid rgba(120, 90, 40, 0.22);
  border-radius: 0.7rem;
  padding: 0.75rem 0.9rem;
  font-size: 1.05rem;
  font-family: inherit;
  color: #2a2118;
  background: #fff;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  user-select: text;
}
.field textarea {
  resize: vertical;
  line-height: 1.6;
}
.field input:focus,
.field select:focus,
.field textarea:focus {
  border-color: #2b7fd4;
  box-shadow: 0 0 0 0.2rem rgba(43, 127, 212, 0.14);
}

.hint {
  font-size: 0.9rem;
  line-height: 1.55;
  color: #9a876a;
  margin: -0.4rem 0 1rem;
}

.choices {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin-bottom: 1.2rem;
}
.choice {
  display: flex;
  gap: 0.8rem;
  align-items: flex-start;
  border: 1px solid rgba(120, 90, 40, 0.18);
  border-radius: 0.9rem;
  padding: 0.9rem 1rem;
  cursor: pointer;
  background: #fff;
  transition: border-color 0.15s, background 0.15s;
}
.choice.active {
  border-color: #2b7fd4;
  background: #f2f8ff;
}
.choice input {
  margin-top: 0.25rem;
  accent-color: #2b7fd4;
  width: 1.1rem;
  height: 1.1rem;
}
.choice-text strong {
  display: block;
  font-size: 1.05rem;
  color: #3a2c18;
}
.choice-text small {
  display: block;
  font-size: 0.9rem;
  color: #8a7659;
  margin-top: 0.15rem;
  line-height: 1.5;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  border: 1px solid rgba(120, 90, 40, 0.18);
  border-radius: 0.9rem;
  padding: 0.9rem 1rem;
  margin-bottom: 1.2rem;
  background: #fff;
}
.switch-row strong {
  display: block;
  font-size: 1.05rem;
}
.switch-row small {
  display: block;
  font-size: 0.9rem;
  color: #8a7659;
  margin-top: 0.15rem;
}
.switch {
  width: 2.9rem;
  height: 1.6rem;
  accent-color: #2b7fd4;
  flex-shrink: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  flex-wrap: wrap;
}
.small-btn {
  border: 1px solid rgba(120, 90, 40, 0.24);
  background: #fff;
  border-radius: 0.7rem;
  padding: 0.6rem 1.1rem;
  font-size: 0.98rem;
  color: #5f4a2c;
  cursor: pointer;
}
.small-btn:hover {
  border-color: #2b7fd4;
  color: #2b7fd4;
}
.small-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.test-result {
  font-size: 0.92rem;
  color: #9a876a;
}
.test-result.ok {
  color: #1f8a55;
}
.test-result.fail {
  color: #c0392b;
}

.panel-foot {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 1rem 1.5rem;
  border-top: 1px solid rgba(120, 90, 40, 0.14);
  background: #fffaf0;
}
.spacer {
  flex: 1;
}
.ghost,
.primary {
  border-radius: 0.7rem;
  padding: 0.7rem 1.4rem;
  font-size: 1.02rem;
  cursor: pointer;
}
.ghost {
  border: 1px solid rgba(120, 90, 40, 0.22);
  background: transparent;
  color: #7a6a55;
}
.ghost:hover {
  border-color: #8a7659;
  color: #4a3820;
}
.primary {
  border: 1px solid #2b7fd4;
  background: #2b7fd4;
  color: #fff;
}
.primary:hover {
  background: #1f66b4;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 720px) {
  .panel {
    width: 100vw;
    max-height: 100vh;
    border-radius: 0;
  }
  .tabs {
    overflow-x: auto;
  }
}
</style>
