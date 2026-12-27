import { MAX_ENSURE_PATHS } from '@/lib/projects/folders'
import { PageRequestError, retryAfterIn } from '../pages/lib/page-client'

export async function ensureFolders(foldersEndpoint: string, parentId: string | null, paths: readonly string[]): Promise<Record<string, string>> {
  const folderIdByPath: Record<string, string> = {}
  for (let start = 0; start < paths.length; start += MAX_ENSURE_PATHS) {
    const response = await fetch(`${foldersEndpoint}/ensure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parentId, paths: paths.slice(start, start + MAX_ENSURE_PATHS) }),
    })
    if (!response.ok) throw new PageRequestError(response.status, 'UNKNOWN', `Folders failed (${response.status})`, undefined, retryAfterIn(response))
    const data = (await response.json()) as { folderIdByPath?: Record<string, string> }
    Object.assign(folderIdByPath, data.folderIdByPath)
  }
  return folderIdByPath
}
