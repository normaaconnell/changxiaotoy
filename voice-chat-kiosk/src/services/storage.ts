import type { AppConfig, ChatMessage, Role } from '../types'
import { defaultConfig } from '../config/providers'

const CONFIG_KEY = 'kiosk-cfg-v1'
const HISTORY_KEY = 'kiosk-history-v1'
const LEGACY_CONFIG_KEY = 'voice-chat-cfg-v3'
const HISTORY_TIME = 'kiosk-history-time'
const HISTORY_LIMIT = 40

export function uid(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function loadConfig(): AppConfig {
  const base = defaultConfig()
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AppConfig>
      if (saved.llm?.apiKey) saveConfig(saved as AppConfig)
      const savedPrompt = saved.prompt
      const quickPrompts = Array.isArray(savedPrompt?.quickPrompts)
        ? savedPrompt.quickPrompts.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).slice(0, 6)
        : base.prompt.quickPrompts
      return {
        version: 1,
        llm: { ...base.llm, ...saved.llm },
        speech: { ...base.speech, ...saved.speech },
        prompt: { ...base.prompt, ...savedPrompt, quickPrompts },
      }
    }
    return migrateLegacyConfig(base)
  } catch {
    return base
  }
}

function migrateLegacyConfig(base: AppConfig): AppConfig {
  try {
    const raw = localStorage.getItem(LEGACY_CONFIG_KEY)
    if (!raw) return base
    const old = JSON.parse(raw) as Record<string, unknown>
    const asrUrl = typeof old.asrUrl === 'string' ? old.asrUrl : ''
    const ttsEngine = old.ttsEngine === 'edge' ? 'edge' : 'local'
    const voice = typeof old.ttsVoice === 'string' ? old.ttsVoice : base.speech.edgeVoice
    return {
      ...base,
      llm: {
        presetId: 'custom',
        baseUrl: typeof old.base === 'string' ? old.base : base.llm.baseUrl,
        apiKey: '',
        model: typeof old.model === 'string' ? old.model : base.llm.model,
        useProxy: base.llm.useProxy,
        fallbackModel: '',
      },
      speech: {
        ...base.speech,
        serviceUrl: asrUrl || base.speech.serviceUrl,
        asrProvider: asrUrl ? 'local' : 'browser',
        ttsProvider: asrUrl ? ttsEngine : 'browser',
        ttsEnabled: old.ttsOn !== false,
        edgeVoice: voice,
      },
    }
  } catch {
    return base
  }
}

export function saveConfig(config: AppConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ ...config, llm: { ...config.llm, apiKey: "" } }))
  } catch {
    /* 隐私模式下可能写入失败，忽略 */
  }
}

export function loadHistory(): ChatMessage[] {
  try {
    const idle = loadConfig().speech.idleMinutes
    if (idle > 0 && Date.now() - Number(localStorage.getItem(HISTORY_TIME) || 0) >= idle * 60000) {
      clearHistory()
      return []
    }
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-HISTORY_LIMIT)
      .map((m) => ({
        id: uid(),
        role: m.role as Role,
        content: m.content as string,
        error: Boolean(m.error),
      }))
  } catch {
    return []
  }
}

export function saveHistory(messages: ChatMessage[]): void {
  try {
    const plain = messages
      .filter((m) => m.content.trim() || m.error)
      .slice(-HISTORY_LIMIT)
      .map((m) => ({ role: m.role, content: m.content, error: m.error }))
    localStorage.setItem(HISTORY_TIME, String(Date.now()))
    localStorage.setItem(HISTORY_KEY, JSON.stringify(plain))
  } catch {
    /* 忽略写入失败 */
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
    localStorage.removeItem(HISTORY_TIME)
  } catch {
    /* 忽略 */
  }
}
