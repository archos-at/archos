import 'server-only'

import type { ServerContext } from '@modelcontextprotocol/server'

export const PROGRESS_STEP_SECONDS = 5

export interface Progress {
  progress: number
  total?: number
  message: string
}

export function sendProgress(call: ServerContext, progressToken: string | number, progress: Progress): Promise<void> {
  return call.mcpReq.notify({ method: 'notifications/progress', params: { progressToken, ...progress } })
}

export async function reportingProgress<T>(call: ServerContext, message: () => string, work: () => Promise<T>): Promise<T> {
  const progressToken = call.mcpReq._meta?.progressToken
  if (progressToken === undefined) return work()
  const startedAt = Date.now()
  const beat = setInterval(() => {
    const progress = Math.round((Date.now() - startedAt) / 1_000)
    sendProgress(call, progressToken, { progress, message: message() }).catch(() => clearInterval(beat))
  }, PROGRESS_STEP_SECONDS * 1_000)
  try {
    return await work()
  } finally {
    clearInterval(beat)
  }
}
