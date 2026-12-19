import type { ChatTurn } from '../types'

export class UnavailableError extends Error {}

export interface StreamOptions {
  baseUrl: string
  apiKey: string
  model: string
  messages: ChatTurn[]
  signal?: AbortSignal
  /** 本地转发服务地址（留空则浏览器直连） */
  proxyUrl?: string
  onDelta?: (text: string) => void
  onReasoning?: (text: string) => void
}

function chatEndpoint(baseUrl: string): string {
  const url = baseUrl.trim().replace(/\/+$/, '')
  if (!url) throw new Error('还没有填写 API 地址')
  return /\/chat\/completions$/.test(url) ? url : url + '/chat/completions'
}

async function readError(res: Response): Promise<string> {
  let message = `HTTP ${res.status}`
  try {
    const data = await res.json()
    message = data?.error?.message || data?.message || data?.detail || message
  } catch {
    try {
      const text = await res.text()
      if (text) message += ' ' + text.slice(0, 160)
    } catch {
      /* 忽略 */
    }
  }
  return message
}

/** 调用 OpenAI 兼容接口并解析 SSE，返回完整正文 */
export async function streamChat(opts: StreamOptions): Promise<string> {
  if (!opts.model.trim()) throw new Error('请填写模型名称')

  const proxy = (opts.proxyUrl || '').trim().replace(/\/+$/, '')
  if (opts.proxyUrl !== undefined && opts.proxyUrl !== '' && !proxy) throw new Error('请填写代理地址')
  const url = proxy ? proxy + '/llm/chat' : chatEndpoint(opts.baseUrl)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (!proxy && opts.apiKey.trim()) headers.Authorization = 'Bearer ' + opts.apiKey.trim()
  const payload = proxy
    ? {
        baseUrl: opts.baseUrl.trim(),
        apiKey: opts.apiKey.trim(),
        model: opts.model.trim(),
        messages: opts.messages,
      }
    : { model: opts.model.trim(), messages: opts.messages, stream: true }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.any([...(opts.signal ? [opts.signal] : []), AbortSignal.timeout(180000)]),
  }).catch((error) => {
    if (error.name === 'TypeError' || error.name === 'TimeoutError') throw new UnavailableError(error.message)
    throw error
  })

  if (res.status >= 500) throw new UnavailableError(await readError(res))
  if (!res.ok) throw new Error(await readError(res))
  if (!res.body) throw new Error('当前浏览器不支持流式响应')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let answer = ''

  while (true) {
    const { done, value } = await reader.read()
    buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '').trim()
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') {
        void reader.cancel().catch(() => {})
        return answer
      }
      if (!payload) continue
      try {
        const chunk = JSON.parse(payload)
        const delta = chunk?.choices?.[0]?.delta
        if (delta?.reasoning_content) opts.onReasoning?.(String(delta.reasoning_content))
        if (delta?.content) {
          const text = String(delta.content)
          answer += text
          opts.onDelta?.(text)
        }
      } catch {
        /* 单行解析失败不影响后续 */
      }
    }
    if (done) break
  }

  return answer
}
