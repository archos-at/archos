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

export interface FolderNode {
  /** null is the project itself, outside every folder. */
  id: string | null
  name: string
  /** The folders above this one, from the project down. */
  above: readonly FolderNode[]
  mayFile: boolean
  inside: FolderNode[]
}

/** The project's folders as a tree of the places the person can file into, and the folders on the way there. */
export function folderTreeOf(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): FolderNode | null {
  if (result.isError) return null
  const parsed = listSchema.safeParse(result.structuredContent)
  if (!parsed.success) return null
  const { folders, rootAccess } = parsed.data
  const known = new Set(folders.map((folder) => folder.id))
  const under = new Map<string | null, Folder[]>()
  for (const folder of folders) {
    const parent = folder.parentId && known.has(folder.parentId) ? folder.parentId : null
    under.set(parent, [...(under.get(parent) ?? []), folder])
  }
  const root: FolderNode = { id: null, name: '', above: [], mayFile: rootAccess === 'write', inside: [] }
  const fill = (node: FolderNode) => {
    for (const folder of under.get(node.id) ?? []) {
      const child: FolderNode = { id: folder.id, name: folder.name, above: [...node.above, node], mayFile: folder.access === 'write', inside: [] }
      fill(child)
      if (child.mayFile || child.inside.length > 0) node.inside.push(child)
    }
  }
  fill(root)
  return root
}

export const pathOf = ({ above, name }: FolderNode): string => [...above.slice(1).map((folder) => folder.name), name].join(' / ')

export function projectOfInput(input: Readonly<Record<string, unknown>> | null): string | null {
  const params = input?.params
  const id = typeof params === 'object' && params !== null ? (params as { id?: unknown }).id : input?.id
  return typeof id === 'string' && id !== '' ? id : null
}
