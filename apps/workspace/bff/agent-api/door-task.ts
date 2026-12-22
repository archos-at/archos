import type { CallToolResult } from '@modelcontextprotocol/server'

export interface TaskFields {
  taskId: string
  status: 'working' | 'completed' | 'cancelled'
  statusMessage?: string
  createdAt: string
  lastUpdatedAt: string
  ttlMs: number | null
  pollIntervalMs?: number
  result?: CallToolResult
}

export interface DoorTask {
  task: TaskFields
  ended: boolean
}
