/** 本地语音服务（SenseVoice / matcha / Edge TTS）的 HTTP 客户端 */

function base(serviceUrl: string): string {
  return serviceUrl.trim().replace(/\/+$/, '')
}

export async function checkSpeechService(serviceUrl: string): Promise<boolean> {
  const url = base(serviceUrl)
  if (!url) return false
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const res = await fetch(url + '/health', { signal: controller.signal })
    clearTimeout(timer)
    return res.ok
  } catch {
    return false
  }
}

export async function transcribe(serviceUrl: string, wav: Blob, signal: AbortSignal): Promise<string> {
  const url = base(serviceUrl)
  if (!url) throw new Error('还没有填写本地语音服务地址')
  const form = new FormData()
  form.append('file', wav, 'record.wav')
  const res = await fetch(url + '/transcribe', { method: 'POST', body: form, signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]) })
  if (!res.ok) {
    let message = `HTTP ${res.status}`
    try {
      message = (await res.json()).detail || message
    } catch {
      /* 忽略 */
    }
    throw new Error(message)
  }
  const data = await res.json()
  return String(data.text || '').trim()
}
