import type { CallToolResult } from '@modelcontextprotocol/client'
import { vi } from 'vitest'
import type { HostApp } from './host-app'

export const answerOf = (structuredContent: Record<string, unknown>): CallToolResult => ({ content: [], structuredContent })

export const refusalWith = (status: number, details?: object): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: `Refused ${status}` }],
  structuredContent: { status, code: 'REFUSED', ...(details ? { details } : {}) },
})

type Answer = (name: string, args: Record<string, unknown>) => CallToolResult

/** The app a view talks to, answered by the spec. `calls`, `told` and `asked` are what crossed the frame. */
export function specApp(answer: Answer) {
  const calls: Array<[string, Record<string, unknown>]> = []
  const told: string[] = []
  const asked: string[] = []
  const app = {
    callServerTool: vi.fn(async ({ name, arguments: args = {} }: { name: string; arguments?: Record<string, unknown> }) => {
      calls.push([name, args])
      return answer(name, args)
    }),
    updateModelContext: vi.fn(async ({ content }: { content?: Array<{ text?: string }> }) => {
      told.push(content?.[0]?.text ?? '')
      return {}
    }),
    sendMessage: vi.fn(async ({ content }: { content: Array<{ text?: string }> }) => {
      asked.push(content[0]?.text ?? '')
      return {}
    }),
    getHostCapabilities: () => ({ message: { text: {} } }),
    openLink: vi.fn(async () => ({})),
    requestDisplayMode: vi.fn(async () => ({ mode: 'fullscreen' as const })),
  }
  return { app: app as unknown as HostApp, openLink: app.openLink, requestDisplayMode: app.requestDisplayMode, calls, told, asked }
}
