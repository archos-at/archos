import { UPLOAD_SCREENED_CODE } from '@/lib/upload-screening/name-stop'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'
import { ensureFolders } from '../../lib/ensure-folders'
import { changedPageIn, pageClient, PageRequestError } from '../../pages/lib/page-client'
import { uploadBesidePage } from '../../pages/lib/page-upload'
import { sendPersistently } from '../../pages/lib/send-persistently'
import type { PageImportRequests } from './run-page-import'

const ENDS_IMPORT: readonly number[] = [401, 403, 507]

export type ImportShelf = Pick<CreatePageRequest, 'scope' | 'projectId'>

const placeOf = ({ scope, projectId }: ImportShelf, folderId: string | null): Pick<PageView, 'scope' | 'projectId' | 'folderId'> => ({
  scope: scope ?? 'project',
  projectId: projectId ?? null,
  folderId,
})

export function pageImportRequests(shelf: ImportShelf, foldersEndpoint: string, targetFolderId: string | null): PageImportRequests {
  return {
    ensureFolders: (paths) => sendPersistently(() => ensureFolders(foldersEndpoint, targetFolderId, paths)),
    upload: async (file, { folderId, originPath, released }) => {
      const key = crypto.randomUUID()
      return (await sendPersistently(() => uploadBesidePage(placeOf(shelf, folderId), file, { originPath, nameReleased: released, key }))).id
    },
    makePage: ({ released, ...page }) => {
      const key = crypto.randomUUID()
      return sendPersistently(() => pageClient.create({ ...shelf, ...page, ...(released ? { screeningRelease: 'name' as const } : {}) }, key))
    },
    fillPage: async (page, markdown) => {
      try {
        await sendPersistently(() => pageClient.save(page.id, markdown, page.contentHash))
      } catch (error) {
        if (changedPageIn(error)?.markdown.trim() !== markdown.trim()) throw error
      }
    },
    refusalOf: (error) => ({
      screened: error instanceof PageRequestError && error.code === UPLOAD_SCREENED_CODE,
      endsImport: error instanceof PageRequestError && ENDS_IMPORT.includes(error.status),
    }),
  }
}
