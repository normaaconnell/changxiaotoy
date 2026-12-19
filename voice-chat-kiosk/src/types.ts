export type AsrProvider = 'local' | 'browser'
export type TtsProvider = 'local' | 'edge' | 'browser'
export type Role = 'user' | 'assistant'

export interface LlmConfig {
  presetId: string
  baseUrl: string
  apiKey: string
  model: string
  /** 通过本地语音服务转发，绕开浏览器 CORS（Z.ai、智谱等接口不支持网页直连） */
  useProxy: boolean
  fallbackModel: string
}

export interface SpeechConfig {
  /** 本地语音服务地址（SenseVoice / matcha / Edge TTS 共用） */
  serviceUrl: string
  asrProvider: AsrProvider
  ttsProvider: TtsProvider
  ttsEnabled: boolean
  edgeVoice: string
  autoStop: boolean
  continuous: boolean
  interrupt: boolean
  idleMinutes: number
}

export interface PromptConfig {
  presetId: string
  text: string
  quickPrompts: string[]
}

export interface AppConfig {
  version: 1
  llm: LlmConfig
  speech: SpeechConfig
  prompt: PromptConfig
}

export interface ChatMessage {
  id: string
  role: Role
  content: string
  reasoning?: string
  error?: boolean
}

export interface LlmPreset {
  id: string
  label: string
  baseUrl: string
  model: string
  hint: string
}

export interface PromptPreset {
  id: string
  label: string
  description: string
  text: string
}

export interface EdgeVoice {
  id: string
  label: string
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant'
  content: string
}
