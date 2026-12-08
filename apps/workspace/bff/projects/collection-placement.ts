import 'server-only'
import { computeFolderAccess, EVERY_FOLDER } from '@/lib/authz/folder-access'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { declareAll } from '@/lib/documents/declare-changed'
import { invalidateProjectPromptViewCache } from '@/lib/project-profile/prompt-view'
import { findProjectInOrg } from '@/lib/projects/repository'
import {
  PLACEMENT_PAGE,
  listPlacementRows,
  repointPlacementRow,
  type PlacementRow,
} from '@/lib/documents/placement-repository'

export { PLACEMENT_PAGE }

export interface PlacementResult {
  moved: number
  failed: string[]
}

interface Misplaced {
  row: PlacementRow
  target: string
}

async function placePage(organizationId: string, misplaced: Misplaced[], result: PlacementResult): Promise<void> {
  const repointed: Misplaced[] = []
  for (const move of misplaced) {
    const moved = await repointPlacementRow(organizationId, move.row.id, { from: move.row.collectionName, to: move.target })
    if (moved) repointed.push(move)
    else result.failed.push(move.row.id)
  }
  if (repointed.length === 0) return
  try {
    await declareAll(
      organizationId,
      repointed.map(({ row }) => row.id)
    )
    result.moved += repointed.length
  } catch (error) {
    console.warn(`[placement] the file service did not take ${repointed.length} moved documents; their rows go back:`, error)
    for (const { row, target } of repointed) {
      await repointPlacementRow(organizationId, row.id, { from: target, to: row.collectionName })
      result.failed.push(row.id)
    }
  }
}

async function projectPlacement(organizationId: string, projectId: string, projectCollection: string) {
  const tree = await listProjectFolderTree(organizationId, projectId)
  return { tree, placement: computeFolderAccess(tree, EVERY_FOLDER, projectCollection) }
}

export async function placeProjectDocuments(organizationId: string, projectId: string): Promise<PlacementResult> {
  await invalidateProjectPromptViewCache(projectId, organizationId)
  try {
    return await retryProjectPlacement(organizationId, projectId)
  } finally {
    await invalidateProjectPromptViewCache(projectId, organizationId)
  }
}

export async function retryProjectPlacement(organizationId: string, projectId: string): Promise<PlacementResult> {
  const result: PlacementResult = { moved: 0, failed: [] }
  const project = await findProjectInOrg(projectId, organizationId)
  if (!project) return result
  const { tree, placement } = await projectPlacement(organizationId, projectId, project.collectionName)
  const restrictedSubtree = tree
    .filter((folder) => placement.collectionFor(folder.id) !== project.collectionName)
    .map((folder) => folder.id)
  const deleted = new Set(tree.filter((folder) => folder.deleted).map((folder) => folder.id))
  let afterId: string | null = null
  for (;;) {
    const page = await listPlacementRows(organizationId, projectId, project.collectionName, restrictedSubtree, afterId)
    const misplaced = page
      .filter((row) => row.folderId === null || !deleted.has(row.folderId))
      .map((row) => ({ row, target: placement.collectionFor(row.folderId) }))
      .filter(({ row, target }) => target !== row.collectionName)
    await placePage(organizationId, misplaced, result)
    if (page.length < PLACEMENT_PAGE) break
    afterId = page[page.length - 1].id
  }
  return result
}
