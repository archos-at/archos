import type { CallToolResult, InputRequiredResult } from '@modelcontextprotocol/server'
import type { McpCallContext } from './telemetry'

export function readsAsData(ctx: McpCallContext): boolean {
  return ctx.codeRun === true || ctx.principal.credential === 'turn'
}

export function forReader<T extends CallToolResult | InputRequiredResult>(ctx: McpCallContext, answer: T): T {
  if (readsAsData(ctx) || !('structuredContent' in answer)) return answer
  const { structuredContent: _data, ...text } = answer
  return text as T
}
