import type { PromptConfig } from '../types'

export interface ServerPrompt extends PromptConfig {
  updatedAt: number
}

async function readDetail(res: Response): Promise<string> {
  try {
    const data = await res.json()
    if (data?.detail) return String(data.detail)
  } catch {
    /* 非 JSON 响应 */
  }
  return `HTTP ${res.status}`
}

export async function fetchServerPrompt(): Promise<ServerPrompt | null> {
  const res = await fetch('/api/prompt', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  const prompt = data?.prompt
  if (!prompt || typeof prompt.text !== 'string') return null
  return {
    presetId: typeof prompt.presetId === 'string' && prompt.presetId ? prompt.presetId : 'custom',
    text: prompt.text,
    quickPrompts: Array.isArray(prompt.quickPrompts)
      ? prompt.quickPrompts.filter((item: unknown): item is string => typeof item === 'string')
      : [],
    updatedAt: Number(prompt.updatedAt) || 0,
  }
}

export async function saveServerPrompt(prompt: PromptConfig): Promise<ServerPrompt> {
  const res = await fetch('/api/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      presetId: prompt.presetId,
      text: prompt.text,
      quickPrompts: prompt.quickPrompts,
    }),
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  return data.prompt as ServerPrompt
}

export async function deleteServerPrompt(): Promise<boolean> {
  const res = await fetch('/api/prompt/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  return Boolean(data?.removed)
}
