import { shelfFoldersUrl } from '@/features/documents/chat-card-parts'
import type { LocatedDocumentRow } from '@/lib/documents/level-client'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'

interface Named {
  id?: unknown
  name?: unknown
}

const asked = new Map<string, Promise<unknown>>()

function readOnce(url: string): Promise<unknown> {
  const running = asked.get(url)
  if (running) return running
  const reading = fetch(url)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .finally(() => asked.delete(url))
  asked.set(url, reading)
  return reading
}

const nameOf = (found: Named | null | undefined): string | null => (typeof found?.name === 'string' ? found.name : null)

async function folderName(shelf: CopyTarget, folderId: string | null | undefined): Promise<string | null> {
  if (!folderId) return null
  const body = (await readOnce(shelfFoldersUrl(shelf))) as { folders?: Named[] } | null
  return nameOf(body?.folders?.find((folder) => folder.id === folderId))
}

const projectName = async (projectId: string): Promise<string | null> =>
  nameOf((await readOnce(`/api/projects/${encodeURIComponent(projectId)}`)) as Named | null)

export async function namesOnTheWay(row: LocatedDocumentRow, shelf: CopyTarget): Promise<string[]> {
  const project = shelf.scope === 'project' ? projectName(shelf.projectId) : null
  const holder = row.pageFacts?.parent?.title ?? folderName(shelf, row.folderId)
  return (await Promise.all([project, holder])).filter((name): name is string => Boolean(name))
}
