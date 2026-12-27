import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'
import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import { nameConflictOf, type NameConflict } from '@/lib/documents/name-conflict-wire'
import { callTool, ToolRefusal, type ToolCaller } from '../host/call-tool'

const TOOLS = { link: 'file-drop-link', file: 'file-drop-file' } as const satisfies Record<string, AppToolName>

const linkSchema = z.object({
  stagedFileId: z.string(),
  put: z.object({ url: z.string(), headers: z.record(z.string(), z.string()) }),
})

export interface Shelf {
  projectId: string
  folderId: string | null
}

export type ConflictAnswer = 'replace' | 'keep_both'

export type Filed =
  | { state: 'filed'; documentId: string | null }
  | { state: 'conflict'; stagedFileId: string; conflict: NameConflict }
  | { state: 'refused'; words: string | null }

const filedSchema = z.object({ document: z.object({ id: z.string() }) })

function documentIdOf(result: Pick<CallToolResult, 'structuredContent'>): string | null {
  const parsed = filedSchema.safeParse(result.structuredContent)
  return parsed.success ? parsed.data.document.id : null
}

/** Sends the bytes straight to the app, on a link that holds for this file alone: they never pass through the assistant. */
export async function stageFile(app: ToolCaller, file: File, send: typeof fetch = fetch): Promise<string> {
  const { stagedFileId, put } = linkSchema.parse(
    (await callTool(app, TOOLS.link, { name: file.name, size: file.size, ...(file.type ? { mimeType: file.type } : {}) })).structuredContent,
  )
  const answer = await send(put.url, { method: 'PUT', headers: put.headers, body: file, credentials: 'omit' })
  if (!answer.ok) throw new Error(`The file was not taken (${answer.status})`)
  return stagedFileId
}

export async function fileStaged(app: ToolCaller, shelf: Shelf, name: string, stagedFileId: string, onConflict?: ConflictAnswer): Promise<Filed> {
  try {
    const result = await callTool(app, TOOLS.file, {
      projectId: shelf.projectId,
      ...(shelf.folderId ? { folderId: shelf.folderId } : {}),
      stagedFileId,
      name,
      ...(onConflict ? { onConflict } : {}),
    })
    return { state: 'filed', documentId: documentIdOf(result) }
  } catch (error) {
    const conflict = error instanceof ToolRefusal ? nameConflictOf({ details: error.details }) : null
    if (conflict) return { state: 'conflict', stagedFileId, conflict }
    return { state: 'refused', words: error instanceof ToolRefusal ? error.message : null }
  }
}

export async function sendFile(app: ToolCaller, shelf: Shelf, file: File): Promise<Filed> {
  let stagedFileId: string
  try {
    stagedFileId = await stageFile(app, file)
  } catch (error) {
    return { state: 'refused', words: error instanceof ToolRefusal ? error.message : null }
  }
  return fileStaged(app, shelf, file.name, stagedFileId)
}
