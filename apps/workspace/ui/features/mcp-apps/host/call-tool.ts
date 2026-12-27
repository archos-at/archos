import type { App } from '@modelcontextprotocol/ext-apps/react-with-deps'
import type { CallToolResult } from '@modelcontextprotocol/client'

export type ToolCaller = Pick<App, 'callServerTool'>

export class ToolRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ToolRefusal'
  }
}

export function refusalOf(result: CallToolResult): ToolRefusal {
  const content = (result.structuredContent ?? {}) as { status?: unknown; code?: unknown; details?: unknown }
  const status = typeof content.status === 'number' ? content.status : 500
  const code = typeof content.code === 'string' ? content.code : 'UNKNOWN'
  const text = result.content?.find((item: CallToolResult['content'][number]) => item.type === 'text')
  return new ToolRefusal(status, code, text && 'text' in text ? text.text : `The call was refused (${status}).`, content.details)
}

export async function callTool(app: ToolCaller, name: string, args: Record<string, unknown>): Promise<CallToolResult> {
  const result = await app.callServerTool({ name, arguments: args })
  if (result.isError) throw refusalOf(result)
  return result
}

export function pictureOf(result: CallToolResult): string | null {
  for (const item of result.content ?? []) {
    if (item.type !== 'resource' || !('blob' in item.resource)) continue
    return `data:${item.resource.mimeType ?? 'image/jpeg'};base64,${item.resource.blob}`
  }
  return null
}

/** Tells the assistant what the person did in the view, so its next words start from there. Answers whether it was told. */
export async function tellAssistant(app: Pick<App, 'updateModelContext'>, text: string): Promise<boolean> {
  return app.updateModelContext({ content: [{ type: 'text', text }] }).then(
    () => true,
    () => false,
  )
}
