import 'server-only'
import { folderTree, isUnderOwnList } from '@/lib/authz/folder-access-rule'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { formatBoundedDigest } from '@/lib/knowledge/digest-format'
import { maskChatText } from '@/lib/upload-screening/service'
import { listDescribedFolders } from './repository'

export const FOLDER_DESCRIPTIONS_HEADER = 'FOLDER_DESCRIPTIONS v1 (Ordner mit Beschreibung, gekürzt auf die ersten)'

export const OFFICE_FOLDER_DESCRIPTIONS_HEADER =
  'OFFICE_FOLDER_DESCRIPTIONS v1 (Ordner der Bürobibliothek mit Beschreibung, gekürzt auf die ersten)'

export const FOLDER_DESCRIPTIONS_MAX_CHARS = 1800

export const OFFICE_FOLDER_DESCRIPTIONS_MAX_CHARS = 900

const LINE_MAX_CHARS = 200

const SHELF_TAG = { project: 'Projekt', office_shelf: 'Bürobibliothek' } as const

export interface FolderDescriptionBlocks {
  project: string | null
  office: string | null
}

export async function buildFolderDescriptionBlocks(
  organizationId: string,
  projectId: string | null
): Promise<FolderDescriptionBlocks> {
  const [rows, tree] = await Promise.all([
    listDescribedFolders(organizationId, projectId),
    projectId ? listProjectFolderTree(organizationId, projectId).then(folderTree) : Promise.resolve(new Map()),
  ])
  const open = rows.filter((row) => row.scope === 'office_shelf' || !isUnderOwnList(tree, row.id))
  const items = await Promise.all(
    open.map(async (row) => {
      const { text } = await maskChatText(organizationId, row.description)
      return {
        scope: row.scope,
        tags: [SHELF_TAG[row.scope], row.path],
        content: text.length > LINE_MAX_CHARS ? `${text.slice(0, LINE_MAX_CHARS - 1)}…` : text,
      }
    })
  )
  const of = (scope: keyof typeof SHELF_TAG) => items.filter((item) => item.scope === scope)
  return {
    project: formatBoundedDigest(FOLDER_DESCRIPTIONS_HEADER, of('project'), FOLDER_DESCRIPTIONS_MAX_CHARS),
    office: formatBoundedDigest(OFFICE_FOLDER_DESCRIPTIONS_HEADER, of('office_shelf'), OFFICE_FOLDER_DESCRIPTIONS_MAX_CHARS),
  }
}

export async function buildFolderDescriptionsBlock(
  organizationId: string,
  projectId: string | null
): Promise<string | null> {
  const { project, office } = await buildFolderDescriptionBlocks(organizationId, projectId)
  return [project, office].filter(Boolean).join('\n\n') || null
}
