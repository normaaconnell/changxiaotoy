import type { SpeechConfig } from '../types'
import { stripMarkdown } from './markdown'

interface SpeakHooks {
  onStart?: () => void
  onEnd?: () => void
}

let active: AbortController | undefined

export function stopSpeaking(): void {
  active?.abort()
  active = undefined
}

async function fetchAudio(text: string, cfg: SpeechConfig, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted()
  const base = cfg.serviceUrl.trim().replace(/\/+$/, '')
  if (!base) throw new Error('请填写语音服务地址')
  const res = await fetch(base + '/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice: cfg.edgeVoice, engine: cfg.ttsProvider }),
    signal,
  })
  if (!res.ok) throw new Error('TTS HTTP ' + res.status)
  const blob = await res.blob()
  if (!blob.size) throw new Error('返回空音频')
  signal.throwIfAborted()
  return blob
}

async function playBlob(blob: Blob, onStart: () => void, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const audio = new Audio()
  const url = URL.createObjectURL(blob)
  audio.src = url
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error('播放失败'))
      signal.addEventListener('abort', fail, { once: true })
      audio.onended = () => resolve()
      audio.onerror = fail
      audio.onplaying = () => {
        if (!signal.aborted) onStart()
      }
      audio.play().catch(fail)
    })
  } finally {
    audio.onplaying = null
    audio.onended = null
    audio.onerror = null
    audio.pause()
    URL.revokeObjectURL(url)
  }
}

async function playBrowser(text: string, onStart: () => void, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error('播放失败'))
      signal.addEventListener('abort', fail, { once: true })
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'zh-CN'
      utterance.onstart = () => {
        if (!signal.aborted) onStart()
      }
      utterance.onend = () => resolve()
      utterance.onerror = fail
      window.speechSynthesis.speak(utterance)
    })
  } finally {
    if (signal.aborted) window.speechSynthesis?.cancel()
  }
}

// 每轮只保留一个播放队列：非浏览器引擎采用“合成预取 + 顺序播放”两级流水线，
// 模型仍在生成时即可边合成下一句边朗读当前句，且整轮只触发一次 onStart / onEnd。
export function speechQueue(cfg: SpeechConfig, hooks: SpeakHooks = {}) {
  stopSpeaking()
  const controller = new AbortController()
  active = controller
  let pending = ''
  let ok = true
  let started = false
  let ended = false
  let synthTail: Promise<void> = Promise.resolve()
  let playTail: Promise<void> = Promise.resolve()

  const notifyStart = () => {
    if (started || ended || controller.signal.aborted) return
    started = true
    hooks.onStart?.()
  }
  const notifyEnd = () => {
    if (!started || ended) return
    ended = true
    hooks.onEnd?.()
  }
  controller.signal.addEventListener('abort', notifyEnd, { once: true })

  function enqueue(raw: string) {
    const text = stripMarkdown(raw)
    if (!cfg.ttsEnabled || !text) return
    if (cfg.ttsProvider === 'browser') {
      playTail = playTail.then(async () => {
        if (controller.signal.aborted || !ok) return
        try {
          await playBrowser(text, notifyStart, AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]))
        } catch {
          ok = false
        }
      })
      return
    }
    const audioReady = synthTail.then(async (): Promise<Blob | null> => {
      if (controller.signal.aborted || !ok) return null
      try {
        return await fetchAudio(text, cfg, AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]))
      } catch {
        ok = false
        return null
      }
    })
    synthTail = audioReady.then(() => undefined)
    playTail = playTail.then(async () => {
      const blob = await audioReady
      if (!blob || controller.signal.aborted || !ok) return
      try {
        await playBlob(blob, notifyStart, AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]))
      } catch {
        ok = false
      }
    })
  }
  function push(delta: string) {
    if (!cfg.ttsEnabled || controller.signal.aborted) return
    pending += delta
    for (;;) {
      const boundary = pending.search(/[。！？!?\n]|\.(?=\s)/)
      if (boundary === -1 && pending.length < 240) break
      const end = boundary === -1 ? 240 : boundary + 1
      const part = pending.slice(0, end)
      if (part.split('```').length % 2 === 0) {
        const close = pending.indexOf('```', end)
        if (close < 0) break
        enqueue(pending.slice(0, close + 3))
        pending = pending.slice(close + 3)
      } else {
        enqueue(part)
        pending = pending.slice(end)
      }
    }
  }
  async function finish() {
    enqueue(pending)
    pending = ''
    await playTail
    notifyEnd()
    if (active === controller) active = undefined
    return ok && !controller.signal.aborted
  }
  return { push, finish }
}

export async function speak(text: string, cfg: SpeechConfig, hooks: SpeakHooks = {}) {
  if (!cfg.ttsEnabled) return false
  const queue = speechQueue(cfg, hooks)
  queue.push(text)
  return queue.finish()
}
