function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function inlineMd(s: string): string {
  const codes: string[] = []
  const protectedStr = s.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codes.push(`<code>${code}</code>`) - 1
    return `\u0000CODE${idx}\u0000`
  })
  return protectedStr
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>',
    )
    .replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codes[Number(i)])
}

/** 轻量 Markdown 渲染：先整体转义，再生成受控标签，避免 XSS */
export function renderMarkdown(md: string): string {
  const lines = escapeHtml(md || '').split('\n')
  const out: string[] = []
  let inCode = false
  let codeBuf: string[] = []
  let listTag: 'ul' | 'ol' | null = null

  const closeList = () => {
    if (listTag) {
      out.push(`</${listTag}>`)
      listTag = null
    }
  }

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      closeList()
      if (inCode) {
        out.push('<pre><code>' + codeBuf.join('\n') + '</code></pre>')
        codeBuf = []
        inCode = false
      } else {
        inCode = true
      }
      continue
    }
    if (inCode) {
      codeBuf.push(line)
      continue
    }
    const t = line.trim()
    if (!t) {
      closeList()
      continue
    }
    const heading = t.match(/^#{1,6}\s+(.*)$/)
    if (heading) {
      closeList()
      out.push('<h4>' + inlineMd(heading[1]) + '</h4>')
      continue
    }
    const unordered = /^[-*+]\s+/.test(t)
    const ordered = /^\d+\.\s+/.test(t)
    if (unordered || ordered) {
      const nextTag: 'ul' | 'ol' = ordered ? 'ol' : 'ul'
      if (listTag !== nextTag) {
        closeList()
        out.push(`<${nextTag}>`)
        listTag = nextTag
      }
      out.push('<li>' + inlineMd(t.replace(/^([-*+]|\d+\.)\s+/, '')) + '</li>')
      continue
    }
    closeList()
    out.push('<p>' + inlineMd(t) + '</p>')
  }

  closeList()
  if (inCode) out.push('<pre><code>' + codeBuf.join('\n') + '</code></pre>')
  return out.join('')
}

/** 朗读前剥离 Markdown 符号，代码块替换为提示语 */
export function stripMarkdown(md: string): string {
  let t = md || ''
  t = t.replace(/```[\s\S]*?```/g, '，代码省略。')
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  t = t.replace(/^\s{0,3}>\s?/gm, '')
  t = t.replace(/^\s*[-*+]\s+/gm, '')
  t = t.replace(/`([^`]*)`/g, '$1')
  t = t.replace(/(\*\*\*|\*\*|\*|__|~~|_)/g, '')
  t = t.replace(/^\s*\|[\s:|-]+\|\s*$/gm, '')
  t = t.replace(/\|/g, '，')
  t = t.replace(/<\/?[a-zA-Z][^>]*>/g, '')
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n')
  return t.trim()
}
