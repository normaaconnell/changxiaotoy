export interface ServerKeyInfo {
  configured: boolean
  updatedAt: number
  /** 脱敏尾号，仅管理员会话返回 */
  hint?: string
}

/** 以规范化后的 /chat/completions 完整地址为键 */
export type ServerKeyMap = Record<string, ServerKeyInfo>

/** 与后端 llm_keys.normalize_endpoint 保持一致 */
export function normalizeEndpoint(baseUrl: string): string {
  const url = baseUrl.trim().replace(/\/+$/, '')
  if (!url) return ''
  return /\/chat\/completions$/.test(url) ? url : url + '/chat/completions'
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

export async function fetchServerKeys(): Promise<ServerKeyMap> {
  const res = await fetch('/api/llm-keys', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  return (data?.keys ?? {}) as ServerKeyMap
}

export async function saveServerKey(baseUrl: string, apiKey: string): Promise<ServerKeyMap> {
  const res = await fetch('/api/llm-keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseUrl, apiKey }),
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  return (data?.keys ?? {}) as ServerKeyMap
}

export async function deleteServerKey(baseUrl: string): Promise<ServerKeyMap> {
  const res = await fetch('/api/llm-keys/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseUrl }),
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(await readDetail(res))
  const data = await res.json()
  return (data?.keys ?? {}) as ServerKeyMap
}
