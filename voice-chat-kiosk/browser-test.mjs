// Started by test_kiosk.py against isolated loopback servers.
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const executablePath = [
  process.env.KIOSK_TEST_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path))
const browser = await chromium.launch({ executablePath, headless: true, args: [
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio',
] })
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const counts = { asr: 0, chat: 0, speech: 0 }
  await page.route('http://127.0.0.1:8730/**', async route => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'access-control-allow-origin': 'http://127.0.0.1:18740' }
    if (path === '/health') return route.fulfill({ headers, json: { status:'ok' } })
    if (path === '/transcribe') {
      counts.asr++
      return route.fulfill({ headers, json: { text:'测试问题' } })
    }
    if (path === '/llm/chat') {
      counts.chat++
      return route.fulfill({ headers, contentType:'text/event-stream',
        body: 'data: {"choices":[{"delta":{"content":"你好。再见。"}}]}\n\ndata: [DONE]\n\n' })
    }
    if (path === '/tts') {
      counts.speech++
      const response = await route.fetch({ url: 'http://127.0.0.1:18730/tts' })
      return route.fulfill({ response, headers })
    }
    return route.abort()
  })
  await page.goto('http://127.0.0.1:18740/')
  await page.getByText(/本地语音服务已连接/).waitFor()
  await page.getByRole('button', {name:'设置',exact:true}).click()
  await page.locator('dialog input').fill('test')
  await page.getByText('进入设置').click()
  // 保存 API Key 到服务端，重新打开设置后应显示已保存的共享密钥
  await page.locator('.panel input[type="password"]').fill('sk-browser-shared-key')
  await page.getByText('语音识别', {exact:true}).click()
  await page.getByText('停顿后自动结束录音').waitFor()
  await page.getByText('保存', {exact:true}).click()
  await page.getByRole('button', {name:'设置',exact:true}).click()
  await page.locator('dialog input').fill('test')
  await page.getByText('进入设置').click()
  await page.getByText('服务端已保存').waitFor()
  await page.getByText('保存', {exact:true}).click()
  await page.locator('.mascot').click()
  await page.locator('.state-recording').waitFor()
  await page.waitForTimeout(550)
  await page.locator('.mascot').click()
  await page.getByText('你好。再见。', {exact:true}).waitFor()
  await page.locator('.state-talking').waitFor()
  await page.locator('.state-idle').waitFor()
  assert.deepEqual(counts, {asr:1, chat:1, speech:2})
  page.once('dialog', d => d.accept())
  await page.getByText('清空对话').click()
  await page.getByText('测试问题', {exact:true}).waitFor({ state:'hidden' })
  assert.deepEqual(errors, [])
  console.log('Browser kiosk smoke test passed', counts)
} finally {
  await browser.close()
}
