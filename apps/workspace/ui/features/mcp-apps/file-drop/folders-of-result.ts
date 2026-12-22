import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'

const accessSchema = z.enum(['read', 'write'])

const folderSchema = z.object({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  access: accessSchema,
})
type Folder = z.infer<typeof folderSchema>

const listSchema = z.object({ folders: z.array(folderSchema), rootAccess: accessSchema })

export interface FolderChoice {
  /** null is the project itself, outside every folder. */
  id: string | null
  path: string
}

/** The folders the person may file into, each with its full path, in the tree's order. */
export function folderChoicesOf(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): FolderChoice[] | null {
  if (result.isError) return null
  const parsed = listSchema.safeParse(result.structuredContent)
  if (!parsed.success) return null
  const { folders, rootAccess } = parsed.data
  const under = new Map<string | null, Folder[]>()
  const known = new Set(folders.map((folder) => folder.id))
  for (const folder of folders) {
    const parent = folder.parentId && known.has(folder.parentId) ? folder.parentId : null
    under.set(parent, [...(under.get(parent) ?? []), folder])
  }
  const choices: FolderChoice[] = rootAccess === 'write' ? [{ id: null, path: '' }] : []
  const walk = (parent: string | null, above: string) => {
    for (const folder of under.get(parent) ?? []) {
      const path = above ? `${above} / ${folder.name}` : folder.name
      if (folder.access === 'write') choices.push({ id: folder.id, path })
      walk(folder.id, path)
    }
  }
  walk(null, '')
  return choices
}

export function projectOfInput(input: Readonly<Record<string, unknown>> | null): string | null {
  const params = input?.params
  const id = typeof params === 'object' && params !== null ? (params as { id?: unknown }).id : input?.id
  return typeof id === 'string' && id !== '' ? id : null
}
