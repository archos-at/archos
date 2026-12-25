import 'server-only'

import WebSocket from 'ws'
import { type FileAllowance, type RunFile, sendRunFiles } from './run-files'

export type ToolReply = { ok: true; value: unknown; files?: readonly RunFile[] } | { ok: false; error: string }

interface RunnerTerms {
  allowance: FileAllowance
  maxBytes: number
  takesFiles: boolean
}

function toolResultMessage(id: unknown, reply: { ok: boolean; value?: unknown; error?: string; files?: unknown }, maxBytes: number): string {
  const body = JSON.stringify({ type: 'tool_result', id, ...reply })
  if (Buffer.byteLength(body) <= maxBytes) return body
  const error = `The answer was larger than ${maxBytes} bytes. Ask for less per call.`
  return JSON.stringify({ type: 'tool_result', id, ok: false, error })
}

export function discardReply(reply: ToolReply): void {
  if (reply.ok) for (const file of reply.files ?? []) void file.stream.cancel().catch(() => undefined)
}

const RUNNER_TAKES_NO_FILES =
  'The file could not be handed to the script: the code runner is being updated and cannot take files yet. Run the script again in a few minutes.'

export async function sendReply(ws: WebSocket, id: unknown, reply: ToolReply, run: RunnerTerms): Promise<void> {
  const message = (answered: Parameters<typeof toolResultMessage>[1]) => toolResultMessage(id, answered, run.maxBytes)
  const open = () => ws.readyState === WebSocket.OPEN
  if (!reply.ok || !reply.files) {
    if (open()) ws.send(message(reply))
    return
  }
  if (!run.takesFiles) {
    discardReply(reply)
    if (open()) ws.send(message({ ok: false, error: RUNNER_TAKES_NO_FILES }))
    return
  }
  const frame = (bytes: Buffer) =>
    new Promise<void>((resolve, reject) => ws.send(bytes, (error) => (error ? reject(error) : resolve())))
  const sent = await sendRunFiles(Number(id), reply.files, run.allowance, frame)
  if (!open()) return
  ws.send(message('error' in sent ? { ok: false, error: sent.error } : { ok: true, value: reply.value, files: sent.files }))
}
