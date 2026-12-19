import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { test, after } from 'node:test'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(() => vite.close())
const load = path => vite.ssrLoadModule('/src/' + path + '.ts')
const { defaultConfig } = await load('config/providers')
const { streamChat } = await load('services/llm')
const { saveConfig, loadConfig } = await load('services/storage')
const { useVoiceInput } = await load('composables/useVoiceInput')
const { speechQueue, stopSpeaking } = await load('services/tts')
const { renderMarkdown } = await load('services/markdown')
const { normalizeEndpoint } = await load('services/keys')
const { useConversation } = await load('composables/useConversation')
const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) }
globalThis.window = globalThis
const delta = content => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] })

test('keys remain in memory and old persisted keys are removed', () => {
  const cfg = defaultConfig()
  cfg.llm.apiKey = 'test-only'
  saveConfig(cfg)
  assert.equal(loadConfig().llm.apiKey, '')
  store.set('kiosk-cfg-v1', JSON.stringify(cfg))
  assert.equal(loadConfig().llm.apiKey, 'test-only')
  assert.equal(loadConfig().llm.apiKey, '')
})

test('split UTF-8, multiple events, no trailing newline', async () => {
  const bytes = new TextEncoder().encode(delta('你好') + '\r\n\n' + delta('世界'))
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close() }
  }))
  assert.equal(await streamChat({ ...defaultConfig().llm, messages: [] }), '你好世界')
})

test('reset cannot allow a stale response to overwrite a new turn', async () => {
  const chat = useConversation()
  const requests = []
  globalThis.fetch = () => new Promise(resolve => requests.push(resolve))
  const first = chat.send('old', defaultConfig())
  chat.reset()
  const second = chat.send('new', defaultConfig())
  requests[0](new Response(delta('old')))
  await first
  assert.equal(chat.busy.value, true)
  requests[1](new Response(delta('new')))
  assert.equal(await second, 'new')
  assert.deepEqual(chat.messages.value.map(m => m.content), ['new','new'])
})

test('browser stop waits for final results', async () => {
  let rec
  globalThis.SpeechRecognition = class { start(){ rec = this } stop(){} abort(){} }
  const results = []
  const input = useVoiceInput(() => ({ asrProvider: 'browser' }), {
    onStatus() {}, onTranscript: s => results.push(s),
  })
  await input.start()
  await input.stop()
  assert.equal(input.phase.value, 'transcribing')
  rec.onresult({ resultIndex: 0, results: [{isFinal:true, 0:{transcript:'最后一句'}}] })
  rec.onend()
  assert.deepEqual(results, ['最后一句'])
})

test('sentences start before finish and play in order', async () => {
  const lines = []
  globalThis.SpeechSynthesisUtterance = class { constructor(text){ this.text = text } }
  globalThis.speechSynthesis = { cancel(){}, speak(u){ lines.push(u.text); u.onstart(); u.onend() } }
  const queue = speechQueue({ ttsEnabled:true, ttsProvider:'browser' })
  queue.push('第一句。第二')
  await Promise.resolve()
  assert.deepEqual(lines, ['第一句。'])
  queue.push('句')
  assert.equal(await queue.finish(), true)
  assert.deepEqual(lines, ['第一句。','第二句'])
})

test('aborted synthesis never plays or falls back to a cloud engine', async () => {
  const engines = []
  globalThis.fetch = (_, opts) => new Promise((_, reject) => {
    engines.push(JSON.parse(opts.body).engine)
    opts.signal.addEventListener('abort', () => reject(new Error('cancel')))
  })
  const queue = speechQueue(defaultConfig().speech)
  queue.push('停止。')
  await Promise.resolve()
  stopSpeaking()
  assert.equal(await queue.finish(), false)
  assert.deepEqual(engines, ['local'])
})

test('offline fallback does not pass the cloud key to Ollama', async () => {
  const cfg = defaultConfig()
  cfg.llm.apiKey = 'cloud-only'
  cfg.llm.fallbackModel = 'local-test'
  const calls = []
  globalThis.fetch = async (_, opts) => {
    calls.push(JSON.parse(opts.body))
    return calls.length === 1 ? new Response('{}', { status:502 }) : new Response(delta('本地回答'))
  }
  assert.equal(await useConversation().send('新问题', cfg), '本地回答')
  assert.equal(calls[1].apiKey, '')
  assert.equal(calls[1].model, 'local-test')
  assert.equal(calls[1].baseUrl, 'http://127.0.0.1:11434/v1')
})

test('expired history is cleared on reload', async () => {
  const cfg = defaultConfig()
  cfg.speech.idleMinutes = 1
  saveConfig(cfg)
  store.set('kiosk-history-time', String(Date.now() - 61000))
  assert.equal(useConversation().messages.value.length, 0)
  assert.equal(store.has('kiosk-history-v1'), false)
})

test('speechQueue fires onStart and onEnd once across multiple sentences and prefetches next', async () => {
  let starts = 0
  let ends = 0
  const fetched = []
  const played = []
  const audioInstances = []
  const origAudio = globalThis.Audio
  const origCreate = URL.createObjectURL
  const origRevoke = URL.revokeObjectURL
  try {
    URL.createObjectURL = () => 'blob:mock'
    URL.revokeObjectURL = () => {}
    globalThis.Audio = class {
      play() {
        audioInstances.push(this)
        played.push(audioInstances.length)
        this.onplaying?.()
        return Promise.resolve()
      }
      pause() {}
    }
    globalThis.fetch = async (_, opts) => {
      fetched.push(JSON.parse(opts.body).text)
      return new Response(new Blob(['wav'], { type: 'audio/wav' }))
    }
    const queue = speechQueue(defaultConfig().speech, {
      onStart: () => { starts += 1 },
      onEnd: () => { ends += 1 },
    })
    queue.push('第一句。第二句。')
    // 等待第一句开始播放、第二句完成预取
    for (let i = 0; i < 10 && (audioInstances.length < 1 || fetched.length < 2); i++) {
      await new Promise(r => setTimeout(r, 5))
    }
    assert.deepEqual(fetched, ['第一句。', '第二句。'])
    assert.equal(played.length, 1)
    assert.equal(starts, 1)
    assert.equal(ends, 0)
    // 结束第一句，第二句应无缝接续且不重复触发 onStart/onEnd
    audioInstances[0].onended()
    for (let i = 0; i < 10 && audioInstances.length < 2; i++) {
      await new Promise(r => setTimeout(r, 5))
    }
    assert.equal(played.length, 2)
    assert.equal(starts, 1)
    assert.equal(ends, 0)
    audioInstances[1].onended()
    assert.equal(await queue.finish(), true)
    assert.equal(starts, 1)
    assert.equal(ends, 1)
  } finally {
    globalThis.Audio = origAudio
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
  }
})

test('renderMarkdown protects inline code asterisks and renders ordered lists', () => {
  const html = renderMarkdown('使用 `a * b * c` 和 **加粗**\n1. 第一项\n2. 第二项\n- 无序项')
  assert.ok(html.includes('<code>a * b * c</code>'))
  assert.ok(html.includes('<strong>加粗</strong>'))
  assert.ok(html.includes('<ol><li>第一项</li><li>第二项</li></ol>'))
  assert.ok(html.includes('<ul><li>无序项</li></ul>'))
})

test('server key endpoints normalize the same way as the backend', () => {
  assert.equal(normalizeEndpoint('https://api.z.ai/api/coding/paas/v4/'), 'https://api.z.ai/api/coding/paas/v4/chat/completions')
  assert.equal(normalizeEndpoint('https://api.deepseek.com/v1'), 'https://api.deepseek.com/v1/chat/completions')
  assert.equal(normalizeEndpoint(' https://example.test/v1/chat/completions '), 'https://example.test/v1/chat/completions')
  assert.equal(normalizeEndpoint(''), '')
})

test('quickPrompts persists and falls back cleanly for older saved configs', () => {
  const cfg = defaultConfig()
  cfg.prompt.quickPrompts = ['问题A', '问题B']
  saveConfig(cfg)
  assert.deepEqual(loadConfig().prompt.quickPrompts, ['问题A', '问题B'])
  // 模拟旧版配置不含 quickPrompts 字段
  const legacy = JSON.parse(store.get('kiosk-cfg-v1'))
  delete legacy.prompt.quickPrompts
  store.set('kiosk-cfg-v1', JSON.stringify(legacy))
  assert.ok(loadConfig().prompt.quickPrompts.length > 0)
})
