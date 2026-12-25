import { UPLOAD_SCREENED_CODE } from '@/lib/upload-screening/name-stop'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'
import { backoffWithJitter } from '@/shared/utils/backoff'
import { ensureFolders } from '../../lib/ensure-folders'
import { changedPageIn, pageClient, PageRequestError } from '../../pages/lib/page-client'
import { uploadBesidePage } from '../../pages/lib/page-upload'
import type { PageImportRequests } from './run-page-import'

const ATTEMPTS = 5
const TOO_MANY_REQUESTS = 429
const ENDS_IMPORT: readonly number[] = [401, 403, 507]

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function waitBefore(error: unknown, attempt: number): number | null {
  const backoff = backoffWithJitter(attempt, { baseMs: 500, maxMs: 8_000 })
  if (!(error instanceof PageRequestError)) return error instanceof TypeError ? backoff : null
  if (error.status === TOO_MANY_REQUESTS) return (error.retryAfterSeconds ?? 0) * 1_000 + backoff
  return error.status >= 500 && !ENDS_IMPORT.includes(error.status) ? backoff : null
}

/** Sends again what failed for a reason that passes: a lost connection, a busy server, too many requests at once. */
export async function sendPersistently<T>(send: () => Promise<T>, wait: (ms: number) => Promise<void> = pause): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send()
    } catch (error) {
      const ms = attempt + 1 < ATTEMPTS ? waitBefore(error, attempt) : null
      if (ms === null) throw error
      await wait(ms)
    }
  }
}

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
