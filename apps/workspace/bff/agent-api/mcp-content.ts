export type McpContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly data: string; readonly mimeType: string }

const DATA_URL = /^data:([^;,]+);base64,([\s\S]*)$/

export function toMcpContent(result: unknown): McpContentBlock[] {
  if (typeof result === 'string') return [{ type: 'text', text: result }]
  if (!Array.isArray(result)) return [{ type: 'text', text: JSON.stringify(result) }]
  return result.map((block): McpContentBlock => {
    if (block && typeof block === 'object') {
      const record = block as Record<string, unknown>
      if (record.type === 'text' && typeof record.text === 'string')
        return { type: 'text', text: record.text }
      const url = (record.image_url as { url?: unknown } | undefined)?.url
      const match =
        record.type === 'image_url' && typeof url === 'string' ? DATA_URL.exec(url) : null
      if (match) return { type: 'image', mimeType: match[1] as string, data: match[2] as string }
    }
    return { type: 'text', text: JSON.stringify(block) }
  })
}
