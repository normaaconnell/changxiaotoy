import { ref } from 'vue'
import type { AppConfig, ChatMessage, ChatTurn } from '../types'
import { defaultConfig } from '../config/providers'
import { streamChat, UnavailableError } from '../services/llm'
import { clearHistory, loadHistory, saveHistory, uid } from '../services/storage'

export function useConversation() {
  const messages = ref<ChatMessage[]>(loadHistory())
  const busy = ref(false)
  let controller: AbortController | null = null

  function persist(): void {
    saveHistory(messages.value)
  }

  function reset(): void {
    controller?.abort()
    controller = null
    busy.value = false
    messages.value = []
    clearHistory()
  }

  function cancel(): void {
    controller?.abort()
  }

  function addError(text: string): void {
    messages.value.push({ id: uid(), role: 'assistant', content: text, error: true })
    persist()
  }

  async function send(text: string, config: AppConfig, onText?: (delta: string) => void): Promise<string> {
    const userText = text.trim()
    if (!userText || busy.value) return ''

    messages.value.push({ id: uid(), role: 'user', content: userText })
    persist()

    messages.value.push({ id: uid(), role: 'assistant', content: '' })
    const live = messages.value[messages.value.length - 1]
    busy.value = true
    const request = new AbortController()
    controller = request

    const systemPrompt = config.prompt.text.trim() || defaultConfig().prompt.text
    const turns: ChatTurn[] = [
      { role: 'system', content: systemPrompt },
      ...messages.value
        .slice(0, -1)
        .filter((m) => !m.error && m.content.trim())
        .slice(-20)
        .map((m) => ({ role: m.role, content: m.content })),
    ]

    try {
      if (config.llm.useProxy && !config.speech.serviceUrl.trim()) throw new Error('请填写本地代理地址')
      const options: Parameters<typeof streamChat>[0] = {
        baseUrl: config.llm.baseUrl,
        apiKey: config.llm.apiKey,
        model: config.llm.model,
        messages: turns,
        signal: request.signal,
        proxyUrl: config.llm.useProxy ? config.speech.serviceUrl : '',
        onReasoning: (delta) => {
          live.reasoning = (live.reasoning || '') + delta
        },
        onDelta: (delta) => {
          if (request.signal.aborted) return
          live.content += delta
          onText?.(delta)
        },
      }
      let answer: string
      try {
        answer = await streamChat(options)
      } catch (err) {
        const backup = config.llm.fallbackModel.trim()
        if (!(err instanceof UnavailableError) || request.signal.aborted || !backup ||
            !config.llm.useProxy || config.llm.presetId === 'ollama' || live.content || live.reasoning) throw err
        try {
          answer = await streamChat({
            ...options, baseUrl: 'http://127.0.0.1:11434/v1', model: backup, apiKey: '',
          })
        } catch (fallbackError) {
          throw new Error('主模型不可用，本机备用模型调用失败：' + (fallbackError as Error).message)
        }
      }

      request.signal.throwIfAborted()
      if (!answer.trim()) {
        messages.value = messages.value.filter((m) => m.id !== live.id)
        addError(
          live.reasoning
            ? '模型只输出了思考过程、没有正文（可能被截断），请重试或换用非思考模型。'
            : '模型没有返回内容，请检查模型名称是否正确。',
        )
        return ''
      }

      persist()
      return answer
    } catch (err) {
      const error = err as Error
      if (request.signal.aborted || error.name === 'AbortError') {
        if (!live.content.trim()) {
          messages.value = messages.value.filter((m) => m.id !== live.id)
        } else {
          persist()
        }
        // 用户主动中止：保留已生成的部分，但不再继续朗读
        return ''
      }

      messages.value = messages.value.filter((m) => m.id !== live.id)
      const hint = error.message.includes('Failed to fetch')
        ? config.llm.useProxy
          ? '（无法连接本地转发服务，请确认语音服务已启动）'
          : '（浏览器直连被跨域拦截或网络不可达，建议在设置中开启“本地服务转发”）'
        : ''
      addError('调用失败：' + error.message + hint)
      return ''
    } finally {
      if (controller === request) {
        controller = null
        busy.value = false
      }
    }
  }

  return { messages, busy, send, cancel, reset }
}
