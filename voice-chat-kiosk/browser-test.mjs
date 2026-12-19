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
  // 保存 API Key 与服务端共享提示词
  await page.locator('.panel input[type="password"]').fill('sk-browser-shared-key')
  await page.getByText('提示词', {exact:true}).click()
  const promptBox = page.locator('.panel textarea').first()
  await promptBox.waitFor()
  await promptBox.fill('浏览器同步提示词。')
  await page.getByText('保存', {exact:true}).click()
  // 等待设置面板关闭（密钥与提示词都已写入服务端）后再清空本地存储
  await page.locator('.panel').waitFor({ state: 'detached' })
  // 清空本地存储并刷新，模拟一台全新的展板：密钥与提示词都应从服务端恢复
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByText(/本地语音服务已连接/).waitFor()
  await page.waitForTimeout(400)
  await page.getByRole('button', {name:'设置',exact:true}).click()
  await page.locator('dialog input').fill('test')
  await page.getByText('进入设置').click()
  await page.getByText('服务端已保存').waitFor()
  assert.equal(await page.locator('.panel input[type="password"]').inputValue(), '')
  await page.getByText('提示词', {exact:true}).click()
  await page.getByText('提示词已同步到服务端').waitFor()
  await page.waitForFunction(() => document.querySelector('.panel textarea')?.value === '浏览器同步提示词。')
  await page.getByText('保存', {exact:true}).click()
  await page.locator('.panel').waitFor({ state: 'detached' })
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
