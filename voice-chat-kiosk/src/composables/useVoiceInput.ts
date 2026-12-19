import { computed, ref } from 'vue'
import type { SpeechConfig } from '../types'
import { transcribe } from '../services/asr'
import { startLocalRecording, type RecordingSession } from '../services/recorder'

interface Callbacks {
  onStatus: (text: string) => void
  onTranscript: (text: string) => void
  onInterrupt: () => void
}

export function useVoiceInput(settings: () => SpeechConfig, callbacks: Callbacks) {
  const phase = ref<'idle' | 'opening' | 'monitor' | 'recording' | 'transcribing'>('idle')
  const recording = computed(() => phase.value === 'recording')
  const level = ref(0)
  let active: AbortController | undefined
  let session: RecordingSession | undefined
  let browser: SpeechRecognitionLike | undefined
  let timer = 0

  function abort() {
    window.clearTimeout(timer)
    active?.abort()
    active = undefined
    const rec = browser
    browser = undefined
    rec?.abort()
    void session?.stop().catch(() => {})
    session = undefined
    level.value = 0
    phase.value = 'idle'
  }

  function finish(text: string, error = '没有听清，请再试一次') {
    abort()
    if (text.trim()) callbacks.onTranscript(text.trim())
    else callbacks.onStatus(error)
  }

  async function stop() {
    const signal = active?.signal
    if (!recording.value || !signal) return
    level.value = 0
    phase.value = 'transcribing'
    callbacks.onStatus('正在识别… 点击可取消')
    window.clearTimeout(timer)
    try {
      if (browser) {
        timer = window.setTimeout(() => finish('', '浏览器识别超时'), 8000)
        browser.stop()
        return
      }
      const local = session!
      session = undefined
      const wav = await local.stop()
      if (signal.aborted) return
      const text = wav.size ? await transcribe(settings().serviceUrl, wav, signal) : ''
      if (!signal.aborted) finish(text)
    } catch (e) {
      if (!signal.aborted) finish('', '识别失败：' + (e as Error).message)
    }
  }

  async function start(monitor = false) {
    if (phase.value !== 'idle') return
    const cfg = settings()
    active = new AbortController()
    const { signal } = active
    phase.value = monitor ? 'monitor' : 'opening'
    if (!monitor) callbacks.onStatus('正在打开麦克风… 点击可取消')
    const limit = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (recording.value) void stop()
        else abort()
      }, 60000)
    }
    if (!monitor) limit()
    try {
      if (cfg.asrProvider === 'browser') {
        const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition
        if (!Ctor) throw new Error('浏览器不支持语音识别')
        const rec = new Ctor()
        browser = rec
        rec.lang = 'zh-CN'
        rec.continuous = !cfg.autoStop
        rec.interimResults = true
        let final = ''
        rec.onresult = (event) => {
          if (signal.aborted) return
          let preview = ''
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i]
            if (result.isFinal) final += result[0].transcript
            else preview += result[0].transcript
          }
          callbacks.onStatus('识别中：' + final + preview)
        }
        rec.onend = () => { if (!signal.aborted) finish(final) }
        rec.onerror = (e) => { if (!signal.aborted) finish('', '浏览器识别失败：' + e.error) }
        rec.start()
      } else {
        let voiced = 0
        let silence = 0
        let heard = false
        const local = await startLocalRecording((rms, duration) => {
          if (signal.aborted) return
          const watching = phase.value === 'monitor'
          if (!watching) {
            const target = Math.min(1, Math.max(0, (rms - 0.01) / 0.16))
            level.value = target > level.value ? level.value * 0.35 + target * 0.65 : level.value * 0.78 + target * 0.22
          }
          if (rms > (watching ? 0.045 : 0.014)) {
            voiced += duration
            silence = 0
          } else {
            silence += duration
            voiced = 0
          }
          if (voiced >= (watching ? 0.24 : 0.12)) {
            heard = true
            if (watching) {
              phase.value = 'recording'
              callbacks.onInterrupt()
              callbacks.onStatus('正在聆听…')
              limit()
            }
          }
          if (!recording.value) return
          if ((cfg.autoStop || cfg.continuous) && heard && silence >= 1.1) void stop()
          if (cfg.continuous && !heard && silence >= 10) finish('', '连续对话已结束')
        }, () => phase.value === 'monitor')
        if (signal.aborted) return void local.stop().catch(() => {})
        session = local
      }
      if (!monitor) {
        phase.value = 'recording'
        callbacks.onStatus('正在聆听，请说话…')
      }
    } catch (e) {
      if (!signal.aborted) {
        abort()
        if (!monitor) callbacks.onStatus('麦克风启动失败：' + (e as Error).message)
      }
    }
  }

  return { phase, recording, level, start, stop, abort }
}
